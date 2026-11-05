import { Navigate, useLocation } from "react-router";
import { useAuth } from "@/lib/auth";

export function RequireStudent({ children }: { children: React.ReactNode }) {
  const { student, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <div className="mx-auto max-w-5xl px-4 py-16 text-muted-foreground">Загрузка…</div>;
  }
  if (!student) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  return <>{children}</>;
}
