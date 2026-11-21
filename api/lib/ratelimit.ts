import type { MiddlewareHandler } from "hono";

// Прикладной rate limiting (защита от L7-злоупотреблений: перебор паролей,
// флод форм, исчерпания ресурсов). Объёмные DDoS-атаки отбиваются на уровне
// платформы/сети — здесь ограничиваем частоту запросов с одного IP по группам
// маршрутов. Окно скользящее, счётчики в памяти процесса (один инстанс).
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

// Периодическая сборка протухших счётчиков, чтобы карта не росла бесконечно
setInterval(() => {
  const now = Date.now();
  for (const [key, b] of buckets) {
    if (b.resetAt < now) buckets.delete(key);
  }
}, 60 * 1000).unref();

// Реальный IP клиента — см. комментарий в api/lib/captcha.ts: X-Real-IP от
// nginx, иначе ПОСЛЕДНЯЯ запись XFF (первую клиент подделывает сам и ротация
// XFF обходила прикладные лимиты).
function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  const real = c.req.header("x-real-ip")?.trim();
  if (real) return real;
  const fwd = c.req.header("x-forwarded-for");
  if (fwd) {
    const parts = fwd.split(",");
    const last = parts[parts.length - 1]?.trim();
    if (last) return last;
  }
  return "local";
}

export function rateLimit(opts: { windowMs: number; max: number; prefix: string }): MiddlewareHandler {
  return async (c, next) => {
    const now = Date.now();
    const key = `${opts.prefix}:${clientIp(c)}`;
    let b = buckets.get(key);
    if (!b || b.resetAt < now) {
      b = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, b);
    }
    b.count += 1;
    if (b.count > opts.max) {
      c.header("Retry-After", String(Math.ceil((b.resetAt - now) / 1000)));
      return c.json({ error: "Слишком много запросов. Попробуйте позже." }, 429);
    }
    await next();
  };
}
