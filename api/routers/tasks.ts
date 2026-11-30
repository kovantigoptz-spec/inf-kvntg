import { z } from "zod";
import { eq, ne, asc, desc, and, sql, count, like, or } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createRouter, publicQuery, adminProcedure } from "../middleware";
import { getDb } from "../queries/connection";
import { topics, tasks, variantTasks, taskAttempts } from "../../db/schema";
import { studentAnswerSchema, tableAnswerSchema } from "../../contracts/types";
import { sanitizeHtml } from "../../contracts/sanitize";
import { storage } from "../lib/storage";

// Удаление файлов вложений из хранилища; ошибки не прерывают основную операцию
async function deleteAttachmentFiles(keys: string[]) {
  if (!keys.length) return;
  try {
    await storage.deleteFiles({ fileKeys: keys });
  } catch (e) {
    console.error("Не удалось удалить файлы вложений:", e);
  }
}

const DIFFICULTIES = ["easy", "medium", "hard"] as const;
const ANSWER_TYPES = ["int", "string", "table"] as const;

const listInput = z.object({
  topicId: z.number().int().positive().optional(), // отсутствует = все темы
  difficulty: z.enum(DIFFICULTIES).optional(), // отсутствует = любая
  sortDifficulty: z.enum(["asc", "desc", "none"]).default("none"),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(10),
});

export type TaskAttachment = { key: string; name: string; size: number };

// Вложения хранятся JSON-строкой; на выходе — всегда массив (пустой при отсутствии)
function parseAttachments(raw: string | null): TaskAttachment[] {
  if (!raw) return [];
  try {
    const p = JSON.parse(raw);
    if (!Array.isArray(p)) return [];
    return p.filter(
      (a): a is TaskAttachment =>
        a && typeof a.key === "string" && typeof a.name === "string" && typeof a.size === "number",
    );
  } catch {
    return [];
  }
}

// Публичное представление задания — БЕЗ правильного ответа
export function publicTask(t: typeof tasks.$inferSelect) {
  return {
    id: t.id,
    number: t.number,
    title: t.title,
    condition: t.condition,
    topicId: t.topicId,
    difficulty: t.difficulty,
    answerType: t.answerType,
    score: t.score,
    isExtended: t.isExtended,
    hasSolution: Boolean(t.solution && t.solution.trim()),
    attachments: parseAttachments(t.attachments),
    solution: t.solution, // открыто по кнопке «Посмотреть решение»; правильный ответ не передаётся
    // (HTML условия и решений хранится как есть; на рендере клиент прогоняет его через санитайзер)
    // Для табличных заданий передаём только размеры, без содержимого ячеек
    tableShape:
      t.answerType === "table"
        ? (() => {
            try {
              const p = JSON.parse(t.correctAnswer);
              return { rows: p.rows as number, cols: p.cols as number };
            } catch {
              return null;
            }
          })()
        : null,
  };
}

function validateAnswer(answerType: string, answer: { type: string; value: unknown }) {
  if (answer.type !== answerType) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Тип ответа не соответствует заданию" });
  }
  if (answer.type === "int") {
    const v = String(answer.value).trim();
    if (!/^-?\d+$/.test(v)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Ответ должен быть целым числом" });
    }
    return { type: "int" as const, value: String(BigInt(v)) };
  }
  if (answer.type === "string") {
    const v = String(answer.value);
    if (!v.trim()) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Введите ответ" });
    }
    return { type: "string" as const, value: v };
  }
  const parsed = tableAnswerSchema.safeParse(answer.value);
  if (!parsed.success) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Некорректная структура таблицы" });
  }
  const t = parsed.data;
  if (t.cells.length !== t.rows || t.cells.some((r) => r.length !== t.cols)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Некорректная структура таблицы" });
  }
  if (!t.cells.some((r) => r.some((c) => c.trim() !== ""))) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Таблица не заполнена" });
  }
  return { type: "table" as const, value: t };
}

const taskInput = z.object({
  title: z.string().trim().max(500).optional().default(""),
  condition: z.string().trim().min(1, "Введите условие задания").max(20000),
  topicId: z.number().int().positive(),
  difficulty: z.enum(DIFFICULTIES),
  answerType: z.enum(ANSWER_TYPES),
  answer: z.object({ type: z.enum(ANSWER_TYPES), value: z.unknown() }),
  // Задание с развёрнутым ответом: ответ не проверяется автоматически,
  // ученик загружает файл, балл выставляет администратор
  isExtended: z.boolean().default(false),
  // Баллы за задание (суммируются в режиме решения варианта)
  score: z.number().int().min(1, "Баллы — целое число от 1").max(100).default(1),
  solution: z.string().trim().max(50000).optional().default(""),
  attachments: z
    .array(
      z.object({
        key: z.string().min(1).max(500),
        name: z.string().min(1).max(500),
        size: z.number().int().min(0).max(50 * 1024 * 1024),
      }),
    )
    .max(20)
    .optional()
    .default([]),
});

// Условие и решение — HTML из редактора: принимаем, очищаем от небезопасной разметки
// и пустых абзацев перед сохранением (защита от XSS на уровне сервера).
function cleanHtml(value: string): string {
  const cleaned = sanitizeHtml(value);
  const empty = cleaned.replace(/(<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>)|(\s|&nbsp;|<br\s*\/?>)/gi, "");
  return empty.trim() ? cleaned : "";
}

// ---------- Массовая загрузка заданий (JSON-файл) ----------

const MAX_IMPORT_TASKS = 500;
const importContentSchema = z.string().min(1, "Файл пуст").max(10 * 1024 * 1024, "Файл больше 10 МБ");

// Одно задание в файле импорта. Тема задаётся названием — при отсутствии создаётся.
const importTaskSchema = z.object({
  title: z.string().trim().max(500).optional().default(""),
  condition: z.string().trim().min(1, "Введите условие задания").max(20000),
  topic: z.string().trim().min(1, "Укажите название темы").max(255),
  difficulty: z.enum(DIFFICULTIES).optional().default("medium"),
  answerType: z.enum(ANSWER_TYPES).optional().default("int"),
  // int — число, string — строка, table — { rows, cols, cells }
  answer: z.unknown().optional(),
  isExtended: z.boolean().optional().default(false),
  score: z.number().int().min(1, "Баллы — целое число от 1 до 100").max(100).optional().default(1),
  solution: z.string().trim().max(50000).optional().default(""),
});

type ValidImportTask = {
  index: number;
  title: string;
  condition: string;
  topicName: string;
  difficulty: (typeof DIFFICULTIES)[number];
  answerType: (typeof ANSWER_TYPES)[number];
  answer: ReturnType<typeof validateAnswer> | null;
  isExtended: boolean;
  score: number;
  solution: string;
};

type ImportItemResult =
  | { index: number; ok: true; task: ValidImportTask }
  | { index: number; ok: false; errors: string[] };

// Экспорты — для юнит-тестов логики импорта
export function parseImportFile(content: string): { ok: true; items: unknown[] } | { ok: false; error: string } {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return { ok: false, error: "Файл не является корректным JSON. Проверьте синтаксис (кавычки, запятые)." };
  }
  const arr = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { tasks?: unknown }).tasks)
      ? (data as { tasks: unknown[] }).tasks
      : null;
  if (!arr) {
    return { ok: false, error: "Ожидается JSON-массив заданий [...] или объект { \"tasks\": [...] }" };
  }
  if (!arr.length) return { ok: false, error: "В файле нет заданий" };
  if (arr.length > MAX_IMPORT_TASKS) {
    return { ok: false, error: `Слишком много заданий: ${arr.length} (максимум ${MAX_IMPORT_TASKS} за одну загрузку)` };
  }
  return { ok: true, items: arr };
}

export function validateImportItem(raw: unknown, index: number): ImportItemResult {
  const parsed = importTaskSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      index,
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "задание"}: ${i.message}`),
    };
  }
  const d = parsed.data;
  let answer: ValidImportTask["answer"] = null;
  if (!d.isExtended) {
    if (d.answer === undefined || d.answer === null) {
      return { index, ok: false, errors: ["Не указан правильный ответ (поле answer)"] };
    }
    try {
      answer = validateAnswer(d.answerType, { type: d.answerType, value: d.answer });
    } catch (e) {
      return { index, ok: false, errors: [e instanceof Error ? e.message : "Некорректный правильный ответ"] };
    }
  }
  return {
    index,
    ok: true,
    task: {
      index,
      title: d.title,
      condition: d.condition,
      topicName: d.topic,
      difficulty: d.difficulty,
      answerType: d.answerType,
      answer,
      isExtended: d.isExtended,
      score: d.score,
      solution: d.solution,
    },
  };
}

// Краткое текстовое представление ответа для предпросмотра
function answerPreview(t: ValidImportTask): string {
  if (t.isExtended) return "развёрнутый ответ";
  if (!t.answer) return "—";
  if (t.answer.type === "table") return `таблица ${t.answer.value.rows}×${t.answer.value.cols}`;
  return t.answer.value;
}

function previewItems(results: ImportItemResult[]) {
  return results.map((r) =>
    r.ok
      ? {
          index: r.index,
          ok: true as const,
          title: r.task.title,
          topicName: r.task.topicName,
          difficulty: r.task.difficulty,
          answerType: r.task.answerType,
          answerPreview: answerPreview(r.task),
          isExtended: r.task.isExtended,
          score: r.task.score,
        }
      : { index: r.index, ok: false as const, errors: r.errors },
  );
}

export const tasksRouter = createRouter({
  list: publicQuery.input(listInput).query(async ({ input }) => {
    const db = getDb();
    const where = and(
      input.topicId ? eq(tasks.topicId, input.topicId) : undefined,
      input.difficulty ? eq(tasks.difficulty, input.difficulty) : undefined,
    );
    const order =
      input.sortDifficulty === "asc"
        ? [asc(tasks.difficulty), asc(tasks.number)]
        : input.sortDifficulty === "desc"
          ? [desc(tasks.difficulty), asc(tasks.number)]
          : [asc(tasks.number)];
    const [rows, cnt] = await Promise.all([
      db
        .select()
        .from(tasks)
        .where(where)
        .orderBy(...order)
        .limit(input.pageSize)
        .offset((input.page - 1) * input.pageSize),
      db.select({ value: count() }).from(tasks).where(where),
    ]);
    return { items: rows.map(publicTask), total: Number(cnt[0]?.value ?? 0) };
  }),

  // Поиск по общему номеру — независимо от темы и фильтров
  byNumber: publicQuery
    .input(z.object({ number: z.number().int().positive() }))
    .query(async ({ input }) => {
      const db = getDb();
      const [t] = await db.select().from(tasks).where(eq(tasks.number, input.number)).limit(1);
      return t ? publicTask(t) : null;
    }),

  // Случайное задание для режима «Тренажёр»: только с кратким ответом
  // (развёрнутые проверяет администратор и в тренажёр не подходят).
  // excludeNumber — не показывать подряд ту же задачу. Правильный ответ не уходит клиенту.
  random: publicQuery
    .input(
      z
        .object({
          excludeNumber: z.number().int().positive().optional(),
          // Номер раунда: участвует только в ключе запроса на клиенте,
          // чтобы каждый раунд тянул новую задачу в обход кэша
          round: z.number().int().min(0).optional(),
        })
        .optional(),
    )
    .query(async ({ input }) => {
      const db = getDb();
      const where = and(
        eq(tasks.isExtended, false),
        input?.excludeNumber ? ne(tasks.number, input.excludeNumber) : undefined,
      );
      const [row] = await db
        .select({ task: tasks, topicName: topics.name })
        .from(tasks)
        .innerJoin(topics, eq(tasks.topicId, topics.id))
        .where(where)
        .orderBy(sql`rand()`)
        .limit(1);
      return row ? { ...publicTask(row.task), topicName: row.topicName } : null;
    }),

  // Полные данные для редактирования — только администратор
  forEdit: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input }) => {
      const db = getDb();
      const [t] = await db.select().from(tasks).where(eq(tasks.id, input.id)).limit(1);
      if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Задание не найдено" });
      return t;
    }),

  // Список для админки: поиск/фильтры/сортировка
  adminList: adminProcedure
    .input(
      z.object({
        query: z.string().trim().max(200).optional().default(""),
        topicId: z.number().int().positive().optional(),
        difficulty: z.enum(DIFFICULTIES).optional(),
        sort: z.enum(["asc", "desc"]).default("asc"),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
      }),
    )
    .query(async ({ input }) => {
      const db = getDb();
      const q = input.query;
      const num = /^\d+$/.test(q) ? Number(q) : null;
      const where = and(
        input.topicId ? eq(tasks.topicId, input.topicId) : undefined,
        input.difficulty ? eq(tasks.difficulty, input.difficulty) : undefined,
        q
          ? or(
              num !== null ? eq(tasks.number, num) : undefined,
              like(tasks.title, `%${q}%`),
              like(tasks.condition, `%${q}%`),
            )
          : undefined,
      );
      const [rows, cnt] = await Promise.all([
        db
          .select()
          .from(tasks)
          .where(where)
          .orderBy(input.sort === "asc" ? asc(tasks.number) : desc(tasks.number))
          .limit(input.pageSize)
          .offset((input.page - 1) * input.pageSize),
        db.select({ value: count() }).from(tasks).where(where),
      ]);
      return { items: rows, total: Number(cnt[0]?.value ?? 0) };
    }),

  // Краткий список всех заданий для выбора в составе варианта — только администратор
  picker: adminProcedure.query(async () => {
    const db = getDb();
    const rows = await db
      .select({
        id: tasks.id,
        number: tasks.number,
        title: tasks.title,
        topicId: tasks.topicId,
        difficulty: tasks.difficulty,
        score: tasks.score,
        isExtended: tasks.isExtended,
      })
      .from(tasks)
      .orderBy(asc(tasks.number));
    return rows;
  }),

  create: adminProcedure.input(taskInput).mutation(async ({ input }) => {
    const db = getDb();
    const [topic] = await db.select({ id: topics.id }).from(topics).where(eq(topics.id, input.topicId)).limit(1);
    if (!topic) throw new TRPCError({ code: "BAD_REQUEST", message: "Выберите существующую тему" });
    const answer = input.isExtended ? null : validateAnswer(input.answerType, input.answer);
    // Автонумерация: max + 1 с защитой от дубликата по уникальному индексу
    let number = 0;
    for (let attempt = 0; attempt < 3; attempt++) {
      const [m] = await db.select({ max: sql<number>`coalesce(max(${tasks.number}), 0)` }).from(tasks);
      number = Number(m?.max ?? 0) + 1;
      try {
        await db.insert(tasks).values({
          number,
          title: input.title || null,
          condition: cleanHtml(input.condition),
          topicId: input.topicId,
          difficulty: input.difficulty,
          answerType: input.answerType,
          score: input.score,
          isExtended: input.isExtended,
          correctAnswer: answer
            ? answer.type === "table"
              ? JSON.stringify(answer.value)
              : answer.value
            : "",
          solution: cleanHtml(input.solution) || null,
          attachments: input.attachments.length ? JSON.stringify(input.attachments) : null,
        });
        return { ok: true, number };
      } catch (e) {
        if (attempt === 2) throw e; // повторим при конкурентном создании
      }
    }
    throw new Error("Не удалось назначить номер задания");
  }),

  // Массовая загрузка: проверка файла без записи в базу.
  // Возвращает построчный результат валидации и список тем, которые будут созданы.
  importPreview: adminProcedure
    .input(z.object({ content: importContentSchema }))
    .mutation(async ({ input }) => {
      const parsed = parseImportFile(input.content);
      if (!parsed.ok) throw new TRPCError({ code: "BAD_REQUEST", message: parsed.error });
      const results = parsed.items.map((raw, i) => validateImportItem(raw, i + 1));
      const valid = results.filter((r): r is Extract<ImportItemResult, { ok: true }> => r.ok);
      const topicNames = [...new Set(valid.map((r) => r.task.topicName))];
      const db = getDb();
      const existing = await db.select({ name: topics.name }).from(topics);
      const existingNames = new Set(existing.map((t) => t.name));
      return {
        total: results.length,
        valid: valid.length,
        invalid: results.length - valid.length,
        items: previewItems(results),
        // Темы из файла, которых ещё нет на сайте — они будут созданы автоматически
        newTopics: topicNames.filter((n) => !existingNames.has(n)),
      };
    }),

  // Массовая загрузка: сохранение. Файл валидируется заново (данные от клиента
  // не доверяем). Если хотя бы одно задание невалидно — ничего не импортируется.
  // Все записи выполняются в одной транзакции: при ошибке БД импорт откатывается целиком.
  importCommit: adminProcedure
    .input(z.object({ content: importContentSchema }))
    .mutation(async ({ input }) => {
      const parsed = parseImportFile(input.content);
      if (!parsed.ok) throw new TRPCError({ code: "BAD_REQUEST", message: parsed.error });
      const results = parsed.items.map((raw, i) => validateImportItem(raw, i + 1));
      const valid = results.filter((r): r is Extract<ImportItemResult, { ok: true }> => r.ok);
      if (valid.length !== results.length) {
        const bad = results.filter((r): r is Extract<ImportItemResult, { ok: false }> => !r.ok);
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Исправьте ошибки в заданиях: ${bad.map((b) => `№${b.index}`).join(", ")}`,
        });
      }
      const db = getDb();
      const numbers: number[] = [];
      const createdTopics: string[] = [];
      await db.transaction(async (tx) => {
        const topicRows = await tx.select().from(topics);
        const topicByName = new Map(topicRows.map((t) => [t.name, Number(t.id)]));
        let maxSort = topicRows.reduce((m, t) => Math.max(m, t.sortOrder), 0);
        const [m] = await tx.select({ max: sql<number>`coalesce(max(${tasks.number}), 0)` }).from(tasks);
        let number = Number(m?.max ?? 0);
        for (const r of valid) {
          const t = r.task;
          let topicId = topicByName.get(t.topicName);
          if (!topicId) {
            maxSort += 1;
            const inserted = await tx
              .insert(topics)
              .values({ name: t.topicName, description: null, sortOrder: maxSort })
              .$returningId();
            topicId = Number(inserted[0]?.id ?? 0);
            topicByName.set(t.topicName, topicId);
            createdTopics.push(t.topicName);
          }
          number += 1;
          await tx.insert(tasks).values({
            number,
            title: t.title || null,
            condition: cleanHtml(t.condition),
            topicId,
            difficulty: t.difficulty,
            answerType: t.answerType,
            score: t.score,
            isExtended: t.isExtended,
            correctAnswer: t.answer
              ? t.answer.type === "table"
                ? JSON.stringify(t.answer.value)
                : t.answer.value
              : "",
            solution: cleanHtml(t.solution) || null,
            attachments: null,
          });
          numbers.push(number);
        }
      });
      return { created: valid.length, numbers, createdTopics };
    }),

  update: adminProcedure
    .input(taskInput.extend({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [existing] = await db.select().from(tasks).where(eq(tasks.id, input.id)).limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Задание не найдено" });
      const [topic] = await db.select({ id: topics.id }).from(topics).where(eq(topics.id, input.topicId)).limit(1);
      if (!topic) throw new TRPCError({ code: "BAD_REQUEST", message: "Выберите существующую тему" });
      const answer = input.isExtended ? null : validateAnswer(input.answerType, input.answer);
      await db
        .update(tasks)
        .set({
          title: input.title || null,
          condition: cleanHtml(input.condition),
          topicId: input.topicId,
          difficulty: input.difficulty,
          answerType: input.answerType,
          score: input.score,
          isExtended: input.isExtended,
          correctAnswer: answer
            ? answer.type === "table"
              ? JSON.stringify(answer.value)
              : answer.value
            : "",
          solution: cleanHtml(input.solution) || null,
          attachments: input.attachments.length ? JSON.stringify(input.attachments) : null,
          updatedAt: new Date(),
        })
        .where(eq(tasks.id, input.id));
      // Чистим хранилище от отцепленных вложений
      const removed = parseAttachments(existing.attachments)
        .map((a) => a.key)
        .filter((k) => !input.attachments.some((a) => a.key === k));
      await deleteAttachmentFiles(removed);
      return { ok: true };
    }),

  delete: adminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [existing] = await db.select().from(tasks).where(eq(tasks.id, input.id)).limit(1);
      // Сначала чистим зависимые строки (варианты, попытки учеников), затем само задание
      await db.delete(variantTasks).where(eq(variantTasks.taskId, input.id));
      await db.delete(taskAttempts).where(eq(taskAttempts.taskId, input.id));
      await db.delete(tasks).where(eq(tasks.id, input.id));
      // Удаляем прикреплённые файлы из хранилища
      if (existing) {
        await deleteAttachmentFiles(parseAttachments(existing.attachments).map((a) => a.key));
      }
      return { ok: true };
    }),

  // Проверка ответа ученика — строго на сервере, правильный ответ не покидает БД
  checkAnswer: publicQuery
    .input(z.object({ number: z.number().int().positive(), answer: studentAnswerSchema }))
    .mutation(async ({ input, ctx }) => {
      const db = getDb();
      const [t] = await db.select().from(tasks).where(eq(tasks.number, input.number)).limit(1);
      if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Задание не найдено" });
      const a = input.answer;
      if (a.type !== t.answerType) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Тип ответа не соответствует заданию" });
      }
      let result: "correct" | "wrong" | "empty";
      if (a.type === "int") {
        const v = a.value.trim();
        if (!v) result = "empty";
        else if (!/^-?\d+$/.test(v)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Ответ должен быть целым числом" });
        } else {
          result = String(BigInt(v)) === t.correctAnswer ? "correct" : "wrong";
        }
      } else if (a.type === "string") {
        const v = a.value;
        // Регистр и ё/е не влияют на результат: «Счет» = «счёт»
        const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
        result = !v.trim() ? "empty" : norm(v) === norm(String(t.correctAnswer)) ? "correct" : "wrong";
      } else {
        // Таблица
        const correct = tableAnswerSchema.parse(JSON.parse(t.correctAnswer));
        const given = a.value;
        result = "correct";
        if (given.rows !== correct.rows || given.cols !== correct.cols) {
          result = "wrong";
        } else {
          const normCell = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
          for (let r = 0; r < correct.rows && result === "correct"; r++) {
            for (let c = 0; c < correct.cols; c++) {
              if (normCell(given.cells[r]?.[c] ?? "") !== normCell(correct.cells[r][c])) {
                result = "wrong";
                break;
              }
            }
          }
        }
      }
      // Фиксируем попытку для статистики ученика (пустые ответы не считаем)
      if (ctx.student && result !== "empty") {
        try {
          await db.insert(taskAttempts).values({
            studentId: ctx.student.id,
            taskId: t.id,
            correct: result === "correct" ? 1 : 0,
          });
        } catch (e) {
          console.error("Не удалось сохранить попытку:", e);
        }
      }
      return { result };
    }),
});
