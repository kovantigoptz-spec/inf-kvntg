import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";

type SnowSurface = {
  key: string;
  left: number;
  top: number; // верхний край элемента, в координатах документа
  width: number;
  maxH: number; // максимальная толщина сугроба, px
  radius: number; // радиус скругления верхних углов, px
  zIndex: number;
  /** Пауза перед началом накопления, с (кнопка темы — чуть позже) */
  delay: number;
  /** Время полного накопления до первого схода, с */
  growTime: number;
};

type Slide = { id: number; x: number; w: number; fall: number };

type Flake = {
  x: number;
  y: number;
  r: number;
  v: number;
  amp: number;
  freq: number;
  ph: number;
  a: number;
};

const rand = (min: number, max: number) => min + Math.random() * (max - min);

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const smooth = (p: number) => p * p * (3 - 2 * p);

/**
 * Зимний снег на экранах авторизации: мелкие снежинки падают по фону
 * (canvas ПОД окном авторизации — окно их перекрывает) и со временем
 * на верхних гранях элементов с [data-snow-surface] нарастают сугробы
 * (слой НАД элементами, pointer-events отключён). Сугробы лежат естественно:
 * повторяют скруглённые кромки, а при переполнении часть снега сползает
 * вниз по поверхности.
 */
export default function Snowfall({ onReady }: { onReady?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const [reduced] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  const [surfaces, setSurfaces] = useState<SnowSurface[]>([]);

  // --- падающие снежинки ---
  useEffect(() => {
    if (reduced) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let flakes: Flake[] = [];

    const spawn = (anywhere: boolean): Flake => ({
      x: rand(0, w),
      y: anywhere ? rand(0, h) : rand(-40, -5),
      r: rand(0.8, 2.4),
      v: rand(14, 34),
      amp: rand(6, 22),
      freq: rand(0.4, 1.2),
      ph: rand(0, Math.PI * 2),
      a: rand(0.55, 0.95),
    });

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(45, Math.min(150, Math.round((w * h) / 13000)));
      flakes = Array.from({ length: count }, () => spawn(true));
    };
    resize();
    window.addEventListener("resize", resize);

    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((t - last) / 1000, 0.05);
      last = t;
      if (document.hidden) return;
      const dark = document.documentElement.classList.contains("dark");
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.v * dt;
        f.ph += f.freq * dt;
        f.x += Math.sin(f.ph) * f.amp * dt;
        if (f.y > h + 6) Object.assign(f, spawn(false));
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.a})`;
        ctx.fill();
        // На светлом фоне чисто-белые снежинки не видны — тонкая голубая обводка
        if (!dark) {
          ctx.strokeStyle = "rgba(130, 160, 220, 0.5)";
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
      }
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [reduced]);

  // --- сугробы на верхних гранях элементов с [data-snow-surface] ---
  useEffect(() => {
    if (reduced) {
      // Сугробов не будет — экран авторизации можно показывать сразу
      onReadyRef.current?.();
      return;
    }
    let readySent = false;
    let raf = 0;
    let retryTimer = 0;
    // Замер во время входной анимации даёт «плывущие» координаты — если
    // поставить сугроб по такому замеру, он потом «прыгает» на место.
    // Принимаем только стабильный прямоугольник (два совпадающих замера
    // подряд), нестабильный — перепроверяем; прежний сугроб при ресайзе
    // сохраняем на старых координатах, чтобы не мигал.
    const lastRect = new Map<Element, { l: number; t: number; w: number; h: number }>();
    let lastSurfaces: SnowSurface[] = [];

    const surfaceFor = (
      el: HTMLElement,
      i: number,
      r: { l: number; t: number; w: number; h: number }
    ): SnowSurface => {
      const kind = el.dataset.snowSurface ?? "";
      const isToggle = kind === "theme-toggle";
      const cs = getComputedStyle(el);
      const parsedR = parseFloat(cs.borderTopLeftRadius) || 0;
      return {
        key: kind || `surface-${i}`,
        left: r.l - 2,
        top: r.t,
        width: Math.max(8, Math.round(r.w + 4)),
        maxH: isToggle ? 11 : Math.max(16, Math.min(30, r.w * 0.035)),
        // у круглой кнопки сугроб — купол над всей шириной
        radius: isToggle ? Math.round(r.w / 2) + 3 : Math.min(parsedR, 44),
        zIndex: isToggle ? 60 : 30,
        delay: isToggle ? 8 : 0,
        growTime: isToggle ? 42 : 72,
      };
    };

    const measure = () => {
      raf = 0;
      const els = Array.from(document.querySelectorAll<HTMLElement>("[data-snow-surface]"));
      const byKey = new Map(lastSurfaces.map((s) => [s.key, s]));
      const rects = new Map<Element, { l: number; t: number; w: number; h: number }>();
      const next: SnowSurface[] = [];
      let unstable = false;
      els.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const cur = { l: r.left, t: r.top + window.scrollY, w: r.width, h: r.height };
        rects.set(el, cur);
        const prev = lastRect.get(el);
        const moved =
          !prev ||
          Math.abs(prev.l - cur.l) > 1 ||
          Math.abs(prev.t - cur.t) > 1 ||
          Math.abs(prev.w - cur.w) > 1 ||
          Math.abs(prev.h - cur.h) > 1;
        if (moved) {
          unstable = true;
          const kept = byKey.get(el.dataset.snowSurface ?? "") ?? byKey.get(`surface-${i}`);
          if (kept) next.push(kept); // оставляем прежний сугроб на прежнем месте
          return;
        }
        next.push(surfaceFor(el, i, cur));
      });
      lastRect.clear();
      rects.forEach((v, k) => lastRect.set(k, v));
      const changed =
        next.length !== lastSurfaces.length ||
        next.some(
          (s, i) =>
            s.left !== lastSurfaces[i]?.left ||
            s.top !== lastSurfaces[i]?.top ||
            s.width !== lastSurfaces[i]?.width
        );
      if (changed) {
        lastSurfaces = next;
        setSurfaces(next);
      }
      // Первый стабильный замер — вёрстка «устоялась», экран можно показывать
      if (!readySent && !unstable && els.length > 0) {
        readySent = true;
        onReadyRef.current?.();
      }
      if (unstable && !retryTimer) {
        retryTimer = window.setTimeout(() => {
          retryTimer = 0;
          schedule();
        }, 250);
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    // Панель появляется после загрузки сессии и входной анимации —
    // замеряем несколько раз и дальше следим за DOM/скроллом/ресайзом.
    const timers = [
      window.setTimeout(measure, 300),
      window.setTimeout(measure, 1000),
      window.setTimeout(measure, 2200),
    ];
    const iv = window.setInterval(schedule, 1200);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    measure();
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      window.clearInterval(iv);
      window.clearTimeout(retryTimer);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule);
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [reduced]);

  if (reduced) return null;

  return (
    <>
      {/* Снежинки — под контентом. ВАЖНО: отрицательный z-index: входная
          анимация обёртки страницы создаёт stacking context (z=0), и любой
          z-index ≥ 1 у canvas поставил бы снег ПОВЕРХ окна авторизации. */}
      <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed inset-0 -z-10" />
      {/* Сугробы — над элементами */}
      {surfaces.map((s) => (
        <SnowDrift key={s.key} surface={s} />
      ))}
    </>
  );
}

/** Сугроб на верхней грани элемента: нарастает, при переполнении сползает. */
function SnowDrift({ surface }: { surface: SnowSurface }) {
  const gradId = useId();
  const pathRef = useRef<SVGPathElement | null>(null);
  const [slides, setSlides] = useState<Slide[]>([]);

  const W = surface.width;
  const R = clamp(surface.radius, 2, W / 2 + 2);
  const edgeY = surface.maxH + 2; // y верхней кромки элемента внутри контейнера
  const H = edgeY + R + 2; // углы сугроба драпируются на скругление на R px ниже кромки

  // «Неровности» поверхности сугроба — стабильные для данной ширины
  const lumps = useMemo(() => {
    const list: { c: number; w: number; h: number }[] = [];
    const n = Math.max(3, Math.round(W / 48));
    for (let i = 0; i < n; i++) {
      list.push({ c: rand(0, W), w: rand(14, 44), h: rand(1.5, 4.5) });
    }
    return list;
  }, [W]);

  useEffect(() => {
    // Глубина скругления верхней кромки элемента в точке x
    const corner = (x: number): number => {
      let d = 0;
      if (x < R) {
        const dx = R - x;
        d = R - Math.sqrt(Math.max(0, R * R - dx * dx));
      } else if (x > W - R) {
        const dx = x - (W - R);
        d = R - Math.sqrt(Math.max(0, R * R - dx * dx));
      }
      return d;
    };
    const lumpAt = (x: number): number => {
      let s = 0;
      for (const l of lumps) {
        const d = (x - l.c) / l.w;
        s += l.h * Math.exp(-0.5 * d * d);
      }
      return s;
    };

    let raf = 0;
    let last = performance.now();
    // Сугроб показываем сразу полноразмерным: стартовая масса ~75–90% —
    // тонкая полоска на кромке, которая минутами «нарастает», выглядит
    // как сбитая позиция. Дальше он лишь чуть уплотняется и по циклу сходит.
    const m0 = rand(0.75, 0.9);
    const st = {
      mass: m0,
      disp: surface.maxH * m0,
      cap: rand(0.85, 1.05),
      cool: surface.delay,
      warm: surface.delay,
    };

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((t - last) / 1000, 0.05);
      last = t;
      if (document.hidden) return;

      // __snowBoost — ускорение для тестов (в проде не задано)
      const boost = (window as unknown as { __snowBoost?: number }).__snowBoost ?? 1;
      if (st.warm > 0) {
        st.warm -= dt * boost;
      } else {
        st.mass = Math.min(1.25, st.mass + (dt * boost) / surface.growTime);
      }
      st.cool -= dt;

      // Переполнение — часть снега сползает вниз
      if (st.mass >= st.cap && st.cool <= 0 && st.warm <= 0) {
        const chunks = W > 120 ? 2 : 1;
        const fresh: Slide[] = Array.from({ length: chunks }, () => ({
          id: t + Math.random(),
          x: rand(W * 0.12, W * 0.88 - W * 0.18),
          w: rand(W * 0.14, W * 0.26),
          fall: rand(0.45, 1) * (W > 120 ? 130 : 60),
        }));
        setSlides((prev) => [...prev, ...fresh]);
        for (const s of fresh) {
          window.setTimeout(
            () => setSlides((prev) => prev.filter((p) => p.id !== s.id)),
            1800
          );
        }
        st.mass = st.cap * rand(0.35, 0.55);
        st.cap = rand(0.85, 1.05);
        st.cool = rand(5, 12);
      }

      // Толщина следует за массой с лёгким запаздыванием — естественное «оседание»
      const target = surface.maxH * Math.min(st.mass, 1.2);
      st.disp += (target - st.disp) * Math.min(1, dt * 5);
      const T = Math.max(0, st.disp);

      // Контур сугроба: нижняя кромка повторяет скругление элемента,
      // верхняя — с неровностями, к краям сугроб тоньше
      const step = 6;
      let d = `M 0 ${(edgeY + corner(0)).toFixed(1)}`;
      for (let x = step; x <= W; x += step) {
        d += ` L ${x} ${(edgeY + corner(x)).toFixed(1)}`;
      }
      for (let x = W; x >= 0; x -= step) {
        const m = Math.min(x, W - x);
        const taper = 0.3 + 0.7 * smooth(clamp(m / (R * 1.5 + 8), 0, 1));
        const top = edgeY + corner(x) - Math.max(0.6, T * taper + lumpAt(x));
        d += ` L ${x} ${top.toFixed(1)}`;
      }
      d += " Z";
      pathRef.current?.setAttribute("d", d);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [surface.maxH, surface.growTime, surface.delay, W, R, edgeY, lumps]);

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute"
      style={
        {
          left: surface.left,
          top: surface.top - edgeY + 4, // 4 px нахлёста на элемент
          width: W,
          height: H,
          zIndex: surface.zIndex,
          filter: "drop-shadow(0 3px 4px rgb(120 150 220 / 0.28))",
        } as CSSProperties
      }
    >
      <svg width={W} height={H} className="block overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#e3edff" />
          </linearGradient>
        </defs>
        <path
          ref={pathRef}
          fill={`url(#${gradId})`}
          stroke="rgba(140, 165, 220, 0.35)"
          strokeWidth="0.8"
        />
      </svg>
      {/* Сползающие комья снега */}
      {slides.map((s) => (
        <div
          key={s.id}
          className="snowslide absolute"
          style={
            {
              left: s.x,
              top: edgeY - 4,
              width: s.w,
              height: 13,
              "--fall": `${s.fall}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
