import { z } from "zod";
import { eq, and, gte, asc, desc, count, sum, max, isNotNull } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createRouter, adminProcedure } from "../middleware";
import { getDb } from "../queries/connection";
import {
  students,
  studentOauthAccounts,
  tasks,
  topics,
  variants,
  homeworks,
  taskAttempts,
  variantAttempts,
  homeworkAttempts,
} from "../../db/schema";

const DAY = 24 * 60 * 60 * 1000;

// mysql2 возвращает TIMESTAMP/DATETIME как JS Date, интерпретируя сырые
// значения как UTC (проверено: колонка 22:51 МСК приходит как 2026-11-07T22:51Z).
// Поэтому все календарные разметки ДОЛЖНЫ работать в UTC-геттерах — иначе на
// сервере с TZ != UTC даты смещаются на сутки и сегодняшние попытки выпадают
// из dayRange (баг: activity30d пуст при 11 попытках «сегодня»).
function dayKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

/** Список дат dayKey от from (включительно) до сегодня (UTC-см. выше) */
function dayRange(from: Date): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  while (d <= today) {
    out.push(dayKey(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Понедельник недели для даты (UTC-см. выше) */
function weekStart(d: Date): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return dayKey(x);
}

export const statsRouter = createRouter({
  // Общая сводка платформы: пользователи, контент, попытки
  overview: adminProcedure.query(async () => {
    const db = getDb();
    const since30 = new Date(Date.now() - 30 * DAY);

    const [
      usersTotal,
      usersBlocked,
      usersVerified,
      newUsers30,
      oauthRows,
      topicsTotal,
      tasksTotal,
      variantsTotal,
      homeworksTotal,
      taskAgg,
      variantAgg,
      homeworkAgg,
      pendingVariants,
      pendingHomeworks,
      activeTask,
      activeVariant,
      activeHw,
    ] = await Promise.all([
      db.select({ n: count() }).from(students),
      db.select({ n: count() }).from(students).where(isNotNull(students.blockedAt)),
      db.select({ n: count() }).from(students).where(isNotNull(students.emailVerifiedAt)),
      db.select({ n: count() }).from(students).where(gte(students.createdAt, since30)),
      db
        .select({ studentId: studentOauthAccounts.studentId })
        .from(studentOauthAccounts)
        .groupBy(studentOauthAccounts.studentId),
      db.select({ n: count() }).from(topics),
      db.select({ n: count() }).from(tasks),
      db.select({ n: count() }).from(variants),
      db.select({ n: count() }).from(homeworks),
      db.select({ n: count(), c: sum(taskAttempts.correct) }).from(taskAttempts),
      db
        .select({ n: count(), s: sum(variantAttempts.score), t: sum(variantAttempts.total) })
        .from(variantAttempts),
      db
        .select({ n: count(), s: sum(homeworkAttempts.score), t: sum(homeworkAttempts.total) })
        .from(homeworkAttempts),
      db.select({ n: count() }).from(variantAttempts).where(eq(variantAttempts.status, "submitted")),
      db.select({ n: count() }).from(homeworkAttempts).where(eq(homeworkAttempts.status, "submitted")),
      db
        .select({ studentId: taskAttempts.studentId })
        .from(taskAttempts)
        .where(gte(taskAttempts.createdAt, since30))
        .groupBy(taskAttempts.studentId),
      db
        .select({ studentId: variantAttempts.studentId })
        .from(variantAttempts)
        .where(gte(variantAttempts.createdAt, since30))
        .groupBy(variantAttempts.studentId),
      db
        .select({ studentId: homeworkAttempts.studentId })
        .from(homeworkAttempts)
        .where(gte(homeworkAttempts.createdAt, since30))
        .groupBy(homeworkAttempts.studentId),
    ]);

    const activeSet = new Set<number>([...activeTask, ...activeVariant, ...activeHw].map((r) => r.studentId));

    return {
      users: {
        total: Number(usersTotal[0]?.n ?? 0),
        blocked: Number(usersBlocked[0]?.n ?? 0),
        emailVerified: Number(usersVerified[0]?.n ?? 0),
        newLast30d: Number(newUsers30[0]?.n ?? 0),
        withOauth: oauthRows.length,
        activeLast30d: activeSet.size,
      },
      content: {
        topics: Number(topicsTotal[0]?.n ?? 0),
        tasks: Number(tasksTotal[0]?.n ?? 0),
        variants: Number(variantsTotal[0]?.n ?? 0),
        homeworks: Number(homeworksTotal[0]?.n ?? 0),
      },
      attempts: {
        tasks: { total: Number(taskAgg[0]?.n ?? 0), correct: Number(taskAgg[0]?.c ?? 0) },
        variants: {
          total: Number(variantAgg[0]?.n ?? 0),
          score: Number(variantAgg[0]?.s ?? 0),
          totalScore: Number(variantAgg[0]?.t ?? 0),
        },
        homeworks: {
          total: Number(homeworkAgg[0]?.n ?? 0),
          score: Number(homeworkAgg[0]?.s ?? 0),
          totalScore: Number(homeworkAgg[0]?.t ?? 0),
        },
      },
      pendingGrading: {
        variants: Number(pendingVariants[0]?.n ?? 0),
        homeworks: Number(pendingHomeworks[0]?.n ?? 0),
      },
    };
  }),

  // Активность по дням: регистрации и попытки
  activity: adminProcedure
    .input(z.object({ days: z.number().int().min(7).max(90).default(30) }))
    .query(async ({ input }) => {
      const db = getDb();
      const since = new Date(Date.now() - input.days * DAY);

      const [regs, taRows, vaRows, haRows] = await Promise.all([
        db.select({ createdAt: students.createdAt }).from(students).where(gte(students.createdAt, since)),
        db.select({ createdAt: taskAttempts.createdAt }).from(taskAttempts).where(gte(taskAttempts.createdAt, since)),
        db
          .select({ createdAt: variantAttempts.createdAt })
          .from(variantAttempts)
          .where(gte(variantAttempts.createdAt, since)),
        db
          .select({ createdAt: homeworkAttempts.createdAt })
          .from(homeworkAttempts)
          .where(gte(homeworkAttempts.createdAt, since)),
      ]);

      const days = dayRange(since);
      const counters = () => Object.fromEntries(days.map((d) => [d, 0])) as Record<string, number>;
      const reg = counters();
      const tk = counters();
      const vr = counters();
      const hw = counters();
      for (const r of regs) reg[dayKey(r.createdAt)] = (reg[dayKey(r.createdAt)] ?? 0) + 1;
      for (const r of taRows) tk[dayKey(r.createdAt)] = (tk[dayKey(r.createdAt)] ?? 0) + 1;
      for (const r of vaRows) vr[dayKey(r.createdAt)] = (vr[dayKey(r.createdAt)] ?? 0) + 1;
      for (const r of haRows) hw[dayKey(r.createdAt)] = (hw[dayKey(r.createdAt)] ?? 0) + 1;

      return {
        days: days.map((d) => ({
          date: d,
          registrations: reg[d] ?? 0,
          tasks: tk[d] ?? 0,
          variants: vr[d] ?? 0,
          homeworks: hw[d] ?? 0,
        })),
      };
    }),

  // Успеваемость: точность по темам, топ и проблемные задания, динамика по неделям
  performance: adminProcedure.query(async () => {
    const db = getDb();
    const sinceWeeks = new Date(Date.now() - 8 * 7 * DAY);

    const [topicRows, taskRows, weeklyRows, topicList, taskInfo] = await Promise.all([
      db
        .select({ topicId: tasks.topicId, attempts: count(), correct: sum(taskAttempts.correct) })
        .from(taskAttempts)
        .innerJoin(tasks, eq(taskAttempts.taskId, tasks.id))
        .groupBy(tasks.topicId),
      db
        .select({ taskId: taskAttempts.taskId, attempts: count(), correct: sum(taskAttempts.correct) })
        .from(taskAttempts)
        .groupBy(taskAttempts.taskId),
      db
        .select({ createdAt: taskAttempts.createdAt, correct: taskAttempts.correct })
        .from(taskAttempts)
        .where(gte(taskAttempts.createdAt, sinceWeeks)),
      db.select({ id: topics.id, name: topics.name }).from(topics),
      db.select({ id: tasks.id, number: tasks.number, title: tasks.title }).from(tasks),
    ]);

    const topicName = new Map(topicList.map((t) => [t.id, t.name]));
    const infoMap = new Map(taskInfo.map((t) => [t.id, t]));

    const byTopic = topicRows
      .map((r) => ({
        topicId: r.topicId,
        name: topicName.get(r.topicId) ?? "Без темы",
        attempts: Number(r.attempts),
        correct: Number(r.correct ?? 0),
      }))
      .sort((a, b) => b.attempts - a.attempts);

    const taskStats = taskRows.map((r) => {
      const info = infoMap.get(r.taskId);
      return {
        taskId: r.taskId,
        number: info?.number ?? 0,
        title: info?.title ?? null,
        attempts: Number(r.attempts),
        correct: Number(r.correct ?? 0),
      };
    });
    const topTasks = [...taskStats].sort((a, b) => b.attempts - a.attempts).slice(0, 10);
    const weakTasks = taskStats
      .filter((t) => t.attempts >= 3)
      .sort((a, b) => a.correct / a.attempts - b.correct / b.attempts)
      .slice(0, 10);

    const weeks = new Map<string, { attempts: number; correct: number }>();
    for (const r of weeklyRows) {
      const k = weekStart(r.createdAt);
      const w = weeks.get(k) ?? { attempts: 0, correct: 0 };
      w.attempts += 1;
      w.correct += r.correct;
      weeks.set(k, w);
    }
    const weeklyAccuracy = [...weeks.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([week, w]) => ({ week, attempts: w.attempts, correct: w.correct }));

    return { byTopic, topTasks, weakTasks, weeklyAccuracy };
  }),

  // Список учеников с агрегированной статистикой (для дашборда)
  studentsList: adminProcedure.query(async () => {
    const db = getDb();
    const [rows, oauthRows, taskStats, variantStats, homeworkStats] = await Promise.all([
      db.select().from(students).orderBy(asc(students.username)),
      db.select().from(studentOauthAccounts),
      db
        .select({
          studentId: taskAttempts.studentId,
          attempted: count(),
          correct: sum(taskAttempts.correct),
          lastAt: max(taskAttempts.createdAt),
        })
        .from(taskAttempts)
        .groupBy(taskAttempts.studentId),
      db
        .select({
          studentId: variantAttempts.studentId,
          attempted: count(),
          score: sum(variantAttempts.score),
          totalScore: sum(variantAttempts.total),
          lastAt: max(variantAttempts.createdAt),
        })
        .from(variantAttempts)
        .groupBy(variantAttempts.studentId),
      db
        .select({
          studentId: homeworkAttempts.studentId,
          attempted: count(),
          score: sum(homeworkAttempts.score),
          totalScore: sum(homeworkAttempts.total),
          lastAt: max(homeworkAttempts.createdAt),
        })
        .from(homeworkAttempts)
        .groupBy(homeworkAttempts.studentId),
    ]);

    const providersBy = new Map<number, string[]>();
    for (const r of oauthRows) {
      const list = providersBy.get(r.studentId) ?? [];
      list.push(r.provider);
      providersBy.set(r.studentId, list);
    }
    const taskMap = new Map(taskStats.map((s) => [s.studentId, s]));
    const variantMap = new Map(variantStats.map((s) => [s.studentId, s]));
    const homeworkMap = new Map(homeworkStats.map((s) => [s.studentId, s]));

    return rows.map((s) => {
      const t = taskMap.get(s.id);
      const v = variantMap.get(s.id);
      const h = homeworkMap.get(s.id);
      const lastDates = [t?.lastAt, v?.lastAt, h?.lastAt].filter((x): x is Date => !!x);
      const lastActiveAt = lastDates.length ? new Date(Math.max(...lastDates.map((d) => d.getTime()))) : null;
      return {
        id: s.id,
        username: s.username,
        email: s.email,
        avatarUrl: s.avatarUrl,
        blockedAt: s.blockedAt,
        createdAt: s.createdAt,
        providers: providersBy.get(s.id) ?? [],
        taskAttempts: Number(t?.attempted ?? 0),
        taskCorrect: Number(t?.correct ?? 0),
        variantAttempts: Number(v?.attempted ?? 0),
        variantScore: Number(v?.score ?? 0),
        variantTotal: Number(v?.totalScore ?? 0),
        homeworkAttempts: Number(h?.attempted ?? 0),
        homeworkScore: Number(h?.score ?? 0),
        homeworkTotal: Number(h?.totalScore ?? 0),
        lastActiveAt,
      };
    });
  }),

  // Детальная статистика одного ученика
  studentDetail: adminProcedure
    .input(z.object({ studentId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const db = getDb();
      const sid = input.studentId;
      const since30 = new Date(Date.now() - 30 * DAY);
      const sinceWeeks = new Date(Date.now() - 8 * 7 * DAY);

      const row = await db.select().from(students).where(eq(students.id, sid)).limit(1);
      if (!row[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Пользователь не найден" });

      const [oauthRows, taskAgg, taskRecent, topicRows, variantRows, homeworkRows, weeklyRows, topicList] =
        await Promise.all([
          db.select().from(studentOauthAccounts).where(eq(studentOauthAccounts.studentId, sid)),
          db
            .select({ n: count(), c: sum(taskAttempts.correct) })
            .from(taskAttempts)
            .where(eq(taskAttempts.studentId, sid)),
          db
            .select({ createdAt: taskAttempts.createdAt })
            .from(taskAttempts)
            .where(and(eq(taskAttempts.studentId, sid), gte(taskAttempts.createdAt, since30))),
          db
            .select({ topicId: tasks.topicId, attempts: count(), correct: sum(taskAttempts.correct) })
            .from(taskAttempts)
            .innerJoin(tasks, eq(taskAttempts.taskId, tasks.id))
            .where(eq(taskAttempts.studentId, sid))
            .groupBy(tasks.topicId),
          db
            .select({
              id: variantAttempts.id,
              variantId: variantAttempts.variantId,
              name: variants.name,
              score: variantAttempts.score,
              total: variantAttempts.total,
              status: variantAttempts.status,
              createdAt: variantAttempts.createdAt,
            })
            .from(variantAttempts)
            .innerJoin(variants, eq(variantAttempts.variantId, variants.id))
            .where(eq(variantAttempts.studentId, sid))
            .orderBy(desc(variantAttempts.createdAt))
            .limit(10),
          db
            .select({
              id: homeworkAttempts.id,
              homeworkId: homeworkAttempts.homeworkId,
              name: homeworks.name,
              score: homeworkAttempts.score,
              total: homeworkAttempts.total,
              status: homeworkAttempts.status,
              createdAt: homeworkAttempts.createdAt,
            })
            .from(homeworkAttempts)
            .innerJoin(homeworks, eq(homeworkAttempts.homeworkId, homeworks.id))
            .where(eq(homeworkAttempts.studentId, sid))
            .orderBy(desc(homeworkAttempts.createdAt))
            .limit(10),
          db
            .select({ createdAt: taskAttempts.createdAt, correct: taskAttempts.correct })
            .from(taskAttempts)
            .where(and(eq(taskAttempts.studentId, sid), gte(taskAttempts.createdAt, sinceWeeks))),
          db.select({ id: topics.id, name: topics.name }).from(topics),
        ]);

      const topicName = new Map(topicList.map((t) => [t.id, t.name]));
      const byTopic = topicRows
        .map((r) => ({
          topicId: r.topicId,
          name: topicName.get(r.topicId) ?? "Без темы",
          attempts: Number(r.attempts),
          correct: Number(r.correct ?? 0),
        }))
        .sort((a, b) => b.attempts - a.attempts);

      const days = dayRange(since30);
      const perDay: Record<string, number> = Object.fromEntries(days.map((d) => [d, 0]));
      for (const r of taskRecent) {
        const k = dayKey(r.createdAt);
        if (k in perDay) perDay[k] = (perDay[k] ?? 0) + 1;
      }

      const weeks = new Map<string, { attempts: number; correct: number }>();
      for (const r of weeklyRows) {
        const k = weekStart(r.createdAt);
        const w = weeks.get(k) ?? { attempts: 0, correct: 0 };
        w.attempts += 1;
        w.correct += r.correct;
        weeks.set(k, w);
      }
      const weeklyAccuracy = [...weeks.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([week, w]) => ({ week, attempts: w.attempts, correct: w.correct }));

      return {
        student: {
          id: row[0].id,
          username: row[0].username,
          email: row[0].email,
          avatarUrl: row[0].avatarUrl,
          blockedAt: row[0].blockedAt,
          createdAt: row[0].createdAt,
        },
        providers: oauthRows.map((r) => r.provider),
        totals: {
          taskAttempts: Number(taskAgg[0]?.n ?? 0),
          taskCorrect: Number(taskAgg[0]?.c ?? 0),
          attemptsLast30d: days.reduce((acc, d) => acc + (perDay[d] ?? 0), 0),
        },
        activity30d: days.map((d) => ({ date: d, attempts: perDay[d] ?? 0 })),
        byTopic,
        variants: variantRows,
        homeworks: homeworkRows,
        weeklyAccuracy,
      };
    }),
});
