import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useAuth } from "@/lib/auth";
import { CaptchaWidget, captchaEnabled } from "@/components/CaptchaWidget";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { ShieldCheck } from "lucide-react";

export default function AdminLogin() {
  const { login, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0); // перезапуск виджета после неудачного входа

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!username.trim() || !password) {
      setError("Введите имя пользователя и пароль");
      return;
    }
    if (captchaEnabled && !captchaToken) {
      setError("Пройдите проверку CAPTCHA");
      return;
    }
    setBusy(true);
    const { error: err, role } = await login(username.trim(), password, captchaToken ?? undefined);
    setBusy(false);
    if (err) {
      setError(err);
      setCaptchaToken(null);
      setTsKey((k) => k + 1);
      return;
    }
    if (role !== "admin") {
      // вошли как ученик — отменяем эту сессию, вход здесь только для администратора
      await logout();
      setError("Эта страница предназначена для входа администратора. Вход для учеников — на странице «Вход».");
      return;
    }
    navigate(from && from.startsWith("/admin") ? from : "/admin/tasks", { replace: true });
  };

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />
            Вход для администратора
          </CardTitle>
          <CardDescription>
            Отдельный вход в панель управления сайтом.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-username">Имя пользователя</Label>
              <Input
                id="admin-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-password">Пароль</Label>
              <Input
                id="admin-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </div>
            <CaptchaWidget key={tsKey} onToken={setCaptchaToken} />
            {error && (
              <p className="text-sm text-red-700 font-medium" role="alert">{error}</p>
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Вход…" : "Войти"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              Вы ученик?{" "}
              <Link to="/login" className="text-primary underline underline-offset-2">Вход в личный кабинет</Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
