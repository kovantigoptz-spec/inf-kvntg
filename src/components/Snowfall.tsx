import { useEffect, useRef, useState } from "react";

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
 * Зимний снег по всему сайту: мелкие снежинки падают по фону.
 * Canvas ПОД контентом (отрицательный z-index) — карточки и текст его перекрывают,
 * снежинки видны в просветах фона. Сугробы убраны по решению пользователя (02.12).
 * В светлой теме снежинки тёмно-голубые, чтобы не сливаться с фоном (24.12).
 */
export default function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [reduced] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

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
        // Светлая тема: фон почти белый — снежинки тёмно-голубые, чтобы быть видимыми
        if (dark) {
          ctx.fillStyle = `rgba(255, 255, 255, ${f.a})`;
          ctx.fill();
        } else {
          ctx.fillStyle = `rgba(96, 126, 205, ${Math.min(1, f.a + 0.15)})`;
          ctx.fill();
          ctx.strokeStyle = "rgba(70, 100, 180, 0.35)";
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

  if (reduced) return null;

  return (
    /* ВАЖНО: отрицательный z-index: входная анимация обёртки страницы
       создаёт stacking context (z=0), и любой z-index ≥ 1 у canvas поставил
       бы снег ПОВЕРХ окна авторизации. */
    <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed inset-0 -z-10" />
  );
}
