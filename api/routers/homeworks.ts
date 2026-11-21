import { z } from "zod";
import { eq, and, asc, desc, inArray } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createRouter, adminProcedure, studentProcedure } from "../middleware";
import { getDb } from "../queries/connection";
import {
  tasks,
  students,
  homeworks,
  homeworkTasks,
  homeworkAttempts,
  homeworkTaskResults,
  submissionFiles,
} from "../../db/schema";
import { publicTask } from "./tasks";

const baseHomeworkInput = z.object({
  name: z.string().trim().min(1, "Введите название домашнего задания").max(255),
  description: z.string().trim().max(2000).optional().default(""),
  // id заданий из базы в порядке следования
  taskIds: z.array(z.number().int().positive()).min(1, "Добавьте хотя бы одно задание").max(100),
});

// Создание: одна и та же работа назначается сразу нескольким ученикам
const homeworkCreateInput = baseHomeworkInput.extend({
  studentIds: z
    .array(z.number().int().positive("Выберите ученика"))
    .min(1, "Выберите ученика")
    .max(100, "Не более 100 учеников за раз"),
});

// Редактирование: работа уже привязана к конкретному ученику
const homeworkUpdateInput = baseHomeworkInput.extend({
  id: z.number().int().positive(),
  studentId: z.number().int().positive("Выберите ученика"),
});

async function validateRefs(db: ReturnType<typeof getDb>, studentIds: number[], taskIds: number[]) {
  const uniqueStudents = [...new Set(studentIds)];
  const foundStudents = await db
    .select({ id: students.id })
    .from(students)
    .where(inArray(students.id, uniqueStudents));
  if (foundStudents.length !== uniqueStudents.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Некоторые ученики не найдены" });
  }
  const unique = [...new Set(taskIds)];
  if (unique.length !== taskIds.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Задание добавлено дважды" });
  }
  const found = await db.select({ id: tasks.id }).from(tasks).where(inArray(tasks.id, taskIds));
  if (found.length !== taskIds.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Некоторые задания не найдены в базе" });
  }
}

// Последняя попытка ученика по домашнему заданию: статус, баллы по заданиям и файлы
async function loadLatestAttempt(db: ReturnType<typeof getDb>, studentId: number, homeworkId: number) {
  const [attempt] = await db
    .select()
    .from(homeworkAttempts)
    .where(and(eq(homeworkAttempts.studentId, studentId), eq(homeworkAttempts.homeworkId, homeworkId)))
    .orderBy(desc(homeworkAttempts.id))
    .limit(1);
  if (!attempt) return null;
  const results = await db
    .select({
      taskId: homeworkTaskResults.taskId,
      correct: homeworkTaskResults.correct,
      score: homeworkTaskResults.score,
    })
    .from(homeworkTaskResults)
    .where(eq(homeworkTaskResults.attemptId, attempt.id));
  const files = await db
    .select({
      taskId: submissionFiles.taskId,
      key: submissionFiles.key,
      name: submissionFiles.name,
      size: submissionFiles.size,
    })
    .from(submissionFiles)
    .where(and(eq(submissionFiles.scope, "homework"), eq(submissionFiles.attemptId, attempt.id)));
  // Метаданные заданий домашней работы (номер, название, максимум, тип ответа)
  const taskRows = await db
    .select({
      taskId: homeworkTasks.taskId,
      number: tasks.number,
      title: tasks.title,
      maxScore: tasks.score,
      isExtended: tasks.isExtended,
      position: homeworkTasks.position,
    })
    .from(homeworkTasks)
    .innerJoin(tasks, eq(tasks.id, homeworkTasks.taskId))
    .where(eq(homeworkTasks.homeworkId, homeworkId))
    .orderBy(asc(homeworkTasks.position), asc(homeworkTasks.id));
  const resByTask = new Map(results.map((r) => [Number(r.taskId), r]));
  return {
    id: attempt.id,
    status: attempt.status,
    score: attempt.score,
    total: attempt.total,
    createdAt: attempt.createdAt,
    tasks: taskRows.map((t, i) => {
      const r = resByTask.get(Number(t.taskId));
      return {
        position: i + 1,
        taskId: Number(t.taskId),
        number: t.number,
        title: t.title,
        maxScore: t.maxScore,
        isExtended: t.isExtended,
        correct: r ? r.correct === 1 : false,
        score: r?.score ?? null,
      };
    }),
    files,
  };
}

async function replaceHomeworkTasks(db: ReturnType<typeof getDb>, homeworkId: number, taskIds: number[]) {
  await db.delete(homeworkTasks).where(eq(homeworkTasks.homeworkId, homeworkId));
  if (taskIds.length) {
    await db.insert(homeworkTasks).values(
      taskIds.map((taskId, i) => ({ homeworkId, taskId, position: i + 1 })),
    );
  }
}

export const homeworksRouter = createRouter({
  // Список учеников для выбора при назначении (только администратор)
  students: adminQueryList(),

  // Все домашние задания (только администратор)
  list: adminProcedure.query(async () => {
    const db = getDb();
    const rows = await db
      .select({
        id: homeworks.id,
        name: homeworks.name,
        description: homeworks.description,
        studentId: students.id,
        studentUsername: students.username,
        createdAt: homeworks.createdAt,
      })
      .from(homeworks)
      .innerJoin(students, eq(homeworks.studentId, students.id))
      .orderBy(desc(homeworks.id));

    const taskRows = await db.select().from(homeworkTasks);
    const taskCount = new Map<number, number>();
    for (const r of taskRows) taskCount.set(r.homeworkId, (taskCount.get(r.homeworkId) ?? 0) + 1);

    const attemptRows = await db.select().from(homeworkAttempts);
    const attemptCount = new Map<number, number>();
    const pendingCount = new Map<number, number>();
    const bestScore = new Map<number, { score: number; total: number }>();
    for (const a of attemptRows) {
      attemptCount.set(a.homeworkId, (attemptCount.get(a.homeworkId) ?? 0) + 1);
      if (a.status === "submitted") {
        pendingCount.set(a.homeworkId, (pendingCount.get(a.homeworkId) ?? 0) + 1);
      }
      const cur = bestScore.get(a.homeworkId);
      if (!cur || a.score > cur.score) bestScore.set(a.homeworkId, { score: a.score, total: a.total });
    }

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      studentId: Number(r.studentId),
      studentUsername: r.studentUsername,
      taskCount: taskCount.get(r.id) ?? 0,
      attempts: attemptCount.get(r.id) ?? 0,
      pending: pendingCount.get(r.id) ?? 0,
      best: bestScore.get(r.id) ?? null,
      createdAt: r.createdAt,
    }));
  }),

  // Данные для редактирования — только администратор
  forEdit: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input }) => {
      const db = getDb();
      const [h] = await db.select().from(homeworks).where(eq(homeworks.id, input.id)).limit(1);
      if (!h) throw new TRPCError({ code: "NOT_FOUND", message: "Домашнее задание не найдено" });
      const rows = await db
        .select({ taskId: homeworkTasks.taskId })
        .from(homeworkTasks)
        .where(eq(homeworkTasks.homeworkId, h.id))
        .orderBy(asc(homeworkTasks.position), asc(homeworkTasks.id));
      return {
        id: h.id,
        name: h.name,
        description: h.description ?? "",
        studentId: h.studentId,
        taskIds: rows.map((r) => r.taskId),
      };
    }),

  create: adminProcedure.input(homeworkCreateInput).mutation(async ({ input }) => {
    const db = getDb();
    await validateRefs(db, input.studentIds, input.taskIds);
    // Одна работа на каждого ученика: ученики выполняют её независимо друг от друга
    for (const studentId of input.studentIds) {
      const [res] = await db.insert(homeworks).values({
        name: input.name,
        description: input.description || null,
        studentId,
      });
      await replaceHomeworkTasks(db, Number(res.insertId), input.taskIds);
    }
    return { ok: true, count: input.studentIds.length };
  }),

  update: adminProcedure
    .input(homeworkUpdateInput)
    .mutation(async ({ input }) => {
      const db = getDb();
      const [existing] = await db.select().from(homeworks).where(eq(homeworks.id, input.id)).limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Домашнее задание не найдено" });
      await validateRefs(db, [input.studentId], input.taskIds);
      await db
        .update(homeworks)
        .set({ name: input.name, description: input.description || null, studentId: input.studentId, updatedAt: new Date() })
        .where(eq(homeworks.id, input.id));
      await replaceHomeworkTasks(db, input.id, input.taskIds);
      return { ok: true };
    }),

  delete: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      // Сначала чистим зависимые строки (детализация попыток, попытки, состав заданий), затем само задание
      const attemptRows = await db
        .select({ id: homeworkAttempts.id })
        .from(homeworkAttempts)
        .where(eq(homeworkAttempts.homeworkId, input.id));
      if (attemptRows.length) {
        const ids = attemptRows.map((a) => a.id);
        await db.delete(submissionFiles).where(
          and(eq(submissionFiles.scope, "homework"), inArray(submissionFiles.attemptId, ids)),
        );
        await db.delete(homeworkTaskResults).where(inArray(homeworkTaskResults.attemptId, ids));
      }
      await db.delete(homeworkAttempts).where(eq(homeworkAttempts.homeworkId, input.id));
      await db.delete(homeworkTasks).where(eq(homeworkTasks.homeworkId, input.id));
      await db.delete(homeworks).where(eq(homeworks.id, input.id));
      return { ok: true };
    }),

  // Список домашних заданий, назначенных текущему ученику
  my: studentProcedure.query(async ({ ctx }) => {
    const db = getDb();
    const rows = await db
      .select({
        id: homeworks.id,
        name: homeworks.name,
        description: homeworks.description,
        createdAt: homeworks.createdAt,
      })
      .from(homeworks)
      .where(eq(homeworks.studentId, ctx.student.id))
      .orderBy(desc(homeworks.id));

    const attemptRows = await db
      .select()
      .from(homeworkAttempts)
      .where(eq(homeworkAttempts.studentId, ctx.student.id));
    const attemptCount = new Map<number, number>();
    const bestScore = new Map<number, { score: number; total: number }>();
    const latestId = new Map<number, number>();
    const latest = new Map<number, { status: string; score: number; total: number }>();
    for (const a of attemptRows) {
      attemptCount.set(a.homeworkId, (attemptCount.get(a.homeworkId) ?? 0) + 1);
      const cur = bestScore.get(a.homeworkId);
      if (!cur || a.score > cur.score) bestScore.set(a.homeworkId, { score: a.score, total: a.total });
      const prev = latest.get(a.homeworkId);
      if (!prev || a.id > (latestId.get(a.homeworkId) ?? 0)) {
        latest.set(a.homeworkId, { status: a.status, score: a.score, total: a.total });
        latestId.set(a.homeworkId, a.id);
      }
    }

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      attempts: attemptCount.get(r.id) ?? 0,
      best: bestScore.get(r.id) ?? null,
      latest: latest.get(r.id) ?? null,
      createdAt: r.createdAt,
    }));
  }),

  // Домашнее задание с заданиями для решения (только назначенный ученик)
  byId: studentProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const db = getDb();
      const [h] = await db.select().from(homeworks).where(eq(homeworks.id, input.id)).limit(1);
      if (!h || h.studentId !== ctx.student.id) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Домашнее задание не найдено" });
      }
      const rows = await db
        .select({ task: tasks, position: homeworkTasks.position })
        .from(homeworkTasks)
        .innerJoin(tasks, eq(tasks.id, homeworkTasks.taskId))
        .where(eq(homeworkTasks.homeworkId, h.id))
        .orderBy(asc(homeworkTasks.position), asc(homeworkTasks.id));
      return {
        id: h.id,
        name: h.name,
        description: h.description,
        tasks: rows.map((r) => publicTask(r.task)),
        myAttempt: await loadLatestAttempt(db, ctx.student.id, h.id),
      };
    }),

  // Результаты выполнения домашнего задания — дата/время и правильность каждого задания
  attempts: adminProcedure
    .input(z.object({ homeworkId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const db = getDb();
      const [h] = await db.select().from(homeworks).where(eq(homeworks.id, input.homeworkId)).limit(1);
      if (!h) throw new TRPCError({ code: "NOT_FOUND", message: "Домашнее задание не найдено" });

      const attempts = await db
        .select()
        .from(homeworkAttempts)
        .where(eq(homeworkAttempts.homeworkId, input.homeworkId))
        .orderBy(desc(homeworkAttempts.createdAt), desc(homeworkAttempts.id))
        .limit(100);
      if (attempts.length === 0) return { homework: { id: h.id, name: h.name }, attempts: [] };

      const results = await db
        .select({
          attemptId: homeworkTaskResults.attemptId,
          taskId: homeworkTaskResults.taskId,
          correct: homeworkTaskResults.correct,
          earned: homeworkTaskResults.score,
          position: homeworkTaskResults.position,
          taskNumber: tasks.number,
          taskTitle: tasks.title,
          taskScore: tasks.score,
          taskIsExtended: tasks.isExtended,
        })
        .from(homeworkTaskResults)
        .innerJoin(tasks, eq(tasks.id, homeworkTaskResults.taskId))
        .where(
          inArray(
            homeworkTaskResults.attemptId,
            attempts.map((a) => a.id),
          ),
        )
        .orderBy(asc(homeworkTaskResults.position), asc(homeworkTaskResults.id));

      const files = await db
        .select({
          attemptId: submissionFiles.attemptId,
          taskId: submissionFiles.taskId,
          key: submissionFiles.key,
          name: submissionFiles.name,
          size: submissionFiles.size,
        })
        .from(submissionFiles)
        .where(
          and(
            eq(submissionFiles.scope, "homework"),
            inArray(
              submissionFiles.attemptId,
              attempts.map((a) => a.id),
            ),
          ),
        );
      const filesByAttempt = new Map<number, typeof files>();
      for (const f of files) {
        const list = filesByAttempt.get(Number(f.attemptId)) ?? [];
        list.push(f);
        filesByAttempt.set(Number(f.attemptId), list);
      }

      const byAttempt = new Map<number, typeof results>();
      for (const r of results) {
        const list = byAttempt.get(Number(r.attemptId)) ?? [];
        list.push(r);
        byAttempt.set(Number(r.attemptId), list);
      }

      return {
        homework: { id: h.id, name: h.name },
        attempts: attempts.map((a) => ({
          id: a.id,
          status: a.status,
          score: a.score,
          total: a.total,
          createdAt: a.createdAt,
          tasks: (byAttempt.get(a.id) ?? []).map((r) => ({
            taskId: Number(r.taskId),
            number: r.taskNumber,
            title: r.taskTitle,
            score: r.taskScore,
            isExtended: r.taskIsExtended,
            correct: r.correct === 1,
            earned: r.earned,
          })),
          files: (filesByAttempt.get(a.id) ?? []).map((f) => ({
            taskId: Number(f.taskId),
            key: f.key,
            name: f.name,
            size: f.size,
          })),
        })),
      };
    }),

  // Сохранение результата прохождения домашнего задания (с детализацией по заданиям).
  // Баллы считаются на сервере: краткие задания — автоматически, развёрнутые —
  // позже, администратором; пока есть непроверенные развёрнутые, статус «на проверке».
  saveAttempt: studentProcedure
    .input(
      z.object({
        homeworkId: z.number().int().positive(),
        // Детализация: правильность каждого КРАТКОГО задания в порядке следования
        results: z
          .array(
            z.object({
              taskId: z.number().int().positive(),
              status: z.enum(["correct", "wrong", "empty"]),
            }),
          )
          .max(100),
        // Файлы с выполненными заданиями (в основном развёрнутыми)
        files: z
          .array(
            z.object({
              taskId: z.number().int().positive(),
              key: z.string().min(1).max(500),
              name: z.string().min(1).max(500),
              size: z.number().int().min(0),
            }),
          )
          .max(100)
          .optional()
          .default([]),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const db = getDb();
      const [h] = await db.select().from(homeworks).where(eq(homeworks.id, input.homeworkId)).limit(1);
      if (!h || h.studentId !== ctx.student.id) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Домашнее задание не найдено" });
      }
      // Проверяем, что все задания действительно входят в это домашнее задание
      const hwTaskRows = await db
        .select({ taskId: homeworkTasks.taskId, position: homeworkTasks.position })
        .from(homeworkTasks)
        .where(eq(homeworkTasks.homeworkId, input.homeworkId));
      const posByTask = new Map(hwTaskRows.map((r) => [r.taskId, r.position]));
      for (const r of input.results) {
        if (!posByTask.has(r.taskId)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Задание не входит в состав домашней работы" });
        }
      }
      for (const f of input.files) {
        if (!posByTask.has(f.taskId)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Задание не входит в состав домашней работы" });
        }
      }
      // Свойства заданий (развёрнутость, максимальный балл) — для всех заданий работы
      const taskIds = [...posByTask.keys()];
      const taskRows = taskIds.length
        ? await db.select({ id: tasks.id, isExtended: tasks.isExtended, score: tasks.score }).from(tasks).where(inArray(tasks.id, taskIds))
        : [];
      const taskById = new Map(taskRows.map((t) => [t.id, t]));
      const statusByTask = new Map(input.results.map((r) => [r.taskId, r.status]));

      const resultRows = [...posByTask.entries()]
        .sort((a, b) => a[1] - b[1])
        .map(([taskId, position]) => {
          const t = taskById.get(taskId);
          const isExtended = t?.isExtended ?? false;
          const status = statusByTask.get(taskId) ?? "empty";
          return {
            attemptId: 0, // заполним после вставки попытки
            taskId,
            position,
            isExtended,
            correct: isExtended ? 0 : status === "correct" ? 1 : 0,
            // Развёрнутые задания ждут оценки администратора — балл пока неизвестен
            earned: isExtended ? null : status === "correct" ? (t?.score ?? 0) : 0,
          };
        });

      const autoScore = resultRows.reduce((acc, r) => acc + (r.earned ?? 0), 0);
      const total = resultRows.reduce((acc, r) => acc + (taskById.get(r.taskId)?.score ?? 0), 0);
      const hasExtended = resultRows.some((r) => r.isExtended);

      const [res] = await db.insert(homeworkAttempts).values({
        studentId: ctx.student.id,
        homeworkId: input.homeworkId,
        score: autoScore,
        total,
        status: hasExtended ? "submitted" : "graded",
      });
      const attemptId = Number(res.insertId);
      if (resultRows.length) {
        await db.insert(homeworkTaskResults).values(
          resultRows.map((r) => ({ attemptId, taskId: r.taskId, correct: r.correct, score: r.earned, position: r.position })),
        );
      }
      if (input.files.length) {
        await db.insert(submissionFiles).values(
          input.files.map((f) => ({ scope: "homework" as const, attemptId, taskId: f.taskId, key: f.key, name: f.name, size: f.size })),
        );
      }
      return { ok: true, attemptId, status: hasExtended ? ("submitted" as const) : ("graded" as const), score: autoScore, total };
    }),

  // Выставление баллов за развёрнутые задания — только администратор
  gradeAttempt: adminProcedure
    .input(
      z.object({
        attemptId: z.number().int().positive(),
        scores: z
          .array(
            z.object({
              taskId: z.number().int().positive(),
              score: z.number().int().min(0),
            }),
          )
          .min(1)
          .max(100),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const [attempt] = await db.select().from(homeworkAttempts).where(eq(homeworkAttempts.id, input.attemptId)).limit(1);
      if (!attempt) throw new TRPCError({ code: "NOT_FOUND", message: "Попытка не найдена" });

      const results = await db
        .select({ taskId: homeworkTaskResults.taskId, earned: homeworkTaskResults.score })
        .from(homeworkTaskResults)
        .where(eq(homeworkTaskResults.attemptId, attempt.id));
      const resultTaskIds = new Set(results.map((r) => r.taskId));

      // Максимальные баллы заданий попытки
      const taskRows = await db
        .select({ id: tasks.id, score: tasks.score })
        .from(tasks)
        .where(inArray(tasks.id, [...resultTaskIds]));
      const maxScore = new Map(taskRows.map((t) => [t.id, t.score]));

      for (const s of input.scores) {
        if (!resultTaskIds.has(s.taskId)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Задание не входит в состав попытки" });
        }
        const max = maxScore.get(s.taskId) ?? 0;
        if (s.score > max) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Балл за задание не может превышать ${max}` });
        }
        await db
          .update(homeworkTaskResults)
          .set({ score: s.score })
          .where(and(eq(homeworkTaskResults.attemptId, attempt.id), eq(homeworkTaskResults.taskId, s.taskId)));
      }

      // Пересчитываем итог: попытка проверена, когда у всех заданий есть балл
      const updated = await db
        .select({ earned: homeworkTaskResults.score })
        .from(homeworkTaskResults)
        .where(eq(homeworkTaskResults.attemptId, attempt.id));
      const allGraded = updated.every((r) => r.earned !== null);
      const score = updated.reduce((acc, r) => acc + (r.earned ?? 0), 0);
      await db
        .update(homeworkAttempts)
        .set({
          score,
          status: allGraded ? "graded" : "submitted",
          gradedAt: allGraded ? new Date() : attempt.gradedAt,
        })
        .where(eq(homeworkAttempts.id, attempt.id));
      return { ok: true, score, total: attempt.total, status: allGraded ? ("graded" as const) : ("submitted" as const) };
    }),
});

function adminQueryList() {
  return adminProcedure.query(async () => {
    const db = getDb();
    const rows = await db
      .select({ id: students.id, username: students.username, email: students.email })
      .from(students)
      .orderBy(asc(students.username));
    return rows.map((r) => ({ id: r.id, username: r.username, email: r.email }));
  });
}
