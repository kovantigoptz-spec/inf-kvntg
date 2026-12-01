import { useEffect, useRef } from "react";

// Яндекс SmartCaptcha — CAPTCHA-виджет (галочка «Я не робот»). Без VITE_SMARTCAPTCHA_KEY
// не рендерится (режим разработки; сервер тогда тоже не проверяет токен).
// Токен одноразовый (5 минут): после ошибки формы виджет пересоздаётся через key-проп.

declare global {
  interface Window {
    smartCaptcha?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => number;
      reset: (id: number) => void;
      destroy: (id: number) => void;
      getResponse: (id: number) => string;
    };
  }
}

const SITE_KEY = (import.meta.env.VITE_SMARTCAPTCHA_KEY as string | undefined) ?? "";

type Props = {
  onToken: (token: string | null) => void;
};

export function CaptchaWidget({ onToken }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const cbRef = useRef(onToken);
  cbRef.current = onToken;

  useEffect(() => {
    if (!SITE_KEY) return;
    let cancelled = false;
    const render = () => {
      if (cancelled || !ref.current || !window.smartCaptcha) return;
      window.smartCaptcha.render(ref.current, {
        sitekey: SITE_KEY,
        hl: "ru",
        callback: (token: string) => cbRef.current(token),
        "callback-expired": () => cbRef.current(null),
      });
    };
    if (window.smartCaptcha) render();
    else {
      const existing = document.querySelector('script[src*="smartcaptcha.yandexcloud.net/captcha.js"]');
      if (existing) existing.addEventListener("load", render);
      else {
        const s = document.createElement("script");
        s.src = "https://smartcaptcha.yandexcloud.net/captcha.js";
        s.async = true;
        s.onload = render;
        document.head.appendChild(s);
      }
    }
    return () => {
      cancelled = true;
    };
  }, []);

  if (!SITE_KEY) return null;
  // Высота зарезервирована заранее: скрипт SmartCaptcha подгружается
  // асинхронно, и без min-h карточка «подрастала» бы после отрисовки виджета
  return <div ref={ref} className="min-h-[132px]" />;
}

// Нужен ли токен для отправки формы (виджет сконфигурирован)
export const captchaEnabled = Boolean(SITE_KEY);
