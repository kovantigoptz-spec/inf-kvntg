import { z } from "zod";
import { eq, asc, sql, count } from "drizzle-orm";
import { createRouter, publicQuery, adminProcedure } from "../middleware";
import { getDb } from "../queries/connection";
import { topics, tasks } from "../../db/schema";

const topicInput = z.object({
  name: z.string().trim().min(1, "Введите название темы").max(255),
  description: z.string().trim().max(5000).optional().default(""),
  sortOrder: z.number().int().min(0).max(999999).default(0),
});

export const topicsRouter = createRouter({
  list: publicQuery.query(async () => {
    const db = getDb();
    const [rows, counts] = await Promise.all([
      db.select().from(topics).orderBy(asc(topics.sortOrder), asc(topics.id)),
      db.select({ topicId: tasks.topicId, value: count() }).from(tasks).groupBy(tasks.topicId),
    ]);
    const countMap = new Map(counts.map((c) => [Number(c.topicId), Number(c.value)]));
    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      sortOrder: t.sortOrder,
      taskCount: countMap.get(Number(t.id)) ?? 0,
    }));
  }),

  create: adminProcedure.input(topicInput).mutation(async ({ input }) => {
    const db = getDb();
    const existing = await db
      .select({ id: topics.id })
      .from(topics)
      .where(eq(topics.name, input.name))
      .limit(1);
    if (existing.length) {
      throw new Error("Тема с таким названием уже существует");
    }
    await db.insert(topics).values({
      name: input.name,
      description: input.description || null,
      sortOrder: input.sortOrder,
    });
    return { ok: true };
  }),

  update: adminProcedure
    .input(topicInput.extend({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const dup = await db
        .select({ id: topics.id })
        .from(topics)
        .where(sql`${topics.name} = ${input.name} and ${topics.id} <> ${input.id}`)
        .limit(1);
      if (dup.length) {
        throw new Error("Тема с таким названием уже существует");
      }
      await db
        .update(topics)
        .set({
          name: input.name,
          description: input.description || null,
          sortOrder: input.sortOrder,
          updatedAt: new Date(),
        })
        .where(eq(topics.id, input.id));
      return { ok: true };
    }),

  // Удаление темы. Если к теме привязаны задания и не указан transferToId —
  // ошибка с количеством заданий (фронт предложит перенос в другую тему).
  delete: adminProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        transferToId: z.number().int().positive().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const [topic] = await db.select().from(topics).where(eq(topics.id, input.id)).limit(1);
      if (!topic) throw new Error("Тема не найдена");
      const [cnt] = await db
        .select({ value: count() })
        .from(tasks)
        .where(eq(tasks.topicId, input.id));
      const taskCount = Number(cnt?.value ?? 0);
      if (taskCount > 0) {
        if (!input.transferToId) {
          throw new Error(
            `К теме привязано заданий: ${taskCount}. Перенесите их в другую тему или отмените удаление.`,
          );
        }
        if (input.transferToId === input.id) throw new Error("Нельзя перенести задания в удаляемую тему");
        const [target] = await db.select({ id: topics.id }).from(topics).where(eq(topics.id, input.transferToId)).limit(1);
        if (!target) throw new Error("Тема для переноса заданий не найдена");
        await db.update(tasks).set({ topicId: input.transferToId }).where(eq(tasks.topicId, input.id));
      }
      await db.delete(topics).where(eq(topics.id, input.id));
      return { ok: true };
    }),
});
