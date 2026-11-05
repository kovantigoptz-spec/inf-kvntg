import { useState } from "react";
import { KeyRound, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { PasswordInput } from "@/components/PasswordInput";
import { PASSWORD_HINT, validatePassword } from "@/lib/password";
import { useAuth } from "@/lib/auth";

export default function AdminProfile() {
  const { admin } = useAuth();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setDone(false);
    if (!current) {
      setError("Введите текущий пароль");
      return;
    }
    const passwordError = validatePassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== confirm) {
      setError("Пароли не совпадают");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/admin/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ currentPassword: current, newPassword: password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" && data.error ? data.error : "Не удалось сменить пароль");
        return;
      }
      setDone(true);
      setCurrent("");
      setPassword("");
      setConfirm("");
    } catch {
      setError("Нет соединения с сервером. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-8">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" aria-hidden />
            Смена пароля администратора
          </CardTitle>
          <CardDescription>
            Вы вошли как {admin?.username ?? "admin"}. Новый пароль действует при следующем входе
            в панель управления.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="current">Текущий пароль</Label>
              <PasswordInput
                id="current"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new">Новый пароль</Label>
              <PasswordInput
                id="new"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Минимум 12 символов"
              />
              <p className="text-xs text-muted-foreground">{PASSWORD_HINT}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm">Повторите новый пароль</Label>
              <PasswordInput
                id="confirm"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
              />
            </div>
            {error && (
              <p className="text-sm text-red-700 font-medium" role="alert">{error}</p>
            )}
            {done && (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700 font-medium" role="status">
                <CheckCircle2 className="h-4 w-4" aria-hidden />
                Пароль успешно изменён.
              </p>
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Сохранение…" : "Сменить пароль"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
