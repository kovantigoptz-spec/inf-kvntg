import type { Hono } from "hono";
import type { HttpBindings } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import fs from "fs";
import path from "path";

type App = Hono<{ Bindings: HttpBindings }>;

export function serveStaticFiles(app: App) {
  const distPath = path.resolve(import.meta.dirname, "../dist/public");

  // Кэширование статики: Vite-ассеты с хэшем в имени — навсегда, index.html —
  // без кэша (иначе после деплоя клиенты держали бы старый код).
  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.status === 200) c.res.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  });
  app.use("*", async (c, next) => {
    await next();
    if (c.req.path === "/" || c.req.path === "/index.html") {
      c.res.headers.set("Cache-Control", "no-cache");
    }
  });

  app.use("*", serveStatic({ root: "./dist/public" }));

  app.notFound((c) => {
    const accept = c.req.header("accept") ?? "";
    const p = c.req.path;
    // SPA-fallback: не-/api пути без расширения (маршруты вроде /admin, /tasks/5)
    // отдаём index.html независимо от Accept — иначе прямой заход curl/без Accept
    // получал JSON 404. Пути с расширением и всё под /api — остаются JSON 404.
    const looksLikeFile = /\.[a-z0-9]{1,8}$/i.test(p);
    if (!accept.includes("text/html") && (looksLikeFile || p.startsWith("/api"))) {
      return c.json({ error: "Not Found" }, 404);
    }
    const indexPath = path.resolve(distPath, "index.html");
    const content = fs.readFileSync(indexPath, "utf-8");
    return c.html(content);
  });
}
