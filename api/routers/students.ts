import { z } from "zod";
import { eq, asc, desc, count, max, inArray, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createRouter, studentProcedure, adminProcedure } from "../middleware";
import { getDb } from "../queries/connection";
import { log } from "../lib/logger";
import {
  taskAttempts,
  tasks,
  topics,
  variantAttempts,
  variants,
  students,
  studentOauthAccounts,
  variantAttemptTasks,
  submissionFiles,
  submissionFileBlobs,
  submissionFileChunks,
  homeworks,
  homeworkTasks,
  homeworkAttempts,
  homeworkTaskResults,
} from "../../db/schema";
import { gradeForScore, parseGradeScale } from "./variants";

export const studentsRouter = createRouter({
  // Дашборд личного кабинета: статистика по темам и по вариантам
  dashboard: studentProcedure.query(async ({ ctx }) => {
    const db = getDb();
    const sid = ctx.student.id;

    const [totRow] = await db
      .select({
        // считаем ЗАДАЧИ, а не попытки: задача «решена», если хотя бы один ответ верный
        attempted: sql<number>`COUNT(DISTINCT ${taskAttempts.taskId})`,
        correct: sql<number>`COUNT(DISTINCT CASE WHEN ${taskAttempts.correct} = 1 THEN ${taskAttempts.taskId} END)`,
        attempts: count(),
        correctAttempts: sql<number>`COALESCE(SUM(${taskAttempts.correct}), 0)`,
      })
      .from(taskAttempts)
      .where(eq(taskAttempts.studentId, sid));
    const totalAttempted = Number(totRow.attempted);
    const totalCorrect = Number(totRow.correct);
    const totalAttempts = Number(totRow.attempts);
    const totalCorrectAttempts = Number(totRow.correctAttempts);

    const topicRows = await db
      .select({
        topicId: topics.id,
        topicName: topics.name,
        attempted: sql<number>`COUNT(DISTINCT ${taskAttempts.taskId})`,
        correct: sql<number>`COUNT(DISTINCT CASE WHEN ${taskAttempts.correct} = 1 THEN ${taskAttempts.taskId} END)`,
      })
      .from(taskAttempts)
      .innerJoin(tasks, eq(taskAttempts.taskId, tasks.id))
      .innerJoin(topics, eq(tasks.topicId, topics.id))
      .where(eq(taskAttempts.studentId, sid))
      .groupBy(topics.id, topics.name)
      .orderBy(desc(count()));

    const variantRows = await db
      .select({
        id: variantAttempts.id,
        variantId: variants.id,
        variantName: variants.name,
        score: variantAttempts.score,
        total: variantAttempts.total,
        status: variantAttempts.status,
        gradeScale: variants.gradeScale,
        createdAt: variantAttempts.createdAt,
      })
      .from(variantAttempts)
      .innerJoin(variants, eq(variantAttempts.variantId, variants.id))
      .where(eq(variantAttempts.studentId, sid))
      .orderBy(desc(variantAttempts.createdAt))
      .limit(50);

    const variantTotal = variantRows.length;
    const variantAvg =
      variantTotal > 0
        ? Math.round(
            (variantRows.reduce((acc, r) => acc + (r.total > 0 ? (r.score / r.total) * 100 : 0), 0) /
              variantTotal) *
              10,
          ) / 10
        : 0;

    return {
      totals: {
        attempted: totalAttempted,
        correct: totalCorrect,
        percent: totalAttempted > 0 ? Math.round((totalCorrect / totalAttempted) * 100) : 0,
        attempts: totalAttempts,
        correctAttempts: totalCorrectAttempts,
        attemptsPercent: totalAttempts > 0 ? Math.round((totalCorrectAttempts / totalAttempts) * 100) : 0,
        variantsCount: variantTotal,
        variantsAvg: variantAvg,
      },
      topics: topicRows.map((r) => ({
        topicId: Number(r.topicId),
        topicName: r.topicName,
        attempted: Number(r.attempted),
        correct: Number(r.correct ?? 0),
        percent:
          Number(r.attempted) > 0
            ? Math.round((Number(r.correct ?? 0) / Number(r.attempted)) * 100)
            : 0,
      })),
      variants: variantRows.map((r) => ({
        id: Number(r.id),
        variantId: Number(r.variantId),
        variantName: r.variantName,
        score: r.score,
        total: r.total,
        status: r.status,
        grade: r.status === "graded" ? gradeForScore(parseGradeScale(r.gradeScale), r.score) : null,
        createdAt: r.createdAt,
      })),
    };
  }),

  // Сохранение результата прохождения варианта
  saveVariantAttempt: studentProcedure
    .input(
      z.object({
        variantId: z.number().int().positive(),
        score: z.number().int().min(0),
        total: z.number().int().min(1).max(100),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const db = getDb();
      if (input.score > input.total) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Результат не может превышать число заданий" });
      }
      const [v] = await db
        .select({ id: variants.id })
        .from(variants)
        .where(eq(variants.id, input.variantId))
        .limit(1);
      if (!v) throw new TRPCError({ code: "NOT_FOUND", message: "Вариант не найден" });
      await db.insert(variantAttempts).values({
        studentId: ctx.student.id,
        variantId: input.variantId,
        score: input.score,
        total: input.total,
      });
      return { ok: true };
    }),

  // --- Управление пользователями (только администратор) ---

  // Список учеников с провайдерами OAuth и статистикой активности
  adminList: adminProcedure.query(async () => {
    const db = getDb();
    const rows = await db.select().from(students).orderBy(asc(students.username));

    const oauthRows = await db.select().from(studentOauthAccounts);
    const providersByStudent = new Map<number, string[]>();
    for (const r of oauthRows) {
      const list = providersByStudent.get(r.studentId) ?? [];
      list.push(r.provider);
      providersByStudent.set(r.studentId, list);
    }

    const [taskStats, variantStats, homeworkStats] = await Promise.all([
      db
        .select({ studentId: taskAttempts.studentId, attempted: count(), lastAt: max(taskAttempts.createdAt) })
        .from(taskAttempts)
        .groupBy(taskAttempts.studentId),
      db
        .select({ studentId: variantAttempts.studentId, attempted: count() })
        .from(variantAttempts)
        .groupBy(variantAttempts.studentId),
      db
        .select({ studentId: homeworks.studentId, value: count() })
        .from(homeworks)
        .groupBy(homeworks.studentId),
    ]);
    const taskMap = new Map(taskStats.map((s) => [s.studentId, s]));
    const variantMap = new Map(variantStats.map((s) => [s.studentId, Number(s.attempted)]));
    const homeworkMap = new Map(homeworkStats.map((s) => [s.studentId, Number(s.value)]));

    return rows.map((s) => ({
      id: s.id,
      username: s.username,
      email: s.email,
      avatarUrl: s.avatarUrl,
      blockedAt: s.blockedAt,
      createdAt: s.createdAt,
      providers: providersByStudent.get(s.id) ?? [],
      taskAttempts: Number(taskMap.get(s.id)?.attempted ?? 0),
      variantAttempts: variantMap.get(s.id) ?? 0,
      homeworks: homeworkMap.get(s.id) ?? 0,
      lastActivityAt: taskMap.get(s.id)?.lastAt ?? null,
    }));
  }),

  // Блокировка / разблокировка ученика. Заблокированный не может войти
  // (пароль и OAuth) и считается неавторизованным в рамках действующей сессии.
  setBlocked: adminProcedure
    .input(z.object({ id: z.number().int().positive(), blocked: z.boolean() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [s] = await db.select({ id: students.id }).from(students).where(eq(students.id, input.id)).limit(1);
      if (!s) throw new TRPCError({ code: "NOT_FOUND", message: "Пользователь не найден" });
      await db
        .update(students)
        .set({ blockedAt: input.blocked ? new Date() : null })
        .where(eq(students.id, input.id));
      return { ok: true };
    }),

  // Полное удаление ученика вместе со всеми данными: попытки, файлы,
  // домашние задания, OAuth-привязки. Действие необратимо.
  remove: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const sid = input.id;
      const [s] = await db
        .select({ id: students.id, username: students.username })
        .from(students)
        .where(eq(students.id, sid))
        .limit(1);
      if (!s) throw new TRPCError({ code: "NOT_FOUND", message: "Пользователь не найден" });

      // Порядок удаления обязан соблюдать внешние ключи (каскадов почти нет).
      // Транзакция недоступна (planetscale-режим drizzle), поэтому шаги идут
      // последовательно; при сбое на середине администратор может повторить.
      const variantAttemptIds = (
        await db.select({ id: variantAttempts.id }).from(variantAttempts).where(eq(variantAttempts.studentId, sid))
      ).map((r) => r.id);
      if (variantAttemptIds.length) {
        await db.delete(variantAttemptTasks).where(inArray(variantAttemptTasks.attemptId, variantAttemptIds));
      }

      const homeworkAttemptIds = (
        await db.select({ id: homeworkAttempts.id }).from(homeworkAttempts).where(eq(homeworkAttempts.studentId, sid))
      ).map((r) => r.id);
      if (homeworkAttemptIds.length) {
        // Файлы отправок и их содержимое (блобы/чанки), если файл нигде больше не используется
        const fileKeys = (
          await db
            .select({ key: submissionFiles.key })
            .from(submissionFiles)
            .where(inArray(submissionFiles.attemptId, homeworkAttemptIds))
        ).map((r) => r.key);
        await db.delete(submissionFiles).where(inArray(submissionFiles.attemptId, homeworkAttemptIds));
        if (fileKeys.length) {
          const otherKeys = (
            await db.select({ key: submissionFiles.key }).from(submissionFiles).where(inArray(submissionFiles.key, fileKeys))
          ).map((r) => r.key);
          const orphan = fileKeys.filter((k) => !otherKeys.includes(k));
          if (orphan.length) {
            await db.delete(submissionFileBlobs).where(inArray(submissionFileBlobs.key, orphan));
            await db.delete(submissionFileChunks).where(inArray(submissionFileChunks.fileKey, orphan));
          }
        }
        await db.delete(homeworkTaskResults).where(inArray(homeworkTaskResults.attemptId, homeworkAttemptIds));
        await db.delete(homeworkAttempts).where(inArray(homeworkAttempts.id, homeworkAttemptIds));
      }

      await db.delete(taskAttempts).where(eq(taskAttempts.studentId, sid));
      await db.delete(variantAttempts).where(eq(variantAttempts.studentId, sid));

      const homeworkIds = (
        await db.select({ id: homeworks.id }).from(homeworks).where(eq(homeworks.studentId, sid))
      ).map((r) => r.id);
      if (homeworkIds.length) {
        await db.delete(homeworkTasks).where(inArray(homeworkTasks.homeworkId, homeworkIds));
      }
      await db.delete(homeworks).where(eq(homeworks.studentId, sid));

      await db.delete(studentOauthAccounts).where(eq(studentOauthAccounts.studentId, sid));
      await db.delete(students).where(eq(students.id, sid));

      log.info(`admin: удалён ученик #${sid} (${s.username}) вместе со всеми данными`);
      return { ok: true };
    }),
});

