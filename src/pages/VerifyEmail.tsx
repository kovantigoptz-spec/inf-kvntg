import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";

type Status = "loading" | "verified" | "invalid" | "expired" | "used";

// Страница, на которую ведёт ссылка из письма: /verify-email?token=...
// Подтверждает email и предлагает войти (или уходит в кабинет, если уже вошли).
export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const { user } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>("loading");
  const [email, setEmail] = useState("");
  const [resendTo, setResendTo] = useState("");
  const [resendStatus, setResendStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      setStatus("invalid");
      return;
    }
    // Строгий режим React вызывает эффект дважды — второй запрос получил бы
    // «used» (токен одноразовый) и перезаписал бы экран успеха. Отменяем
    // обработку результата, если эффект уже переустановился.
    let cancelled = false;
    fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        if (cancelled) return;
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setEmail((data.email as string) ?? "");
          setStatus("verified");
        } else {
          setResendTo((data.email as string) ?? "");
          setStatus((data.reason as Status) ?? "invalid");
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("invalid");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Если пользователь уже вошёл в этот аккаунт в этом браузере — сразу в кабинет
  useEffect(() => {
    if (status === "verified" && user?.role === "student") {
      navigate("/dashboard", { replace: true });
    }
  }, [status, user, navigate]);

  const resend = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResendStatus(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resendTo }),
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

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>Подтверждение email</CardTitle>
          <CardDescription>
            {status === "loading" && "Проверяем ссылку…"}
            {status === "verified" && "Адрес электронной почты подтверждён."}
            {status === "expired" && "Ссылка подтверждения истекла."}
            {status === "used" && "Этот email уже был подтверждён ранее."}
            {status === "invalid" && "Ссылка подтверждения недействительна."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {status === "loading" && (
            <p className="text-sm text-muted-foreground">Пожалуйста, подождите.</p>
          )}
          {status === "verified" && (
            <>
              {email && (
                <p className="text-sm">
                  Аккаунт <span className="break-all font-semibold">{email}</span> готов к использованию.
                </p>
              )}
              <Button asChild className="w-full">
                <Link to="/login?verified=1">Войти</Link>
              </Button>
            </>
          )}
          {status === "used" && (
            <>
              <p className="text-sm text-muted-foreground">
                Ссылка из письма работает один раз. Аккаунт уже подтверждён — можно просто войти.
              </p>
              <Button asChild className="w-full">
                <Link to="/login?verified=1">Войти</Link>
              </Button>
            </>
          )}
          {(status === "expired" || status === "invalid") && (
            <>
              <p className="text-sm text-muted-foreground">
                {status === "expired"
                  ? "Ссылка из письма действует 24 часа. Укажите email, и мы отправим новое письмо."
                  : "Возможно, ссылка обрезана почтовой программой. Укажите email, и мы отправим новое письмо."}
              </p>
              <form onSubmit={resend} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="resend-email">Электронная почта</Label>
                  <Input
                    id="resend-email"
                    type="email"
                    value={resendTo}
                    onChange={(e) => setResendTo(e.target.value)}
                    autoComplete="email"
                    placeholder="you@example.com"
                    required
                  />
                </div>
                {resendStatus && (
                  <p className={`text-sm font-medium ${resendStatus.ok ? "text-emerald-600" : "text-red-700"}`} role="status">
                    {resendStatus.text}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? "Отправка…" : "Отправить письмо повторно"}
                </Button>
              </form>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
