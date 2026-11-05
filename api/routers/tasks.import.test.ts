import { describe, expect, it } from "vitest";
import { parseImportFile, validateImportItem } from "./tasks";

describe("parseImportFile", () => {
  it("принимает массив заданий", () => {
    const res = parseImportFile(JSON.stringify([{ topic: "А", condition: "<p>x</p>" }]));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.items).toHaveLength(1);
  });

  it("принимает объект с полем tasks", () => {
    const res = parseImportFile(JSON.stringify({ tasks: [{ topic: "А", condition: "x" }] }));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.items).toHaveLength(1);
  });

  it("отклоняет некорректный JSON", () => {
    const res = parseImportFile("{ не json");
    expect(res.ok).toBe(false);
  });

  it("отклоняет не массив", () => {
    expect(parseImportFile(JSON.stringify({ hello: 1 })).ok).toBe(false);
    expect(parseImportFile(JSON.stringify("строка")).ok).toBe(false);
  });

  it("отклоняет пустой массив и слишком большой файл", () => {
    expect(parseImportFile("[]").ok).toBe(false);
    const big = JSON.stringify(Array(501).fill({ topic: "А", condition: "x" }));
    expect(parseImportFile(big).ok).toBe(false);
  });
});

describe("validateImportItem", () => {
  const base = { topic: "Алгебра логики", condition: "<p>Условие</p>" };

  it("принимает задание с ответом int", () => {
    const r = validateImportItem({ ...base, answerType: "int", answer: 42 }, 1);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.task.answer).toEqual({ type: "int", value: "42" });
      expect(r.task.difficulty).toBe("medium");
      expect(r.task.score).toBe(1);
    }
  });

  it("принимает строковый ответ из числа", () => {
    const r = validateImportItem({ ...base, answerType: "string", answer: 1001 }, 1);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.task.answer).toEqual({ type: "string", value: "1001" });
  });

  it("принимает табличный ответ", () => {
    const table = {
      answerType: "table",
      answer: { rows: 2, cols: 2, cells: [["a", "b"], ["c", "d"]] },
    };
    const r = validateImportItem({ ...base, ...table }, 1);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.task.answer?.type).toBe("table");
  });

  it("отклоняет отсутствие ответа для краткого задания", () => {
    const r = validateImportItem(base, 1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/answer/);
  });

  it("отклоняет некорректный int", () => {
    const r = validateImportItem({ ...base, answerType: "int", answer: "12a" }, 1);
    expect(r.ok).toBe(false);
  });

  it("принимает развёрнутое задание без ответа", () => {
    const r = validateImportItem({ ...base, isExtended: true }, 1);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.task.answer).toBeNull();
  });

  it("отклоняет задание без темы и условия", () => {
    expect(validateImportItem({ condition: "x" }, 1).ok).toBe(false);
    expect(validateImportItem({ topic: "А" }, 1).ok).toBe(false);
  });

  it("отклоняет некорректную сложность и баллы", () => {
    expect(validateImportItem({ ...base, answer: 1, difficulty: "super" }, 1).ok).toBe(false);
    expect(validateImportItem({ ...base, answer: 1, score: 0 }, 1).ok).toBe(false);
  });

  it("отклоняет некорректную структуру таблицы", () => {
    const r = validateImportItem(
      { ...base, answerType: "table", answer: { rows: 2, cols: 2, cells: [["a"]] } },
      1,
    );
    expect(r.ok).toBe(false);
  });
});
