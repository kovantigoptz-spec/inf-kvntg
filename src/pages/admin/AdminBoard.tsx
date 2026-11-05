import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import {
  MousePointer2,
  PenLine,
  Eraser,
  Square,
  Circle,
  Minus,
  MoveUpRight,
  Type,
  Code2,
  Bold,
  Italic,
  Underline,
  Trash2,
  Download,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { highlightPython } from "@/lib/pythonHighlight";

type Point = { x: number; y: number };
type ShapeMode = "rect" | "ellipse" | "line" | "arrow";
type Tool = "select" | "draw" | "erase" | ShapeMode | "text" | "code";

type Shape = { id: number; mode: ShapeMode; from: Point; to: Point; color: string };
type TextItem = { id: number; x: number; y: number; width: number; html: string };
type CodeItem = { id: number; x: number; y: number; width: number; code: string };

type Sel = { kind: "shape" | "text" | "code"; id: number } | null;

type Clip =
  | { kind: "shape"; shape: Shape }
  | { kind: "text"; item: TextItem }
  | { kind: "code"; item: CodeItem };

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

const BOARD_W = 2400;
const BOARD_H = 1600;
const GRID = 24;
const MARKER_WIDTH = 4;
const ERASER_WIDTH = 28;
const TEXT_W = 320;
const CODE_W = 440;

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
  onResizeDown: (e: React.PointerEvent<HTMLDivElement>, id: number, startWidth: number, itemX: number) => void;
  onResizeMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onChange: (code: string) => void;
  onCommit: (id: number, code: string) => void;
}) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const focusedRef = useRef(false);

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
        <span className="text-[11px] text-[#8b949e]">двойной клик — правка · правый край — ширина</span>
      )}
      {editing && <span className="text-[11px] text-[#8b949e]">Esc — готово</span>}
    </div>
  );

  if (editing) {
    return (
      <div
        className={`${shell} outline outline-2 outline-[#0055ff]`}
        style={{ left: item.x, top: item.y, width: item.width }}
      >
        {header}
        <textarea
          ref={taRef}
          data-board-edit="code"
          data-board-item={`code-${item.id}`}
          className="w-full resize-none bg-transparent px-3 pb-3 pt-1.5 font-mono text-[13px] leading-[1.55] text-[#e6edf3] outline-none"
          rows={Math.max(4, item.code.split("\n").length + 1)}
          spellCheck={false}
          value={item.code}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.blur();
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
    );
  }

  return (
    <div
      data-board-item={`code-${item.id}`}
      className={`${shell} ${interactive ? ring : ""}`}
      style={{ left: item.x, top: item.y, width: item.width, pointerEvents: interactive ? "auto" : "none" }}
      onPointerDown={onDragDown}
      onPointerMove={onDragMove}
      onPointerUp={onDragUp}
      onDoubleClick={(e) => {
        e.preventDefault();
        onStartEdit();
      }}
    >
      {header}
      <pre className="overflow-visible whitespace-pre-wrap px-3 pb-3 pt-1.5 font-mono text-[13px] leading-[1.55]">
        <code>{highlightPython(item.code)}</code>
      </pre>
      {selected && (
        <div
          role="separator"
          aria-label="Изменить ширину"
          title="Изменить ширину"
          className="absolute -right-1.5 top-1/2 h-12 w-3 -translate-y-1/2 cursor-ew-resize rounded-full bg-[#0055ff]"
          style={{ pointerEvents: "auto" }}
          onPointerDown={(e) => onResizeDown(e, item.id, item.width, item.x)}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
        />
      )}
    </div>
  );
}

// ===== Страница доски =====

export default function AdminBoard() {
  const [tool, setTool] = useState<Tool>("draw");
  const [color, setColor] = useState<string>(COLORS[1].value);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [texts, setTexts] = useState<TextItem[]>([]);
  const [codes, setCodes] = useState<CodeItem[]>([]);
  const [sel, setSel] = useState<Sel>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [rasterVersion, setRasterVersion] = useState(0);
  const [clearOpen, setClearOpen] = useState(false);
  const [fmt, setFmt] = useState({ b: false, i: false, u: false, size: "3" });

  const boardRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const freehandRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<Point | null>(null);
  const startRef = useRef<Point | null>(null);
  const snapshotRef = useRef<ImageData | null>(null);
  const dragShapeRef = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const dragItemRef = useRef<{ kind: "text" | "code"; id: number; dx: number; dy: number } | null>(null);
  const resizeRef = useRef<{ id: number; startX: number; startW: number; itemX: number } | null>(null);
  const clipboardRef = useRef<Clip | null>(null);
  const pasteCountRef = useRef(0);
  const nextIdRef = useRef(1);
  const selectAllRef = useRef(false);

  const dpr = () => window.devicePixelRatio || 1;
  const editingKind: "text" | "code" | null = texts.some((t) => t.id === editingId)
    ? "text"
    : codes.some((c) => c.id === editingId)
      ? "code"
      : null;

  // Первичная настройка холстов: фиксированный размер листа с учётом dpr
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const d = window.devicePixelRatio || 1;
    c.width = BOARD_W * d;
    c.height = BOARD_H * d;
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
    const d = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.save();
    ctx.scale(d, d);
    ctx.drawImage(fw, 0, 0, BOARD_W, BOARD_H);
    for (const s of shapes) strokeShape(ctx, s.mode, s.from, s.to, s.color);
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
      for (const [hx, hy] of [
        [x0 - 6, y0 - 6],
        [x0 + w + 6, y0 - 6],
        [x0 - 6, y0 + h + 6],
        [x0 + w + 6, y0 + h + 6],
      ]) {
        ctx.fillRect(hx - 3.5, hy - 3.5, 7, 7);
        ctx.strokeRect(hx - 3.5, hy - 3.5, 7, 7);
      }
    }
    ctx.restore();
  }, [shapes, sel, rasterVersion]);

  const getPos = (e: React.PointerEvent): Point => {
    const rect = boardRef.current?.getBoundingClientRect();
    return rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : { x: 0, y: 0 };
  };

  // Попадание в текст/код по реальным границам DOM (для ластика)
  const hitTestItems = (p: Point): { kind: "text" | "code"; id: number } | null => {
    const board = boardRef.current;
    if (!board) return null;
    const b = board.getBoundingClientRect();
    const px = b.left + p.x;
    const py = b.top + p.y;
    for (const kind of ["code", "text"] as const) {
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

  const removeItem = useCallback((kind: "shape" | "text" | "code", id: number) => {
    if (kind === "shape") setShapes((prev) => prev.filter((s) => s.id !== id));
    if (kind === "text") setTexts((prev) => prev.filter((t) => t.id !== id));
    if (kind === "code") setCodes((prev) => prev.filter((c) => c.id !== id));
    setSel((prev) => (prev && prev.id === id && prev.kind === kind ? null : prev));
    setEditingId((prev) => (prev === id ? null : prev));
  }, []);

  const applyBrush = (ctx: CanvasRenderingContext2D) => {
    const d = dpr();
    ctx.globalCompositeOperation = tool === "erase" ? "destination-out" : "source-over";
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = (tool === "erase" ? ERASER_WIDTH : MARKER_WIDTH) * d;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash([]);
  };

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

  // ===== Указатель по холсту =====

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const pos = getPos(e);

    if (tool === "text") {
      createText(pos);
      return;
    }
    if (tool === "code") {
      createCode(pos);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === "select") {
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
    lastRef.current = { x: pos.x * dpr(), y: pos.y * dpr() };
    startRef.current = pos;

    if (SHAPE_TOOLS.has(tool)) {
      const ctx = e.currentTarget.getContext("2d");
      if (!ctx) return;
      snapshotRef.current = ctx.getImageData(0, 0, e.currentTarget.width, e.currentTarget.height);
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
    fctx.arc(pos.x * dpr(), pos.y * dpr(), (tool === "erase" ? ERASER_WIDTH : MARKER_WIDTH) * dpr() * 0.5, 0, Math.PI * 2);
    fctx.fill();
    setRasterVersion((v) => v + 1);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getPos(e);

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

    if (SHAPE_TOOLS.has(tool) && snapshotRef.current && startRef.current) {
      const ctx = e.currentTarget.getContext("2d");
      if (!ctx) return;
      const d = dpr();
      ctx.putImageData(snapshotRef.current, 0, 0);
      ctx.save();
      ctx.scale(d, d);
      ctx.setLineDash([8, 6]);
      strokeShape(ctx, tool as ShapeMode, startRef.current, pos, color);
      ctx.restore();
      lastRef.current = { x: pos.x * d, y: pos.y * d };
      return;
    }

    const fw = freehandRef.current;
    const fctx = fw?.getContext("2d");
    if (!fctx) return;
    applyBrush(fctx);
    fctx.beginPath();
    fctx.moveTo(lastRef.current.x, lastRef.current.y);
    fctx.lineTo(pos.x * dpr(), pos.y * dpr());
    fctx.stroke();
    lastRef.current = { x: pos.x * dpr(), y: pos.y * dpr() };
    setRasterVersion((v) => v + 1);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === "select") {
      dragShapeRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }

    if (drawingRef.current && SHAPE_TOOLS.has(tool) && snapshotRef.current && startRef.current) {
      const ctx = e.currentTarget.getContext("2d");
      const pos = getPos(e);
      const from = startRef.current;
      const mode = tool as ShapeMode;
      if (ctx) {
        const d = dpr();
        ctx.putImageData(snapshotRef.current, 0, 0);
        ctx.save();
        ctx.scale(d, d);
        strokeShape(ctx, mode, from, pos, color);
        ctx.restore();
      }
      const id = nextIdRef.current++;
      setShapes((prev) => [...prev, { id, mode, from, to: pos, color }]);
      setSel({ kind: "shape", id });
      setTool("select");
    }

    if (drawingRef.current && !SHAPE_TOOLS.has(tool)) {
      setRasterVersion((v) => v + 1);
    }

    drawingRef.current = false;
    lastRef.current = null;
    startRef.current = null;
    snapshotRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // ===== Перенос текстовых/кодовых блоков =====

  const onItemDown = (kind: "text" | "code", item: { id: number; x: number; y: number }) =>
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
    } else {
      setCodes((prev) => prev.map((c) => (c.id === drag.id ? { ...c, x: nx, y: ny } : c)));
    }
  };

  const onItemUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragItemRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onResizeDown =
    (e: React.PointerEvent<HTMLDivElement>, id: number, startWidth: number, itemX: number) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      resizeRef.current = { id, startX: getPos(e).x, startW: startWidth, itemX };
    };

  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rz = resizeRef.current;
    if (!rz) return;
    const pos = getPos(e);
    const width = Math.max(240, Math.min(rz.startW + (pos.x - rz.startX), BOARD_W - rz.itemX - 12));
    setCodes((prev) => prev.map((c) => (c.id === rz.id ? { ...c, width } : c)));
  };

  const onResizeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    resizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // ===== Правка текстовых/кодовых блоков =====

  const startEdit = (kind: "text" | "code", id: number) => {
    setSel({ kind, id });
    setEditingId(id);
  };

  const commitText = (id: number, html: string, text: string) => {
    setEditingId(null);
    if (!text.trim()) setTexts((prev) => prev.filter((t) => t.id !== id));
  };

  const commitCode = (id: number, code: string) => {
    setEditingId(null);
    if (!code.trim()) setCodes((prev) => prev.filter((c) => c.id !== id));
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
    const c = codes.find((x) => x.id === sel.id);
    return c ? { kind: "code", item: c } : null;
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
    } else {
      const c = clip.item;
      setCodes((prev) => [
        ...prev,
        { ...c, id, x: Math.min(c.x + off, BOARD_W - c.width - 8), y: Math.min(c.y + off, BOARD_H - 40) },
      ]);
      setSel({ kind: "code", id });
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
        e.preventDefault();
        pasteClip();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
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
    setSel(null);
    setEditingId(null);
    setClearOpen(false);
    setRasterVersion((v) => v + 1);
  };

  const exportPng = () => {
    const fw = freehandRef.current;
    if (!fw) return;
    const S = 2; // экспорт в 2x для чёткости
    const out = document.createElement("canvas");
    out.width = BOARD_W * S;
    out.height = BOARD_H * S;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    // Лист и клетка (всегда светлый лист)
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.save();
    ctx.scale(S, S);
    ctx.strokeStyle = "rgba(15,35,95,0.09)";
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
    for (const s of shapes) strokeShape(ctx, s.mode, s.from, s.to, s.color);

    // Текст — экспортируется без форматирования
    ctx.fillStyle = "#1a1a1a";
    ctx.font = "17px system-ui, -apple-system, sans-serif";
    ctx.textBaseline = "top";
    for (const t of texts) {
      const lines = wrapLines(ctx, htmlToText(t.html), t.width - 12);
      lines.forEach((line, i) => ctx.fillText(line, t.x + 6, t.y + 4 + i * 22));
    }

    // Блоки кода — тёмная подложка и моноширинный текст
    for (const c of codes) {
      const lineH = 20;
      const headerH = 30;
      const pad = 12;
      const lines = c.code.split("\n");
      ctx.fillStyle = "#0d1117";
      ctx.fillRect(c.x, c.y, c.width, headerH + lines.length * lineH + pad);
      ctx.fillStyle = "#d2a8ff";
      ctx.font = "10px system-ui, sans-serif";
      ctx.fillText("PYTHON", c.x + 12, c.y + 10);
      ctx.fillStyle = "#e6edf3";
      ctx.font = "13px ui-monospace, SFMono-Regular, Menlo, monospace";
      lines.forEach((line, i) => ctx.fillText(line, c.x + 12, c.y + headerH + i * lineH));
    }
    ctx.restore();

    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "doska.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }, "image/png");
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

  const divider = <div className="mx-1 h-6 w-px bg-white/50 dark:bg-white/10" aria-hidden />;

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

  const sizeBtn = (title: string, content: string, size: string) =>
    fmtBtn(title, fmt.size === size, () => execFmt("fontSize", size), content);

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Доска</h1>
          <p className="text-sm text-muted-foreground">
            Инструменты рисования, текст с форматированием и блоки кода Python. Содержимое доски не сохраняется между
            визитами.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={exportPng} title="Сохранить доску как PNG (текст — без форматирования)">
            <Download className="h-4 w-4 sm:mr-1" aria-hidden /> <span className="hidden sm:inline">Сохранить PNG</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setClearOpen(true)}>
            <Trash2 className="h-4 w-4 sm:mr-1" aria-hidden /> <span className="hidden sm:inline">Очистить</span>
          </Button>
        </div>
      </div>

      <div className={`sticky top-20 z-30 mb-4 flex w-fit max-w-full flex-wrap items-center gap-1 rounded-[1.75rem] px-2 py-1.5 ${LIQUID_GLASS}`}>
        {toolBtn(tool === "select", "Выделение (клик — выбрать, drag — переместить, двойной клик по тексту/коду — правка)", MousePointer2, () => setTool("select"))}
        {toolBtn(tool === "draw", "Маркер", PenLine, () => setTool("draw"))}
        {toolBtn(tool === "erase", "Ластик (клик по фигуре, тексту или коду удаляет объект целиком)", Eraser, () => setTool("erase"))}
        {divider}
        {SHAPES.map(({ mode, label, icon }) => (
          <span key={mode}>{toolBtn(tool === mode, label, icon, () => setTool(mode))}</span>
        ))}
        {divider}
        {toolBtn(tool === "text", "Текст (клик по доске — создать блок, двойной клик — правка)", Type, () => setTool("text"))}
        {toolBtn(tool === "code", "Блок кода Python (клик по доске — создать, двойной клик — правка)", Code2, () => setTool("code"))}
        {divider}
        {fmtBtn("Жирный", fmt.b, () => execFmt("bold"), <Bold className="h-4 w-4" aria-hidden />)}
        {fmtBtn("Курсив", fmt.i, () => execFmt("italic"), <Italic className="h-4 w-4" aria-hidden />)}
        {fmtBtn("Подчёркивание", fmt.u, () => execFmt("underline"), <Underline className="h-4 w-4" aria-hidden />)}
        {sizeBtn("Размер шрифта: мелкий", "S", "2")}
        {sizeBtn("Размер шрифта: обычный", "M", "3")}
        {sizeBtn("Размер шрифта: крупный", "L", "5")}
        {sizeBtn("Размер шрифта: очень крупный", "XL", "7")}
        <div className="flex items-center gap-1" role="group" aria-label="Цвет">
          {COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (editingKind === "text") execFmt("foreColor", c.value);
                else setColor(c.value);
              }}
              aria-label={editingKind === "text" ? `Цвет текста: ${c.label}` : c.label}
              title={editingKind === "text" ? `Цвет текста: ${c.label}` : c.label}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-all duration-200 ${
                editingKind !== "text" && color === c.value ? "bg-primary/15 ring-1 ring-primary/40" : "hover:bg-white/40 dark:hover:bg-white/10"
              }`}
            >
              <span
                className="size-4 rounded-full shadow-[inset_0_1px_1px_rgb(255_255_255/0.5)]"
                style={{ backgroundColor: c.value }}
              />
            </button>
          ))}
        </div>
      </div>

      {sel && (
        <div className={`mb-4 w-fit rounded-full px-4 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 ${LIQUID_GLASS}`}>
          Ctrl+C — копировать · Ctrl+X — вырезать · Ctrl+V — вставить · Delete — удалить · двойной клик — правка · Esc
          — снять выделение
        </div>
      )}

      <div className="glass rounded-3xl p-2">
        <div className="max-h-[calc(100dvh-360px)] min-h-[440px] overflow-auto rounded-2xl">
          <div ref={boardRef} className="board-sheet relative" style={{ width: BOARD_W, height: BOARD_H }}>
            <canvas
              ref={canvasRef}
              className="absolute left-0 top-0"
              style={{
                touchAction: "none",
                cursor: tool === "select" ? "default" : tool === "text" ? "text" : "crosshair",
              }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              aria-label="Доска: холст для рисования"
            />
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
          </div>
        </div>
      </div>

      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Очистить доску?</AlertDialogTitle>
            <AlertDialogDescription>
              Все рисунки, фигуры, текстовые блоки и блоки кода будут удалены без возможности восстановления.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={clearBoard}>Очистить</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
