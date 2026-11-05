import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useAuth } from "@/lib/auth";
import { PASSWORD_HINT, validatePassword } from "@/lib/password";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/PasswordInput";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";

// Страница открывается по ссылке из письма: /reset-password?token=…
// Токен одноразовый и живёт 1 час. После смены пароля сервер сразу создаёт
// сессию — пользователь оказывается в личном кабинете без повторного входа.
export default function ResetPassword() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return; // защита от двойного сабмита: токен одноразовый
    setError("");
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
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data.error === "string" && data.error
            ? data.error
            : `Не удалось сменить пароль (HTTP ${res.status})`,
        );
        setBusy(false);
        return;
      }
      // Сервер установил сессионную куку — подхватываем пользователя в контекст.
      await refresh();
      navigate("/dashboard", { replace: true });
    } catch {
      setError("Нет соединения с сервером. Проверьте интернет и попробуйте снова.");
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>Новый пароль</CardTitle>
          <CardDescription>
            Придумайте новый пароль для входа в аккаунт.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {token ? (
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="password">Новый пароль</Label>
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Минимум 12 символов"
                />
                <p className="text-xs text-muted-foreground">{PASSWORD_HINT}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm">Повторите пароль</Label>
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
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? "Сохранение…" : "Сохранить и войти"}
              </Button>
            </form>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-red-700 font-medium" role="alert">
                В ссылке нет кода восстановления. Запросите письмо ещё раз.
              </p>
              <Button asChild className="w-full">
                <Link to="/forgot-password">Запросить ссылку снова</Link>
              </Button>
            </div>
          )}
          {error && token && (
            <p className="mt-4 text-center text-sm text-muted-foreground">
              Ссылка не работает?{" "}
              <Link to="/forgot-password" className="text-primary underline underline-offset-2">
                Запросить новую
              </Link>
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
