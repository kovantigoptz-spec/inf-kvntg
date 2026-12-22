import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useAuth } from "@/lib/auth";
import { CaptchaWidget, captchaEnabled } from "@/components/CaptchaWidget";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/PasswordInput";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import AuthScreen from "@/components/AuthScreen";

function VkLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="m9.489.004.729-.003h3.564l.73.003.914.01.433.007.418.011.403.014.388.016.374.021.36.025.345.03.333.033c1.74.196 2.933.616 3.833 1.516.9.9 1.32 2.092 1.516 3.833l.034.333.029.346.025.36.02.373.025.588.012.41.013.644.009.915.004.98-.001 3.313-.003.73-.01.914-.007.433-.011.418-.014.403-.016.388-.021.374-.025.36-.03.345-.033.333c-.196 1.74-.616 2.933-1.516 3.833-.9.9-2.092 1.32-3.833 1.516l-.333.034-.346.029-.36.025-.373.02-.588.025-.41.012-.644.013-.915.009-.98.004-3.313-.001-.73-.003-.914-.01-.433-.007-.418-.011-.403-.014-.388-.016-.374-.021-.36-.025-.345-.03-.333-.033c-1.74-.196-2.933-.616-3.833-1.516-.9-.9-1.32-2.092-1.516-3.833l-.034-.333-.029-.346-.025-.36-.02-.373-.025-.588-.012-.41-.013-.644-.009-.915-.004-.98.001-3.313.003-.73.01-.914.007-.433.011-.418.014-.403.016-.388.021-.374.025-.36.03-.345.033-.333c.196-1.74.616-2.933 1.516-3.833.9-.9 2.092-1.32 3.833-1.516l.333-.034.346-.029.36-.025.373-.02.588-.025.41-.012.644-.013.915-.009ZM6.79 7.3H4.05c.13 6.24 3.25 9.99 8.72 9.99h.31v-3.57c2.01.2 3.53 1.67 4.14 3.57h2.84c-.78-2.84-2.83-4.41-4.11-5.01 1.28-.74 3.08-2.54 3.51-4.98h-2.58c-.56 1.98-2.22 3.78-3.8 3.95V7.3H10.5v6.92c-1.6-.4-3.62-2.34-3.71-6.92Z" />
    </svg>
  );
}

function YandexLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 86.2710623 176.918193" fill="currentColor" className={className} aria-hidden="true">
      <path d="M83.1452991,0 L56.2637363,0 C29.3821734,0 6.25152625,20.004884 6.25152625,58.7643468 C6.25152625,81.8949939 17.5042735,99.3992674 36.8840049,108.151404 L0.625152625,173.167277 C-0.625152625,175.042735 0.625152625,176.918193 2.5006105,176.918193 L19.3797314,176.918193 C20.6300366,176.918193 21.8803419,176.29304 22.5054945,175.042735 L55.6385836,111.277167 L67.5164835,111.277167 L67.5164835,175.042735 C67.5164835,175.667888 68.1416361,176.918193 69.3919414,176.918193 L84.3956044,176.918193 C85.6459096,176.918193 86.2710623,176.29304 86.2710623,175.042735 L86.2710623,2.5006105 C85.6459096,0.625152625 85.020757,0 83.1452991,0 L83.1452991,0 Z M67.5164835,96.2735043 L57.5140415,96.2735043 C14.3785104,96.2735043 17.5042735,15.003663 55.6385836,15.003663 L68.1416361,15.003663 L68.1416361,96.2735043 L67.5164835,96.2735043 Z" />
    </svg>
  );
}

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const oauthError = searchParams.get("oauth_error") ?? "";
  const verified = searchParams.get("verified") === "1";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [unverifiedCode, setUnverifiedCode] = useState(false);
  const [resendStatus, setResendStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0); // перезапуск виджета после неудачного входа
  const [oauthConfig, setOauthConfig] = useState<{ vk: boolean; yandex: boolean } | null>(null);

  const resend = async () => {
    if (!username.trim()) return;
    setBusy(true);
    setResendStatus(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: username.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      setResendStatus(
        res.ok
          ? { ok: true, text: "Письмо отправлено. Проверьте входящие и папку «Спам»." }
          : { ok: false, text: (data.error as string) ?? "Не удалось отправить письмо." },
      );
    } catch {
      setResendStatus({ ok: false, text: "Не удалось отправить письмо. Попробуйте позже." });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    fetch("/api/auth/oauth/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => setOauthConfig(cfg ?? { vk: false, yandex: false }))
      .catch(() => setOauthConfig({ vk: false, yandex: false }));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setUnverifiedCode(false);
    setResendStatus(null);
    if (!username.trim() || !password) {
      setError("Введите email и пароль");
      return;
    }
    if (captchaEnabled && !captchaToken) {
      setError("Пройдите проверку CAPTCHA");
      return;
    }
    setBusy(true);
    const { error: err, code } = await login(username.trim(), password, captchaToken ?? undefined);
    setBusy(false);
    if (err) {
      setError(err);
      setUnverifiedCode(code === "email_unverified");
      setCaptchaToken(null);
      setTsKey((k) => k + 1);
    } else {
      navigate("/", { replace: true });
    }
  };

  return (
    <AuthScreen>
      <Card className="auth-card">
        <CardHeader className="auth-hd">
          <CardTitle>Вход</CardTitle>
          <CardDescription className="auth-card-desc">
            Войдите, чтобы открыть личный кабинет.
          </CardDescription>
        </CardHeader>
        <CardContent className="auth-cc">
          <form onSubmit={submit} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="username">Email или имя пользователя</Label>
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="you@example.com"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Пароль</Label>
                <Link to="/forgot-password" className="text-xs text-primary underline underline-offset-2">
                  Забыли пароль?
                </Link>
              </div>
              <PasswordInput
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </div>
            <CaptchaWidget key={tsKey} onToken={setCaptchaToken} />
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Вход…" : "Войти"}
            </Button>
            {(oauthError || error) && (
              <p className="text-sm text-red-700 font-medium" role="alert">{error || oauthError}</p>
            )}
            {verified && !error && (
              <p className="rounded-lg bg-emerald-500/10 p-3 text-sm font-medium text-emerald-700" role="status">
                Email подтверждён. Теперь войдите, указав email и пароль.
              </p>
            )}
            {unverifiedCode && (
              <div className="space-y-2">
                <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={resend}>
                  {busy ? "Отправка…" : "Отправить письмо повторно"}
                </Button>
                {resendStatus && (
                  <p className={`text-sm font-medium ${resendStatus.ok ? "text-emerald-600" : "text-red-700"}`} role="status">
                    {resendStatus.text}
                  </p>
                )}
              </div>
            )}
            {/* Пока конфигурация OAuth не загрузилась — резервируем высоту
                блока, чтобы карточка не меняла размер (сугроб не «ездил») */}
            {!oauthConfig && <div className="min-h-[148px] pt-1" aria-hidden />}
            {oauthConfig && (oauthConfig.vk || oauthConfig.yandex) && (
              <div className="oauth-buttons space-y-2 pt-1">
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" aria-hidden />
                  или
                  <span className="h-px flex-1 bg-border" aria-hidden />
                </div>
                {oauthConfig.vk && (
                  <a
                    href="/api/auth/oauth/vk"
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#0077FF] text-sm font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-sm bg-white/15">
                      <VkLogo className="h-3.5 w-3.5" />
                    </span>
                    Войти через VK ID
                  </a>
                )}
                {oauthConfig.yandex && (
                  <a
                    href="/api/auth/oauth/yandex"
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#1A1A1A] text-sm font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-sm bg-[#FF0000]">
                      <YandexLogo className="h-3 w-3 text-white" />
                    </span>
                    Войти через Яндекс
                  </a>
                )}
                <p className="oauth-note text-center text-xs text-muted-foreground">
                  При первом входе аккаунт ученика будет создан автоматически.
                </p>
              </div>
            )}
            <p className="text-center text-sm text-muted-foreground">
              Нет аккаунта ученика?{" "}
              <Link to="/register" className="text-primary underline underline-offset-2">Зарегистрироваться</Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </AuthScreen>
  );
}
