import { useEffect, useMemo, useRef, useState } from "react";

type SnowSurface = {
  key: string;
  left: number;
  top: number;
  width: number;
  maxH: number;
  zIndex: number;
  /** Задержка нарастания сугроба, с (сугроб на кнопке растёт чуть позже) */
  delay: number;
};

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

/**
 * Зимний снег на стартовой странице: мелкие снежинки падают по фону
 * (canvas ПОД окном авторизации — окно их перекрывает) и со временем
 * на верхних гранях элементов с [data-snow-surface] нарастают сугробы
 * (слой НАД элементами, pointer-events отключён).
 */
export default function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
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
    if (reduced) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const els = Array.from(document.querySelectorAll<HTMLElement>("[data-snow-surface]"));
      setSurfaces(
        els.map((el, i) => {
          const r = el.getBoundingClientRect();
          const kind = el.dataset.snowSurface ?? "";
          const isToggle = kind === "theme-toggle";
          return {
            key: kind || `surface-${i}`,
            left: r.left - (isToggle ? 5 : 2),
            top: r.top + window.scrollY,
            width: Math.max(8, Math.round(r.width + (isToggle ? 10 : 4))),
            maxH: isToggle ? 13 : Math.max(16, Math.min(30, r.width * 0.035)),
            zIndex: isToggle ? 60 : 30,
            delay: isToggle ? 8 : 0,
          };
        })
      );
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

/** Сугроб на верхней грани элемента: растёт ~100 с, затем остаётся. */
function SnowDrift({ surface }: { surface: SnowSurface }) {
  const { width, maxH } = surface;

  // «Бугорки» кромки — стабильны при изменении высоты сугроба
  const bumps = useMemo(() => {
    const list: { cx: number; r: number }[] = [];
    let x = width * 0.05;
    while (x < width * 0.9) {
      const r = rand(5, Math.min(16, width * 0.08));
      list.push({ cx: x + r, r });
      x += r * rand(1.4, 2.4);
    }
    return list;
  }, [width]);

  return (
    <div
      aria-hidden
      className="snowdrift pointer-events-none absolute"
      style={{
        left: surface.left,
        // нижний край чуть заходит на элемент — сугроб лежит НА грани
        top: surface.top - maxH + 4,
        width,
        height: maxH,
        zIndex: surface.zIndex,
        animationDelay: `${surface.delay}s`,
      }}
    >
      {bumps.map((b, i) => (
        <div
          key={i}
          className="absolute rounded-full bg-gradient-to-b from-white via-white to-[#e2ecff]"
          style={{
            left: b.cx - b.r,
            bottom: maxH * 0.3 - b.r * 0.55,
            width: b.r * 2,
            height: b.r * 2,
          }}
        />
      ))}
      <div
        className="absolute right-0 bottom-0 left-0 bg-gradient-to-b from-white via-white to-[#dfe9ff]"
        style={{ height: maxH * 0.7 }}
      />
    </div>
  );
}
