import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { HttpBindings } from "@hono/node-server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./router";
import { createContext } from "./context";
import { env } from "./lib/env";
import { log } from "./lib/logger";
import { handleClientLog } from "./lib/clientlog";
import { REQUEST_ID_HEADER, runWithRequestId } from "./lib/requestcontext";
import { runMigrations } from "./lib/migrate";
import { rateLimit } from "./lib/ratelimit";

if (env.isProduction) {
  await runMigrations();
}

const app = new Hono<{ Bindings: HttpBindings }>();

// CSP-разрешения для inline-скриптов index.html (сейчас это скрипт темы,
// применяющий сохранённую тему до первой отрисовки). Хэши считаем по фактически
// собранному HTML — форматирование в dist отличается от исходника.
function inlineScriptHashes(): string {
  try {
    const html = fs.readFileSync(path.resolve(import.meta.dirname, "public/index.html"), "utf-8");
    return [...html.matchAll(/<script>(.*?)<\/script>/gs)]
      .map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`)
      .join(" ");
  } catch {
    return "";
  }
}
const CSP_INLINE_SCRIPTS = inlineScriptHashes();

// Заголовки безопасности на все ответы. CSP разрешает только собственные
// скрипты (inline — по sha256 из собранного index.html) и Google Fonts;
// внешние скрипты/фреймы/объекты запрещены.
app.use("*", async (c, next) => {
  await next();
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  c.res.headers.set("X-Frame-Options", "DENY");
  c.res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  c.res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.res.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      `script-src 'self' ${CSP_INLINE_SCRIPTS} https://mc.yandex.ru https://smartcaptcha.yandexcloud.net`.trim(),
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      // Аватарки учеников грузятся с доменов OAuth-провайдеров (VK, Яндекс)
      "img-src 'self' data: blob: https:",
      // Яндекс.Метрика отправляет данные со страниц; SmartCaptcha — проверка CAPTCHA
      "connect-src 'self' https://mc.yandex.ru https://smartcaptcha.yandexcloud.net",
      // Виджет Яндекс SmartCaptcha рендерится во фрейме
      "frame-src https://smartcaptcha.yandexcloud.net",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  );
  if ((c.req.header("x-forwarded-proto") ?? "") === "https") {
    c.res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
});

// One middleware for both halves of request observability, because they need the
// same scope and the same id:
//   - G3 correlation: mint a request id, echo it on the response header (what the
//     browser logger reads), and run the rest of the request inside it so every
//     server log line carries it.
//   - G4 access log: one line per request with method/path/status/duration, so
//     "who called what and how long did it take" is answerable. Until now only
//     failures were logged at all, and success left no trace.
// /api/log is skipped: it is the browser's log sink, and an access line per
// POSTed batch would be self-amplifying noise in the very file it writes.
app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  if (c.req.path === "/api/log") {
    await next();
    return;
  }
  const start = Date.now();
  await runWithRequestId(requestId, async () => {
    await next();
    // Set the header AFTER next(): the tRPC route hands Hono a raw Response
    // built by fetchRequestHandler, which carries its own headers, so a
    // c.header() called before dispatch is dropped on that path. Setting it on
    // the resolved c.res covers every route, including the tRPC one.
    c.res.headers.set(REQUEST_ID_HEADER, requestId);
    // Only /api/* is logged. In production serveStaticFiles() registers a
    // catch-all AFTER this middleware, so a page load pulls in every asset as
    // its own request — logging those would bury the API calls the agent reads
    // this file for, and inflate the log for no diagnostic gain.
    if (!c.req.path.startsWith("/api/")) return;
    log.info("request", {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Date.now() - start,
    });
  });
});

// Scoped to the tRPC route, NOT global: on the dev server (@hono/vite-dev-server)
// a global bodyLimit breaks bodyless requests. Hono's bodyLimit reads any truthy
// request stream to the end and then rebuilds the Request with `new Request(raw,
// { body, duplex: "half" })`; the dev server's Response/Request class makes that
// rebuild throw `TypeError: Cannot read private member #state ...`, so every
// bodyless request (DELETE/PATCH on the app's own REST routes) 500s at dispatch.
// /api/log keeps its own 64KB caps in lib/clientlog.ts, so it needs no middleware.
// Прикладной rate limiting по группам маршрутов (см. lib/ratelimit.ts).
// Аутентификация и OAuth — самая чувствительная зона: строже всего.
app.use("/api/auth/*", rateLimit({ windowMs: 60_000, max: 30, prefix: "auth" }));
app.use("/api/trpc/*", rateLimit({ windowMs: 60_000, max: 300, prefix: "trpc" }));
app.use("/api/files/*", rateLimit({ windowMs: 60_000, max: 120, prefix: "files" }));
app.use("/api/log", rateLimit({ windowMs: 60_000, max: 60, prefix: "log" }));
app.use("/api/trpc/*", bodyLimit({ maxSize: 90 * 1024 * 1024 }));
app.use("/api/trpc/*", async (c) => {
  const res = await fetchRequestHandler({
    endpoint: "/api/trpc",
    req: c.req.raw,
    router: appRouter,
    createContext,
  });
  // Секьюрити-аудит: ошибки адаптера tRPC (METHOD_NOT_SUPPORTED, путь процедуры
  // в сообщении) раскрывают структуру API. Все 4xx/5xx от tRPC возвращаем с
  // обобщённым сообщением; внутренние ошибки процедур и так маскируются tRPC.
  if (res.status >= 400 && (res.headers.get("content-type") ?? "").includes("application/json")) {
    try {
      const body: unknown = await res.json();
      const sanitize = (node: unknown): void => {
        if (Array.isArray(node)) {
          node.forEach(sanitize);
          return;
        }
        if (node && typeof node === "object") {
          const rec = node as Record<string, unknown>;
          // Убираем раскрытие внутренней структуры API: путь процедуры,
          // стек, детали валидации zod.
          delete rec.path;
          delete rec.stack;
          delete rec.zodError;
          if (typeof rec.code === "number" && rec.code < 0 && "data" in rec && typeof rec.message === "string") {
            rec.message = "Некорректный запрос";
          }
          Object.values(rec).forEach(sanitize);
        }
      };
      sanitize(body);
      const headers = new Headers(res.headers);
      return new Response(JSON.stringify(body), { status: res.status, headers });
    } catch {
      return res;
    }
  }
  return res;
});
// Browser-side log sink (see lib/clientlog.ts). Must be registered before the
// /api/* 404 catch-all below. bodyLimit guards it too: lib/clientlog.ts caps the
// body itself, but only AFTER Hono has read it into memory, and this route sits
// on the public preview URL — the cap has to bite before the read.
app.post(
  "/api/log",
  bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.body(null, 413) }),
  handleClientLog,
);
// Аутентификация администратора (имя пользователя + пароль, сессионная кука)
import { authRoutes } from "./routers/auth";
app.route("/api/auth", authRoutes);

// Вход через VK ID и Яндекс (OAuth 2.1 / 2.0)
import { oauthRoutes } from "./routers/oauth";
app.route("/api/auth/oauth", oauthRoutes);

// Постоянная раздача изображений, встроенных в условия и решения
import { filesRoutes } from "./routes/files";
app.route("/api/files", filesRoutes);

// Публичные материалы вариантов: PDF с заданиями и ZIP с файлами для выполнения
import { variantDownloadsRoutes } from "./routes/variantDownloads";
app.route("/api", variantDownloadsRoutes);

app.all("/api/*", (c) => c.json({ error: "Not Found" }, 404));

// Unhandled request errors must reach /tmp/kimi-logs/app.log, not just stdout:
// that file is what the building agent reads when a preview 500s, and without
// this the log looks clean while the request actually failed. Response stays a
// generic 500 (no stack leaked to the caller); the detail goes to the log only.
app.onError((err, c) => {
  log.error("unhandled request error", {
    method: c.req.method,
    path: c.req.path,
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  return c.json({ error: "Internal Server Error" }, 500);
});

export default app;

if (env.isProduction) {
  const { serve } = await import("@hono/node-server");
  const { serveStaticFiles } = await import("./lib/vite");
  serveStaticFiles(app);

  const port = parseInt(process.env.PORT || "3000");
  const server = serve({ fetch: app.fetch, port }, () => {
    log.info(`Server running on http://localhost:${port}/`);
  }) as import("node:http").Server;
  // Защита от медленных клиентов (slowloris): ограничиваем время на заголовки
  // и на весь запрос. 120 с покрывает медленную загрузку файлов до 50 МБ.
  server.headersTimeout = 20_000;
  server.requestTimeout = 120_000;
}
