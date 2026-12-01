import { useEffect, useState } from "react";
import { Navigate, Link } from "react-router";
import { useAuth } from "@/lib/auth";
import { CheckCircle2 } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import Snowfall from "@/components/Snowfall";

// Куда отправлять авторизованного пользователя с экранов входа/регистрации
export function roleHome(role: "admin" | "student"): string {
  return role === "admin" ? "/admin/dashboard" : "/dashboard";
}

/**
 * Экран авторизации: слева панель с логотипом и описанием проекта,
 * справа — окно с формой (передаётся через children).
 * Авторизованных пользователей сразу перенаправляет в личный кабинет.
 */
export default function AuthScreen({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  // Экран показываем ТОЛЬКО после того, как вёрстка «устоялась» (Snowfall
  // сообщает о первом стабильном замере) — тогда сугробы встают на место
  // сразу и больше ничего никуда не «доезжает» на глазах. Фолбэк — 2,5 с.
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 2500);
    return () => window.clearTimeout(t);
  }, []);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-24 text-center text-muted-foreground">Загрузка…</div>
    );
  }
  if (user) {
    return <Navigate to={roleHome(user.role)} replace />;
  }

  return (
    <div
      className={`flex h-full w-full flex-col px-4 py-4 sm:py-6 transition-opacity duration-700 ${
        settled ? "opacity-100" : "invisible opacity-0"
      }`}
    >
      {/* Кнопка смены темы — на всех экранах авторизации (шапки у них нет) */}
      <div data-snow-surface="theme-toggle" className="fixed top-4 right-4 z-50 sm:top-6 sm:right-6">
        <ThemeToggle />
      </div>
      <Snowfall onReady={() => setSettled(true)} />
      {/* m-auto у карточки: центрирует её при наличии места, а на низком
          экране даёт скроллиться сверху, не обрезая форму */}
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 overflow-y-auto">
        <div
          data-snow-surface="auth-panel"
          className="relative z-10 m-auto grid w-full overflow-hidden rounded-[2.5rem] shadow-[0_30px_80px_-30px_rgb(15_35_95/0.35)] lg:grid-cols-2"
        >
        {/* Левая панель — логотип и описание проекта */}
        <div className="relative flex flex-col items-center justify-center gap-5 bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 px-6 py-10 text-center text-white sm:gap-6 sm:py-12 lg:px-12 lg:py-14">
          <div aria-hidden className="pointer-events-none absolute -top-20 -left-16 h-64 w-64 rounded-full bg-white/15 blur-3xl anim-float" />
          <div aria-hidden className="pointer-events-none absolute -bottom-24 -right-12 h-72 w-72 rounded-full bg-teal-300/25 blur-3xl anim-float-2" />
          <div aria-hidden className="pointer-events-none absolute top-1/3 right-1/4 h-48 w-48 rounded-full bg-blue-300/20 blur-3xl anim-glow" />

          <img
            src="/logo.png"
            alt="Логотип inf_kvntg"
            className="relative size-28 rounded-full shadow-2xl ring-4 ring-white/40 sm:size-36 lg:size-40"
          />
          <div className="relative">
            <p className="text-3xl font-bold tracking-tight">inf_kvntg</p>
            <p className="mt-2 text-base text-white/85 sm:text-lg">
              Тренажёр для подготовки к ОГЭ по информатике
            </p>
          </div>
          <ul className="relative space-y-2.5 text-sm text-white/85">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden />
              База заданий по всем темам экзамена
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden />
              Проверка ответов на сервере
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden />
              Разборы решений к каждому заданию
            </li>
          </ul>
        </div>

        {/* Правая панель — окно с формой */}
        <div className="glass flex items-center justify-center px-4 py-8 sm:px-8 sm:py-10 lg:py-12">
          <div className="w-full max-w-sm">{children}</div>
        </div>
        </div>
      </div>
      {/* Юридические ссылки — вместо подвала, который на десктопе скрыт */}
      <div className="mx-auto mt-3 flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 pb-1 text-center text-xs text-muted-foreground">
        <Link to="/agreement" className="underline-offset-2 transition-colors hover:text-foreground hover:underline">
          Пользовательское соглашение
        </Link>
        <Link to="/privacy" className="underline-offset-2 transition-colors hover:text-foreground hover:underline">
          Политика обработки персональных данных
        </Link>
      </div>
    </div>
  );
}
