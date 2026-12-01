import { Navigate, useLocation } from "react-router";
import { useAuth } from "@/lib/auth";

// Доступ для любой авторизованной роли (администратор или ученик)
export function RequireUser({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <div className="mx-auto max-w-5xl px-4 py-16 text-muted-foreground">Загрузка…</div>;
  }
  if (!user) {
    // На главную, а не на /login: экран тот же (AuthScreen), но у «/»
    // правильный полноэкранный каркас без подвала и прокрутки.
    return <Navigate to="/" state={{ from: location.pathname }} replace />;
  }
  return <>{children}</>;
}
