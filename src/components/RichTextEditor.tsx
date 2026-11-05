import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import { CustomTableCell, CustomTableHeader } from "./TableCellAlign";
import { MathFormula } from "./MathFormula";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { trpc } from "@/providers/trpc";
import {
  Bold, Italic, Strikethrough, Underline as UnderlineIcon,
  Heading2, Heading3, List, ListOrdered, Quote,
  Code, SquareCode, Link as LinkIcon, Image as ImageIcon,
  ImagePlus, Undo2, Redo2, Table as TableIcon,
  Rows2, Columns2, Trash2, Sigma,
  AlignLeft, AlignCenter, AlignRight,
  ArrowUpToLine, FoldVertical, ArrowDownToLine,
  Combine, Split, RotateCw,
} from "lucide-react";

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
      className={`h-8 w-8 p-0 ${active ? "bg-secondary text-secondary-foreground" : ""}`}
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

const TABLE_MAX_ROWS = 8;
const TABLE_MAX_COLS = 8;

// Выбор размерности таблицы: сетка строк×столбцов с подсветкой выбора
function TableSizePicker({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [size, setSize] = useState({ rows: 3, cols: 3 });
  const panelRef = useRef<HTMLDivElement>(null);

  // Панель не должна вылезать за пределы экрана (мобильные)
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const margin = 8;
    if (r.right > window.innerWidth - margin) {
      el.style.left = `${el.offsetLeft - (r.right - (window.innerWidth - margin))}px`;
    }
    if (r.left < margin) {
      el.style.left = `${el.offsetLeft + (margin - r.left)}px`;
    }
  }, []);
  const insert = () => {
    const chain = editor.chain().focus();
    // Если выделена картинка/другой узел, таблица по умолчанию заменила бы его —
    // сначала переносим курсор за выделенный узел.
    if (editor.state.selection instanceof NodeSelection) {
      chain.setTextSelection(editor.state.selection.to);
    }
    chain.insertTable({ rows: size.rows, cols: size.cols, withHeaderRow: false }).run();
    onClose();
  };
  return (
    <div
      ref={panelRef}
      className="glass-strong absolute left-0 top-full z-50 mt-1 rounded-2xl p-3 shadow-[0_18px_50px_-12px_rgb(15_35_95/0.4)] anim-in"
      role="dialog"
      aria-label="Выбор размера таблицы"
    >
      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${TABLE_MAX_COLS}, 1.25rem)` }}
        onMouseLeave={() => setSize({ rows: 3, cols: 3 })}
      >
        {Array.from({ length: TABLE_MAX_ROWS }, (_, r) =>
          Array.from({ length: TABLE_MAX_COLS }, (_, c) => {
            const active = r < size.rows && c < size.cols;
            return (
              <button
                key={`${r}-${c}`}
                type="button"
                tabIndex={-1}
                aria-label={`${r + 1} строк, ${c + 1} столбцов`}
                className={`size-5 rounded-md border transition-colors duration-100 ${
                  active
                    ? "border-primary bg-primary/25"
                    : "border-border bg-background hover:border-primary/50"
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

function Toolbar({ editor, uploadBusy, onUploadImage }: {
  editor: Editor;
  uploadBusy: boolean;
  onUploadImage: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Закрываем выбор размера таблицы по клику вне панели и по Escape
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
  const setLink = () => {
    const previous = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("Введите URL ссылки:", previous ?? "https://");
    if (url === null) return;
    if (url.trim() === "") {
      editor.chain().focus().unsetLink().run();
      return;
    }
    editor.chain().focus().setLink({ href: url.trim() }).run();
  };
  const addImageByUrl = () => {
    const url = window.prompt("Введите URL изображения:", "https://");
    if (!url || !url.trim()) return;
    editor.chain().focus().setImage({ src: url.trim(), alt: "Изображение к заданию" }).run();
  };
  const addFormula = () => {
    const latex = window.prompt("Введите формулу в формате LaTeX:", "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}");
    if (latex === null) return;
    if (!latex.trim()) return;
    const chain = editor.chain().focus();
    // Как и при вставке таблицы: если выделен узел (картинка), переносим курсор за него
    if (editor.state.selection instanceof NodeSelection) {
      chain.setTextSelection(editor.state.selection.to);
    }
    chain.insertContent({ type: "mathFormula", attrs: { latex: latex.trim() } }).run();
  };

  // TipTap v3 по умолчанию не перерисовывает React при транзакциях —
  // состояние таблицы подписываем явно через useEditorState.
  const tableState = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      // Атрибуты читаем и из tableCell, и из tableHeader —
      // getAttributes("tableCell") не видит ячейки <th>.
      const attrs = {
        ...e.getAttributes("tableCell"),
        ...e.getAttributes("tableHeader"),
      } as {
        textAlign?: string | null;
        verticalAlign?: string | null;
        writingMode?: string | null;
      };
      return {
        inTable: e.isActive("table"),
        textAlign: attrs.textAlign ?? null,
        verticalAlign: attrs.verticalAlign ?? null,
        writingMode: attrs.writingMode ?? null,
        canMerge: e.can().mergeCells(),
        canSplit: e.can().splitCell(),
      };
    },
  });

  // Для ячеек с вертикальным текстом (writing-mode: vertical-rl) оси выравнивания
  // меняются местами: вертикальная позиция задаётся через text-align
  // (left→верх, right→низ), а горизонтальная — через vertical-align с инверсией
  // (top→право, bottom→лево). Проверено измерениями в Chromium.
  const rotatedCell = tableState.inTable && tableState.writingMode === "vertical-rl";
  // Горизонтальная позиция кнопки → значение vertical-align для повёрнутой ячейки
  const ROTATED_H: Record<string, string> = { left: "bottom", center: "middle", right: "top" };
  // Вертикальная позиция кнопки → значение text-align для повёрнутой ячейки
  const ROTATED_V: Record<string, string> = { top: "left", middle: "center", bottom: "right" };

  return (
    <div className="flex flex-wrap items-center gap-0.5 rounded-t-2xl border border-b-0 bg-muted/50 px-1.5 py-1">
      <ToolButton label="Полужирный" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Курсив" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Зачёркнутый" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}>
        <Strikethrough className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Подчёркнутый" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}>
        <UnderlineIcon className="h-4 w-4" aria-hidden />
      </ToolButton>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ToolButton label="Заголовок" active={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
        <Heading2 className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Подзаголовок" active={editor.isActive("heading", { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
        <Heading3 className="h-4 w-4" aria-hidden />
      </ToolButton>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ToolButton label="Маркированный список" active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
        <List className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Нумерованный список" active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
        <ListOrdered className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Цитата" active={editor.isActive("blockquote")} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
        <Quote className="h-4 w-4" aria-hidden />
      </ToolButton>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ToolButton label="Код" active={editor.isActive("code")} onClick={() => editor.chain().focus().toggleCode().run()}>
        <Code className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Блок кода" active={editor.isActive("codeBlock")} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
        <SquareCode className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Ссылка" active={editor.isActive("link")} onClick={setLink}>
        <LinkIcon className="h-4 w-4" aria-hidden />
      </ToolButton>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ToolButton label="Вставить формулу" active={editor.isActive("mathFormula")} onClick={addFormula}>
        <Sigma className="h-4 w-4" aria-hidden />
      </ToolButton>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <div ref={pickerRef} className="relative">
        <ToolButton
          label="Вставить таблицу"
          active={tablePickerOpen || editor.isActive("table")}
          onClick={() => setTablePickerOpen((v) => !v)}
        >
          <TableIcon className="h-4 w-4" aria-hidden />
        </ToolButton>
        {tablePickerOpen && (
          <TableSizePicker editor={editor} onClose={() => setTablePickerOpen(false)} />
        )}
      </div>
      {tableState.inTable && (
        <>
          <ToolButton label="Добавить строку" onClick={() => editor.chain().focus().addRowAfter().run()}>
            <Rows2 className="h-4 w-4" aria-hidden />
          </ToolButton>
          <ToolButton label="Добавить столбец" onClick={() => editor.chain().focus().addColumnAfter().run()}>
            <Columns2 className="h-4 w-4" aria-hidden />
          </ToolButton>
          <ToolButton label="Удалить таблицу" onClick={() => editor.chain().focus().deleteTable().run()}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </ToolButton>
          <Separator orientation="vertical" className="mx-1 h-5" />
          <ToolButton
            label="Объединить выделенные ячейки"
            disabled={!tableState.canMerge}
            onClick={() => editor.chain().focus().mergeCells().run()}
          >
            <Combine className="h-4 w-4" aria-hidden />
          </ToolButton>
          <ToolButton
            label="Разделить ячейку"
            disabled={!tableState.canSplit}
            onClick={() => editor.chain().focus().splitCell().run()}
          >
            <Split className="h-4 w-4" aria-hidden />
          </ToolButton>
          <ToolButton
            label="Вертикальный текст в ячейке"
            active={rotatedCell}
            onClick={() => {
              editor.chain().focus().setCellAttribute("writingMode", rotatedCell ? null : "vertical-rl").run();
            }}
          >
            <RotateCw className="h-4 w-4" aria-hidden />
          </ToolButton>
          <Separator orientation="vertical" className="mx-1 h-5" />
          <ToolButton
            label="Выравнивание по левому краю"
            active={(rotatedCell ? tableState.verticalAlign === ROTATED_H.left : (tableState.textAlign ?? "left") === "left")}
            onClick={() => editor.chain().focus().setCellAttribute(rotatedCell ? "verticalAlign" : "textAlign", rotatedCell ? ROTATED_H.left : "left").run()}
          >
            <AlignLeft className="h-4 w-4" aria-hidden />
          </ToolButton>
          <ToolButton
            label="Выравнивание по центру"
            active={(rotatedCell ? tableState.verticalAlign === ROTATED_H.center : tableState.textAlign === "center")}
            onClick={() => editor.chain().focus().setCellAttribute(rotatedCell ? "verticalAlign" : "textAlign", rotatedCell ? ROTATED_H.center : "center").run()}
          >
            <AlignCenter className="h-4 w-4" aria-hidden />
          </ToolButton>
          <ToolButton
            label="Выравнивание по правому краю"
            active={(rotatedCell ? tableState.verticalAlign === ROTATED_H.right : tableState.textAlign === "right")}
            onClick={() => editor.chain().focus().setCellAttribute(rotatedCell ? "verticalAlign" : "textAlign", rotatedCell ? ROTATED_H.right : "right").run()}
          >
            <AlignRight className="h-4 w-4" aria-hidden />
          </ToolButton>
          <Separator orientation="vertical" className="mx-1 h-5" />
          <ToolButton
            label="Прижать к верхнему краю"
            active={(rotatedCell ? tableState.textAlign === ROTATED_V.top : (tableState.verticalAlign ?? "top") === "top")}
            onClick={() => editor.chain().focus().setCellAttribute(rotatedCell ? "textAlign" : "verticalAlign", rotatedCell ? ROTATED_V.top : "top").run()}
          >
            <ArrowUpToLine className="h-4 w-4" aria-hidden />
          </ToolButton>
          <ToolButton
            label="Центрировать по вертикали"
            active={(rotatedCell ? tableState.textAlign === ROTATED_V.middle : tableState.verticalAlign === "middle")}
            onClick={() => editor.chain().focus().setCellAttribute(rotatedCell ? "textAlign" : "verticalAlign", rotatedCell ? ROTATED_V.middle : "middle").run()}
          >
            <FoldVertical className="h-4 w-4" aria-hidden />
          </ToolButton>
          <ToolButton
            label="Прижать к нижнему краю"
            active={(rotatedCell ? tableState.textAlign === ROTATED_V.bottom : tableState.verticalAlign === "bottom")}
            onClick={() => editor.chain().focus().setCellAttribute(rotatedCell ? "textAlign" : "verticalAlign", rotatedCell ? ROTATED_V.bottom : "bottom").run()}
          >
            <ArrowDownToLine className="h-4 w-4" aria-hidden />
          </ToolButton>
        </>
      )}
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ToolButton label="Вставить изображение по URL" onClick={addImageByUrl}>
        <ImageIcon className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Загрузить изображение" disabled={uploadBusy} onClick={() => fileRef.current?.click()}>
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
          if (file) onUploadImage(file);
          e.target.value = "";
        }}
      />
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ToolButton label="Отменить" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>
        <Undo2 className="h-4 w-4" aria-hidden />
      </ToolButton>
      <ToolButton label="Повторить" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>
        <Redo2 className="h-4 w-4" aria-hidden />
      </ToolButton>
    </div>
  );
}

export function RichTextEditor({
  id, value, onChange, placeholder, minRows = 5,
}: {
  id: string;
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minRows?: number;
}) {
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const uploadMutation = trpc.files.uploadImage.useMutation();

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      Image.configure({ inline: false, allowBase64: false }),
      Table.configure({ resizable: false }),
      TableRow,
      CustomTableCell,
      CustomTableHeader,
      MathFormula,
    ],
    content: value,
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
    editorProps: {
      attributes: {
        class: "rte-content",
        "aria-labelledby": `${id}-label`,
      },
    },
  });

  // Внешнее обновление значения (загрузка задания на редактирование)
  const firstValue = useRef(value);
  useEffect(() => {
    if (editor && value !== editor.getHTML() && value === firstValue.current) {
      firstValue.current = value;
      editor.commands.setContent(value, { emitUpdate: false });
    }
  }, [editor, value]);

  const handleUpload = async (file: File) => {
    setUploadError("");
    if (file.size > 8 * 1024 * 1024) {
      setUploadError("Изображение больше 8 МБ");
      return;
    }
    setUploadBusy(true);
    try {
      // PNG перекодируем в JPEG: сервис аудита объектного хранилища не принимает PNG.
      const send = file.type === "image/png" ? await pngToJpeg(file) : file;
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
        reader.readAsDataURL(send);
      });
      const saved = await uploadMutation.mutateAsync({
        name: send.name,
        contentType: send.type,
        contentBase64,
      });
      editor?.chain().focus().setImage({ src: `/api/files/${saved.key}`, alt: file.name }).run();
      // Курсор — после картинки, иначе она остаётся выделенным узлом и
      // следующая вставка (таблица, текст) заменит её.
      editor?.commands.setTextSelection(editor.state.doc.content.size);
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Не удалось загрузить изображение");
    } finally {
      setUploadBusy(false);
    }
  };

  return (
    <div>
      {editor && <Toolbar editor={editor} uploadBusy={uploadBusy} onUploadImage={handleUpload} />}
      <EditorContent
        editor={editor}
        id={id}
        className="rounded-b-md border bg-background focus-within:ring-[3px] focus-within:ring-ring/30"
        aria-busy={uploadBusy}
      />
      <style>{`
        .rte-content { min-height: ${minRows * 1.6}em; }
      `}</style>
      {placeholder && !editor?.getText().trim() && (
        <span className="sr-only">{placeholder}</span>
      )}
      {uploadError && <p className="mt-1 text-sm text-red-700" role="alert">{uploadError}</p>}
    </div>
  );
}
