import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { CaptchaWidget, captchaEnabled } from "@/components/CaptchaWidget";
import AuthScreen from "@/components/AuthScreen";

async function requestReset(email: string, captchaToken?: string): Promise<{ ok: boolean; text: string }> {
  try {
    const res = await fetch("/api/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, captchaToken }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, text: "" };
    return { ok: false, text: (data.error as string) ?? `Не удалось отправить письмо (HTTP ${res.status})` };
  } catch {
    return { ok: false, text: "Нет соединения с сервером. Проверьте интернет и попробуйте снова." };
  }
}

// Экран «Проверьте почту» с кнопкой повторной отправки (кулдаун 60 секунд).
function CheckInbox({ email, onChangeEmail }: { email: string; onChangeEmail: () => void }) {
  const [cooldown, setCooldown] = useState(60);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const resend = async () => {
    if (captchaEnabled && !captchaToken) {
      setStatus({ ok: false, text: "Пройдите проверку CAPTCHA" });
      return;
    }
    setBusy(true);
    setStatus(null);
    const result = await requestReset(email, captchaToken ?? undefined);
    if (result.ok) {
      setStatus({ ok: true, text: "Письмо отправлено повторно." });
      setCooldown(60);
      setCaptchaToken(null);
      setTsKey((k) => k + 1);
    } else {
      setStatus({ ok: false, text: result.text });
      // 429 — сервер просит подождать: держим кнопку заблокированной.
      setCooldown(60);
      setCaptchaToken(null);
      setTsKey((k) => k + 1);
    }
    setBusy(false);
  };

  return (
    <CardContent className="space-y-4">
      <div className="rounded-lg bg-primary/10 p-4 text-sm leading-relaxed">
        <p className="font-medium">Мы отправили письмо на адрес</p>
        <p className="mt-1 break-all font-semibold">{email}</p>
        <p className="mt-2 text-muted-foreground">
          Перейдите по ссылке из письма, чтобы задать новый пароль. Если письма нет —
          проверьте папку «Спам». Ссылка действует 1 час.
        </p>
      </div>
      {status && (
        <p className={`text-sm font-medium ${status.ok ? "text-emerald-600" : "text-red-700"}`} role="status">
          {status.text}
        </p>
      )}
      <CaptchaWidget key={tsKey} onToken={setCaptchaToken} />
      <Button type="button" variant="outline" className="w-full" disabled={busy || cooldown > 0} onClick={resend}>
        {cooldown > 0 ? `Отправить повторно (${cooldown} сек)` : busy ? "Отправка…" : "Отправить письмо повторно"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Ошиблись в адресе?{" "}
        <button type="button" onClick={onChangeEmail} className="text-primary underline underline-offset-2">
          Указать другой email
        </button>
      </p>
      <p className="text-center text-sm text-muted-foreground">
        Вспомнили пароль?{" "}
        <Link to="/login" className="text-primary underline underline-offset-2">Войти</Link>
      </p>
    </CardContent>
  );
}

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0); // перезапуск виджета после неудачной отправки

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return; // защита от двойного сабмита
    setError("");
    if (!email.trim()) {
      setError("Введите email");
      return;
    }
    if (captchaEnabled && !captchaToken) {
      setError("Пройдите проверку CAPTCHA");
      return;
    }
    setBusy(true);
    const result = await requestReset(email.trim(), captchaToken ?? undefined);
    setBusy(false);
    if (result.ok) {
      setSentTo(email.trim());
    } else {
      setError(result.text);
      setCaptchaToken(null);
      setTsKey((k) => k + 1);
    }
  };

  return (
    <AuthScreen>
      <Card>
        <CardHeader>
          <CardTitle>Восстановление пароля</CardTitle>
          <CardDescription>
            Укажите email, на который зарегистрирован аккаунт, и мы отправим ссылку для сброса пароля.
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
              <CaptchaWidget key={tsKey} onToken={setCaptchaToken} />
              {error && (
                <p className="text-sm text-red-700 font-medium" role="alert">{error}</p>
              )}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? "Отправка…" : "Отправить ссылку"}
              </Button>
              <p className="text-center text-sm text-muted-foreground">
                Вспомнили пароль?{" "}
                <Link to="/login" className="text-primary underline underline-offset-2">Войти</Link>
              </p>
            </form>
          </CardContent>
        )}
      </Card>
    </AuthScreen>
  );
}
