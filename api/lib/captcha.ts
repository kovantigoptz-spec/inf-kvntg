import { env } from "./env";
import { log } from "./logger";

// Проверка токена Яндекс SmartCaptcha (API /validate).
// Без SMARTCAPTCHA_SERVER_KEY в env проверка пропускается (локальная разработка/превью).
// Токен одноразовый, срок жизни — 5 минут: после неудачной отправки формы виджет
// нужно пересоздавать (на клиенте это делает key-перемонтирование CaptchaWidget).

export async function verifyCaptcha(token: string, remoteIp?: string): Promise<boolean> {
  if (!env.smartCaptchaServerKey) return true;
  if (!token) return false;
  try {
    const params = new URLSearchParams({ secret: env.smartCaptchaServerKey, token });
    if (remoteIp) params.set("ip", remoteIp);
    const res = await fetch("https://smartcaptcha.yandexcloud.net/validate", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    const data = (await res.json()) as { status?: string; message?: string; host?: string };
    if (data.status !== "ok") {
      log.warn(`smartcaptcha: проверка не пройдена: ${data.message || data.status || "unknown"}`);
    }
    return data.status === "ok";
  } catch (e) {
    log.warn(`smartcaptcha: ошибка запроса validate: ${String(e)}`);
    // При недоступности Яндекса не блокируем пользователей — антибот-защита
    // остаётся на rate-limit; капча — дополнительный, а не критичный слой.
    return true;
  }
}

export function clientIp(c: { req: { header: (n: string) => string | undefined } }): string | undefined {
  const fwd = c.req.header("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return undefined;
}
