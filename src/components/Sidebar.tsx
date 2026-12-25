import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import {
  BarChart3,
  ClipboardList,
  Database,
  Dumbbell,
  FileOutput,
  FileText,
  FolderTree,
  Home,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  NotebookPen,
  PenLine,
  PenTool,
  User,
  Users,
  X,
} from "lucide-react";
import { useAuth, displayName } from "@/lib/auth";
import ThemeToggle from "@/components/ThemeToggle";

// Общие ссылки (ученик и администратор): «Главная» осталась только у администратора
const NAV_ITEMS = [
  { to: "/tasks", label: "База заданий", icon: Database, end: false },
  { to: "/trainer", label: "Тренажёр", icon: Dumbbell, end: false },
  { to: "/variants", label: "Варианты", icon: ClipboardList, end: false },
] as const;

const ADMIN_HOME_ITEM = { to: "/", label: "Главная", icon: Home, end: true } as const;

const ADMIN_ITEMS = [
  { to: "/admin/dashboard", label: "Дашборд", icon: LayoutDashboard },
  { to: "/admin/topics", label: "Управление темами", icon: FolderTree },
  { to: "/admin/tasks", label: "Управление заданиями", icon: FileText },
  { to: "/admin/variants", label: "Управление вариантами", icon: ListChecks },
  { to: "/admin/homeworks", label: "Домашние задания", icon: NotebookPen },
  { to: "/admin/documents", label: "Документы учеников", icon: FileOutput },
  { to: "/admin/students", label: "Пользователи", icon: Users },
  { to: "/admin/board", label: "Доска", icon: PenTool },
] as const;

type ItemProps = {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>;
  end?: boolean;
  onNavigate?: () => void;
};

function SidebarLink({ to, label, icon: Icon, end, onNavigate }: ItemProps) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
          isActive
            ? "bg-primary/10 text-primary"
            : "text-muted-foreground hover:bg-white/50 hover:text-foreground dark:hover:bg-white/10"
        }`
      }
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
    </NavLink>
  );
}

// Наполнение панели: логотип сверху, ссылки в середине, личный кабинет
// и переключение темы — в нижней части.
function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user, admin, student, logout } = useAuth();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Link
        to="/"
        onClick={onNavigate}
        className="flex h-16 shrink-0 items-center gap-2.5 px-5 font-bold text-primary"
      >
        <img
          src="/logo.png"
          alt="inf_kvntg"
          className="size-8 rounded-full shadow-[0_6px_16px_-6px_hsl(var(--primary)/0.8)]"
        />
        <span>inf_kvntg</span>
      </Link>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2" aria-label="Основная навигация">
        {admin && <SidebarLink {...ADMIN_HOME_ITEM} onNavigate={onNavigate} />}
        {NAV_ITEMS.map((item) => (
          <SidebarLink key={item.to} {...item} onNavigate={onNavigate} />
        ))}
        {admin && (
          <>
            <div className="mx-3 my-2 h-px bg-border/70" aria-hidden />
            {ADMIN_ITEMS.map((item) => (
              <SidebarLink key={item.to} {...item} onNavigate={onNavigate} />
            ))}
          </>
        )}
      </nav>

      <div className="shrink-0 space-y-1 border-t border-border/70 p-3">
        {student && (
          <SidebarLink to="/editor" label="Текстовый редактор" icon={PenLine} onNavigate={onNavigate} />
        )}
        {student && (
          <SidebarLink to="/stats" label="Статистика" icon={BarChart3} onNavigate={onNavigate} />
        )}
        {student && (
          <SidebarLink to="/dashboard" label="Личный кабинет" icon={User} onNavigate={onNavigate} />
        )}
        {admin && (
          <SidebarLink to="/admin/profile" label="Профиль" icon={User} onNavigate={onNavigate} />
        )}
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {user ? displayName(user) : ""}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle />
            <button
              type="button"
              onClick={logout}
              aria-label="Выйти"
              title="Выйти"
              className="inline-flex size-9 items-center justify-center rounded-md border border-input bg-background/60 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <LogOut className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Боковая панель авторизованного пользователя вместо шапки:
// десктоп — фиксированная панель слева, мобильные — компактная верхняя
// плашка с логотипом и выезжающий ящик со ссылками.
export default function Sidebar() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const panelRef = useRef<HTMLDivElement>(null);

  // Закрываем ящик при переходе на другую страницу
  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  // Закрываем ящик по Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {/* Десктоп */}
      <aside className="snow-cap snow-cap-lg fixed inset-y-0 left-0 z-40 hidden w-60 border-r border-border/60 bg-white/70 backdrop-blur-xl dark:bg-[#0b1226]/80 lg:block">
        <SidebarContent />
      </aside>

      {/* Мобильная верхняя плашка */}
      <div className="glass snow-cap snow-cap-sm fixed inset-x-3 top-3 z-40 flex items-center justify-between rounded-full py-2 pl-4 pr-2 lg:hidden">
        <Link to="/" className="flex items-center gap-2 font-bold text-primary">
          <img src="/logo.png" alt="inf_kvntg" className="size-8 rounded-full" />
          <span className="hidden min-[360px]:inline">inf_kvntg</span>
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-label="Открыть меню"
          className="inline-flex size-9 items-center justify-center rounded-full border border-input bg-background/60 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Menu className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {/* Мобильный ящик */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-label="Меню">
          <div
            className="absolute inset-0 bg-black/30 backdrop-blur-[2px]"
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <div ref={panelRef} className="glass-strong anim-in absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col shadow-2xl">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Закрыть меню"
              className="absolute right-3 top-4 z-10 inline-flex size-9 items-center justify-center rounded-full border border-input bg-background/60 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
            <div className="min-h-0 flex-1">
              <SidebarContent onNavigate={() => setOpen(false)} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
