import { z } from "zod";
import { eq, and, asc, desc, inArray } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createRouter, publicQuery, adminProcedure, studentProcedure } from "../middleware";
import { getDb } from "../queries/connection";
import {
  tasks,
  students,
  variants,
  variantTasks,
  variantAttempts,
  variantAttemptTasks,
  submissionFiles,
} from "../../db/schema";
import { publicTask } from "./tasks";

const gradeStep = z.object({
  grade: z.number().int().min(2).max(5),
  minScore: z.number().int().min(0),
});

const variantInput = z.object({
  name: z.string().trim().min(1, "Введите название варианта").max(255),
  description: z.string().trim().max(2000).optional().default(""),
  // id заданий из базы в порядке следования в варианте
  taskIds: z.array(z.number().int().positive()).min(1, "Добавьте хотя бы одно задание").max(100),
  // Шкала перевода баллов в оценку; пустая — оценка не выставляется
  gradeScale: z.array(gradeStep).max(4).optional().default([]),
});

/** Оценка по шкале: первая (от больших оценок) планка, которую набрали */
export function gradeForScore(scale: { grade: number; minScore: number }[], score: number): number | null {
  const sorted = [...scale].sort((a, b) => b.grade - a.grade);
  for (const step of sorted) {
    if (score >= step.minScore) return step.grade;
  }
  return null;
}

export function parseGradeScale(raw: string | null): { grade: number; minScore: number }[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is { grade: number; minScore: number } =>
        typeof s === "object" && s !== null &&
        Number.isInteger(s.grade) && Number.isInteger(s.minScore),
    );
  } catch {
    return [];
  }
}

async function loadVariantTasks(db: ReturnType<typeof getDb>, variantId: number) {
  const rows = await db
    .select({ task: tasks, position: variantTasks.position })
    .from(variantTasks)
    .innerJoin(tasks, eq(tasks.id, variantTasks.taskId))
    .where(eq(variantTasks.variantId, variantId))
    .orderBy(asc(variantTasks.position), asc(variantTasks.id));
  return rows;
}

async function replaceVariantTasks(
  db: ReturnType<typeof getDb>,
  variantId: number,
  taskIds: number[],
) {
  await db.delete(variantTasks).where(eq(variantTasks.variantId, variantId));
  if (taskIds.length) {
    await db.insert(variantTasks).values(
      taskIds.map((taskId, i) => ({ variantId, taskId, position: i + 1 })),
    );
  }
}

async function validateTaskIds(db: ReturnType<typeof getDb>, taskIds: number[]) {
  const unique = [...new Set(taskIds)];
  if (unique.length !== taskIds.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Задание добавлено дважды" });
  }
  const found = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(inArray(tasks.id, taskIds));
  if (found.length !== taskIds.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Некоторые задания не найдены в базе" });
  }
}

type VariantCtx = { student?: { id: number } | null; admin?: { id: number } | null };

// Личный (назначенный) вариант доступен только его ученику и администратору
function assertVariantAccess(v: { studentId: number | null }, ctx: VariantCtx) {
  if (v.studentId === null) return;
  if (ctx.admin) return;
  if (ctx.student && Number(v.studentId) === ctx.student.id) return;
  throw new TRPCError({ code: "NOT_FOUND", message: "Вариант не найден" });
}

export const variantsRouter = createRouter({
  // Список вариантов для страницы «Варианты»: только общие варианты.
  // Личные (назначенные) варианты живут в личном кабинете ученика;
  // администратору в админке видно всё (в т.ч. кому назначено).
  list: publicQuery.query(async ({ ctx }) => {
    const db = getDb();
    const rows = await db
      .select({
        id: variants.id,
        name: variants.name,
        description: variants.description,
        studentId: variants.studentId,
        studentUsername: students.username,
      })
      .from(variants)
      .leftJoin(students, eq(students.id, variants.studentId))
      .orderBy(asc(variants.id));
    const visible = rows.filter((v) => v.studentId === null || !!ctx.admin);
    const counts = await db.select().from(variantTasks);
    const byVariant = new Map<number, number>();
    for (const c of counts) {
      byVariant.set(c.variantId, (byVariant.get(c.variantId) ?? 0) + 1);
    }
    return visible.map((v) => ({
      id: v.id,
      name: v.name,
      description: v.description,
      taskCount: byVariant.get(v.id) ?? 0,
      studentId: v.studentId === null ? null : Number(v.studentId),
      studentUsername: v.studentUsername,
    }));
  }),

  // Личные варианты, назначенные текущему ученику (секция личного кабинета)
  myAssigned: studentProcedure.query(async ({ ctx }) => {
    const db = getDb();
    const rows = await db
      .select({ id: variants.id, name: variants.name, description: variants.description })
      .from(variants)
      .where(eq(variants.studentId, ctx.student.id))
      .orderBy(asc(variants.id));
    if (!rows.length) return [];
    const variantIds = rows.map((r) => r.id);
    const counts = await db
      .select({ variantId: variantTasks.variantId })
      .from(variantTasks)
      .where(inArray(variantTasks.variantId, variantIds));
    const byVariant = new Map<number, number>();
    for (const c of counts) {
      byVariant.set(c.variantId, (byVariant.get(c.variantId) ?? 0) + 1);
    }
    const attempts = await db
      .select({
        variantId: variantAttempts.variantId,
        score: variantAttempts.score,
        total: variantAttempts.total,
        status: variantAttempts.status,
      })
      .from(variantAttempts)
      .where(
        and(
          eq(variantAttempts.studentId, ctx.student.id),
          inArray(variantAttempts.variantId, variantIds),
        ),
      )
      .orderBy(desc(variantAttempts.id));
    const latestByVariant = new Map<number, { score: number; total: number; status: string }>();
    for (const a of attempts) {
      const key = Number(a.variantId);
      if (!latestByVariant.has(key)) {
        latestByVariant.set(key, { score: a.score, total: a.total, status: a.status });
      }
    }
    return rows.map((v) => ({
      id: v.id,
      name: v.name,
      description: v.description,
      taskCount: byVariant.get(v.id) ?? 0,
      latest: latestByVariant.get(v.id) ?? null,
    }));
  }),

  // Вариант с заданиями для прохождения (без правильных ответов)
  byId: publicQuery
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const db = getDb();
      const [v] = await db.select().from(variants).where(eq(variants.id, input.id)).limit(1);
      if (!v) throw new TRPCError({ code: "NOT_FOUND", message: "Вариант не найден" });
      assertVariantAccess(v, ctx);
      const rows = await loadVariantTasks(db, v.id);
      return {
        id: v.id,
        name: v.name,
        description: v.description,
        tasks: rows.map((r) => publicTask(r.task)),
      };
    }),

  // Правильные ответы для экрана результатов — только для авторизованных (ученик или администратор)
  review: publicQuery
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      if (!ctx.student && !ctx.admin) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Требуется вход" });
      }
      const db = getDb();
      const [v] = await db.select().from(variants).where(eq(variants.id, input.id)).limit(1);
      if (!v) throw new TRPCError({ code: "NOT_FOUND", message: "Вариант не найден" });
      assertVariantAccess(v, ctx);
      const rows = await loadVariantTasks(db, v.id);
      return {
        tasks: rows.map((r) => {
          let display = r.task.correctAnswer;
          if (r.task.answerType === "table") {
            try {
              const p = JSON.parse(r.task.correctAnswer);
              display = (p.cells as string[][]).map((row) => row.join(" ")).join("\n");
            } catch {
              display = "";
            }
          }
          return { id: r.task.id, number: r.task.number, display, isExtended: r.task.isExtended };
        }),
      };
    }),

  // Данные для редактирования — только администратор
  forEdit: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input }) => {
      const db = getDb();
      const [v] = await db.select().from(variants).where(eq(variants.id, input.id)).limit(1);
      if (!v) throw new TRPCError({ code: "NOT_FOUND", message: "Вариант не найден" });
      const rows = await db
        .select({ taskId: variantTasks.taskId })
        .from(variantTasks)
        .where(eq(variantTasks.variantId, v.id))
        .orderBy(asc(variantTasks.position), asc(variantTasks.id));
      return {
        id: v.id,
        name: v.name,
        description: v.description ?? "",
        taskIds: rows.map((r) => r.taskId),
        gradeScale: parseGradeScale(v.gradeScale),
      };
    }),

  create: adminProcedure.input(variantInput).mutation(async ({ input }) => {
    const db = getDb();
    await validateTaskIds(db, input.taskIds);
    const [res] = await db.insert(variants).values({
      name: input.name,
      description: input.description || null,
      gradeScale: input.gradeScale.length ? JSON.stringify(input.gradeScale) : null,
    });
    const variantId = Number(res.insertId);
    await replaceVariantTasks(db, variantId, input.taskIds);
    return { ok: true, id: variantId };
  }),

  update: adminProcedure
    .input(variantInput.extend({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [existing] = await db.select().from(variants).where(eq(variants.id, input.id)).limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Вариант не найден" });
      await validateTaskIds(db, input.taskIds);
      await db
        .update(variants)
        .set({
          name: input.name,
          description: input.description || null,
          gradeScale: input.gradeScale.length ? JSON.stringify(input.gradeScale) : null,
          updatedAt: new Date(),
        })
        .where(eq(variants.id, input.id));
      await replaceVariantTasks(db, input.id, input.taskIds);
      return { ok: true };
    }),

  delete: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const attemptRows = await db
        .select({ id: variantAttempts.id })
        .from(variantAttempts)
        .where(eq(variantAttempts.variantId, input.id));
      if (attemptRows.length) {
        const ids = attemptRows.map((a) => a.id);
        await db.delete(submissionFiles).where(
          and(eq(submissionFiles.scope, "variant"), inArray(submissionFiles.attemptId, ids)),
        );
        await db.delete(variantAttemptTasks).where(inArray(variantAttemptTasks.attemptId, ids));
      }
      await db.delete(variantAttempts).where(eq(variantAttempts.variantId, input.id));
      await db.delete(variantTasks).where(eq(variantTasks.variantId, input.id));
      await db.delete(variants).where(eq(variants.id, input.id));
      return { ok: true };
    }),

  // Назначение варианта ученикам: для каждого создаётся личная копия варианта
  // (независимая: редактирование копии не влияет на исходник и на копии других)
  assign: adminProcedure
    .input(
      z.object({
        variantId: z.number().int().positive(),
        studentIds: z
          .array(z.number().int().positive("Выберите ученика"))
          .min(1, "Выберите ученика")
          .max(50, "Не более 50 учеников за раз"),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const [v] = await db.select().from(variants).where(eq(variants.id, input.variantId)).limit(1);
      if (!v) throw new TRPCError({ code: "NOT_FOUND", message: "Вариант не найден" });
      const uniqueStudents = [...new Set(input.studentIds)];
      const foundStudents = await db
        .select({ id: students.id })
        .from(students)
        .where(inArray(students.id, uniqueStudents));
      if (foundStudents.length !== uniqueStudents.length) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Некоторые ученики не найдены" });
      }
      const taskRows = await db
        .select({ taskId: variantTasks.taskId, position: variantTasks.position })
        .from(variantTasks)
        .where(eq(variantTasks.variantId, v.id))
        .orderBy(asc(variantTasks.position), asc(variantTasks.id));
      for (const studentId of uniqueStudents) {
        const [res] = await db.insert(variants).values({
          name: v.name,
          description: v.description,
          gradeScale: v.gradeScale,
          studentId,
        });
        const copyId = Number(res.insertId);
        if (taskRows.length) {
          await db.insert(variantTasks).values(
            taskRows.map((t) => ({ variantId: copyId, taskId: t.taskId, position: t.position })),
          );
        }
      }
      return { ok: true, count: uniqueStudents.length };
    }),

  // Отправка решённого варианта: ответы кратких заданий проверяются автоматически,
  // развёрнутые сдаются файлами и ждут оценки администратора.
  submitAttempt: studentProcedure
    .input(
      z.object({
        variantId: z.number().int().positive(),
        // Правильность каждого КРАТКОГО задания (по результатам серверной проверки)
        results: z
          .array(
            z.object({
              taskId: z.number().int().positive(),
              status: z.enum(["correct", "wrong", "empty"]),
            }),
          )
          .max(100),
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
      const [v] = await db.select().from(variants).where(eq(variants.id, input.variantId)).limit(1);
      if (!v) throw new TRPCError({ code: "NOT_FOUND", message: "Вариант не найден" });
      assertVariantAccess(v, ctx);

      const vtRows = await db
        .select({ taskId: variantTasks.taskId, position: variantTasks.position })
        .from(variantTasks)
        .where(eq(variantTasks.variantId, input.variantId));
      const posByTask = new Map(vtRows.map((r) => [r.taskId, r.position]));
      for (const r of input.results) {
        if (!posByTask.has(r.taskId)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Задание не входит в состав варианта" });
        }
      }
      for (const f of input.files) {
        if (!posByTask.has(f.taskId)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Задание не входит в состав варианта" });
        }
      }

      const taskRows = await db
        .select({ id: tasks.id, isExtended: tasks.isExtended, score: tasks.score })
        .from(tasks)
        .where(inArray(tasks.id, [...posByTask.keys()]));
      const taskById = new Map(taskRows.map((t) => [t.id, t]));
      const statusByTask = new Map(input.results.map((r) => [r.taskId, r.status]));

      const detailRows = [...posByTask.entries()]
        .sort((a, b) => a[1] - b[1])
        .map(([taskId, position]) => {
          const t = taskById.get(taskId);
          const isExtended = t?.isExtended ?? false;
          const status = statusByTask.get(taskId) ?? "empty";
          return {
            taskId,
            position,
            isExtended,
            // Развёрнутые задания ждут оценки администратора — балл пока неизвестен
            earned: isExtended ? null : status === "correct" ? (t?.score ?? 0) : 0,
          };
        });

      const autoScore = detailRows.reduce((acc, r) => acc + (r.earned ?? 0), 0);
      const total = detailRows.reduce((acc, r) => acc + (taskById.get(r.taskId)?.score ?? 0), 0);
      const hasExtended = detailRows.some((r) => r.isExtended);

      const [res] = await db.insert(variantAttempts).values({
        studentId: ctx.student.id,
        variantId: input.variantId,
        score: autoScore,
        total,
        status: hasExtended ? "submitted" : "graded",
      });
      const attemptId = Number(res.insertId);
      if (detailRows.length) {
        await db.insert(variantAttemptTasks).values(
          detailRows.map((r) => ({ attemptId, taskId: r.taskId, score: r.earned, position: r.position })),
        );
      }
      if (input.files.length) {
        await db.insert(submissionFiles).values(
          input.files.map((f) => ({ scope: "variant" as const, attemptId, taskId: f.taskId, key: f.key, name: f.name, size: f.size })),
        );
      }
      const finalStatus = hasExtended ? ("submitted" as const) : ("graded" as const);
      return {
        ok: true,
        attemptId,
        status: finalStatus,
        score: autoScore,
        total,
        grade: finalStatus === "graded" ? gradeForScore(parseGradeScale(v.gradeScale), autoScore) : null,
      };
    }),

  // Последняя попытка текущего ученика по варианту: статус, баллы по заданиям, файлы
  myAttempt: studentProcedure
    .input(z.object({ variantId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const db = getDb();
      const [attempt] = await db
        .select()
        .from(variantAttempts)
        .where(and(eq(variantAttempts.studentId, ctx.student.id), eq(variantAttempts.variantId, input.variantId)))
        .orderBy(desc(variantAttempts.id))
        .limit(1);
      if (!attempt) return null;
      const [variantRow] = await db
        .select({ gradeScale: variants.gradeScale })
        .from(variants)
        .where(eq(variants.id, input.variantId))
        .limit(1);
      const grade = attempt.status === "graded" ? gradeForScore(parseGradeScale(variantRow?.gradeScale ?? null), attempt.score) : null;
      const details = await db
        .select({
          taskId: variantAttemptTasks.taskId,
          score: variantAttemptTasks.score,
        })
        .from(variantAttemptTasks)
        .where(eq(variantAttemptTasks.attemptId, attempt.id));
      const files = await db
        .select({
          taskId: submissionFiles.taskId,
          key: submissionFiles.key,
          name: submissionFiles.name,
          size: submissionFiles.size,
        })
        .from(submissionFiles)
        .where(and(eq(submissionFiles.scope, "variant"), eq(submissionFiles.attemptId, attempt.id)));
      // Метаданные заданий варианта (номер, название, максимум, тип ответа)
      const taskRows = await db
        .select({
          taskId: variantTasks.taskId,
          number: tasks.number,
          title: tasks.title,
          maxScore: tasks.score,
          isExtended: tasks.isExtended,
          position: variantTasks.position,
        })
        .from(variantTasks)
        .innerJoin(tasks, eq(tasks.id, variantTasks.taskId))
        .where(eq(variantTasks.variantId, input.variantId))
        .orderBy(asc(variantTasks.position), asc(variantTasks.id));
      const earnedByTask = new Map(details.map((d) => [Number(d.taskId), d.score]));
      return {
        id: attempt.id,
        status: attempt.status,
        score: attempt.score,
        total: attempt.total,
        grade,
        createdAt: attempt.createdAt,
        tasks: taskRows.map((t, i) => ({
          position: i + 1,
          taskId: Number(t.taskId),
          number: t.number,
          title: t.title,
          maxScore: t.maxScore,
          isExtended: t.isExtended,
          score: earnedByTask.get(Number(t.taskId)) ?? null,
        })),
        files,
      };
    }),

  // Все попытки по варианту с детализацией — только администратор
  attempts: adminProcedure
    .input(z.object({ variantId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const db = getDb();
      const [v] = await db.select().from(variants).where(eq(variants.id, input.variantId)).limit(1);
      if (!v) throw new TRPCError({ code: "NOT_FOUND", message: "Вариант не найден" });
      const scale = parseGradeScale(v.gradeScale);

      const attempts = await db
        .select({
          id: variantAttempts.id,
          status: variantAttempts.status,
          score: variantAttempts.score,
          total: variantAttempts.total,
          createdAt: variantAttempts.createdAt,
          studentId: students.id,
          studentUsername: students.username,
        })
        .from(variantAttempts)
        .innerJoin(students, eq(variantAttempts.studentId, students.id))
        .where(eq(variantAttempts.variantId, input.variantId))
        .orderBy(desc(variantAttempts.createdAt), desc(variantAttempts.id))
        .limit(100);
      if (attempts.length === 0) return { variant: { id: v.id, name: v.name, gradeScale: scale }, attempts: [] };

      const ids = attempts.map((a) => a.id);
      const details = await db
        .select({
          attemptId: variantAttemptTasks.attemptId,
          taskId: variantAttemptTasks.taskId,
          earned: variantAttemptTasks.score,
          position: variantAttemptTasks.position,
          taskNumber: tasks.number,
          taskTitle: tasks.title,
          taskScore: tasks.score,
          taskIsExtended: tasks.isExtended,
        })
        .from(variantAttemptTasks)
        .innerJoin(tasks, eq(tasks.id, variantAttemptTasks.taskId))
        .where(inArray(variantAttemptTasks.attemptId, ids))
        .orderBy(asc(variantAttemptTasks.position), asc(variantAttemptTasks.id));
      const files = await db
        .select({
          attemptId: submissionFiles.attemptId,
          taskId: submissionFiles.taskId,
          key: submissionFiles.key,
          name: submissionFiles.name,
          size: submissionFiles.size,
        })
        .from(submissionFiles)
        .where(and(eq(submissionFiles.scope, "variant"), inArray(submissionFiles.attemptId, ids)));

      const byAttempt = new Map<number, typeof details>();
      for (const d of details) {
        const list = byAttempt.get(Number(d.attemptId)) ?? [];
        list.push(d);
        byAttempt.set(Number(d.attemptId), list);
      }
      const filesByAttempt = new Map<number, typeof files>();
      for (const f of files) {
        const list = filesByAttempt.get(Number(f.attemptId)) ?? [];
        list.push(f);
        filesByAttempt.set(Number(f.attemptId), list);
      }

      return {
        variant: { id: v.id, name: v.name, gradeScale: scale },
        attempts: attempts.map((a) => ({
          id: a.id,
          status: a.status,
          score: a.score,
          total: a.total,
          // Оценка — только по проверенным работам
          grade: a.status === "graded" ? gradeForScore(scale, a.score) : null,
          createdAt: a.createdAt,
          studentUsername: a.studentUsername,
          tasks: (byAttempt.get(a.id) ?? []).map((d) => ({
            taskId: Number(d.taskId),
            number: d.taskNumber,
            title: d.taskTitle,
            score: d.taskScore,
            isExtended: d.taskIsExtended,
            earned: d.earned,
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

  // Выставление баллов за развёрнутые задания варианта — только администратор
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
      const [attempt] = await db.select().from(variantAttempts).where(eq(variantAttempts.id, input.attemptId)).limit(1);
      if (!attempt) throw new TRPCError({ code: "NOT_FOUND", message: "Попытка не найдена" });

      const details = await db
        .select({ taskId: variantAttemptTasks.taskId })
        .from(variantAttemptTasks)
        .where(eq(variantAttemptTasks.attemptId, attempt.id));
      const detailTaskIds = new Set(details.map((d) => d.taskId));
      const taskRows = await db
        .select({ id: tasks.id, score: tasks.score })
        .from(tasks)
        .where(inArray(tasks.id, [...detailTaskIds]));
      const maxScore = new Map(taskRows.map((t) => [t.id, t.score]));

      for (const s of input.scores) {
        if (!detailTaskIds.has(s.taskId)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Задание не входит в состав попытки" });
        }
        const max = maxScore.get(s.taskId) ?? 0;
        if (s.score > max) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Балл за задание не может превышать ${max}` });
        }
        await db
          .update(variantAttemptTasks)
          .set({ score: s.score })
          .where(and(eq(variantAttemptTasks.attemptId, attempt.id), eq(variantAttemptTasks.taskId, s.taskId)));
      }

      const updated = await db
        .select({ earned: variantAttemptTasks.score })
        .from(variantAttemptTasks)
        .where(eq(variantAttemptTasks.attemptId, attempt.id));
      const allGraded = updated.every((r) => r.earned !== null);
      const score = updated.reduce((acc, r) => acc + (r.earned ?? 0), 0);
      await db
        .update(variantAttempts)
        .set({
          score,
          status: allGraded ? "graded" : "submitted",
          gradedAt: allGraded ? new Date() : attempt.gradedAt,
        })
        .where(eq(variantAttempts.id, attempt.id));
      return { ok: true, score, total: attempt.total, status: allGraded ? ("graded" as const) : ("submitted" as const) };
    }),
});
