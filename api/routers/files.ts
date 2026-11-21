import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { createRouter, adminProcedure, studentProcedure } from "../middleware";
import { storage } from "../lib/storage";
import { getDb } from "../queries/connection";
import { submissionFileBlobs, submissionFileChunks } from "../../db/schema";

const IMAGE_TYPES: Record<string, string> = {
  "image/png": "jpg", // PNG перекодируется в JPEG на клиенте (аудит хранилища не принимает PNG)
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

// Типы файлов, разрешённые как вложения к заданиям. Аудит хранилища принимает
// только изображения и текст; PDF/DOCX/ZIP и другие бинарники отклоняются
// на модерации (STORAGE_UPSTREAM_ERROR). PNG намеренно отсутствует — аудит его
// не принимает, клиент перекодирует PNG в JPEG перед загрузкой.
const ATTACHMENT_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "text/plain": "txt",
  "text/csv": "csv",
};

export const filesRouter = createRouter({
  // Загрузка изображения администратором (для вставки в условие/решение)
  uploadImage: adminProcedure
    .input(
      z.object({
        name: z.string().min(1).max(512),
        contentType: z.string().min(1).max(100),
        contentBase64: z.string().max(12 * 1024 * 1024), // до ~9 МБ исходного файла
      }),
    )
    .mutation(async ({ input }) => {
      const ext = IMAGE_TYPES[input.contentType];
      if (!ext) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Допустимы только изображения (PNG, JPEG, GIF, WebP)" });
      }
      const bytes = Uint8Array.from(Buffer.from(input.contentBase64, "base64"));
      if (bytes.length > 8 * 1024 * 1024) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Изображение больше 8 МБ" });
      }
      // Плоское имя без папок: в HTML картинка вставляется как /api/files/<имя>,
      // односегментный путь корректно работает у прокси и в редакторе.
      const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const saved = await storage.uploadFile({
        fileContent: bytes,
        fileName: safeName,
        contentType: input.contentType,
      });
      return { key: saved.key, size: saved.size };
    }),

  // Загрузка файла-вложения к заданию (документы, архивы, изображения)
  uploadAttachment: adminProcedure
    .input(
      z.object({
        name: z.string().min(1).max(512),
        contentType: z.string().min(1).max(100),
        contentBase64: z.string().max(30 * 1024 * 1024), // до ~22 МБ исходного файла
      }),
    )
    .mutation(async ({ input }) => {
      const ext = ATTACHMENT_TYPES[input.contentType];
      if (!ext) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Допустимы файлы: TXT, CSV, JPEG, GIF, WebP",
        });
      }
      const bytes = Uint8Array.from(Buffer.from(input.contentBase64, "base64"));
      if (bytes.length > 20 * 1024 * 1024) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Файл больше 20 МБ" });
      }
      // Расширение файла — только из белого списка для ДАННОГО MIME-типа:
      // раньше любое alnum-расширение принималось при разрешённом contentType,
      // и файл можно было раздать с подставным расширением (security audit).
      const ALLOWED_EXTS: Record<string, string[]> = {
        "image/jpeg": ["jpg", "jpeg"],
        "image/gif": ["gif"],
        "image/webp": ["webp"],
        "text/plain": ["txt"],
        "text/csv": ["csv", "txt"],
      };
      const origExt = input.name.includes(".") ? input.name.split(".").pop()!.toLowerCase() : "";
      const finalExt = (ALLOWED_EXTS[input.contentType] ?? [ext]).includes(origExt) ? origExt : ext;
      const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${finalExt}`;
      const saved = await storage.uploadFile({
        fileContent: bytes,
        fileName: safeName,
        contentType: input.contentType,
      });
      return { key: saved.key, size: saved.size };
    }),

  // Загрузка файла с выполненным заданием — ученик (развёрнутые ответы).
  // Файлы хранятся в базе: объектное хранилище отклоняет бинарные форматы
  // (документы Office, КуМир, Python) на аудите.
  uploadSubmission: studentProcedure
    .input(
      z.object({
        name: z.string().min(1).max(512),
        contentType: z.string().min(1).max(100),
        contentBase64: z.string().max(70 * 1024 * 1024), // до ~50 МБ исходного файла
      }),
    )
    .mutation(async ({ input }) => {
      const ext = input.name.includes(".") ? input.name.split(".").pop()!.toLowerCase() : "";
      // Расширение решает: MIME-тип у документов Office в браузерах разный
      const ALLOWED = [
        "doc", "docx", "odt", "ppt", "pptx", "odp", "xls", "xlsx", "ods",
        "kum", "py", "txt", "csv", "zip", "rar",
        "jpg", "jpeg", "png", "gif", "webp",
      ];
      if (!ALLOWED.includes(ext)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Допустимы файлы: DOC, DOCX, ODT, PPT, PPTX, ODP, XLS, XLSX, ODS, KUM, PY, TXT, CSV, ZIP, RAR, JPEG, PNG, GIF, WebP",
        });
      }
      const bytes = Buffer.from(input.contentBase64, "base64");
      if (bytes.length > 50 * 1024 * 1024) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Файл больше 50 МБ" });
      }
      const contentType =
        input.contentType && input.contentType.length <= 100 ? input.contentType : "application/octet-stream";
      const key = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const db = getDb();
      // TiDB ограничивает размер одиночной записи ~6 МБ: файлы больше
      // 4 МБ раскладываем на чанки по 4 МБ (hex-кодирование в текстовом
      // протоколе удваивает пакет, поэтому чанк берём с запасом).
      const CHUNK = 4 * 1024 * 1024;
      if (bytes.length > CHUNK) {
        await db.insert(submissionFileBlobs).values({
          key,
          name: input.name.slice(0, 255),
          contentType,
          size: bytes.length,
          content: Buffer.alloc(0),
        });
        for (let seq = 0, off = 0; off < bytes.length; seq++, off += CHUNK) {
          await db.insert(submissionFileChunks).values({
            fileKey: key,
            seq,
            data: bytes.subarray(off, Math.min(off + CHUNK, bytes.length)),
          });
        }
      } else {
        await db.insert(submissionFileBlobs).values({
          key,
          name: input.name.slice(0, 255),
          contentType,
          size: bytes.length,
          content: bytes,
        });
      }
      return { key, size: bytes.length };
    }),
});
