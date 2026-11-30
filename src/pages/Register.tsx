import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "@/lib/auth";
import { PASSWORD_HINT, validatePassword } from "@/lib/password";
import { CaptchaWidget, captchaEnabled } from "@/components/CaptchaWidget";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/PasswordInput";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import AuthScreen from "@/components/AuthScreen";

// Экран «Проверьте почту»: с кнопкой повторной отправки (кулдаун 60 секунд)
// и возможностью вернуться к форме, если email введён с ошибкой.
function CheckInbox({ email, onChangeEmail }: { email: string; onChangeEmail: () => void }) {
  const [cooldown, setCooldown] = useState(60);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const resend = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setStatus({ ok: true, text: "Письмо отправлено повторно." });
        setCooldown(60);
      } else {
        setStatus({ ok: false, text: (data.error as string) ?? "Не удалось отправить письмо." });
        if (res.status === 429) setCooldown(60);
      }
    } catch {
      setStatus({ ok: false, text: "Не удалось отправить письмо. Попробуйте позже." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <CardContent className="space-y-4">
      <div className="rounded-lg bg-primary/10 p-4 text-sm leading-relaxed">
        <p className="font-medium">Мы отправили письмо на адрес</p>
        <p className="mt-1 break-all font-semibold">{email}</p>
        <p className="mt-2 text-muted-foreground">
          Перейдите по ссылке из письма, чтобы завершить регистрацию. Если письма нет —
          проверьте папку «Спам».
        </p>
      </div>
      {status && (
        <p className={`text-sm font-medium ${status.ok ? "text-emerald-600" : "text-red-700"}`} role="status">
          {status.text}
        </p>
      )}
      <Button type="button" variant="outline" className="w-full" disabled={busy || cooldown > 0} onClick={resend}>
        {cooldown > 0 ? `Отправить повторно (${cooldown} сек)` : busy ? "Отправка…" : "Отправить письмо повторно"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Ошиблись в адресе?{" "}
        <button type="button" onClick={onChangeEmail} className="text-primary underline underline-offset-2">
          Указать другой email
        </button>
      </p>
    </CardContent>
  );
}

export default function Register() {
  const { register } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0); // перезапуск виджета после неудачной отправки
  const [sentTo, setSentTo] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) {
      setError("Введите email и пароль");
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
    if (captchaEnabled && !captchaToken) {
      setError("Пройдите проверку CAPTCHA");
      return;
    }
    setBusy(true);
    const { error: err, email: sentEmail } = await register(email.trim(), password, captchaToken ?? undefined);
    setBusy(false);
    if (err) {
      setError(err);
      setCaptchaToken(null);
      setTsKey((k) => k + 1);
    } else {
      setSentTo(sentEmail ?? email.trim());
    }
  };

  return (
    <AuthScreen>
      <Card>
        <CardHeader>
          <CardTitle>Регистрация ученика</CardTitle>
          <CardDescription>
            Создайте аккаунт по электронной почте, чтобы решать задания и отслеживать прогресс в личном кабинете.
          </CardDescription>
        </CardHeader>
        {sentTo ? (
          <CheckInbox email={sentTo} onChangeEmail={() => setSentTo("")} />
        ) : (
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">Электронная почта</Label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Пароль</Label>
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
              <CaptchaWidget key={tsKey} onToken={setCaptchaToken} />
              {error && (
                <p className="text-sm text-red-700 font-medium" role="alert">{error}</p>
              )}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? "Регистрация…" : "Зарегистрироваться"}
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                После регистрации мы отправим письмо со ссылкой для подтверждения адреса.
              </p>
              <p className="text-center text-sm text-muted-foreground">
                Уже есть аккаунт?{" "}
                <Link to="/login" className="text-primary underline underline-offset-2">Войти</Link>
              </p>
            </form>
          </CardContent>
        )}
      </Card>
    </AuthScreen>
  );
}
