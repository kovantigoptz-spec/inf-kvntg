import { Navigate, useLocation } from "react-router";
import { useAuth } from "@/lib/auth";

export function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { admin, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <div className="mx-auto max-w-5xl px-4 py-16 text-muted-foreground">Загрузка…</div>;
  }
  if (!admin) {
    return <Navigate to="/admin/login" state={{ from: location.pathname }} replace />;
  }
  return <>{children}</>;
}
