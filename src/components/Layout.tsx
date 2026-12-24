import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Menu, X, User } from "lucide-react";
import AgreementBanner from "@/components/AgreementBanner";
import ThemeToggle from "@/components/ThemeToggle";
import Sidebar from "@/components/Sidebar";
import Snowfall from "@/components/Snowfall";

const NAV_ITEMS = [
  { to: "/", label: "Главная", end: true },
  { to: "/tasks", label: "База заданий", end: false },
  { to: "/variants", label: "Варианты", end: false },
] as const;

// Гостевая шапка: плашка с логотипом, ссылками и входом.
// Авторизованным шапка не нужна — у них боковая панель (Sidebar).
function GuestHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const location = useLocation();

  // Закрываем меню при переходе на другую страницу
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Закрываем меню по клику вне его и по Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-full px-3 py-1.5 text-sm font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
      isActive
        ? "bg-white/70 text-primary shadow-[inset_0_1px_0_0_rgb(255_255_255/0.9),0_4px_14px_-6px_rgb(15_35_95/0.35)] backdrop-blur dark:bg-white/15 dark:text-white"
        : "text-muted-foreground hover:text-foreground hover:bg-white/40 dark:hover:bg-white/10"
    }`;

  const mobileLinkClass = ({ isActive }: { isActive: boolean }) =>
    `block rounded-2xl px-4 py-2.5 text-sm font-medium transition-colors ${
      isActive
        ? "bg-primary/10 text-primary"
        : "text-muted-foreground hover:bg-white/50 hover:text-foreground dark:hover:bg-white/10"
    }`;

  return (
    <header className="sticky top-3 z-40 px-4">
      <div className="glass mx-auto max-w-5xl rounded-full pl-4 pr-2 py-2 flex items-center gap-x-2 anim-in">
        <Link to="/" className="flex items-center gap-2 font-bold text-primary shrink-0 mr-1">
          <img
            src="/logo.png"
            alt="inf_kvntg"
            className="size-8 rounded-full shadow-[0_6px_16px_-6px_hsl(var(--primary)/0.8)]"
          />
          <span className="max-[360px]:hidden">inf_kvntg</span>
        </Link>
        <nav className="hidden md:flex items-center gap-1 flex-1" aria-label="Основная навигация">
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={navClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex-1 md:hidden" />
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Button asChild variant="outline" size="sm" aria-label="Вход" title="Вход">
            <Link to="/login">
              <User className="h-4 w-4 sm:mr-1" aria-hidden /> <span className="hidden sm:inline">Вход</span>
            </Link>
          </Button>
          <div ref={menuRef} className="relative md:hidden">
            <Button
              variant="outline"
              size="sm"
              className="size-9 p-0"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? "Закрыть меню" : "Открыть меню"}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {menuOpen ? <X className="h-4 w-4" aria-hidden /> : <Menu className="h-4 w-4" aria-hidden />}
            </Button>
            {menuOpen && (
              <nav
                aria-label="Мобильная навигация"
                className="glass-strong absolute right-0 top-full z-50 mt-2 w-60 rounded-3xl p-2 shadow-[0_18px_50px_-12px_rgb(15_35_95/0.4)] anim-in"
              >
                {NAV_ITEMS.map((item) => (
                  <NavLink key={item.to} to={item.to} end={item.end} className={mobileLinkClass}>
                    {item.label}
                  </NavLink>
                ))}
                <div className="mx-3 my-1.5 h-px bg-border" aria-hidden />
                <NavLink to="/login" className={mobileLinkClass}>Вход</NavLink>
                <NavLink to="/register" className={mobileLinkClass}>Регистрация</NavLink>
              </nav>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

// Полный подвал: копирайт, документы, контакт. На стартовой странице
// на десктопе скрыт (вместо него — компактная строка LegalLinks).
function FullFooter() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-5 text-sm text-muted-foreground sm:flex-row">
        <p>© 2026 inf_kvntg</p>
        <nav className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1" aria-label="Документы">
          <Link to="/agreement" className="underline-offset-2 transition-colors hover:text-foreground hover:underline">
            Пользовательское соглашение
          </Link>
          <Link to="/privacy" className="underline-offset-2 transition-colors hover:text-foreground hover:underline">
            Политика обработки персональных данных
          </Link>
        </nav>
      </div>
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-1 px-4 pb-5 text-center text-sm text-muted-foreground">
        <p>Предложения по сотрудничеству и ответы на вопросы — пишите на адрес:</p>
        <a
          href="mailto:kovantigo-ptz@yandex.ru"
          className="font-medium text-foreground underline-offset-2 transition-colors hover:text-primary hover:underline"
        >
          kovantigo-ptz@yandex.ru
        </a>
      </div>
    </footer>
  );
}

// Компактная строка юридических ссылок — десктопный «подвал» стартовой
// страницы. Одинаковая и там, и у авторизованных страниц.
export function LegalLinks() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 pb-3 text-center text-xs text-muted-foreground">
      <Link to="/agreement" className="underline-offset-2 transition-colors hover:text-foreground hover:underline">
        Пользовательское соглашение
      </Link>
      <Link to="/privacy" className="underline-offset-2 transition-colors hover:text-foreground hover:underline">
        Политика обработки персональных данных
      </Link>
    </div>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  // Экраны авторизации (/login, /register, /forgot-password) выглядят как
  // стартовая страница (тот же AuthScreen) — шапку прячем на всех, иначе
  // гость, попавший на /login, видит «вернувшуюся» шапку стартовой.
  const AUTH_PATHS = ["/", "/login", "/register", "/forgot-password"];
  // Все экраны авторизации — одинаковый полноэкранный каркас: без шапки,
  // на десктопе без прокрутки, полный подвал только на мобильном.
  const authScreen = !user && AUTH_PATHS.includes(location.pathname);

  return (
    <div
      className={`page-shift flex flex-col min-h-screen ${
        authScreen ? "md:h-screen md:overflow-hidden" : ""
      }`}
    >
      {!loading && (user ? <Sidebar /> : !authScreen ? <GuestHeader /> : null)}
      {/* Снег — на всех страницах и для всех пользователей (под контентом) */}
      <Snowfall />
      <main
        className={`flex-1 anim-in-1 ${
          user ? "pt-20 lg:pl-60 lg:pt-0" : ""
        } ${authScreen ? "flex min-h-0 flex-col" : ""}`}
      >
        {children}
      </main>
      {/* Подвал: у авторизованных — как на стартовой странице (на десктопе
          компактная строка ссылок, сдвинутая вправо боковой панелью; на
          мобильном полный подвал). Гостям полный подвал показывается только
          на мобильном — на экранах авторизации везде компактная строка
          ссылок из AuthScreen. */}
      {user ? (
        <>
          <div className="hidden lg:pl-60 lg:block">
            <LegalLinks />
          </div>
          <div className="lg:hidden">
            <FullFooter />
          </div>
        </>
      ) : (
        <div className={authScreen ? "lg:hidden" : ""}>
          <FullFooter />
        </div>
      )}
      <AgreementBanner />
    </div>
  );
}
