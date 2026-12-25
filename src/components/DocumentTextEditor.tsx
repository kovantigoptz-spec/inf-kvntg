import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import { CustomTableCell, CustomTableHeader } from "./TableCellAlign";
import { TextStyle, Color, FontFamily, FontSize, BackgroundColor } from "@tiptap/extension-text-style";
import { Highlight } from "@tiptap/extension-highlight";
import { TextAlign } from "@tiptap/extension-text-align";
import { IndentBlock } from "@/lib/editorExtensions";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { trpc } from "@/providers/trpc";
import {
  Bold, Italic, Strikethrough, Underline as UnderlineIcon, Eraser,
  List, ListOrdered, Undo2, Redo2, Table as TableIcon,
  Rows2, Columns2, Trash2, ImagePlus, Outdent, Indent,
  AlignLeft, AlignCenter, AlignRight, AlignJustify, Combine, Split,
} from "lucide-react";

// Текстовый редактор в стиле LibreOffice Writer: гарнитура, кегль, начертания,
// цвет и выделение текста; выравнивание, списки и отступы; таблицы; изображения;
// undo/redo; счётчик слов. Документ хранится как JSON TipTap, экспорт в .docx —
// на сервере (api/lib/docx.ts).

const FONT_FAMILIES = [
  "Arial", "Calibri", "Cambria", "Times New Roman", "Georgia", "Verdana",
  "Tahoma", "Trebuchet MS", "Segoe UI", "Courier New", "Comic Sans MS", "Impact",
] as const;

const FONT_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 48, 72] as const;
const DEFAULT_SIZE = "11pt";

async function pngToJpeg(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Не удалось обработать изображение");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new Error("Не удалось обработать изображение");
  const name = file.name.replace(/\.png$/i, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg" });
}

function ToolButton({
  onClick, active, disabled, label, children,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={`h-8 w-8 p-0 ${active ? "bg-primary/15 text-primary" : ""}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {children}
    </Button>
  );
}

const TABLE_MAX = 8;

// Выбор размерности таблицы: сетка строк×столбцов с подсветкой выбора
function TableSizePicker({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [size, setSize] = useState({ rows: 3, cols: 3 });
  const insert = () => {
    const chain = editor.chain().focus();
    if (editor.state.selection instanceof NodeSelection) {
      chain.setTextSelection(editor.state.selection.to);
    }
    chain.insertTable({ rows: size.rows, cols: size.cols, withHeaderRow: false }).run();
    onClose();
  };
  return (
    <div
      className="glass-strong absolute left-0 top-full z-50 mt-1 rounded-2xl p-3 shadow-[0_18px_50px_-12px_rgb(15_35_95/0.4)] anim-in"
      role="dialog"
      aria-label="Выбор размера таблицы"
    >
      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${TABLE_MAX}, 1.25rem)` }}
        onMouseLeave={() => setSize({ rows: 3, cols: 3 })}
      >
        {Array.from({ length: TABLE_MAX }, (_, r) =>
          Array.from({ length: TABLE_MAX }, (_, c) => {
            const active = r < size.rows && c < size.cols;
            return (
              <button
                key={`${r}-${c}`}
                type="button"
                tabIndex={-1}
                aria-label={`${r + 1} строк, ${c + 1} столбцов`}
                className={`size-5 rounded-md border transition-colors duration-100 ${
                  active ? "border-primary bg-primary/25" : "border-border bg-background hover:border-primary/50"
                }`}
                onMouseEnter={() => setSize({ rows: r + 1, cols: c + 1 })}
                onClick={insert}
                onMouseDown={(e) => e.preventDefault()}
              />
            );
          }),
        )}
      </div>
      <p className="mt-2 text-center text-sm font-medium text-muted-foreground">
        {size.rows} × {size.cols}
      </p>
    </div>
  );
}

function Toolbar({ editor, editable }: { editor: Editor; editable: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const colorRef = useRef<HTMLInputElement>(null);
  const highlightRef = useRef<HTMLInputElement>(null);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const uploadImage = trpc.documents.uploadImage.useMutation();

  useEffect(() => {
    if (!tablePickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setTablePickerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTablePickerOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [tablePickerOpen]);

  // TipTap v3 не перерисовывает React при транзакциях — состояние подписываем
  // явно через useEditorState (как в RichTextEditor).
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const ts = e.getAttributes("textStyle") as {
        fontFamily?: string; fontSize?: string; color?: string; backgroundColor?: string;
      };
      const inTable = e.isActive("table");
      const align = (e.getAttributes("paragraph").textAlign as string) ?? "left";
      const headingAttrs = e.getAttributes("heading") as { level?: number };
      return {
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        underline: e.isActive("underline"),
        strike: e.isActive("strike"),
        bullet: e.isActive("bulletList"),
        ordered: e.isActive("orderedList"),
        blockquote: e.isActive("blockquote"),
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
        fontFamily: ts.fontFamily ?? "",
        fontSize: ts.fontSize ?? "",
        color: ts.color ?? "",
        highlight: (e.getAttributes("highlight").color as string) ?? "",
        align: align as string,
        inTable,
        canMerge: e.can().mergeCells(),
        canSplit: e.can().splitCell(),
        headingLevel: e.isActive("heading") ? (headingAttrs.level ?? 0) : 0,
        indent: Number(e.getAttributes("paragraph").indent ?? e.getAttributes("heading").indent ?? 0),
      };
    },
  });

  const handleUpload = async (file: File) => {
    setUploadError("");
    if (file.size > 8 * 1024 * 1024) {
      setUploadError("Изображение больше 8 МБ");
      return;
    }
    setUploadBusy(true);
    try {
      // Аудит объектного хранилища не принимает PNG — перекодируем в JPEG
      const send = file.type === "image/png" ? await pngToJpeg(file) : file;
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
        reader.readAsDataURL(send);
      });
      const saved = await uploadImage.mutateAsync({
        name: send.name,
        contentType: send.type,
        contentBase64,
      });
      editor.chain().focus().setImage({ src: `/api/files/${saved.key}`, alt: file.name }).run();
      editor.commands.setTextSelection(editor.state.doc.content.size);
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Не удалось загрузить изображение");
    } finally {
      setUploadBusy(false);
    }
  };

  const sizeValue = state.fontSize ? String(parseFloat(state.fontSize)) : DEFAULT_SIZE.replace("pt", "");
  const colorValue = /^#[0-9a-fA-F]{6}$/.test(state.color) ? state.color : "#000000";
  const highlightValue = /^#[0-9a-fA-F]{6}$/.test(state.highlight) ? state.highlight : "#ffff00";

  return (
    <div className="rounded-t-2xl border border-b-0 bg-muted/50 px-1.5 py-1" role="toolbar" aria-label="Панель форматирования">
      {/* Ряд 1: история, шрифт, начертания, цвета */}
      <div className="flex flex-wrap items-center gap-0.5">
        <ToolButton label="Отменить (Ctrl+Z)" disabled={!state.canUndo || !editable} onClick={() => editor.chain().focus().undo().run()}>
          <Undo2 className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="Повторить (Ctrl+Y)" disabled={!state.canRedo || !editable} onClick={() => editor.chain().focus().redo().run()}>
          <Redo2 className="h-4 w-4" aria-hidden />
        </ToolButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <select
          aria-label="Шрифт"
          title="Шрифт"
          className="h-8 max-w-32 rounded-md border bg-background px-1.5 text-sm"
          value={state.fontFamily}
          disabled={!editable}
          onChange={(e) => {
            const v = e.target.value;
            if (v) editor.chain().focus().setFontFamily(v).run();
            else editor.chain().focus().unsetFontFamily().run();
          }}
        >
          <option value="">Calibri</option>
          {FONT_FAMILIES.filter((f) => f !== "Calibri").map((f) => (
            <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>
          ))}
        </select>
        <select
          aria-label="Размер шрифта"
          title="Размер шрифта"
          className="h-8 w-16 rounded-md border bg-background px-1.5 text-sm"
          value={sizeValue}
          disabled={!editable}
          onChange={(e) => {
            editor.chain().focus().setFontSize(`${e.target.value}pt`).run();
          }}
        >
          {FONT_SIZES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <ToolButton label="Полужирный (Ctrl+B)" active={state.bold} disabled={!editable} onClick={() => editor.chain().focus().toggleBold().run()}>
          <Bold className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="Курсив (Ctrl+I)" active={state.italic} disabled={!editable} onClick={() => editor.chain().focus().toggleItalic().run()}>
          <Italic className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="Подчёркнутый (Ctrl+U)" active={state.underline} disabled={!editable} onClick={() => editor.chain().focus().toggleUnderline().run()}>
          <UnderlineIcon className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="Зачёркнутый" active={state.strike} disabled={!editable} onClick={() => editor.chain().focus().toggleStrike().run()}>
          <Strikethrough className="h-4 w-4" aria-hidden />
        </ToolButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        {/* Цвет текста: кнопка-образец открывает системный палитровый диалог */}
        <button
          type="button"
          title="Цвет текста"
          aria-label="Цвет текста"
          disabled={!editable}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => colorRef.current?.click()}
          className="relative flex h-8 items-center gap-1 rounded-md px-2 text-sm font-bold hover:bg-accent disabled:opacity-40"
        >
          A
          <span className="absolute inset-x-2 bottom-1 h-0.5 rounded" style={{ backgroundColor: state.color || "currentColor" }} aria-hidden />
        </button>
        <input
          ref={colorRef}
          type="color"
          aria-label="Выбор цвета текста"
          className="sr-only"
          value={colorValue}
          onChange={(e) => editor.chain().focus().setColor(e.target.value).run()}
        />
        <ToolButton label="Автоцвет текста" disabled={!editable || !state.color} onClick={() => editor.chain().focus().unsetColor().run()}>
          <Eraser className="h-3.5 w-3.5" aria-hidden />
        </ToolButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        {/* Выделение текста (маркер) */}
        <button
          type="button"
          title="Цвет выделения текста"
          aria-label="Цвет выделения текста"
          disabled={!editable}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => highlightRef.current?.click()}
          className="flex h-8 items-center rounded-md px-1.5 hover:bg-accent disabled:opacity-40"
        >
          <span className="relative inline-flex">
            <span className="text-sm font-bold">A</span>
            <span className="absolute inset-x-0 bottom-0.5 h-1.5 rounded-sm opacity-90" style={{ backgroundColor: state.highlight || highlightValue }} aria-hidden />
          </span>
        </button>
        <input
          ref={highlightRef}
          type="color"
          aria-label="Выбор цвета выделения"
          className="sr-only"
          value={highlightValue}
          onChange={(e) => editor.chain().focus().toggleHighlight({ color: e.target.value }).run()}
        />
        <ToolButton label="Убрать выделение" disabled={!editable || !state.highlight} onClick={() => editor.chain().focus().unsetHighlight().run()}>
          <Eraser className="h-3.5 w-3.5" aria-hidden />
        </ToolButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <ToolButton
          label="Очистить форматирование"
          disabled={!editable}
          onClick={() => editor.chain().focus().unsetAllMarks().run()}
        >
          <span className="text-xs font-bold">Tx</span>
        </ToolButton>
      </div>

      {/* Ряд 2: стили, выравнивание, списки, отступы, таблица, изображение */}
      <div className="mt-0.5 flex flex-wrap items-center gap-0.5">
        <select
          aria-label="Стиль абзаца"
          title="Стиль абзаца"
          className="h-8 rounded-md border bg-background px-1.5 text-sm"
          value={state.headingLevel}
          disabled={!editable}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v === 0) editor.chain().focus().setParagraph().run();
            else editor.chain().focus().toggleHeading({ level: v as 1 | 2 | 3 }).run();
          }}
        >
          <option value={0}>Обычный текст</option>
          <option value={1}>Заголовок 1</option>
          <option value={2}>Заголовок 2</option>
          <option value={3}>Заголовок 3</option>
        </select>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <ToolButton label="По левому краю (Ctrl+L)" active={state.align === "left"} disabled={!editable} onClick={() => editor.chain().focus().setTextAlign("left").run()}>
          <AlignLeft className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="По центру (Ctrl+E)" active={state.align === "center"} disabled={!editable} onClick={() => editor.chain().focus().setTextAlign("center").run()}>
          <AlignCenter className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="По правому краю (Ctrl+R)" active={state.align === "right"} disabled={!editable} onClick={() => editor.chain().focus().setTextAlign("right").run()}>
          <AlignRight className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="По ширине (Ctrl+J)" active={state.align === "justify"} disabled={!editable} onClick={() => editor.chain().focus().setTextAlign("justify").run()}>
          <AlignJustify className="h-4 w-4" aria-hidden />
        </ToolButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <ToolButton label="Маркированный список" active={state.bullet} disabled={!editable} onClick={() => editor.chain().focus().toggleBulletList().run()}>
          <List className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="Нумерованный список" active={state.ordered} disabled={!editable} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
          <ListOrdered className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="Уменьшить отступ" disabled={!editable || state.indent <= 0} onClick={() => editor.chain().focus().outdentBlock().run()}>
          <Outdent className="h-4 w-4" aria-hidden />
        </ToolButton>
        <ToolButton label="Увеличить отступ" disabled={!editable} onClick={() => editor.chain().focus().indentBlock().run()}>
          <Indent className="h-4 w-4" aria-hidden />
        </ToolButton>
        <Separator orientation="vertical" className="mx-1 h-5" />
        <div ref={pickerRef} className="relative">
          <ToolButton
            label="Вставить таблицу"
            active={tablePickerOpen || state.inTable}
            disabled={!editable}
            onClick={() => setTablePickerOpen((v) => !v)}
          >
            <TableIcon className="h-4 w-4" aria-hidden />
          </ToolButton>
          {tablePickerOpen && <TableSizePicker editor={editor} onClose={() => setTablePickerOpen(false)} />}
        </div>
        {state.inTable && (
          <>
            <ToolButton label="Добавить строку ниже" disabled={!editable} onClick={() => editor.chain().focus().addRowAfter().run()}>
              <Rows2 className="h-4 w-4" aria-hidden />
            </ToolButton>
            <ToolButton label="Добавить столбец справа" disabled={!editable} onClick={() => editor.chain().focus().addColumnAfter().run()}>
              <Columns2 className="h-4 w-4" aria-hidden />
            </ToolButton>
            <ToolButton label="Объединить ячейки" disabled={!editable || !state.canMerge} onClick={() => editor.chain().focus().mergeCells().run()}>
              <Combine className="h-4 w-4" aria-hidden />
            </ToolButton>
            <ToolButton label="Разделить ячейку" disabled={!editable || !state.canSplit} onClick={() => editor.chain().focus().splitCell().run()}>
              <Split className="h-4 w-4" aria-hidden />
            </ToolButton>
            <ToolButton label="Удалить таблицу" disabled={!editable} onClick={() => editor.chain().focus().deleteTable().run()}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </ToolButton>
          </>
        )}
        <Separator orientation="vertical" className="mx-1 h-5" />
        <ToolButton label="Вставить изображение" disabled={!editable || uploadBusy} onClick={() => fileRef.current?.click()}>
          <ImagePlus className="h-4 w-4" aria-hidden />
        </ToolButton>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          aria-hidden
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleUpload(file);
            e.target.value = "";
          }}
        />
      </div>
      {uploadError && <p className="px-1 pt-1 text-sm text-red-700" role="alert">{uploadError}</p>}
    </div>
  );
}

export function DocumentTextEditor({
  value, onChange, editable = true, onStats,
}: {
  value: string;
  onChange: (json: string) => void;
  editable?: boolean;
  onStats?: (stats: { words: number; chars: number }) => void;
}) {
  const uploadImage = trpc.documents.uploadImage.useMutation();

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      TextStyle, Color, FontFamily, FontSize, BackgroundColor,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      IndentBlock,
      Image.configure({ inline: false, allowBase64: false }),
      Table.configure({ resizable: false }),
      TableRow,
      CustomTableCell,
      CustomTableHeader,
    ],
    content: JSON.parse(value),
    editable,
    onUpdate: ({ editor }) => {
      onChange(JSON.stringify(editor.getJSON()));
      const text = editor.getText();
      onStats?.({
        words: text.split(/\s+/).filter(Boolean).length,
        chars: text.replace(/\s+/g, "").length,
      });
    },
    editorProps: {
      attributes: {
        class: "doc-sheet-content",
        "aria-label": "Текст документа",
      },
    },
  });

  // Внешнее обновение значения (загрузка документа)
  // Внешнее обновление значения (загрузка документа): применяем только если
  // значение реально отличается от того, что уже в редакторе — иначе каждый
  // onUpdate (собственное изменение) перезаписывал бы контент и сбрасывал
  // выделение курсора.
  const firstValue = useRef(value);
  useEffect(() => {
    if (editor && value !== firstValue.current) {
      firstValue.current = value;
      try {
        const incoming = JSON.parse(value);
        if (JSON.stringify(incoming) !== JSON.stringify(editor.getJSON())) {
          editor.commands.setContent(incoming, { emitUpdate: false });
        }
      } catch {
        // оставляем текущее содержимое
      }
    }
  }, [editor, value]);

  // Реагируем на смену редактируемости (отправленный документ — read-only)
  useEffect(() => {
    if (editor && editor.isEditable !== editable) {
      editor.setEditable(editable);
    }
  }, [editor, editable]);

  // Начальная статистика для уже заполненного документа
  useEffect(() => {
    if (!editor) return;
    const text = editor.getText();
    onStats?.({
      words: text.split(/\s+/).filter(Boolean).length,
      chars: text.replace(/\s+/g, "").length,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  return (
    <div className="overflow-hidden rounded-2xl border bg-background shadow-sm">
      {editor && <Toolbar editor={editor} editable={editable} />}
      <div className="overflow-x-auto bg-muted/30 p-4 sm:p-8">
        {/* Лист формата A4 */}
        <div className="doc-sheet mx-auto w-[210mm] max-w-full bg-white text-black shadow-[0_10px_40px_-12px_rgb(15_35_95/0.3)] dark:bg-[#f5f5f5]">
          <EditorContent editor={editor} aria-busy={uploadImage.isPending} />
        </div>
      </div>
      <style>{`
        .doc-sheet-content {
          outline: none;
          min-height: 60vh;
          padding: 2cm 2.2cm;
          font-size: 11pt;
          line-height: 1.5;
          overflow-wrap: break-word;
        }
        .doc-sheet-content p { margin: 0 0 0.35em; }
        .doc-sheet-content h1 { font-size: 2em; font-weight: 700; margin: 0.6em 0 0.35em; }
        .doc-sheet-content h2 { font-size: 1.5em; font-weight: 700; margin: 0.55em 0 0.3em; }
        .doc-sheet-content h3 { font-size: 1.25em; font-weight: 600; margin: 0.5em 0 0.25em; }
        .doc-sheet-content ul, .doc-sheet-content ol { margin: 0 0 0.35em; padding-left: 1.6em; }
        .doc-sheet-content ul { list-style: disc; }
        .doc-sheet-content ol { list-style: decimal; }
        .doc-sheet-content blockquote {
          margin: 0 0 0.35em;
          padding: 0.2em 0 0.2em 1em;
          border-left: 3px solid #888;
        }
        .doc-sheet-content pre {
          background: #f0f0f0;
          border: 1px solid #ddd;
          padding: 0.7em 1em;
          margin: 0 0 0.4em;
          overflow-x: auto;
        }
        .doc-sheet-content mark { padding: 0 0.1em; border-radius: 2px; }
        .doc-sheet-content img { max-width: 100%; margin: 0.4em 0; }
        .doc-sheet-content table { border-collapse: collapse; margin: 0 0 0.6em; max-width: 100%; }
        .doc-sheet-content th, .doc-sheet-content td {
          border: 1px solid #999;
          padding: 0.35em 0.7em;
          min-width: 3.5em;
          vertical-align: top;
        }
        .doc-sheet-content th { font-weight: 700; background: #ececec; }
        .doc-sheet-content .selectedCell { background: rgb(70 110 220 / 0.18); }
        .doc-sheet-content p, .doc-sheet-content li, .doc-sheet-content td, .doc-sheet-content th { white-space: pre-wrap; }
      `}</style>
    </div>
  );
}
