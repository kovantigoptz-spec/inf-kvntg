import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  PenLine,
  Eraser,
  X,
  Square,
  Circle,
  Minus,
  MoveUpRight,
  MousePointer2,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";

type ShapeMode = "rect" | "ellipse" | "line" | "arrow";
type Mode = "select" | "draw" | "erase" | ShapeMode;

// Палитра: чёрный, красный, жёлтый, зелёный, синий
const COLORS = [
  { value: "#1a1a1a", label: "Чёрный" },
  { value: "#e7000b", label: "Красный" },
  { value: "#ffd500", label: "Жёлтый" },
  { value: "#00a63e", label: "Зелёный" },
  { value: "#0055ff", label: "Синий" },
] as const;

const MARKER_WIDTH = 4;
const ERASER_WIDTH = 28;

// Геометрические фигуры: только иконки, без подписей
const SHAPES: { mode: ShapeMode; label: string; icon: LucideIcon }[] = [
  { mode: "rect", label: "Прямоугольник", icon: Square },
  { mode: "ellipse", label: "Круг / овал", icon: Circle },
  { mode: "line", label: "Прямая линия", icon: Minus },
  { mode: "arrow", label: "Стрелка", icon: MoveUpRight },
];

const SHAPE_MODES = new Set<Mode>(["rect", "ellipse", "line", "arrow"]);

// Liquid Glass (iOS): полупрозрачный материал с сильным блюром,
// бликом сверху и мягкой внутренней подсветкой краёв
const LIQUID_GLASS =
  "border border-white/60 bg-white/45 shadow-[inset_0_1px_0_rgb(255_255_255/0.8),inset_0_-1px_0_rgb(255_255_255/0.25),0_18px_50px_-12px_rgb(15_35_95/0.35)] " +
  "backdrop-blur-2xl backdrop-saturate-150 dark:border-white/15 dark:bg-white/10 " +
  "dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.2),inset_0_-1px_0_rgb(255_255_255/0.05),0_18px_50px_-12px_rgb(0_0_0/0.6)]";

type Point = { x: number; y: number };

type Shape = {
  id: number;
  mode: ShapeMode;
  from: Point;
  to: Point;
  color: string;
};

/** Рисует фигуру от точки старта к точке текущей (drag-превью или финальный штрих) */
function strokeShape(
  ctx: CanvasRenderingContext2D,
  mode: ShapeMode,
  from: Point,
  to: Point,
  color: string,
) {
  const x0 = Math.min(from.x, to.x);
  const y0 = Math.min(from.y, to.y);
  const w = Math.abs(to.x - from.x);
  const h = Math.abs(to.y - from.y);

  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = MARKER_WIDTH;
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
    // line / arrow — прямая от точки старта к точке отпускания
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    if (mode === "arrow") {
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      const head = 14;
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

/** Попадание указателя в фигуру (проверка сверху вниз — последняя нарисованная первой) */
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

/**
 * Режим «рисования» поверх интерфейса: кнопка в карточке включает полноэкранный
 * холст, в правом верхнем углу — узкая вертикальная панель в стиле Liquid Glass.
 * Слои: растровый (маркер/ластик, offscreen-канвас) + векторный (фигуры как
 * объекты — их можно выделять (инструмент «Выделение»), перемещать, копировать
 * Ctrl+C, вырезать Ctrl+X, вставлять Ctrl+V, удалять Delete. При смене clearToken
 * (новое задание в варианте) холст очищается.
 */
export function DrawingOverlay({ clearToken }: { clearToken?: number | string }) {
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState<Mode>("draw");
  const [color, setColor] = useState<string>(COLORS[1].value);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [rasterVersion, setRasterVersion] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const freehandRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<Point | null>(null);
  const startRef = useRef<Point | null>(null);
  const snapshotRef = useRef<ImageData | null>(null);
  const dragRef = useRef<{ id: number; dx: number; dy: number; moved: boolean } | null>(null);
  const clipboardRef = useRef<Shape | null>(null);
  const pasteCountRef = useRef(0);
  const nextIdRef = useRef(1);
  const firstTokenRef = useRef(true);

  const dpr = () => window.devicePixelRatio || 1;

  const clear = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    const fw = freehandRef.current;
    const fctx = fw?.getContext("2d");
    if (fw && fctx) fctx.clearRect(0, 0, fw.width, fw.height);
    setShapes([]);
    setSelectedId(null);
  }, []);

  // Растровый слой (маркер/ластик) живёт на отдельном offscreen-канвасе,
  // чтобы векторные фигуры можно было перерисовывать поверх него
  useEffect(() => {
    if (!freehandRef.current) freehandRef.current = document.createElement("canvas");
  }, []);

  // Подгоняем размер обоих холстов под окно, сохраняя нарисованное
  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      const d = dpr();
      const snapshotCanvas = (c: HTMLCanvasElement) => {
        const ctx = c.getContext("2d");
        return ctx && c.width > 0 ? ctx.getImageData(0, 0, c.width, c.height) : null;
      };
      const mainSnap = snapshotCanvas(canvas);
      const fw = freehandRef.current;
      const fwSnap = fw ? snapshotCanvas(fw) : null;

      canvas.width = Math.round(window.innerWidth * d);
      canvas.height = Math.round(window.innerHeight * d);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      if (fw) {
        fw.width = canvas.width;
        fw.height = canvas.height;
      }

      if (mainSnap) canvas.getContext("2d")?.putImageData(mainSnap, 0, 0);
      if (fw && fwSnap) fw.getContext("2d")?.putImageData(fwSnap, 0, 0);
      setRasterVersion((v) => v + 1);
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [enabled]);

  // Полная перерисовка: растровый слой → фигуры → рамка выделения
  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const fw = freehandRef.current;
    if (!canvas || !ctx || !fw) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(fw, 0, 0);

    for (const s of shapes) strokeShape(ctx, s.mode, s.from, s.to, s.color);

    const selected = shapes.find((s) => s.id === selectedId);
    if (selected) {
      const d = dpr();
      const x0 = Math.min(selected.from.x, selected.to.x);
      const y0 = Math.min(selected.from.y, selected.to.y);
      const w = Math.abs(selected.to.x - selected.from.x);
      const h = Math.abs(selected.to.y - selected.from.y);
      const pad = 6 * d;
      ctx.save();
      ctx.setLineDash([6 * d, 4 * d]);
      ctx.strokeStyle = "#0055ff";
      ctx.lineWidth = 1.5 * d;
      ctx.strokeRect(x0 - pad, y0 - pad, w + pad * 2, h + pad * 2);
      ctx.setLineDash([]);
      // Ручки по углам рамки
      const handle = 7 * d;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#0055ff";
      ctx.lineWidth = 1.5 * d;
      for (const [hx, hy] of [
        [x0 - pad, y0 - pad],
        [x0 + w + pad, y0 - pad],
        [x0 - pad, y0 + h + pad],
        [x0 + w + pad, y0 + h + pad],
      ]) {
        ctx.fillRect(hx - handle / 2, hy - handle / 2, handle, handle);
        ctx.strokeRect(hx - handle / 2, hy - handle / 2, handle, handle);
      }
      ctx.restore();
    }
  }, [enabled, shapes, selectedId, rasterVersion]);

  // Смена задания → всё нарисованное стирается
  useEffect(() => {
    if (firstTokenRef.current) {
      firstTokenRef.current = false;
      return;
    }
    clear();
  }, [clearToken, clear]);

  // Esc — выход из режима рисования; при выделенной фигуре Esc сначала снимает выделение
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedId != null) {
          setSelectedId(null);
          return;
        }
        clear();
        setEnabled(false);
        setMode("draw");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, selectedId, clear]);

  // Буфер обмена фигурами: Ctrl+C / Ctrl+X / Ctrl+V / Delete
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const selected = shapes.find((s) => s.id === selectedId);
      // Русская и латинская раскладки: Ctrl+С и Ctrl+C — одно и то же действие
      const isCopy = key === "c" || key === "с";
      const isCut = key === "x" || key === "х";
      const isPaste = key === "v" || key === "м";
      // В полях ввода горячие клавиши работают с текстом — фигуры не трогаем
      const tag = (document.activeElement?.tagName ?? "").toLowerCase();
      const inField = tag === "input" || tag === "textarea" || tag === "select";

      if (mod && isCopy && selected && !inField) {
        e.preventDefault();
        clipboardRef.current = { ...selected };
        pasteCountRef.current = 0;
        return;
      }
      if (mod && isCut && selected && !inField) {
        e.preventDefault();
        clipboardRef.current = { ...selected };
        pasteCountRef.current = 0;
        setShapes((prev) => prev.filter((s) => s.id !== selected.id));
        setSelectedId(null);
        return;
      }
      if (mod && isPaste && clipboardRef.current && !inField) {
        e.preventDefault();
        pasteCountRef.current += 1;
        const off = 16 * dpr() * pasteCountRef.current;
        const src = clipboardRef.current;
        const id = nextIdRef.current++;
        setShapes((prev) => [
          ...prev,
          { id, mode: src.mode, from: { x: src.from.x + off, y: src.from.y + off }, to: { x: src.to.x + off, y: src.to.y + off }, color: src.color },
        ]);
        setSelectedId(id);
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId != null && !mod) {
        // Только когда фокус не в поле ввода (иначе удалялись бы символы текста)
        const tag = (document.activeElement?.tagName ?? "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        e.preventDefault();
        setShapes((prev) => prev.filter((s) => s.id !== selectedId));
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, shapes, selectedId]);

  // Координаты строго относительно границы холста (с учётом dpr)
  const getPos = (e: React.PointerEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: e.clientX * dpr(), y: e.clientY * dpr() };
    const rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * dpr(), y: (e.clientY - rect.top) * dpr() };
  };

  const applyBrush = (ctx: CanvasRenderingContext2D) => {
    ctx.globalCompositeOperation = mode === "erase" ? "destination-out" : "source-over";
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = mode === "erase" ? ERASER_WIDTH : MARKER_WIDTH;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash([]);
  };

  const freehandCtx = () => freehandRef.current?.getContext("2d") ?? null;

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pos = getPos(e);

    // Режим выделения: клик по фигуре — выделить и начать перенос; по пустому месту — снять выделение
    if (mode === "select") {
      const hit = hitTest(shapes, pos, 12 * dpr());
      if (hit) {
        setSelectedId(hit.id);
        dragRef.current = { id: hit.id, dx: pos.x - hit.from.x, dy: pos.y - hit.from.y, moved: false };
      } else {
        setSelectedId(null);
        dragRef.current = null;
      }
      return;
    }

    drawingRef.current = true;
    lastRef.current = pos;
    startRef.current = pos;

    if (SHAPE_MODES.has(mode)) {
      const ctx = e.currentTarget.getContext("2d");
      if (!ctx) return;
      // Снимок холста — чтобы пунктирное превью фигуры не стирало нарисованное
      snapshotRef.current = ctx.getImageData(0, 0, e.currentTarget.width, e.currentTarget.height);
      return;
    }

    // Ластик: клик по фигуре удаляет её целиком (иначе — обычное стирание растра)
    if (mode === "erase") {
      const hit = hitTest(shapes, pos, 12 * dpr());
      if (hit) {
        setShapes((prev) => prev.filter((s) => s.id !== hit.id));
        if (selectedId === hit.id) setSelectedId(null);
        drawingRef.current = false;
        return;
      }
    }

    // Точка при одиночном касании (растровый слой)
    const fctx = freehandCtx();
    if (!fctx) return;
    applyBrush(fctx);
    fctx.beginPath();
    fctx.arc(pos.x, pos.y, (mode === "erase" ? ERASER_WIDTH : MARKER_WIDTH) / 2, 0, Math.PI * 2);
    fctx.fill();
    setRasterVersion((v) => v + 1); // точка видна сразу, не дожидаясь pointerup
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getPos(e);

    // Перенос выделенной фигуры
    if (mode === "select" && dragRef.current) {
      const drag = dragRef.current;
      drag.moved = true;
      setShapes((prev) =>
        prev.map((s) =>
          s.id === drag.id
            ? { ...s, from: { x: pos.x - drag.dx, y: pos.y - drag.dy }, to: { x: pos.x - drag.dx + (s.to.x - s.from.x), y: pos.y - drag.dy + (s.to.y - s.from.y) } }
            : s,
        ),
      );
      return;
    }

    if (!drawingRef.current || !lastRef.current) return;

    if (SHAPE_MODES.has(mode) && snapshotRef.current && startRef.current) {
      const ctx = e.currentTarget.getContext("2d");
      if (!ctx) return;
      // Восстанавливаем снимок и рисуем превью поверх него (пунктир)
      ctx.putImageData(snapshotRef.current, 0, 0);
      ctx.save();
      ctx.setLineDash([8, 6]);
      strokeShape(ctx, mode as ShapeMode, startRef.current, pos, color);
      ctx.restore();
      lastRef.current = pos;
      return;
    }

    const fctx = freehandCtx();
    if (!fctx) return;
    applyBrush(fctx);
    fctx.beginPath();
    fctx.moveTo(lastRef.current.x, lastRef.current.y);
    fctx.lineTo(pos.x, pos.y);
    fctx.stroke();
    lastRef.current = pos;
    setRasterVersion((v) => v + 1); // след маркера/ластика виден ВО ВРЕМЯ движения, не только после отпускания
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode === "select") {
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }

    // Фиксация новой фигуры: сплошной штрих поверх снимка + добавление в объектный слой
    if (drawingRef.current && SHAPE_MODES.has(mode) && snapshotRef.current && startRef.current) {
      const ctx = e.currentTarget.getContext("2d");
      const pos = getPos(e);
      if (ctx) {
        ctx.putImageData(snapshotRef.current, 0, 0);
        strokeShape(ctx, mode as ShapeMode, startRef.current, pos, color);
      }
      const id = nextIdRef.current++;
      const from = startRef.current; // захват ДО setState: updater выполнится позже, когда ref уже null
      setShapes((prev) => [...prev, { id, mode: mode as ShapeMode, from, to: pos, color }]);
      setSelectedId(id);
      setMode("select"); // после рисования сразу можно выделять/перетаскивать фигуру
    }

    if (drawingRef.current && !SHAPE_MODES.has(mode)) {
      setRasterVersion((v) => v + 1);
    }

    drawingRef.current = false;
    lastRef.current = null;
    startRef.current = null;
    snapshotRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  // Выход из режима: всё нарисованное стирается автоматически
  const exit = () => {
    clear();
    setEnabled(false);
    setMode("draw");
  };

  if (!enabled) {
    return (
      <Button variant="outline" size="sm" onClick={() => setEnabled(true)} aria-label="Включить режим рисования">
        <PenLine className="h-4 w-4 mr-1" aria-hidden />
        Рисовать
      </Button>
    );
  }

  // Холст и панель монтируем в body через портал: иначе transform/фильтры
  // карточки-родителя ломают position:fixed и смещают координаты рисования
  return createPortal(
    <>
      <canvas
        ref={canvasRef}
        className={`fixed inset-0 z-[90] ${mode === "select" ? "cursor-default" : "cursor-crosshair"}`}
        style={{ touchAction: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-label="Холст для рисования поверх задания"
      />
      {/* Узкая вертикальная панель Liquid Glass — правый верхний угол, ниже шапки.
          Только иконки, без текстовых подписей */}
      <div
        className={`fixed right-3 top-20 z-[100] flex w-12 flex-col items-stretch gap-1 rounded-[1.75rem] p-1.5 sm:right-5 ${LIQUID_GLASS}`}
      >
        <Button
          variant={mode === "select" ? "default" : "ghost"}
          size="icon"
          onClick={() => setMode("select")}
          aria-pressed={mode === "select"}
          aria-label="Выделение"
          title="Выделение (клик по фигуре, перетаскивание — перемещение)"
          className="h-9 w-full"
        >
          <MousePointer2 className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          variant={mode === "draw" ? "default" : "ghost"}
          size="icon"
          onClick={() => setMode("draw")}
          aria-pressed={mode === "draw"}
          aria-label="Маркер"
          title="Маркер"
          className="h-9 w-full"
        >
          <PenLine className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          variant={mode === "erase" ? "default" : "ghost"}
          size="icon"
          onClick={() => setMode("erase")}
          aria-pressed={mode === "erase"}
          aria-label="Ластик"
          title="Ластик (клик по фигуре удаляет её целиком)"
          className="h-9 w-full"
        >
          <Eraser className="h-4 w-4" aria-hidden />
        </Button>

        <div className="mx-1 my-0.5 border-t border-white/50 dark:border-white/10" aria-hidden />

        {/* Геометрические фигуры — drag от угла/точки к углу/точке */}
        {SHAPES.map(({ mode: shapeMode, label, icon: Icon }) => (
          <Button
            key={shapeMode}
            variant={mode === shapeMode ? "default" : "ghost"}
            size="icon"
            onClick={() => setMode(shapeMode)}
            aria-pressed={mode === shapeMode}
            aria-label={label}
            title={label}
            className="h-9 w-full"
          >
            <Icon className="h-4 w-4" aria-hidden />
          </Button>
        ))}

        <div className="mx-1 my-0.5 border-t border-white/50 dark:border-white/10" aria-hidden />

        {/* Выбор цвета — только цветные точки */}
        <div className="flex flex-col items-stretch gap-1" role="group" aria-label="Выбор цвета">
          {COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => setColor(c.value)}
              aria-pressed={color === c.value}
              aria-label={c.label}
              title={c.label}
              className={`flex h-8 items-center justify-center rounded-xl transition-all duration-200 ${
                color === c.value ? "bg-primary/15 ring-1 ring-primary/40" : "hover:bg-white/40 dark:hover:bg-white/10"
              }`}
            >
              <span
                className="size-5 rounded-full shadow-[inset_0_1px_1px_rgb(255_255_255/0.5)]"
                style={{ backgroundColor: c.value }}
              />
            </button>
          ))}
        </div>

        <div className="mx-1 my-0.5 border-t border-white/50 dark:border-white/10" aria-hidden />

        <Button
          variant="ghost"
          size="icon"
          onClick={exit}
          aria-label="Закрыть режим рисования (всё нарисованное будет стёрто)"
          title="Закрыть"
          className="h-9 w-full"
        >
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      {/* Подсказка по горячим клавишам — только когда фигура выделена */}
      {selectedId != null && (
        <div
          className={`fixed bottom-4 left-1/2 z-[100] -translate-x-1/2 rounded-full px-4 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 ${LIQUID_GLASS}`}
        >
          Ctrl+C — копировать · Ctrl+X — вырезать · Ctrl+V — вставить · Delete — удалить · Esc — снять выделение
        </div>
      )}
    </>,
    document.body,
  );
}
