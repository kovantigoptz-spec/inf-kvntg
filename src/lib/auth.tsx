import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type User = { id: number; username: string; role: "admin" | "student"; avatarUrl?: string | null; email?: string | null };

type AuthState = {
  user: User | null;
  loading: boolean;
  login: (identifier: string, password: string, captchaToken?: string) => Promise<{ error: string | null; role: "admin" | "student" | null; code?: string }>;
  // Регистрация по email: после неё нужно подтвердить адрес по ссылке из письма —
  // сессия не создаётся, возвращается только факт отправки письма.
  register: (email: string, password: string, captchaToken?: string) => Promise<{ error: string | null; email?: string }>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({
  user: null,
  loading: true,
  login: async () => ({ error: null, role: null }),
  register: async () => ({ error: null }),
  logout: async () => {},
  refresh: async () => {},
});

type MeResponse = { admin: { id: number; username: string } | null; student: { id: number; username: string; avatarUrl?: string | null; email?: string | null } | null };

function toUser(data: MeResponse): User | null {
  if (data.admin) return { ...data.admin, role: "admin" };
  if (data.student) return { ...data.student, role: "student" };
  return null;
}

// Что показывать в интерфейсе как имя ученика: email (аккаунт по почте) или
// имя пользователя (старые аккаунты и OAuth).
export function displayName(user: User | null | undefined): string {
  if (!user) return "";
  if (user.role === "student") return user.email ?? user.username;
  return user.username;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    try {
      const res = await fetch("/api/auth/me", { credentials: "include" });
      const data = (await res.json()) as MeResponse;
      setUser(toUser(data));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  // Сервер отдаёт ошибки JSON-ом { error }. Если пришло что-то другое (HTML-страница
  // ошибки прокси, недоступность сети) — сообщаем HTTP-статус, чтобы было понятно,
  // где искать причину, а не безликое «не удалось».
  const extractError = async (res: Response, fallback: string): Promise<string> => {
    const data = await res.json().catch(() => null);
    if (data && typeof data.error === "string" && data.error) return data.error;
    return `${fallback} (ошибка сервера, HTTP ${res.status})`;
  };

  const login = async (identifier: string, password: string, captchaToken?: string) => {
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username: identifier, password, captchaToken }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return {
          error:
            typeof data.error === "string" && data.error
              ? data.error
              : `Ошибка авторизации (HTTP ${res.status})`,
          role: null,
          code: (data.code as string) ?? undefined,
        };
      }
      const u = toUser((await res.json()) as MeResponse);
      setUser(u);
      return { error: null, role: u?.role ?? null };
    } catch {
      return { error: "Нет соединения с сервером. Проверьте интернет и попробуйте снова.", role: null };
    }
  };

  const register = async (email: string, password: string, captchaToken?: string) => {
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password, captchaToken }),
      });
      if (!res.ok) return { error: await extractError(res, "Не удалось зарегистрироваться") };
      const data = await res.json().catch(() => ({}));
      return { error: null, email: (data.email as string) ?? email };
    } catch {
      return { error: "Нет соединения с сервером. Проверьте интернет и попробуйте снова." };
    }
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  return { ...ctx, admin: ctx.user?.role === "admin" ? ctx.user : null, student: ctx.user?.role === "student" ? ctx.user : null };
}
