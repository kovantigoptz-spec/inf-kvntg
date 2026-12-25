import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { desc, eq } from "drizzle-orm";
import { createRouter, adminProcedure, studentProcedure } from "../middleware";
import { storage } from "../lib/storage";
import { getDb } from "../queries/connection";
import { buildDocx, documentIsEmpty } from "../lib/docx";
import { studentDocuments, students, submissionFileBlobs, submissionFileChunks } from "../../db/schema";

const EMPTY_DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] });

const IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

// Документы учеников из текстового редактора: черновики и отправки на проверку.
// При отправке сервер собирает .docx из JSON редактора, кладёт его в
// submission_file_blobs (как файлы развёрнутых ответов) и фиксирует ключ
// у документа — администратор скачивает файл по /api/files/<key>.
export const documentsRouter = createRouter({
  // Мои документы (список для личного кабинета редактора)
  my: studentProcedure.query(async ({ ctx }) => {
    const db = getDb();
    const rows = await db
      .select({
        id: studentDocuments.id,
        title: studentDocuments.title,
        status: studentDocuments.status,
        updatedAt: studentDocuments.updatedAt,
        submittedAt: studentDocuments.submittedAt,
      })
      .from(studentDocuments)
      .where(eq(studentDocuments.studentId, ctx.student.id))
      .orderBy(desc(studentDocuments.updatedAt));
    return rows;
  }),

  // Один документ: свой — ученику, любой — администратору
  get: studentProcedure.input(z.object({ id: z.number().int().positive() })).query(async ({ ctx, input }) => {
    const db = getDb();
    const [row] = await db
      .select()
      .from(studentDocuments)
      .where(eq(studentDocuments.id, input.id))
      .limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Документ не найден" });
    if (Number(row.studentId) !== ctx.student.id) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к этому документу" });
    }
    return row;
  }),

  create: studentProcedure
    .input(z.object({ title: z.string().min(1).max(255) }))
    .mutation(async ({ ctx, input }) => {
      const db = getDb();
      const result = await db.insert(studentDocuments).values({
        studentId: ctx.student.id,
        title: input.title,
        content: EMPTY_DOC,
      });
      return { id: Number(result[0].insertId) };
    }),

  // Сохранение черновика: только владелец и только пока статус draft
  save: studentProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        title: z.string().min(1).max(255),
        content: z.string().min(1).max(600 * 1024),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // content должен быть валидным JSON-документом редактора
      try {
        const parsed = JSON.parse(input.content) as { type?: string };
        if (parsed?.type !== "doc") throw new Error("bad doc");
      } catch {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Некорректное содержимое документа" });
      }
      const db = getDb();
      const [row] = await db
        .select({ studentId: studentDocuments.studentId, status: studentDocuments.status })
        .from(studentDocuments)
        .where(eq(studentDocuments.id, input.id))
        .limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Документ не найден" });
      if (Number(row.studentId) !== ctx.student.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к этому документу" });
      }
      if (row.status !== "draft") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Отправленный на проверку документ нельзя редактировать" });
      }
      await db
        .update(studentDocuments)
        .set({ title: input.title, content: input.content })
        .where(eq(studentDocuments.id, input.id));
      return { ok: true };
    }),

  // Отправка на проверку: финальное сохранение + генерация .docx.
  // Повторная отправка возможна, пока преподаватель не начал проверку —
  // файл просто пересобирается и перезаписывается под новым ключом.
  submit: studentProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        title: z.string().min(1).max(255),
        content: z.string().min(1).max(600 * 1024),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      let parsed: { type?: string };
      try {
        parsed = JSON.parse(input.content) as { type?: string };
        if (parsed?.type !== "doc") throw new Error("bad doc");
      } catch {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Некорректное содержимое документа" });
      }
      if (documentIsEmpty(input.content)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Нельзя отправить пустой документ" });
      }
      const db = getDb();
      const [row] = await db
        .select()
        .from(studentDocuments)
        .where(eq(studentDocuments.id, input.id))
        .limit(1);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Документ не найден" });
      if (Number(row.studentId) !== ctx.student.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Нет доступа к этому документу" });
      }

      const displayName = ctx.student.email ?? ctx.student.username;
      const buf = await buildDocx(input.title, displayName, input.content);

      const key = `doc-${input.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.docx`;
      // Как в uploadSubmission: больше 4 МБ — чанками (лимит TiDB на запись ~6 МБ)
      const CHUNK = 4 * 1024 * 1024;
      if (buf.length > CHUNK) {
        await db.insert(submissionFileBlobs).values({
          key,
          name: `${input.title}.docx`.slice(0, 255),
          contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size: buf.length,
          content: Buffer.alloc(0),
        });
        for (let seq = 0, off = 0; off < buf.length; seq++, off += CHUNK) {
          await db.insert(submissionFileChunks).values({
            fileKey: key,
            seq,
            data: buf.subarray(off, Math.min(off + CHUNK, buf.length)),
          });
        }
      } else {
        await db.insert(submissionFileBlobs).values({
          key,
          name: `${input.title}.docx`.slice(0, 255),
          contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size: buf.length,
          content: buf,
        });
      }

      await db
        .update(studentDocuments)
        .set({
          title: input.title,
          content: input.content,
          status: "submitted",
          fileKey: key,
          submittedAt: new Date(),
        })
        .where(eq(studentDocuments.id, input.id));
      return { ok: true, fileKey: key };
    }),

  // Загрузка изображения для вставки в документ (ученик).
  // Как files.uploadImage, но для ученической сессии.
  uploadImage: studentProcedure
    .input(
      z.object({
        name: z.string().min(1).max(512),
        contentType: z.string().min(1).max(100),
        contentBase64: z.string().max(12 * 1024 * 1024),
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
      const safeName = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const saved = await storage.uploadFile({
        fileContent: bytes,
        fileName: safeName,
        contentType: input.contentType,
      });
      return { key: saved.key, size: saved.size };
    }),

  // Отправленные документы для администратора
  adminList: adminProcedure.query(async () => {
    const db = getDb();
    const rows = await db
      .select({
        id: studentDocuments.id,
        title: studentDocuments.title,
        status: studentDocuments.status,
        submittedAt: studentDocuments.submittedAt,
        createdAt: studentDocuments.createdAt,
        fileKey: studentDocuments.fileKey,
        fileSize: submissionFileBlobs.size,
        username: students.username,
        email: students.email,
      })
      .from(studentDocuments)
      .innerJoin(students, eq(studentDocuments.studentId, students.id))
      .leftJoin(submissionFileBlobs, eq(studentDocuments.fileKey, submissionFileBlobs.key))
      .where(eq(studentDocuments.status, "submitted"))
      .orderBy(desc(studentDocuments.submittedAt));
    return rows;
  }),
});
