import { z } from "zod";

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export const DIFFICULTY_LABELS: Record<(typeof DIFFICULTIES)[number], string> = {
  easy: "Лёгкое",
  medium: "Среднее",
  hard: "Сложное",
};

export const ANSWER_TYPES = ["int", "string", "table"] as const;
export const ANSWER_TYPE_LABELS: Record<(typeof ANSWER_TYPES)[number], string> = {
  int: "Целое число",
  string: "Строка символов",
  table: "Таблица",
};

export const tableAnswerSchema = z.object({
  rows: z.number().int().min(1).max(50),
  cols: z.number().int().min(1).max(20),
  cells: z.array(z.array(z.string())),
});
export type TableAnswer = z.infer<typeof tableAnswerSchema>;

// Единая схема правильного ответа: value хранится строкой
// (int — десятичная запись, string — как есть, table — JSON TableAnswer).
export const correctAnswerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("int"), value: z.string().regex(/^-?\d+$/, "Ответ должен быть целым числом") }),
  z.object({ type: z.literal("string"), value: z.string().min(1, "Введите правильный ответ") }),
  z.object({ type: z.literal("table"), value: tableAnswerSchema }),
]);

export const studentAnswerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("int"), value: z.string() }),
  z.object({ type: z.literal("string"), value: z.string() }),
  z.object({ type: z.literal("table"), value: tableAnswerSchema }),
]);
