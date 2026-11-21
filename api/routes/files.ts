import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { storage } from "../lib/storage";
import { getDb } from "../queries/connection";
import {
  submissionFileBlobs,
  submissionFileChunks,
  submissionFiles,
  homeworkAttempts,
  variantAttempts,
} from "../../db/schema";
import {
  getAdminById,
  getStudentById,
  parseSessionToken,
  parseStudentSessionToken,
  sessionCookieName,
} from "../auth";

// Постоянная раздача загруженных изображений: /api/files/<key>
// Клиент хранит в HTML-условии/решении ключ как /api/files/<key> — URL не протухает.
export const filesRoutes = new Hono();

type Actor = { kind: "admin" } | { kind: "student"; id: number } | null;

async function resolveActor(c: { req: { header: (name: string) => string | undefined } }): Promise<Actor> {
  const cookieHeader = c.req.header("cookie") ?? "";
  const cookies = Object.fromEntries(
    cookieHeader
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const i = s.indexOf("=");
        return [s.slice(0, i), decodeURIComponent(s.slice(i + 1))];
      }),
  );
  const token = cookies[sessionCookieName()];
  const adminId = parseSessionToken(token);
  if (adminId && (await getAdminById(adminId))) return { kind: "admin" };
  const studentId = parseStudentSessionToken(token);
  if (studentId) {
    const student = await getStudentById(studentId);
    if (student) return { kind: "student", id: student.id };
  }
  return null;
}

const cache = new Map<string, { contentType: string; bytes: Buffer; at: number }>();
const CACHE_TTL = 10 * 60 * 1000;

filesRoutes.get("/:key", async (c) => {
  const key = decodeURIComponent(c.req.param("key"));
  if (!key || key.length > 600 || key.includes("..")) {
    return c.body(null, 400);
  }
  try {
    let hit = cache.get(key);
    if (!hit || hit.at < Date.now() - CACHE_TTL) {
      const [bytes, head] = await Promise.all([
        storage.readFile({ fileKey: key }),
        storage.headFile({ fileKey: key }),
      ]);
      hit = { contentType: head.contentType ?? "application/octet-stream", bytes: Buffer.from(bytes), at: Date.now() };
      cache.set(key, hit);
    }
    c.header("Content-Type", hit.contentType);
    c.header("Cache-Control", "public, max-age=3600");
    if (hit.contentType === "image/svg+xml") {
      // SVG может содержать скрипт: при прямом открытии документа-изображения
      // скрипт выполнился бы в нашем origin. CSP без скриптов гасит это.
      c.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
    }
    return c.body(new Uint8Array(hit.bytes));
  } catch {
    // Файлы ученических отправок хранятся в базе (объектное хранилище
    // отклоняет бинарные форматы на аудите) — ищем в таблице блобов.
    // Это персональные данные учеников: качает только владелец попытки
    // или администратор; посторонним отвечаем 404, не раскрывая факт
    // существования файла.
    try {
      const db = getDb();
      const [row] = await db
        .select()
        .from(submissionFileBlobs)
        .where(eq(submissionFileBlobs.key, key))
        .limit(1);
      if (!row) return c.body(null, 404);

      const actor = await resolveActor(c);
      if (!actor) return c.body(null, 404);
      if (actor.kind === "student") {
        const [file] = await db
          .select()
          .from(submissionFiles)
          .where(eq(submissionFiles.key, key))
          .limit(1);
        if (!file) return c.body(null, 404);
        const attempts = file.scope === "homework" ? homeworkAttempts : variantAttempts;
        const [attempt] = await db
          .select({ studentId: attempts.studentId })
          .from(attempts)
          .where(eq(attempts.id, file.attemptId))
          .limit(1);
        if (!attempt || Number(attempt.studentId) !== actor.id) return c.body(null, 404);
      }

      // Файлы больше 4 МБ хранятся чанками (лимит TiDB на запись ~6 МБ)
      let bytes = row.content;
      if (bytes.length === 0 && row.size > 0) {
        const chunks = await db
          .select({ data: submissionFileChunks.data })
          .from(submissionFileChunks)
          .where(eq(submissionFileChunks.fileKey, key))
          .orderBy(asc(submissionFileChunks.seq));
        bytes = Buffer.concat(chunks.map((c) => c.data));
      }

      c.header("Content-Type", row.contentType || "application/octet-stream");
      c.header("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`);
      c.header("Cache-Control", "private, max-age=3600");
      return c.body(new Uint8Array(bytes));
    } catch {
      return c.body(null, 404);
    }
  }
});
