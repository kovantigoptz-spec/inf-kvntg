import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import {
  MousePointer2,
  Hand,
  PenLine,
  Eraser,
  Square,
  Circle,
  Minus,
  MoveUpRight,
  Type,
  Table,
  Code2,
  Bold,
  Italic,
  Underline,
  Trash2,
  Download,
  Save,
  FolderOpen,
  Pencil,
  Check,
  X,
  Menu,
  type LucideIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { trpc } from "@/providers/trpc";
import { highlightPython } from "@/lib/pythonHighlight";

type Point = { x: number; y: number };
type ShapeMode = "rect" | "ellipse" | "line" | "arrow";
type Tool = "select" | "hand" | "draw" | "erase" | ShapeMode | "text" | "code";

type Shape = { id: number; mode: ShapeMode; from: Point; to: Point; color: string };
type TextItem = { id: number; x: number; y: number; width: number; html: string };
type CodeItem = {
  id: number;
  x: number;
  y: number;
  width: number;
  code: string;
  /** Явная высота блока (drag за нижний край); без неё — автовысота от числа строк */
  height?: number;
  fontSize?: number;
  bold?: boolean;
};

type ImageItem = { id: number; x: number; y: number; width: number; height: number; src: string };

type TableItem = {
  id: number;
  x: number;
  y: number;
  rows: number;
  cols: number;
  /** Ширины столбцов / высоты строк, px; без них — стандартный размер ячейки */
  colW?: number[];
  rowH?: number[];
  /** Текст ячеек (plain text с переносами) */
  cells: string[][];
};

type Sel = { kind: "shape" | "text" | "code" | "image" | "table"; id: number } | null;

type Clip =
  | { kind: "shape"; shape: Shape }
  | { kind: "text"; item: TextItem }
  | { kind: "code"; item: CodeItem }
  | { kind: "image"; item: ImageItem }
  | { kind: "table"; item: TableItem };

// Палитра та же, что в режиме рисования
const COLORS = [
  { value: "#1a1a1a", label: "Чёрный" },
  { value: "#e7000b", label: "Красный" },
  { value: "#ffd500", label: "Жёлтый" },
  { value: "#00a63e", label: "Зелёный" },
  { value: "#0055ff", label: "Синий" },
] as const;

const SHAPES: { mode: ShapeMode; label: string; icon: LucideIcon }[] = [
  { mode: "rect", label: "Прямоугольник", icon: Square },
  { mode: "ellipse", label: "Круг / овал", icon: Circle },
  { mode: "line", label: "Прямая линия", icon: Minus },
  { mode: "arrow", label: "Стрелка", icon: MoveUpRight },
];

const SHAPE_TOOLS = new Set<Tool>(["rect", "ellipse", "line", "arrow"]);
/** id временной фигуры-превью во время drag (рисуется общим эффектом перерисовки) */
const PREVIEW_ID = -1;

// Лист 2400×9000 (ширина × высота, портретная ориентация). Растровые холсты в CSS-разрешении (1 px канваса = 1 px листа):
// при 2x-DPI полотно превысило бы лимиты canvas и съело бы слишком много памяти.
const BOARD_W = 2400;
const BOARD_H = 9000;
const BLACK = "#1a1a1a";
/** В тёмной теме лист тёмный — «чёрный» рисуется белым (экспорт тематический: тёмный лист) */
const effectiveColor = (c: string) => (c === BLACK && document.documentElement.classList.contains("dark") ? "#ffffff" : c);
const GRID = 24;
/** Служебная доска автосохранения: не показывается в «Моих досках», поднимается при входе */
const AUTOSAVE_NAME = "__autosave__";
const MARKER_WIDTH = 4;
const ERASER_WIDTH = 28;
const TEXT_W = 320;
const CODE_W = 440;
/** Таблицы: максимум 10 строк × 10 столбцов, базовый размер ячейки */
const TABLE_MAX = 10;
const TABLE_CELL_W = 120;
const TABLE_CELL_H = 44;
const TABLE_COL_MIN = 40;
const TABLE_ROW_MIN = 24;
const TEXT_PT_SIZES = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 36] as const;
/** Толщина линии маркера, px (ластик не затрагивается) */
const MARKER_WIDTHS = [2, 4, 6, 8, 12] as const;
const CODE_FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24] as const;

const DEFAULT_CODE = `def solve(n):
    result = []
    for i in range(n):
        result.append(i * 2)
    return result

print(solve(5))`;

const LIQUID_GLASS =
  "border border-white/60 bg-white/45 shadow-[inset_0_1px_0_rgb(255_255_255/0.8),inset_0_-1px_0_rgb(255_255_255/0.25),0_18px_50px_-12px_rgb(15_35_95/0.35)] " +
  "backdrop-blur-2xl backdrop-saturate-150 dark:border-white/15 dark:bg-white/10 " +
  "dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.2),inset_0_-1px_0_rgb(255_255_255/0.05),0_18px_50px_-12px_rgb(0_0_0/0.6)]";

/** Рисует фигуру; d — масштаб (dpr холста или множитель экспорта) */
function strokeShape(
  ctx: CanvasRenderingContext2D,
  mode: ShapeMode,
  from: Point,
  to: Point,
  color: string,
  d = 1,
) {
  const x0 = Math.min(from.x, to.x);
  const y0 = Math.min(from.y, to.y);
  const w = Math.abs(to.x - from.x);
  const h = Math.abs(to.y - from.y);

  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = MARKER_WIDTH * d;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  if (mode === "rect") {
    ctx.rect(x0, y0, w, h);
    ctx.stroke();
  } else if (mode === "ellipse") {
    if (w > 0 && h > 0) ctx.ellipse(x0 + w / 2, y0 + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    if (mode === "arrow") {
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      const head = 14 * d;
      const spread = Math.PI / 7;
      ctx.beginPath();
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(to.x - head * Math.cos(angle - spread), to.y - head * Math.sin(angle - spread));
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(to.x - head * Math.cos(angle + spread), to.y - head * Math.sin(angle + spread));
      ctx.stroke();
    }
  }
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Ручка ресайза выделенной фигуры под указателем (углы рамки; у линий/стрелок — концы) */
function shapeHandleAt(s: Shape, p: Point): "nw" | "ne" | "sw" | "se" | "start" | "end" | null {
  const near = (x: number, y: number) => Math.abs(p.x - x) <= 8 && Math.abs(p.y - y) <= 8;
  if (s.mode === "line" || s.mode === "arrow") {
    if (near(s.from.x, s.from.y)) return "start";
    if (near(s.to.x, s.to.y)) return "end";
    return null;
  }
  const x0 = Math.min(s.from.x, s.to.x) - 6;
  const y0 = Math.min(s.from.y, s.to.y) - 6;
  const x1 = Math.max(s.from.x, s.to.x) + 6;
  const y1 = Math.max(s.from.y, s.to.y) + 6;
  if (near(x0, y0)) return "nw";
  if (near(x1, y0)) return "ne";
  if (near(x0, y1)) return "sw";
  if (near(x1, y1)) return "se";
  return null;
}

/** Попадание указателя в фигуру (сверху вниз — последняя нарисованная первой) */
function hitTest(shapes: Shape[], p: Point, tolerance: number): Shape | null {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    const x0 = Math.min(s.from.x, s.to.x);
    const y0 = Math.min(s.from.y, s.to.y);
    const w = Math.abs(s.to.x - s.from.x);
    const h = Math.abs(s.to.y - s.from.y);
    if (s.mode === "rect") {
      if (p.x >= x0 - tolerance && p.x <= x0 + w + tolerance && p.y >= y0 - tolerance && p.y <= y0 + h + tolerance) return s;
    } else if (s.mode === "ellipse") {
      const rx = w / 2 + tolerance;
      const ry = h / 2 + tolerance;
      if (rx > 0 && ry > 0) {
        const nx = (p.x - (x0 + w / 2)) / rx;
        const ny = (p.y - (y0 + h / 2)) / ry;
        if (nx * nx + ny * ny <= 1) return s;
      }
    } else {
      if (distToSegment(p, s.from, s.to) <= tolerance) return s;
    }
  }
  return null;
}

function htmlToText(html: string): string {
  const d = document.createElement("div");
  d.innerHTML = html;
  return d.textContent ?? "";
}

// ===== Вставка из системного буфера обмена =====

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Обычный текст → безопасный html (переносы строк — <br>) */
function plainTextToHtml(text: string): string {
  return escapeHtml(text.replace(/\r\n?/g, "\n")).replace(/\n/g, "<br>");
}

const isSingleUrl = (s: string) => /^https?:\/\/\S+$/i.test(s);

/** Теги, которые нельзя вставлять на доску из буфера (скрипты, формы, встраивания и т.п.) */
const PASTE_BLOCKED_TAGS = new Set([
  "SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "BASE", "FORM", "INPUT", "BUTTON",
  "TEXTAREA", "SELECT", "OPTION", "VIDEO", "AUDIO", "SOURCE", "TRACK", "FRAME", "FRAMESET", "NOSCRIPT",
  "TEMPLATE", "SVG", "MATH", "HEAD", "HTML", "BODY", "TITLE",
]);

/** Теги, которые разворачиваем в своё содержимое (сохраняем текст, убираем обёртку) */
const PASTE_UNWRAP_TAGS = new Set(["SPAN", "FONT", "DIV", "P", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "NAV", "CENTER", "FIGURE", "FIGCAPTION", "PICTURE"]);

/** Разрешённые атрибуты: href у ссылок (только безопасные схемы), colspan/rowspan у ячеек таблиц */
function sanitizePastedHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const clean = (el: Element) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      let keep = false;
      if (el.tagName === "A" && name === "href") {
        const v = attr.value.trim().toLowerCase();
        keep = v.startsWith("http:") || v.startsWith("https:") || v.startsWith("mailto:");
      } else if ((el.tagName === "TD" || el.tagName === "TH") && (name === "colspan" || name === "rowspan")) {
        keep = /^\d{1,2}$/.test(attr.value.trim());
      }
      if (!keep) el.removeAttribute(attr.name);
    }
  };
  const walk = (root: Element) => {
    for (const el of Array.from(root.children)) {
      if (PASTE_BLOCKED_TAGS.has(el.tagName) || el.tagName === "IMG") {
        el.remove(); // внешние картинки не тащим — изображения вставляются отдельно, файлами
        continue;
      }
      clean(el);
      if (PASTE_UNWRAP_TAGS.has(el.tagName)) {
        // Разворачиваем: вставляем детей на место элемента
        while (el.firstChild) root.insertBefore(el.firstChild, el);
        el.remove();
        continue;
      }
      walk(el);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML.trim();
}

/** Переносит текст по словам под заданную ширину (для экспорта PNG) */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    let line = "";
    for (const word of raw.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** innerHTML без участия React: меняет DOM только когда html действительно изменился */
function setHtml(el: HTMLElement | null, html: string) {
  if (el && el.dataset.htmlCache !== html) {
    el.dataset.htmlCache = html;
    el.innerHTML = html;
  }
}

// ===== Блоки доски =====

function BoardText({
  item,
  editing,
  selected,
  interactive,
  selectAllRef,
  onStartEdit,
  onDragDown,
  onDragMove,
  onDragUp,
  onInput,
  onCommit,
}: {
  item: TextItem;
  editing: boolean;
  selected: boolean;
  interactive: boolean;
  selectAllRef: MutableRefObject<boolean>;
  onStartEdit: () => void;
  onDragDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDragMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDragUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onInput: (html: string) => void;
  onCommit: (id: number, html: string, text: string) => void;
}) {
  const editRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef(false);

  // Фокус — только после монтирования редактора (эффект гарантированно позже commit-рендера).
  // Флаг focusedRef: в StrictMode эффект вызывается дважды — фокусируем и выделяем текст один раз.
  useEffect(() => {
    if (!editing) {
      focusedRef.current = false;
      return;
    }
    if (focusedRef.current) return;
    focusedRef.current = true;
    const el = editRef.current;
    if (!el) return;
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    if (!selectAllRef.current) range.collapse(false);
    selectAllRef.current = false;
    const s = getSelection();
    s?.removeAllRanges();
    s?.addRange(range);
  }, [editing, selectAllRef]);

  const boxStyle: React.CSSProperties = { left: item.x, top: item.y, width: item.width };
  const ring = selected
    ? "outline outline-2 -outline-offset-1 outline-dashed outline-[#0055ff]"
    : "hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-dashed hover:outline-[#0055ff]/50";

  if (editing) {
    return (
      <div
        data-board-edit="text"
        data-board-item={`text-${item.id}`}
        contentEditable
        suppressContentEditableWarning
        className="board-text absolute whitespace-pre-wrap break-words rounded-md bg-white/85 px-1.5 py-1 text-[17px] leading-snug shadow-lg outline outline-2 outline-[#0055ff] dark:bg-[#1c2340]/90"
        style={boxStyle}
        ref={(el) => {
          editRef.current = el;
          if (el && !el.dataset.boardInit) {
            el.dataset.boardInit = "1";
            el.innerHTML = item.html;
          }
        }}
        onInput={(e) => onInput(e.currentTarget.innerHTML)}
        onBlur={(e) => onCommit(item.id, e.currentTarget.innerHTML, e.currentTarget.textContent ?? "")}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.blur();
          }
        }}
      />
    );
  }

  return (
    <div
      data-board-item={`text-${item.id}`}
      className={`board-text absolute whitespace-pre-wrap break-words rounded-md px-1.5 py-1 text-[17px] leading-snug ${interactive ? ring : ""}`}
      style={{ ...boxStyle, pointerEvents: interactive ? "auto" : "none" }}
      ref={(el) => setHtml(el, item.html)}
      onPointerDown={onDragDown}
      onPointerMove={onDragMove}
      onPointerUp={onDragUp}
      onDoubleClick={(e) => {
        e.preventDefault();
        onStartEdit();
      }}
    />
  );
}

function BoardCode({
  item,
  editing,
  selected,
  interactive,
  onStartEdit,
  onDragDown,
  onDragMove,
  onDragUp,
  onResizeDown,
  onResizeMove,
  onResizeUp,
  onChange,
  onCommit,
  selectAllRef,
}: {
  item: CodeItem;
  editing: boolean;
  selected: boolean;
  interactive: boolean;
  selectAllRef: MutableRefObject<boolean>;
  onStartEdit: () => void;
  onDragDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDragMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDragUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeDown: (e: React.PointerEvent<HTMLDivElement>, id: number, axis: "x" | "y", startSize: number, itemPos: number) => void;
  onResizeMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onChange: (code: string) => void;
  onCommit: (id: number, code: string) => void;
}) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const focusedRef = useRef(false);
  const fs = item.fontSize ?? 13;
  const bodyH = item.height ? Math.max(60, item.height - 38) : undefined; // 38 — шапка и отступы
  const autoH = Math.round(38 + item.code.split("\n").length * fs * 1.55 + 12);

  // Фокус — только после монтирования редактора (эффект гарантированно позже commit-рендера).
  // Флаг focusedRef: в StrictMode эффект вызывается дважды — фокусируем и выделяем код один раз.
  useEffect(() => {
    if (!editing) {
      focusedRef.current = false;
      return;
    }
    if (focusedRef.current) return;
    focusedRef.current = true;
    const el = taRef.current;
    if (!el) return;
    el.focus();
    if (selectAllRef.current) el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
    selectAllRef.current = false;
  }, [editing, selectAllRef]);

  const shell =
    "absolute rounded-xl border border-white/10 bg-[#0d1117] text-[#e6edf3] shadow-lg";
  const ring = selected
    ? "outline outline-2 -outline-offset-1 outline-dashed outline-[#0055ff]"
    : "hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-dashed hover:outline-[#0055ff]/50";

  const header = (
    <div className="flex items-center gap-2 px-3 pt-2">
      <span className="rounded bg-[#d2a8ff]/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#d2a8ff]">
        Python
      </span>
      {selected && !editing && (
        <span className="text-[11px] text-[#8b949e]">двойной клик — правка · правый/нижний край — размер</span>
      )}
      {editing && <span className="text-[11px] text-[#8b949e]">клик вне блока или Esc — готово</span>}
    </div>
  );

  if (editing) {
    return (
      <div
        className={`${shell} flex flex-col outline outline-2 outline-[#0055ff]`}
        style={{ left: item.x, top: item.y, width: item.width, height: item.height }}
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl">
          {header}
          <textarea
            ref={(el) => {
              taRef.current = el;
              // Не контролируем value через React: иначе каждый onChange перезаписывает DOM
              // и сбивает каретку (гонка с setSelectionRange после Enter/Tab). Пишем обратно
              // только при расхождении с DOM (внешнее изменение кода блока), как в BoardText.
              if (el && el.dataset.codeCache !== item.code) {
                el.dataset.codeCache = item.code;
                el.value = item.code;
              }
            }}
            data-board-edit="code"
            data-board-item={`code-${item.id}`}
            className="w-full resize-none overflow-y-auto bg-transparent px-3 pb-3 pt-1.5 font-mono leading-[1.55] text-[#e6edf3] outline-none"
            style={{ fontSize: fs, fontWeight: item.bold ? 700 : 400, height: bodyH }}
            rows={Math.max(4, item.code.split("\n").length + 1)}
            spellCheck={false}
            defaultValue={item.code}
            onChange={(e) => {
              e.currentTarget.dataset.codeCache = e.currentTarget.value;
              onChange(e.currentTarget.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.blur();
              } else if (e.key === "Enter") {
                // Автоотступ: новая строка наследует отступ текущей, после «:» добавляются ещё 2 пробела
                e.preventDefault();
                const el = e.currentTarget;
                const { selectionStart: s, selectionEnd: en } = el;
                const v = el.value;
                const lineStart = v.lastIndexOf("\n", s - 1) + 1;
                const line = v.slice(lineStart, s);
                const indent = /^\s*/.exec(line)?.[0] ?? "";
                const extra = /:\s*(#.*)?$/.test(line) ? "  " : "";
                const insertion = `\n${indent}${extra}`;
                onChange(v.slice(0, s) + insertion + v.slice(en));
                requestAnimationFrame(() => el.setSelectionRange(s + insertion.length, s + insertion.length));
              } else if (e.key === "Tab") {
                e.preventDefault();
                const el = e.currentTarget;
                const { selectionStart: s, selectionEnd: en } = el;
                const next = `${el.value.slice(0, s)}  ${el.value.slice(en)}`;
                onChange(next);
                requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
              }
            }}
            onBlur={(e) => onCommit(item.id, e.currentTarget.value)}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      data-board-item={`code-${item.id}`}
      className={`${shell} flex flex-col ${interactive ? ring : ""}`}
      style={{ left: item.x, top: item.y, width: item.width, height: item.height, pointerEvents: interactive ? "auto" : "none" }}
      onPointerDown={onDragDown}
      onPointerMove={onDragMove}
      onPointerUp={onDragUp}
      onDoubleClick={(e) => {
        e.preventDefault();
        onStartEdit();
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl">
        {header}
        <pre
          className="overflow-visible whitespace-pre-wrap px-3 pb-3 pt-1.5 font-mono leading-[1.55]"
          style={{ fontSize: fs, fontWeight: item.bold ? 700 : 400, height: bodyH, overflow: bodyH ? "hidden" : undefined }}
        >
          <code>{highlightPython(item.code)}</code>
        </pre>
      </div>
      {selected && (
        <>
          <div
            role="separator"
            aria-label="Изменить ширину"
            title="Изменить ширину"
            className="absolute -right-1.5 top-1/2 h-12 w-3 -translate-y-1/2 cursor-ew-resize rounded-full bg-[#0055ff]"
            style={{ pointerEvents: "auto" }}
            onPointerDown={(e) => onResizeDown(e, item.id, "x", item.width, item.x)}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeUp}
          />
          <div
            role="separator"
            aria-label="Изменить высоту"
            title="Изменить высоту"
            className="absolute -bottom-1.5 left-1/2 h-3 w-12 -translate-x-1/2 cursor-ns-resize rounded-full bg-[#0055ff]"
            style={{ pointerEvents: "auto" }}
            onPointerDown={(e) => onResizeDown(e, item.id, "y", item.height ?? autoH, item.y)}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeUp}
          />
        </>
      )}
    </div>
  );
}

function BoardImage({
  item,
  selected,
  interactive,
  onDragDown,
  onDragMove,
  onDragUp,
  onResizeDown,
  onResizeMove,
  onResizeUp,
}: {
  item: ImageItem;
  selected: boolean;
  interactive: boolean;
  onDragDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDragMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDragUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeDown: (e: React.PointerEvent<HTMLDivElement>, item: ImageItem) => void;
  onResizeMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeUp: (e: React.PointerEvent<HTMLDivElement>) => void;
}) {
  const ring = selected
    ? "outline outline-2 -outline-offset-1 outline-dashed outline-[#0055ff]"
    : "hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-dashed hover:outline-[#0055ff]/50";
  return (
    <div
      data-board-item={`image-${item.id}`}
      className={`absolute ${interactive ? ring : ""}`}
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        height: item.height,
        pointerEvents: interactive ? "auto" : "none",
      }}
      onPointerDown={onDragDown}
      onPointerMove={onDragMove}
      onPointerUp={onDragUp}
    >
      <img
        src={item.src}
        alt="Вставленное изображение"
        draggable={false}
        className="h-full w-full rounded-md shadow-md select-none"
      />
      {selected && (
        <div
          role="separator"
          aria-label="Изменить размер"
          title="Изменить размер (пропорции сохраняются)"
          className="absolute -bottom-1.5 -right-1.5 size-4 cursor-nwse-resize rounded-full border-2 border-white bg-[#0055ff] shadow"
          style={{ pointerEvents: "auto" }}
          onPointerDown={(e) => onResizeDown(e, item)}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
        />
      )}
    </div>
  );
}

function BoardTable({
  item,
  editing,
  selected,
  interactive,
  selectAllRef,
  editCellRef,
  onStartEdit,
  onDragDown,
  onDragMove,
  onDragUp,
  onCellInput,
  onCommit,
  onResizeColumn,
  onResizeRow,
}: {
  item: TableItem;
  editing: boolean;
  selected: boolean;
  interactive: boolean;
  selectAllRef: MutableRefObject<boolean>;
  editCellRef: MutableRefObject<{ id: number; r: number; c: number } | null>;
  onStartEdit: (r: number, c: number) => void;
  onDragDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDragMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onDragUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onCellInput: (r: number, c: number, text: string) => void;
  onCommit: (id: number) => void;
  onResizeColumn: (c: number, w: number) => void;
  onResizeRow: (r: number, h: number) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef(false);
  const tblResizeRef = useRef<{ axis: "col" | "row"; index: number; start: number; startSize: number } | null>(null);

  // Ручки изменения размеров: колонка — правая граница, строка — нижняя граница
  const onTblResizeDown = (axis: "col" | "row", index: number, startSize: number) =>
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      tblResizeRef.current = { axis, index, start: axis === "col" ? e.clientX : e.clientY, startSize };
    };
  const onTblResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rz = tblResizeRef.current;
    if (!rz) return;
    const delta = (rz.axis === "col" ? e.clientX : e.clientY) - rz.start;
    if (rz.axis === "col") onResizeColumn(rz.index, Math.max(TABLE_COL_MIN, rz.startSize + delta));
    else onResizeRow(rz.index, Math.max(TABLE_ROW_MIN, rz.startSize + delta));
  };
  const onTblResizeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    tblResizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const colW = Array.from({ length: item.cols }, (_, i) => item.colW?.[i] ?? TABLE_CELL_W);
  const rowH = Array.from({ length: item.rows }, (_, i) => item.rowH?.[i] ?? TABLE_CELL_H);
  const width = colW.reduce((a, b) => a + b, 0);
  const height = rowH.reduce((a, b) => a + b, 0);

  // Фокус — только после монтирования редактируемых ячеек (StrictMode: флаг держит однократность)
  useEffect(() => {
    if (!editing) {
      focusedRef.current = false;
      return;
    }
    if (focusedRef.current) return;
    focusedRef.current = true;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const pending = editCellRef.current?.id === item.id ? editCellRef.current : null;
    editCellRef.current = null;
    const cell = wrap.querySelector<HTMLElement>(
      `[data-cell="${pending ? `${pending.r}-${pending.c}` : "0-0"}"] [contenteditable]`,
    );
    if (!cell) return;
    cell.focus();
    if (selectAllRef.current) {
      const range = document.createRange();
      range.selectNodeContents(cell);
      const s = getSelection();
      s?.removeAllRanges();
      s?.addRange(range);
    }
    selectAllRef.current = false;
  }, [editing, item.id, selectAllRef, editCellRef]);

  const ring = selected
    ? "outline outline-2 -outline-offset-1 outline-dashed outline-[#0055ff]"
    : "hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-dashed hover:outline-[#0055ff]/50";

  return (
    <div
      ref={wrapRef}
      data-board-item={`table-${item.id}`}
      className={`absolute ${interactive ? ring : ""}`}
      style={{ left: item.x, top: item.y, width, height, pointerEvents: interactive ? "auto" : "none" }}
      onPointerDown={onDragDown}
      onPointerMove={onDragMove}
      onPointerUp={onDragUp}
      onDoubleClick={(e) => {
        e.preventDefault();
        const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-cell]");
        const [r, c] = (cell?.dataset.cell ?? "0-0").split("-").map(Number);
        // Уже в режиме правки: просто переносим фокус в кликнутую ячейку
        if (editing) {
          wrapRef.current
            ?.querySelector<HTMLElement>(`[data-cell="${r}-${c}"] [contenteditable]`)
            ?.focus();
          return;
        }
        onStartEdit(r || 0, c || 0);
      }}
      onKeyDown={(e) => {
        // Escape при правке: коммитим и гасим событие, чтобы глобальный обработчик
        // не снимал выделение с только что закоммиченной таблицы
        if (e.key === "Escape" && editing) {
          e.stopPropagation();
          (document.activeElement as HTMLElement | null)?.blur();
        }
      }}
      onBlur={(e) => {
        if (editing) {
          const rt = e.relatedTarget as HTMLElement | null;
          if (rt && wrapRef.current?.contains(rt)) return;
          onCommit(item.id);
        }
      }}
    >
      <table className="border-collapse" style={{ width, height }}>
        <tbody>
          {item.cells.map((row, r) => (
            <tr key={r} style={{ height: rowH[r] }}>
              {row.map((cellText, c) => (
                <td
                  key={c}
                  data-cell={`${r}-${c}`}
                  style={{ width: colW[c], maxWidth: colW[c] }}
                  className="align-top border border-[#93a0c4] p-0 dark:border-[#30363d]"
                >
                  {editing ? (
                    <div
                      data-cell={`${r}-${c}`}
                      data-board-edit="table"
                      contentEditable
                      suppressContentEditableWarning
                      spellCheck={false}
                      className="whitespace-pre-wrap break-words px-1.5 py-1 text-[15px] leading-snug outline-none"
                      style={{ minHeight: rowH[r] - 3 }}
                      ref={(el) => {
                        // Не контролируем textContent через React: перезапись DOM сбивает каретку.
                        // Пишем обратно только при расхождении с DOM (внешнее изменение ячейки).
                        if (el && el.dataset.cache !== cellText) {
                          el.dataset.cache = cellText;
                          el.textContent = cellText;
                        }
                      }}
                      onInput={(e) => {
                        e.currentTarget.dataset.cache = e.currentTarget.innerText;
                        onCellInput(r, c, e.currentTarget.innerText);
                      }}
                    />
                  ) : (
                    <div
                      data-cell={`${r}-${c}`}
                      className="whitespace-pre-wrap break-words px-1.5 py-1 text-[15px] leading-snug"
                      style={{ minHeight: rowH[r] - 3 }}
                    >
                      {cellText}
                    </div>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {interactive && selected && !editing && (
        <>
          {/* Вертикальные ручки на правых границах столбцов */}
          {colW.map((w, c) => {
            const xOff = colW.slice(0, c + 1).reduce((a, b) => a + b, 0);
            return (
              <div
                key={`col-${c}`}
                aria-label={`Изменить ширину столбца ${c + 1}`}
                title="Перетащите, чтобы изменить ширину столбца"
                className="absolute top-0 z-10"
                style={{ left: xOff - 3, width: 6, height, cursor: "col-resize", touchAction: "none" }}
                onPointerDown={onTblResizeDown("col", c, w)}
                onPointerMove={onTblResizeMove}
                onPointerUp={onTblResizeUp}
              />
            );
          })}
          {/* Горизонтальные ручки на нижних границах строк */}
          {rowH.map((h, r) => {
            const yOff = rowH.slice(0, r + 1).reduce((a, b) => a + b, 0);
            return (
              <div
                key={`row-${r}`}
                aria-label={`Изменить высоту строки ${r + 1}`}
                title="Перетащите, чтобы изменить высоту строки"
                className="absolute left-0 z-10"
                style={{ top: yOff - 3, height: 6, width, cursor: "row-resize", touchAction: "none" }}
                onPointerDown={onTblResizeDown("row", r, h)}
                onPointerMove={onTblResizeMove}
                onPointerUp={onTblResizeUp}
              />
            );
          })}
        </>
      )}
    </div>
  );
}

// Выпадающий список кегля в пт. Нативный <select> крадёт фокус у contentEditable —
// поэтому кастомный список с onMouseDown preventDefault (как у кнопок форматирования).
function PtDropdown({
  value,
  options,
  label,
  suffix = "pt",
  disabled,
  up,
  onPick,
}: {
  value: number;
  options: readonly number[];
  label: string;
  suffix?: string;
  disabled?: boolean;
  /** Список открывается вверх (для элементов внизу панели) */
  up?: boolean;
  onPick: (v: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => !disabled && setOpen((v) => !v)}
        disabled={disabled}
        aria-label={label}
        aria-expanded={open}
        title={label}
        className={`flex h-9 items-center gap-1 rounded-xl px-2 text-sm transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
          open ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-white/40 dark:hover:bg-white/10"
        }`}
      >
        <span className="tabular-nums">
          {value}
          {suffix}
        </span>
      </button>
      {open && !disabled && (
        <>
          <div className="fixed inset-0 z-40" onPointerDown={() => setOpen(false)} aria-hidden />
          <div
            className={`absolute left-0 z-50 max-h-56 w-20 overflow-y-auto rounded-xl border border-white/60 bg-white/95 p-1 shadow-lg backdrop-blur-2xl dark:border-white/15 dark:bg-[#101425]/95 ${
              up ? "bottom-full mb-1" : "top-full mt-1"
            }`}
          >
            {options.map((v) => (
              <button
                key={v}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(v);
                  setOpen(false);
                }}
                className={`block w-full rounded-lg px-2 py-1 text-left text-sm tabular-nums transition-colors hover:bg-primary/15 ${
                  v === value ? "font-semibold text-primary" : ""
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// Сетка выбора размера таблицы (как в текстовых редакторах): наведение подсвечивает N×M, клик вставляет
function TableSizePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const [hover, setHover] = useState({ r: 2, c: 2 });
  return (
    <div className="p-2" onMouseLeave={() => setHover({ r: 2, c: 2 })}>
      <div className="mb-1.5 text-center text-xs text-muted-foreground">
        Вставить таблицу: {hover.r} × {hover.c}
      </div>
      <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${TABLE_MAX}, 16px)` }}>
        {Array.from({ length: TABLE_MAX }, (_, ri) =>
          Array.from({ length: TABLE_MAX }, (_, ci) => (
            <button
              key={`${ri}-${ci}`}
              type="button"
              onMouseEnter={() => setHover({ r: ri + 1, c: ci + 1 })}
              onClick={() => onPick(ri + 1, ci + 1)}
              aria-label={`Таблица ${ri + 1} × ${ci + 1}`}
              className={`h-4 w-4 rounded-[3px] border transition-colors ${
                ri < hover.r && ci < hover.c
                  ? "border-primary/60 bg-primary/60"
                  : "border-white/50 bg-white/40 dark:border-white/15 dark:bg-white/5"
              }`}
            />
          )),
        )}
      </div>
    </div>
  );
}

// ===== Страница доски =====

export default function AdminBoard() {
  const [tool, setTool] = useState<Tool>("draw");
  const [color, setColor] = useState<string>(COLORS[1].value);
  const [markerWidth, setMarkerWidth] = useState<number>(MARKER_WIDTH);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [texts, setTexts] = useState<TextItem[]>([]);
  const [codes, setCodes] = useState<CodeItem[]>([]);
  const [images, setImages] = useState<ImageItem[]>([]);
  const [tables, setTables] = useState<TableItem[]>([]);
  const [sel, setSel] = useState<Sel>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [rasterVersion, setRasterVersion] = useState(0);
  const [clearOpen, setClearOpen] = useState(false);
  const [fmt, setFmt] = useState({ b: false, i: false, u: false, size: "3" });
  const [fontPt, setFontPt] = useState(13); // кегль текущего выделения в пт (для выпадающего списка)
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [cursorOverride, setCursorOverride] = useState<string | null>(null);
  const [tableMenuOpen, setTableMenuOpen] = useState(false);
  /** Ячейка, с которой начать правку таблицы (двойной клик по ней) */
  const editCellRef = useRef<{ id: number; r: number; c: number } | null>(null);

  // ===== Сохранённые доски =====
  const [boardId, setBoardId] = useState<number | null>(null); // id открытой доски (null — новая/не сохранённая)
  const [boardName, setBoardName] = useState(""); // название в диалоге сохранения
  const [saveOpen, setSaveOpen] = useState(false);
  const [boardsOpen, setBoardsOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const trpcUtils = trpc.useUtils();
  const boardsList = trpc.boards.list.useQuery(undefined, { enabled: boardsOpen });
  const createMutation = trpc.boards.create.useMutation({
    onSuccess: () => trpcUtils.boards.list.invalidate(),
  });
  const updateMutation = trpc.boards.update.useMutation({
    onSuccess: () => trpcUtils.boards.list.invalidate(),
  });
  const removeMutation = trpc.boards.remove.useMutation({
    onSuccess: () => trpcUtils.boards.list.invalidate(),
  });

  // Автосохранение: служебная доска __autosave__ — доска переживает обновление страницы
  const autosaveIdRef = useRef<number | null>(null);
  const hydratedRef = useRef(false); // первичная подгрузка завершена — можно автосохранять

  // При входе поднимаем служебную доску автосохранения (если есть)
  const initialBoards = trpc.boards.list.useQuery();
  useEffect(() => {
    if (!initialBoards.data || hydratedRef.current) return;
    const auto = initialBoards.data.find((b) => b.name === AUTOSAVE_NAME);
    hydratedRef.current = true; // одна попытка: не автосохраняем пустую доску раньше времени
    if (auto) void loadBoard(auto.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBoards.data]);

  // Тёмная тема — через класс на <html>; следим, чтобы перекрашивать «чёрный» в белый
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(document.documentElement.classList.contains("dark")));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  const boardRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ px: number; py: number; sl: number; st: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const freehandRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<Point | null>(null);
  const startRef = useRef<Point | null>(null);
  const dragShapeRef = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const shapeResizeRef = useRef<{ id: number; handle: "nw" | "ne" | "sw" | "se" | "start" | "end"; from: Point; to: Point } | null>(null);
  const dragItemRef = useRef<{ kind: "text" | "code" | "image" | "table"; id: number; dx: number; dy: number } | null>(null);
  const imgResizeRef = useRef<{ id: number; start: Point; w0: number; h0: number } | null>(null);
  /** Кэш HTMLImageElement для экспорта PNG (DOM-элементы на доске рисуются браузером, в экспорт — через кэш) */
  const imageCacheRef = useRef(new Map<number, HTMLImageElement>());
  /** Последняя позиция указателя на листе — сюда вставляется содержимое буфера обмена */
  const mouseRef = useRef<Point | null>(null);
  const resizeRef = useRef<{ id: number; axis: "x" | "y"; start: number; startSize: number; itemPos: number } | null>(null);
  const clipboardRef = useRef<Clip | null>(null);
  const pasteCountRef = useRef(0);
  const nextIdRef = useRef(1);
  const selectAllRef = useRef(false);

  const editingKind: "text" | "code" | "table" | null = texts.some((t) => t.id === editingId)
    ? "text"
    : codes.some((c) => c.id === editingId)
      ? "code"
      : tables.some((t) => t.id === editingId)
        ? "table"
        : null;

  // Клик вне редактируемого блока — коммит правки (как альтернатива Esc)
  useEffect(() => {
    if (editingId == null) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      const el = boardRef.current?.querySelector<HTMLElement>("[data-board-edit]");
      if (!el || el.contains(t)) return;
      // Клик внутри того же блока (напр. другая ячейка редактируемой таблицы) — не коммитим
      const itemEl = el.closest("[data-board-item]");
      if (itemEl && itemEl.contains(t)) return;
      if (t.closest("[data-board-toolbar]")) return; // панель инструментов: кнопки форматирования сами берегут фокус
      (document.activeElement as HTMLElement | null)?.blur();
      // Клик по самому холсту не должен порождать side-эффекты (рисование, снятие выделения)
      if (t.closest("canvas")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [editingId]);

  // Первичная настройка холстов: фиксированный размер листа, 1 px канваса = 1 px листа
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.width = BOARD_W;
    c.height = BOARD_H;
    c.style.width = `${BOARD_W}px`;
    c.style.height = `${BOARD_H}px`;
    const fw = document.createElement("canvas");
    fw.width = c.width;
    fw.height = c.height;
    freehandRef.current = fw;
    setRasterVersion((v) => v + 1);
  }, []);

  // Полная перерисовка: растровый слой → фигуры → рамка выделения
  useEffect(() => {
    const c = canvasRef.current;
    const fw = freehandRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !fw || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(fw, 0, 0);
    for (const s of shapes) strokeShape(ctx, s.mode, s.from, s.to, effectiveColor(s.color));
    const selShape = sel?.kind === "shape" ? shapes.find((s) => s.id === sel.id) : undefined;
    if (selShape) {
      const x0 = Math.min(selShape.from.x, selShape.to.x);
      const y0 = Math.min(selShape.from.y, selShape.to.y);
      const w = Math.abs(selShape.to.x - selShape.from.x);
      const h = Math.abs(selShape.to.y - selShape.from.y);
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "#0055ff";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x0 - 6, y0 - 6, w + 12, h + 12);
      ctx.setLineDash([]);
      ctx.fillStyle = "#ffffff";
      // У линий/стрелок ручки — на концах, у прямоугольника/овала — по углам рамки
      const handlePts: [number, number][] =
        selShape.mode === "line" || selShape.mode === "arrow"
          ? [
              [selShape.from.x, selShape.from.y],
              [selShape.to.x, selShape.to.y],
            ]
          : [
              [x0 - 6, y0 - 6],
              [x0 + w + 6, y0 - 6],
              [x0 - 6, y0 + h + 6],
              [x0 + w + 6, y0 + h + 6],
            ];
      for (const [hx, hy] of handlePts) {
        ctx.fillRect(hx - 3.5, hy - 3.5, 7, 7);
        ctx.strokeRect(hx - 3.5, hy - 3.5, 7, 7);
      }
    }
  }, [shapes, sel, rasterVersion, dark]);

  const getPos = (e: React.PointerEvent): Point => {
    const rect = boardRef.current?.getBoundingClientRect();
    return rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : { x: 0, y: 0 };
  };

  // Попадание в текст/код/изображение по реальным границам DOM (для ластика)
  const hitTestItems = (p: Point): { kind: "text" | "code" | "image" | "table"; id: number } | null => {
    const board = boardRef.current;
    if (!board) return null;
    const b = board.getBoundingClientRect();
    const px = b.left + p.x;
    const py = b.top + p.y;
    for (const kind of ["table", "code", "text", "image"] as const) {
      const els = Array.from(board.querySelectorAll<HTMLElement>(`[data-board-item^="${kind}-"]`));
      for (let i = els.length - 1; i >= 0; i--) {
        const r = els[i].getBoundingClientRect();
        if (px >= r.left && px <= r.right && py >= r.top && py <= r.bottom) {
          const id = Number(els[i].dataset.boardItem?.split("-")[1]);
          if (!Number.isNaN(id)) return { kind, id };
        }
      }
    }
    return null;
  };

  const removeItem = useCallback((kind: "shape" | "text" | "code" | "image" | "table", id: number) => {
    if (kind === "shape") setShapes((prev) => prev.filter((s) => s.id !== id));
    if (kind === "text") setTexts((prev) => prev.filter((t) => t.id !== id));
    if (kind === "code") setCodes((prev) => prev.filter((c) => c.id !== id));
    if (kind === "table") setTables((prev) => prev.filter((t) => t.id !== id));
    if (kind === "image") {
      setImages((prev) => prev.filter((im) => im.id !== id));
      imageCacheRef.current.delete(id);
    }
    setSel((prev) => (prev && prev.id === id && prev.kind === kind ? null : prev));
    setEditingId((prev) => (prev === id ? null : prev));
  }, []);

  const applyBrush = (ctx: CanvasRenderingContext2D) => {
    ctx.globalCompositeOperation = tool === "erase" ? "destination-out" : "source-over";
    ctx.globalAlpha = 1;
    ctx.strokeStyle = effectiveColor(color);
    ctx.fillStyle = effectiveColor(color);
    ctx.lineWidth = tool === "erase" ? ERASER_WIDTH : markerWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash([]);
  };

  // Смена инструмента сбрасывает курсор-оверрайд (он живёт только в режиме выделения)
  useEffect(() => setCursorOverride(null), [tool]);

  // ===== Создание текстовых и кодовых блоков =====
  // Фокус обрабатывают сами блоки в эффекте после монтирования редактора

  const createText = (pos: Point) => {
    const id = nextIdRef.current++;
    const item: TextItem = {
      id,
      x: Math.max(8, Math.min(pos.x, BOARD_W - TEXT_W - 16)),
      y: Math.max(8, Math.min(pos.y, BOARD_H - 60)),
      width: TEXT_W,
      html: "Текст",
    };
    setTexts((prev) => [...prev, item]);
    setSel({ kind: "text", id });
    setEditingId(id);
    setTool("select");
    selectAllRef.current = true;
  };

  const createCode = (pos: Point) => {
    const id = nextIdRef.current++;
    const item: CodeItem = {
      id,
      x: Math.max(8, Math.min(pos.x, BOARD_W - CODE_W - 16)),
      y: Math.max(8, Math.min(pos.y, BOARD_H - 120)),
      width: CODE_W,
      code: DEFAULT_CODE,
    };
    setCodes((prev) => [...prev, item]);
    setSel({ kind: "code", id });
    setEditingId(id);
    setTool("select");
    selectAllRef.current = true;
  };

  const createTable = (rows: number, cols: number) => {
    const pos = pastePos();
    const id = nextIdRef.current++;
    const colW = Array.from({ length: cols }, () => TABLE_CELL_W);
    const rowH = Array.from({ length: rows }, () => TABLE_CELL_H);
    const w = colW.reduce((a, b) => a + b, 0);
    const h = rowH.reduce((a, b) => a + b, 0);
    const item: TableItem = {
      id,
      x: Math.max(8, Math.min(pos.x - w / 2, BOARD_W - w - 16)),
      y: Math.max(8, Math.min(pos.y - h / 2, BOARD_H - h - 16)),
      rows,
      cols,
      colW,
      rowH,
      cells: Array.from({ length: rows }, () => Array.from({ length: cols }, () => "")),
    };
    setTables((prev) => [...prev, item]);
    setSel({ kind: "table", id });
    setEditingId(id);
    setTool("select");
    selectAllRef.current = true;
  };

  // ===== Вставка из системного буфера обмена =====

  const getImageEl = (item: ImageItem): HTMLImageElement => {
    let el = imageCacheRef.current.get(item.id);
    if (!el || el.src !== item.src) {
      el = new Image();
      el.onload = () => setRasterVersion((v) => v + 1);
      el.src = item.src;
      imageCacheRef.current.set(item.id, el);
    }
    return el;
  };

  /** Куда вставлять: под указателем, иначе в центре видимой области листа */
  const pastePos = (): Point => {
    if (mouseRef.current) return mouseRef.current;
    const sc = scrollRef.current;
    if (sc) return { x: sc.scrollLeft + sc.clientWidth / 2, y: sc.scrollTop + sc.clientHeight / 2 };
    return { x: BOARD_W / 2, y: BOARD_H / 2 };
  };

  /** Изображения из буфера (файлы): сжатие до разумного размера, dataURL в объект доски */
  const insertImages = (files: File[]) => {
    const base = pastePos();
    files.forEach((f, i) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result);
        const probe = new Image();
        probe.onload = () => {
          const MAX = 2200; // больший бок не более 2200 px листа
          let w = probe.naturalWidth || 400;
          let h = probe.naturalHeight || 300;
          if (Math.max(w, h) > MAX) {
            const k = MAX / Math.max(w, h);
            w = Math.round(w * k);
            h = Math.round(h * k);
          }
          let src = dataUrl;
          if (src.length > 1_500_000) {
            // большое фото — пережимаем в JPEG, скриншоты с текстом остаются PNG
            const c = document.createElement("canvas");
            c.width = w;
            c.height = h;
            c.getContext("2d")?.drawImage(probe, 0, 0, w, h);
            src = c.toDataURL("image/jpeg", 0.85);
          }
          const id = nextIdRef.current++;
          const item: ImageItem = {
            id,
            x: Math.max(8, Math.min(base.x + i * 24, BOARD_W - w - 16)),
            y: Math.max(8, Math.min(base.y + i * 24, BOARD_H - h - 16)),
            width: w,
            height: h,
            src,
          };
          setImages((prev) => [...prev, item]);
          setSel({ kind: "image", id });
          setTool("select");
        };
        probe.src = dataUrl;
      };
      reader.readAsDataURL(f);
    });
  };

  const PASTE_TEXT_W = 480;

  /** Текст из буфера: форматированный html (очищенный), одиночная ссылка — кликабельной, иначе обычный текст */
  const insertPastedText = (html: string, plain: string) => {
    const trimmed = plain.trim();
    let content: string;
    if (html.trim()) {
      content = sanitizePastedHtml(html);
    } else if (isSingleUrl(trimmed)) {
      content = `<a href="${escapeHtml(trimmed)}" style="color:#0055ff;text-decoration:underline">${escapeHtml(trimmed)}</a>`;
    } else {
      content = plainTextToHtml(plain);
    }
    if (!content || !htmlToText(content).trim()) return; // пустая вставка — не создаём блок
    const pos = pastePos();
    const id = nextIdRef.current++;
    setTexts((prev) => [
      ...prev,
      {
        id,
        x: Math.max(8, Math.min(pos.x, BOARD_W - PASTE_TEXT_W - 16)),
        y: Math.max(8, Math.min(pos.y, BOARD_H - 60)),
        width: PASTE_TEXT_W,
        html: content,
      },
    ]);
    setSel({ kind: "text", id });
    setTool("select");
  };

  // ===== Указатель по холсту =====

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const pos = getPos(e);
    mouseRef.current = pos;

    if (tool === "text") {
      createText(pos);
      return;
    }
    if (tool === "code") {
      createCode(pos);
      return;
    }

    // Ладонь: захват drag — доска едет за курсором
    if (tool === "hand") {
      e.currentTarget.setPointerCapture(e.pointerId);
      panRef.current = {
        px: e.clientX,
        py: e.clientY,
        sl: scrollRef.current?.scrollLeft ?? 0,
        st: scrollRef.current?.scrollTop ?? 0,
      };
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    // Клик по пустому месту (не по фигуре и не по тексту/коду) снимает выделение
    if (!hitTest(shapes, pos, 12) && !hitTestItems(pos)) setSel(null);

    if (tool === "select") {
      // Ручки ресайза выделенной фигуры проверяем раньше переноса: ручка ближе к краю, чем hitTest
      if (sel?.kind === "shape") {
        const cur = shapes.find((x) => x.id === sel.id);
        if (cur) {
          const hnd = shapeHandleAt(cur, pos);
          if (hnd) {
            e.currentTarget.setPointerCapture(e.pointerId);
            shapeResizeRef.current = { id: cur.id, handle: hnd, from: { ...cur.from }, to: { ...cur.to } };
            return;
          }
        }
      }
      const hit = hitTest(shapes, pos, 12);
      if (hit) {
        setSel({ kind: "shape", id: hit.id });
        dragShapeRef.current = { id: hit.id, dx: pos.x - hit.from.x, dy: pos.y - hit.from.y };
      } else {
        setSel(null);
      }
      return;
    }

    drawingRef.current = true;
    lastRef.current = pos;
    startRef.current = pos;

    if (SHAPE_TOOLS.has(tool)) {
      // Превью — временная фигура в состоянии: общий эффект перерисовки рисует её живьём
      const mode = tool as ShapeMode;
      const col = color;
      const p = pos;
      setShapes((prev) => [...prev, { id: PREVIEW_ID, mode, from: p, to: p, color: col }]);
      return;
    }

    if (tool === "erase") {
      const itemHit = hitTestItems(pos);
      if (itemHit) {
        removeItem(itemHit.kind, itemHit.id);
        drawingRef.current = false;
        return;
      }
      const hit = hitTest(shapes, pos, 12);
      if (hit) {
        setShapes((prev) => prev.filter((s) => s.id !== hit.id));
        drawingRef.current = false;
        return;
      }
    }

    // Одиночное касание — точка на растровом слое
    const fw = freehandRef.current;
    const fctx = fw?.getContext("2d");
    if (!fctx) return;
    applyBrush(fctx);
    fctx.beginPath();
    fctx.arc(pos.x, pos.y, (tool === "erase" ? ERASER_WIDTH : markerWidth) * 0.5, 0, Math.PI * 2);
    fctx.fill();
    setRasterVersion((v) => v + 1);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getPos(e);
    mouseRef.current = pos;

    if (tool === "hand" && panRef.current) {
      const sc = scrollRef.current;
      if (!sc) return;
      sc.scrollLeft = panRef.current.sl - (e.clientX - panRef.current.px);
      sc.scrollTop = panRef.current.st - (e.clientY - panRef.current.py);
      return;
    }

    if (shapeResizeRef.current) {
      const rz = shapeResizeRef.current;
      setShapes((prev) =>
        prev.map((s) => {
          if (s.id !== rz.id) return s;
          if (rz.handle === "start") return { ...s, from: { x: pos.x, y: pos.y } };
          if (rz.handle === "end") return { ...s, to: { x: pos.x, y: pos.y } };
          const x0 = Math.min(rz.from.x, rz.to.x);
          const y0 = Math.min(rz.from.y, rz.to.y);
          const x1 = Math.max(rz.from.x, rz.to.x);
          const y1 = Math.max(rz.from.y, rz.to.y);
          const MIN = 10; // минимальный размер фигуры, px
          let nx0 = x0,
            ny0 = y0,
            nx1 = x1,
            ny1 = y1;
          if (rz.handle === "nw" || rz.handle === "sw") nx0 = Math.min(pos.x, x1 - MIN);
          if (rz.handle === "ne" || rz.handle === "se") nx1 = Math.max(pos.x, x0 + MIN);
          if (rz.handle === "nw" || rz.handle === "ne") ny0 = Math.min(pos.y, y1 - MIN);
          if (rz.handle === "sw" || rz.handle === "se") ny1 = Math.max(pos.y, y0 + MIN);
          return { ...s, from: { x: nx0, y: ny0 }, to: { x: nx1, y: ny1 } };
        }),
      );
      return;
    }

    if (tool === "select" && !dragShapeRef.current && !shapeResizeRef.current) {
      // Курсор-обратная связь: ручки ресайза / перенос / пусто
      const cur = sel?.kind === "shape" ? shapes.find((x) => x.id === sel.id) : undefined;
      const hnd = cur ? shapeHandleAt(cur, pos) : null;
      const next = hnd
        ? hnd === "start" || hnd === "end"
          ? "move"
          : hnd === "nw" || hnd === "se"
            ? "nwse-resize"
            : "nesw-resize"
        : hitTest(shapes, pos, 12)
          ? "move"
          : "default";
      if (next !== (cursorOverride ?? "default")) setCursorOverride(next === "default" ? null : next);
    }

    if (tool === "select" && dragShapeRef.current) {
      const drag = dragShapeRef.current;
      const w = shapes.find((s) => s.id === drag.id);
      if (!w) return;
      const sx = w.to.x - w.from.x;
      const sy = w.to.y - w.from.y;
      const nx = pos.x - drag.dx;
      const ny = pos.y - drag.dy;
      setShapes((prev) => prev.map((s) => (s.id === drag.id ? { ...s, from: { x: nx, y: ny }, to: { x: nx + sx, y: ny + sy } } : s)));
      return;
    }

    if (!drawingRef.current || !lastRef.current) return;

    if (SHAPE_TOOLS.has(tool) && startRef.current) {
      const p = pos;
      setShapes((prev) => prev.map((s) => (s.id === PREVIEW_ID ? { ...s, to: p } : s)));
      lastRef.current = pos;
      return;
    }

    const fw = freehandRef.current;
    const fctx = fw?.getContext("2d");
    if (!fctx) return;
    applyBrush(fctx);
    fctx.beginPath();
    fctx.moveTo(lastRef.current.x, lastRef.current.y);
    fctx.lineTo(pos.x, pos.y);
    fctx.stroke();
    lastRef.current = pos;
    setRasterVersion((v) => v + 1);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === "hand") {
      panRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }
    if (tool === "select") {
      dragShapeRef.current = null;
      shapeResizeRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }

    if (drawingRef.current && SHAPE_TOOLS.has(tool) && startRef.current) {
      const pos = getPos(e);
      const from = startRef.current;
      const mode = tool as ShapeMode;
      const col = color;
      const id = nextIdRef.current++;
      setShapes((prev) => prev.map((s) => (s.id === PREVIEW_ID ? { id, mode, from, to: pos, color: col } : s)));
      setSel({ kind: "shape", id });
      setTool("select");
    }

    if (drawingRef.current && !SHAPE_TOOLS.has(tool)) {
      setRasterVersion((v) => v + 1);
    }

    drawingRef.current = false;
    lastRef.current = null;
    startRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // ===== Перенос текстовых/кодовых блоков =====

  const onItemDown = (kind: "text" | "code" | "image" | "table", item: { id: number; x: number; y: number }) =>
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (tool !== "select" || editingId === item.id) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pos = getPos(e);
      setSel({ kind, id: item.id });
      dragItemRef.current = { kind, id: item.id, dx: pos.x - item.x, dy: pos.y - item.y };
    };

  const onItemMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragItemRef.current;
    if (!drag) return;
    const pos = getPos(e);
    const nx = pos.x - drag.dx;
    const ny = pos.y - drag.dy;
    if (drag.kind === "text") {
      setTexts((prev) => prev.map((t) => (t.id === drag.id ? { ...t, x: nx, y: ny } : t)));
    } else if (drag.kind === "image") {
      setImages((prev) => prev.map((im) => (im.id === drag.id ? { ...im, x: nx, y: ny } : im)));
    } else if (drag.kind === "table") {
      setTables((prev) => prev.map((t) => (t.id === drag.id ? { ...t, x: nx, y: ny } : t)));
    } else {
      setCodes((prev) => prev.map((c) => (c.id === drag.id ? { ...c, x: nx, y: ny } : c)));
    }
  };

  const onItemUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragItemRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // Ресайз изображения за правый нижний угол (пропорции сохраняются)
  const onImgResizeDown = (e: React.PointerEvent<HTMLDivElement>, item: ImageItem) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    imgResizeRef.current = { id: item.id, start: getPos(e), w0: item.width, h0: item.height };
  };

  const onImgResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rz = imgResizeRef.current;
    if (!rz) return;
    const pos = getPos(e);
    const k = Math.max(0.05, Math.min((pos.x - rz.start.x + rz.w0) / rz.w0, (pos.y - rz.start.y + rz.h0) / rz.h0));
    const width = Math.max(40, Math.round(rz.w0 * k));
    const height = Math.max(40, Math.round(rz.h0 * k));
    setImages((prev) => prev.map((im) => (im.id === rz.id ? { ...im, width, height } : im)));
  };

  const onImgResizeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    imgResizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onResizeDown =
    (e: React.PointerEvent<HTMLDivElement>, id: number, axis: "x" | "y", startSize: number, itemPos: number) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = getPos(e);
      resizeRef.current = { id, axis, start: axis === "x" ? p.x : p.y, startSize, itemPos };
    };

  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rz = resizeRef.current;
    if (!rz) return;
    const pos = getPos(e);
    const delta = (rz.axis === "x" ? pos.x : pos.y) - rz.start;
    if (rz.axis === "x") {
      const width = Math.max(240, Math.min(rz.startSize + delta, BOARD_W - rz.itemPos - 12));
      setCodes((prev) => prev.map((c) => (c.id === rz.id ? { ...c, width } : c)));
    } else {
      const height = Math.max(90, rz.startSize + delta);
      setCodes((prev) => prev.map((c) => (c.id === rz.id ? { ...c, height } : c)));
    }
  };

  const onResizeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    resizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // ===== Правка текстовых/кодовых блоков =====

  const startEdit = (kind: "text" | "code" | "table", id: number) => {
    setSel({ kind, id });
    setEditingId(id);
  };

  const onTableColumnResize = (id: number, c: number, w: number) =>
    setTables((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const colW = Array.from({ length: t.cols }, (_, i) => (i === c ? w : t.colW?.[i] ?? TABLE_CELL_W));
        return { ...t, colW };
      }),
    );

  const onTableRowResize = (id: number, r: number, h: number) =>
    setTables((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const rowH = Array.from({ length: t.rows }, (_, i) => (i === r ? h : t.rowH?.[i] ?? TABLE_CELL_H));
        return { ...t, rowH };
      }),
    );

  const startEditTableCell = (id: number, r: number, c: number) => {
    editCellRef.current = { id, r, c };
    selectAllRef.current = false;
    startEdit("table", id);
  };

  const onTableCellInput = (id: number, r: number, c: number, text: string) =>
    setTables((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, cells: t.cells.map((row, ri) => (ri === r ? row.map((v, ci) => (ci === c ? text : v)) : row)) } : t,
      ),
    );

  const commitText = (id: number, _html: string, text: string) => {
    setEditingId(null);
    if (!text.trim()) setTexts((prev) => prev.filter((t) => t.id !== id));
  };

  const commitCode = (id: number, code: string) => {
    setEditingId(null);
    if (!code.trim()) setCodes((prev) => prev.filter((c) => c.id !== id));
  };

  const commitTable = (id: number) => {
    setEditingId(null);
    const t = tables.find((x) => x.id === id);
    // Совсем пустая таблица не нужна — убираем
    if (t && t.cells.every((row) => row.every((c) => !c.trim()))) setTables((prev) => prev.filter((x) => x.id !== id));
  };

  // Активное форматирование выделенного текста (поллинг selectionchange)
  useEffect(() => {
    if (editingKind !== "text") return;
    try {
      document.execCommand("styleWithCSS", false, "false");
    } catch {
      /* старый движок */
    }
    const update = () => {
      try {
        // Кегль из span'ов, созданных applyFontPt (queryCommandValue их не видит)
        const node = getSelection()?.anchorNode;
        const el = node ? (node.nodeType === 1 ? (node as Element) : node.parentElement) : null;
        const styled = el?.closest("[style]") as HTMLElement | null | undefined;
        const pt = styled?.style.fontSize.match(/^([\d.]+)pt$/)?.[1];
        if (pt) setFontPt(parseFloat(pt));
        setFmt({
          b: document.queryCommandState("bold"),
          i: document.queryCommandState("italic"),
          u: document.queryCommandState("underline"),
          size: String(document.queryCommandValue("fontSize") || "3"),
        });
      } catch {
        /* команда не поддерживается */
      }
    };
    update();
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, [editingKind, editingId]);

  const execFmt = (cmd: string, val?: string) => {
    const el = boardRef.current?.querySelector<HTMLElement>('[data-board-edit="text"]');
    el?.focus();
    try {
      document.execCommand(cmd, false, val);
    } catch {
      /* команда не поддерживается */
    }
  };

  // Кегль в пт: execCommand понимает только 1–7 — ставим 7 и заменяем <font size="7"> на span с font-size в пт.
  // Обходим список от конца: сначала трогаем самые глубокие font-теги, иначе вложенные продублируются.
  const applyFontPt = (pt: number) => {
    const el = boardRef.current?.querySelector<HTMLElement>('[data-board-edit="text"]');
    if (!el) return;
    el.focus();
    try {
      document.execCommand("fontSize", false, "7");
    } catch {
      return;
    }
    const fonts = Array.from(el.querySelectorAll("font[size='7']")).reverse();
    for (const f of fonts) {
      const span = document.createElement("span");
      span.style.fontSize = `${pt}pt`;
      span.innerHTML = f.innerHTML;
      f.replaceWith(span);
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    setFontPt(pt);
  };

  // ===== Буфер обмена, удаление, Esc =====

  const getSelObj = (): Clip | null => {
    if (!sel) return null;
    if (sel.kind === "shape") {
      const s = shapes.find((x) => x.id === sel.id);
      return s ? { kind: "shape", shape: s } : null;
    }
    if (sel.kind === "text") {
      const t = texts.find((x) => x.id === sel.id);
      return t ? { kind: "text", item: t } : null;
    }
    if (sel.kind === "code") {
      const c = codes.find((x) => x.id === sel.id);
      return c ? { kind: "code", item: c } : null;
    }
    if (sel.kind === "table") {
      const t = tables.find((x) => x.id === sel.id);
      return t ? { kind: "table", item: t } : null;
    }
    const im = images.find((x) => x.id === sel.id);
    return im ? { kind: "image", item: im } : null;
  };

  const pasteClip = () => {
    const clip = clipboardRef.current;
    if (!clip) return;
    pasteCountRef.current += 1;
    const off = 16 * pasteCountRef.current;
    const id = nextIdRef.current++;
    if (clip.kind === "shape") {
      const s = clip.shape;
      setShapes((prev) => [
        ...prev,
        {
          id,
          mode: s.mode,
          from: { x: s.from.x + off, y: s.from.y + off },
          to: { x: s.to.x + off, y: s.to.y + off },
          color: s.color,
        },
      ]);
      setSel({ kind: "shape", id });
    } else if (clip.kind === "text") {
      const t = clip.item;
      setTexts((prev) => [
        ...prev,
        { ...t, id, x: Math.min(t.x + off, BOARD_W - t.width - 8), y: Math.min(t.y + off, BOARD_H - 40) },
      ]);
      setSel({ kind: "text", id });
    } else if (clip.kind === "code") {
      const c = clip.item;
      setCodes((prev) => [
        ...prev,
        { ...c, id, x: Math.min(c.x + off, BOARD_W - c.width - 8), y: Math.min(c.y + off, BOARD_H - 40) },
      ]);
      setSel({ kind: "code", id });
    } else if (clip.kind === "table") {
      const t = clip.item;
      const w = (t.colW ?? []).reduce((a, b) => a + b, 0) || t.cols * TABLE_CELL_W;
      setTables((prev) => [
        ...prev,
        {
          ...structuredClone(t),
          id,
          x: Math.min(t.x + off, BOARD_W - w - 8),
          y: Math.min(t.y + off, BOARD_H - 40),
        },
      ]);
      setSel({ kind: "table", id });
    } else {
      const im = clip.item;
      setImages((prev) => [
        ...prev,
        { ...im, id, x: Math.min(im.x + off, BOARD_W - 40), y: Math.min(im.y + off, BOARD_H - 40) },
      ]);
      setSel({ kind: "image", id });
    }
  };

  // Регистрируем обработчик на каждом рендере — никаких устаревших замыканий
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editingId != null) return; // редактируемый блок обрабатывает клавиши сам
      const tag = (document.activeElement?.tagName ?? "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.key === "Escape") {
        if (sel) setSel(null);
        return;
      }
      if (clearOpen) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      // Русская и латинская раскладки
      const isCopy = key === "c" || key === "с";
      const isCut = key === "x" || key === "х";
      const isPaste = key === "v" || key === "м";

      if (!mod) {
        if ((e.key === "Delete" || e.key === "Backspace") && sel) {
          e.preventDefault();
          removeItem(sel.kind, sel.id);
        }
        return;
      }
      const selObj = getSelObj();
      if (isCopy && selObj) {
        e.preventDefault();
        clipboardRef.current = structuredClone(selObj);
        pasteCountRef.current = 0;
      } else if (isCut && selObj) {
        e.preventDefault();
        clipboardRef.current = structuredClone(selObj);
        pasteCountRef.current = 0;
        removeItem(selObj.kind, selObj.kind === "shape" ? selObj.shape.id : selObj.item.id);
      } else if (isPaste) {
        // Внутренний буфер объектов доски — вставляем сами. Если он пуст, не мешаем
        // браузеру: сработает событие paste и вставится содержимое системного буфера.
        if (clipboardRef.current) {
          e.preventDefault();
          pasteClip();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Копирование/вырезание ВНЕ доски (обычный текст и т.п.) очищает внутренний буфер объектов —
  // иначе Ctrl+V вставил бы устаревший объект вместо свежего содержимого системного буфера.
  // Собственное копирование объектов доски идёт через keydown с preventDefault — сюда не попадает.
  useEffect(() => {
    const clear = () => {
      clipboardRef.current = null;
    };
    window.addEventListener("copy", clear);
    window.addEventListener("cut", clear);
    return () => {
      window.removeEventListener("copy", clear);
      window.removeEventListener("cut", clear);
    };
  }, []);

  // Вставка из системного буфера обмена: изображения (файлы) и текст (html/plain).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (editingId != null) return; // редактируемый блок принимает вставку сам
      const t = e.target as HTMLElement | null;
      if (t && typeof t.closest === "function" && t.closest("[data-board-edit], input, textarea, select, [contenteditable='true']"))
        return;
      const cd = e.clipboardData;
      if (!cd) return;
      const imgFiles = Array.from(cd.files).filter((f) => f.type.startsWith("image/"));
      if (imgFiles.length) {
        e.preventDefault();
        insertImages(imgFiles);
        return;
      }
      const html = cd.getData("text/html");
      const plain = cd.getData("text/plain");
      if (!html.trim() && !plain.trim()) return; // внутренний буфер объектов или пусто — не мешаем
      e.preventDefault();
      insertPastedText(html, plain);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  // ===== Очистка и экспорт =====

  const clearBoard = () => {
    const c = canvasRef.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    const fw = freehandRef.current;
    fw?.getContext("2d")?.clearRect(0, 0, fw.width, fw.height);
    setShapes([]);
    setTexts([]);
    setCodes([]);
    setImages([]);
    setTables([]);
    imageCacheRef.current.clear();
    setSel(null);
    setEditingId(null);
    setClearOpen(false);
    setRasterVersion((v) => v + 1);
  };

  // Рисует весь лист в контекст: клетка, растр, фигуры, текст, блоки кода.
  // Экспорт тематический: в тёмной теме лист тёмный, «чёрный» — белым.
  const paintSheet = (ctx: CanvasRenderingContext2D, darkExp: boolean) => {
    const fw = freehandRef.current;
    if (!fw) return;
    ctx.fillStyle = darkExp ? "#0d1117" : "#ffffff";
    ctx.fillRect(0, 0, BOARD_W, BOARD_H);
    ctx.strokeStyle = darkExp ? "rgba(255,255,255,0.08)" : "rgba(15,35,95,0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = GRID; x < BOARD_W; x += GRID) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, BOARD_H);
    }
    for (let y = GRID; y < BOARD_H; y += GRID) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(BOARD_W, y + 0.5);
    }
    ctx.stroke();

    ctx.drawImage(fw, 0, 0, BOARD_W, BOARD_H);
    for (const s of shapes) strokeShape(ctx, s.mode, s.from, s.to, effectiveColor(s.color));

    // Изображения — из кэша HTMLImageElement (DOM-копии на доске рисует браузер)
    for (const im of images) {
      const el = imageCacheRef.current.get(im.id);
      if (el && el.complete && el.naturalWidth > 0) ctx.drawImage(el, im.x, im.y, im.width, im.height);
    }

    // Текст — без внутритекстового форматирования; базовый кегль из html (пт → px ×1.33)
    ctx.fillStyle = darkExp ? "#e6edf3" : "#1a1a1a";
    ctx.textBaseline = "top";
    for (const t of texts) {
      const m = t.html.match(/font-size:\s*(\d+(?:\.\d+)?)pt/);
      const base = m ? Math.round(parseFloat(m[1]) * 1.33) : 17;
      ctx.font = `${base}px system-ui, -apple-system, sans-serif`;
      const lines = wrapLines(ctx, htmlToText(t.html), t.width - 12);
      lines.forEach((line, i) => ctx.fillText(line, t.x + 6, t.y + 4 + i * (base + 5)));
    }

    // Блоки кода — тёмная подложка и моноширинный текст (кегль/жирность/высота из настроек блока)
    for (const c of codes) {
      const fs = c.fontSize ?? 13;
      const lineH = Math.round(fs * 1.55);
      const headerH = 30;
      const pad = 12;
      const lines = c.code.split("\n");
      const boxH = c.height ?? headerH + lines.length * lineH + pad;
      ctx.fillStyle = "#0d1117";
      ctx.fillRect(c.x, c.y, c.width, boxH);
      ctx.save();
      ctx.beginPath();
      ctx.rect(c.x, c.y, c.width, boxH);
      ctx.clip();
      ctx.fillStyle = "#d2a8ff";
      ctx.font = "10px system-ui, sans-serif";
      ctx.fillText("PYTHON", c.x + 12, c.y + 10);
      ctx.fillStyle = "#e6edf3";
      ctx.font = `${c.bold ? "bold " : ""}${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      lines.forEach((line, i) => ctx.fillText(line, c.x + 12, c.y + headerH + i * lineH));
      ctx.restore();
    }

    // Таблицы — заливка, сетка и текст ячеек (перенос по словам в пределах ячейки)
    for (const t of tables) {
      const colW = Array.from({ length: t.cols }, (_, i) => t.colW?.[i] ?? TABLE_CELL_W);
      const rowH = Array.from({ length: t.rows }, (_, i) => t.rowH?.[i] ?? TABLE_CELL_H);
      const W = colW.reduce((a, b) => a + b, 0);
      const H = rowH.reduce((a, b) => a + b, 0);
      ctx.fillStyle = darkExp ? "#161b22" : "#ffffff";
      ctx.fillRect(t.x, t.y, W, H);
      ctx.strokeStyle = darkExp ? "rgba(255,255,255,0.22)" : "rgba(15,35,95,0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      let cx = t.x;
      for (let i = 0; i <= t.cols; i++) {
        ctx.moveTo(cx + 0.5, t.y);
        ctx.lineTo(cx + 0.5, t.y + H);
        cx += colW[i] ?? 0;
      }
      let cy = t.y;
      for (let i = 0; i <= t.rows; i++) {
        ctx.moveTo(t.x, cy + 0.5);
        ctx.lineTo(t.x + W, cy + 0.5);
        cy += rowH[i] ?? 0;
      }
      ctx.stroke();

      const cellFont = 15;
      const lineH = 20;
      ctx.font = `${cellFont}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = darkExp ? "#e6edf3" : "#1a1a1a";
      let yOff = 0;
      for (let r = 0; r < t.rows; r++) {
        let xOff = 0;
        for (let c = 0; c < t.cols; c++) {
          const text = t.cells[r]?.[c] ?? "";
          if (text.trim()) {
            const lines = wrapLines(ctx, text, colW[c] - 12);
            ctx.save();
            ctx.beginPath();
            ctx.rect(t.x + xOff, t.y + yOff, colW[c], rowH[r]);
            ctx.clip();
            lines.forEach((line, li) => {
              const ly = t.y + yOff + 6 + li * lineH;
              if (ly + lineH < t.y + yOff + rowH[r] + lineH) ctx.fillText(line, t.x + xOff + 6, ly);
            });
            ctx.restore();
          }
          xOff += colW[c];
        }
        yOff += rowH[r];
      }
    }
  };

  const exportPng = async () => {
    // Дожидаемся загрузки всех изображений, иначе в PNG попадут без них
    await Promise.all(
      images.map(
        (im) =>
          new Promise<void>((resolve) => {
            const el = getImageEl(im);
            if (el.complete) return resolve();
            el.onload = () => resolve();
            el.onerror = () => resolve();
          }),
      ),
    );
    const out = document.createElement("canvas");
    out.width = BOARD_W;
    out.height = BOARD_H;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    paintSheet(ctx, document.documentElement.classList.contains("dark"));
    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${boardName.trim() || "doska"}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }, "image/png");
  };

  // ===== Сохранение и загрузка досок =====

  /** Снимок состояния: векторные объекты + растровый слой (dataURL) */
  const serializeBoard = () => ({
    shapes,
    texts,
    codes,
    images,
    tables,
    raster: freehandRef.current ? freehandRef.current.toDataURL("image/png") : null,
  });

  const doSave = async () => {
    const name = boardName.trim();
    if (!name || createMutation.isPending || updateMutation.isPending) return;
    const data = serializeBoard();
    try {
      if (boardId != null) {
        await updateMutation.mutateAsync({ id: boardId, name, data });
      } else {
        const { id } = await createMutation.mutateAsync({ name, data });
        setBoardId(id);
      }
      setSaveOpen(false);
    } catch {
      // Ошибка уже уходит в консоль через onError тRPC; диалог остаётся открытым
    }
  };

  // Автосохранение на сервер (служебная доска __autosave__) с дебаунсом после последнего изменения
  useEffect(() => {
    if (!hydratedRef.current) return;
    const t = setTimeout(() => {
      void (async () => {
        try {
          const data = serializeBoard();
          const id = autosaveIdRef.current;
          if (id != null) {
            await updateMutation.mutateAsync({ id, name: AUTOSAVE_NAME, data });
          } else {
            const created = await createMutation.mutateAsync({ name: AUTOSAVE_NAME, data });
            autosaveIdRef.current = created.id;
          }
        } catch {
          // сеть/сервер недоступны — следующее изменение попробует снова
        }
      })();
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, texts, codes, images, tables, rasterVersion]);

  const loadBoard = async (id: number) => {
    try {
      const row = await trpcUtils.boards.get.fetch({ id });
      let parsed: {
        shapes?: Shape[];
        texts?: TextItem[];
        codes?: CodeItem[];
        images?: ImageItem[];
        tables?: TableItem[];
        raster?: string | null;
      } = {};
      try {
        parsed = JSON.parse(row.data);
      } catch {
        parsed = {};
      }
      const sh = parsed.shapes ?? [];
      const tx = parsed.texts ?? [];
      const cd = parsed.codes ?? [];
      const ims = parsed.images ?? [];
      const tbs = parsed.tables ?? [];
      setShapes(sh);
      setTexts(tx);
      setCodes(cd);
      setImages(ims);
      setTables(tbs);
      for (const im of ims) getImageEl(im); // прогреваем кэш для экспорта PNG
      setSel(null);
      setEditingId(null);
      nextIdRef.current =
        Math.max(0, ...sh.map((s) => s.id), ...tx.map((t) => t.id), ...cd.map((c) => c.id), ...ims.map((im) => im.id), ...tbs.map((t) => t.id)) + 1;
      const fw = freehandRef.current;
      if (fw) {
        const fctx = fw.getContext("2d");
        fctx?.clearRect(0, 0, fw.width, fw.height);
        const raster = parsed.raster;
        if (raster) {
          // Ждём прорисовки растра: автосохранение должно сериализовать уже готовый слой
          await new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = () => {
              fctx?.drawImage(img, 0, 0);
              resolve();
            };
            img.onerror = () => resolve();
            img.src = raster;
          });
        }
        setRasterVersion((v) => v + 1);
      }
      if (row.name === AUTOSAVE_NAME) {
        // Служебная доска: «Сохранить доску» создаст новую именованную доску
        autosaveIdRef.current = row.id;
        setBoardId(null);
        setBoardName("");
      } else {
        setBoardId(row.id);
        setBoardName(row.name);
      }
      setBoardsOpen(false);
    } catch {
      // доска не загрузилась — остаёмся на текущей
    }
  };

  const doRename = async () => {
    const name = renameValue.trim();
    if (!name || renamingId == null || updateMutation.isPending) return;
    try {
      await updateMutation.mutateAsync({ id: renamingId, name });
      setRenamingId(null);
      if (boardId === renamingId) setBoardName(name);
    } catch {
      // оставляем режим переименования
    }
  };

  const doDelete = async () => {
    if (deleteId == null || removeMutation.isPending) return;
    const id = deleteId;
    try {
      await removeMutation.mutateAsync({ id });
      setDeleteId(null);
      if (boardId === id) setBoardId(null);
    } catch {
      // оставляем диалог подтверждения
    }
  };

  // ===== Панель инструментов =====

  const toolBtn = (active: boolean, label: string, Icon: LucideIcon, onClick: () => void, disabled = false) => (
    <Button
      variant={active ? "default" : "ghost"}
      size="icon"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className="h-9 w-9"
    >
      <Icon className="h-4 w-4" aria-hidden />
    </Button>
  );

  const divider = <div className="my-0.5 h-px w-8 bg-white/50 dark:bg-white/10" aria-hidden />;

  // В тёмной теме «чёрный» рисуется белым — подпись в палитре показывает честное имя
  const colorName = (c: (typeof COLORS)[number]) => (c.value === BLACK && dark ? "Белый" : c.label);

  const fmtBtn = (title: string, active: boolean, onClick: () => void, content: React.ReactNode) => (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={editingKind !== "text"}
      aria-pressed={active}
      aria-label={title}
      title={title}
      className={`flex h-9 w-9 items-center justify-center rounded-xl text-sm transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-white/40 dark:hover:bg-white/10"
      }`}
    >
      {content}
    </button>
  );

  return (
    <div className="flex h-[calc(100dvh-96px)] min-h-[540px] gap-3 px-3 py-4">
      {/* ===== Вертикальная панель инструментов (слева от доски) ===== */}
      <div
        data-board-toolbar
        className={`sticky top-20 z-30 flex w-fit flex-col items-center gap-1 self-start rounded-[1.75rem] px-1.5 py-2 ${LIQUID_GLASS}`}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              aria-label="Действия с доской"
              title="Действия с доской: сохранить, мои доски, PNG, очистить"
            >
              <Menu className="h-4 w-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={8}>
            <DropdownMenuItem
              onSelect={() => {
                if (!boardName.trim()) setBoardName(`Доска ${new Date().toLocaleDateString("ru-RU")}`);
                setSaveOpen(true);
              }}
            >
              <Save className="h-4 w-4" aria-hidden />
              Сохранить доску
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setBoardsOpen(true)}>
              <FolderOpen className="h-4 w-4" aria-hidden />
              Мои доски
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void exportPng()}>
              <Download className="h-4 w-4" aria-hidden />
              Сохранить PNG
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => setClearOpen(true)}
              className="text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
              Очистить
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {divider}
        <div className="flex flex-col items-center gap-1">
          {toolBtn(tool === "select", "Выделение (клик — выбрать, drag — переместить, двойной клик по тексту/коду — правка)", MousePointer2, () => setTool("select"))}
        {toolBtn(tool === "hand", "Ладонь (drag — перемещение по доске)", Hand, () => setTool("hand"))}
        {/* Маркер: толщина линии — внутри кнопки (меню), выбор толщины включает маркер */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant={tool === "draw" ? "default" : "ghost"}
              size="icon"
              className="h-9 w-9"
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Маркер"
              title={`Маркер (толщина линии ${markerWidth} px)`}
            >
              <PenLine className="h-4 w-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={8}>
            {MARKER_WIDTHS.map((w) => (
              <DropdownMenuItem
                key={w}
                onSelect={() => {
                  setMarkerWidth(w);
                  setTool("draw");
                }}
              >
                {w} px
                {markerWidth === w && <Check className="ml-auto h-4 w-4" aria-hidden />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {toolBtn(tool === "erase", "Ластик (клик по фигуре, тексту, коду или изображению удаляет объект целиком)", Eraser, () => setTool("erase"))}
        </div>
        {divider}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant={SHAPE_TOOLS.has(tool) ? "default" : "ghost"}
              size="icon"
              className="h-9 w-9"
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Фигуры"
              title="Фигуры (прямоугольник, овал, линия, стрелка)"
            >
              {(() => {
                const cur = SHAPES.find((s) => s.mode === tool);
                const Icon = cur ? cur.icon : Square;
                return <Icon className="h-4 w-4" aria-hidden />;
              })()}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={8}>
            {SHAPES.map(({ mode, label, icon: Icon }) => (
              <DropdownMenuItem key={mode} onSelect={() => setTool(mode)}>
                <Icon className="h-4 w-4" aria-hidden />
                {label}
                {tool === mode && <Check className="ml-auto h-4 w-4" aria-hidden />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {divider}
        <div className="flex flex-col items-center gap-1">
        {toolBtn(tool === "text", "Текст (клик по доске — создать блок, двойной клик — правка)", Type, () => setTool("text"))}
        {/* Таблица: сетка выбора размера до 10×10, вставка — в центр видимой области */}
        <DropdownMenu open={tableMenuOpen} onOpenChange={setTableMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Таблица"
              title="Таблица (до 10 строк × 10 столбцов)"
            >
              <Table className="h-4 w-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          {/* Авто-фокус на триггер при закрытии меню отключаем: он крадёт фокус у только что
              вставленной таблицы (редактируемая ячейка теряет фокус → мгновенный коммит и удаление) */}
          <DropdownMenuContent side="right" align="start" sideOffset={8} onCloseAutoFocus={(e) => e.preventDefault()}>
            <TableSizePicker
              onPick={(r, c) => {
                setTableMenuOpen(false);
                createTable(r, c);
              }}
            />
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
        {divider}
        <div className="flex flex-col items-center gap-1">
        {fmtBtn("Жирный", fmt.b, () => execFmt("bold"), <Bold className="h-4 w-4" aria-hidden />)}
        {fmtBtn("Курсив", fmt.i, () => execFmt("italic"), <Italic className="h-4 w-4" aria-hidden />)}
        {fmtBtn("Подчёркивание", fmt.u, () => execFmt("underline"), <Underline className="h-4 w-4" aria-hidden />)}
        </div>
        <PtDropdown value={fontPt} options={TEXT_PT_SIZES} label="Размер шрифта (пт)" disabled={editingKind !== "text"} onPick={applyFontPt} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Цвет"
              title="Цвет"
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-all duration-200 ${
                editingKind !== "text" ? "bg-primary/15 ring-1 ring-primary/40" : "hover:bg-white/40 dark:hover:bg-white/10"
              }`}
            >
              <span
                className="size-5 rounded-full shadow-[inset_0_1px_1px_rgb(255_255_255/0.5)]"
                style={{ backgroundColor: effectiveColor(color) }}
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={8}>
            {COLORS.map((c) => (
              <DropdownMenuItem
                key={c.value}
                onSelect={() => {
                  if (editingKind === "text") execFmt("foreColor", c.value);
                  else {
                    setColor(c.value);
                    setTool("draw"); // выбор цвета сразу включает маркер
                  }
                }}
              >
                <span
                  className="size-4 shrink-0 rounded-full shadow-[inset_0_1px_1px_rgb(255_255_255/0.5)]"
                  style={{ backgroundColor: effectiveColor(c.value) }}
                />
                {editingKind === "text" ? `Цвет текста: ${colorName(c)}` : colorName(c)}
                {editingKind !== "text" && color === c.value && <Check className="ml-auto h-4 w-4" aria-hidden />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {divider}
        {/* Блок кода — под кнопкой цвета; все инструменты кода — под его кнопкой */}
        {toolBtn(tool === "code", "Блок кода Python (клик по доске — создать, двойной клик — правка)", Code2, () => setTool("code"))}
        {sel?.kind === "code" &&
          (() => {
            const c = codes.find((x) => x.id === sel.id);
            if (!c) return null;
            return (
              <>
                <PtDropdown
                  value={c.fontSize ?? 13}
                  options={CODE_FONT_SIZES}
                  suffix="px"
                  label="Размер шрифта кода (px)"
                  onPick={(fs) => setCodes((prev) => prev.map((x) => (x.id === c.id ? { ...x, fontSize: fs } : x)))}
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setCodes((prev) => prev.map((x) => (x.id === c.id ? { ...x, bold: !x.bold } : x)))}
                  aria-pressed={c.bold ?? false}
                  aria-label="Полужирный шрифт кода"
                  title="Полужирный шрифт кода"
                  className={`flex h-9 w-9 items-center justify-center rounded-xl text-sm transition-all duration-200 ${
                    c.bold ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-white/40 dark:hover:bg-white/10"
                  }`}
                >
                  <Bold className="h-4 w-4" aria-hidden />
                </button>
              </>
            );
          })()}
      </div>

      {/* ===== Область доски ===== */}
      <div className="glass min-w-0 flex-1 rounded-3xl p-2">
        <div
          ref={scrollRef}
          className="h-full min-h-[440px] overflow-hidden rounded-2xl"
          onWheel={(e) => {
            // Скрытые бегунки: скролл колесом и тачпадом работает программно
            const sc = scrollRef.current;
            if (!sc) return;
            sc.scrollLeft += e.deltaX;
            sc.scrollTop += e.deltaY;
          }}
        >
          <div ref={boardRef} className="board-sheet relative" style={{ width: BOARD_W, height: BOARD_H }}>
            <canvas
              ref={canvasRef}
              className="absolute left-0 top-0"
              style={{
                touchAction: "none",
                cursor:
                  tool === "select"
                    ? (cursorOverride ?? "default")
                    : tool === "hand"
                      ? "grab"
                      : tool === "text"
                        ? "text"
                        : "crosshair",
              }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              aria-label="Доска: холст для рисования"
            />
            {images.map((im) => (
              <BoardImage
                key={im.id}
                item={im}
                selected={sel?.kind === "image" && sel.id === im.id}
                interactive={tool === "select"}
                onDragDown={onItemDown("image", im)}
                onDragMove={onItemMove}
                onDragUp={onItemUp}
                onResizeDown={onImgResizeDown}
                onResizeMove={onImgResizeMove}
                onResizeUp={onImgResizeUp}
              />
            ))}
            {texts.map((t) => (
              <BoardText
                key={t.id}
                item={t}
                editing={editingId === t.id}
                selected={sel?.kind === "text" && sel.id === t.id}
                interactive={tool === "select" || editingId === t.id}
                onStartEdit={() => startEdit("text", t.id)}
                selectAllRef={selectAllRef}
                onDragDown={onItemDown("text", t)}
                onDragMove={onItemMove}
                onDragUp={onItemUp}
                onInput={(html) => setTexts((prev) => prev.map((x) => (x.id === t.id ? { ...x, html } : x)))}
                onCommit={commitText}
              />
            ))}
            {codes.map((c) => (
              <BoardCode
                key={c.id}
                item={c}
                editing={editingId === c.id}
                selected={sel?.kind === "code" && sel.id === c.id}
                interactive={tool === "select" || editingId === c.id}
                onStartEdit={() => startEdit("code", c.id)}
                selectAllRef={selectAllRef}
                onDragDown={onItemDown("code", c)}
                onDragMove={onItemMove}
                onDragUp={onItemUp}
                onResizeDown={onResizeDown}
                onResizeMove={onResizeMove}
                onResizeUp={onResizeUp}
                onChange={(code) => setCodes((prev) => prev.map((x) => (x.id === c.id ? { ...x, code } : x)))}
                onCommit={commitCode}
              />
            ))}
            {tables.map((t) => (
              <BoardTable
                key={t.id}
                item={t}
                editing={editingId === t.id}
                selected={sel?.kind === "table" && sel.id === t.id}
                interactive={tool === "select" || editingId === t.id}
                selectAllRef={selectAllRef}
                editCellRef={editCellRef}
                onStartEdit={(r, c) => startEditTableCell(t.id, r, c)}
                onDragDown={onItemDown("table", t)}
                onDragMove={onItemMove}
                onDragUp={onItemUp}
                onCellInput={(r, c, text) => onTableCellInput(t.id, r, c, text)}
                onCommit={commitTable}
                onResizeColumn={(c, w) => onTableColumnResize(t.id, c, w)}
                onResizeRow={(r, h) => onTableRowResize(t.id, r, h)}
              />
            ))}
          </div>
        </div>
      </div>

      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Очистить доску?</AlertDialogTitle>
            <AlertDialogDescription>
              Все рисунки, фигуры, текстовые блоки, блоки кода и изображения будут удалены без возможности
              восстановления.
              Сохранённая в базе доска не изменится, пока вы не сохраните её повторно.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={clearBoard}>Очистить</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== Диалог сохранения доски ===== */}
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{boardId != null ? "Сохранить изменения доски" : "Сохранить доску"}</DialogTitle>
            <DialogDescription>
              Введите название: доска сохранится на сервере вместе со всеми рисунками, текстом, блоками кода и
              изображениями.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={boardName}
            onChange={(e) => setBoardName(e.target.value)}
            placeholder="Например: Разбор задачи 12"
            maxLength={255}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter") doSave();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveOpen(false)}>
              Отмена
            </Button>
            <Button onClick={doSave} disabled={!boardName.trim() || createMutation.isPending || updateMutation.isPending}>
              {createMutation.isPending || updateMutation.isPending ? "Сохранение…" : "Сохранить"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== Диалог «Мои доски» ===== */}
      <Dialog open={boardsOpen} onOpenChange={setBoardsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Мои доски</DialogTitle>
            <DialogDescription>Сохранённые доски доступны из любого браузера.</DialogDescription>
          </DialogHeader>
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {boardsList.isLoading && <p className="py-4 text-center text-sm text-muted-foreground">Загрузка…</p>}
            {!boardsList.isLoading && (boardsList.data?.filter((b) => b.name !== AUTOSAVE_NAME).length ?? 0) === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">Пока нет сохранённых досок.</p>
            )}
            {boardsList.data?.filter((b) => b.name !== AUTOSAVE_NAME).map((b) => (
              <div key={b.id} className="flex items-center gap-2 rounded-xl border px-3 py-2">
                {renamingId === b.id ? (
                  <>
                    <Input
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      maxLength={255}
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === "Enter") doRename();
                        if (e.key === "Escape") setRenamingId(null);
                      }}
                    />
                    <Button size="icon" variant="ghost" onClick={doRename} disabled={!renameValue.trim()} title="Сохранить название" aria-label="Сохранить название">
                      <Check className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button size="icon" variant="ghost" onClick={() => setRenamingId(null)} title="Отмена" aria-label="Отмена">
                      <X className="h-4 w-4" aria-hidden />
                    </Button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => loadBoard(b.id)}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                      title="Открыть доску"
                    >
                      <span className={`block truncate text-sm ${b.id === boardId ? "font-semibold text-primary" : ""}`}>
                        {b.name}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {new Date(b.updatedAt).toLocaleString("ru-RU")}
                        {b.id === boardId ? " · открыта сейчас" : ""}
                      </span>
                    </button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => {
                        setRenamingId(b.id);
                        setRenameValue(b.name);
                      }}
                      title="Переименовать"
                      aria-label="Переименовать"
                    >
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button size="icon" variant="ghost" onClick={() => setDeleteId(b.id)} title="Удалить" aria-label="Удалить">
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ===== Подтверждение удаления доски ===== */}
      <AlertDialog open={deleteId != null} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить доску?</AlertDialogTitle>
            <AlertDialogDescription>
              Сохранённая доска будет удалена без возможности восстановления.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={doDelete}>Удалить</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
