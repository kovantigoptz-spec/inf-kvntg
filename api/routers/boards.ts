import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createRouter, adminProcedure } from "../middleware";
import { getDb } from "../queries/connection";
import { boards } from "../../db/schema";

const pointSchema = z.object({ x: z.number(), y: z.number() });

const boardDataSchema = z.object({
  shapes: z.array(
    z.object({
      id: z.number(),
      mode: z.enum(["rect", "ellipse", "line", "arrow"]),
      from: pointSchema,
      to: pointSchema,
      color: z.string(),
    }),
  ),
  texts: z.array(
    z.object({
      id: z.number(),
      x: z.number(),
      y: z.number(),
      width: z.number(),
      html: z.string(),
    }),
  ),
  codes: z.array(
    z.object({
      id: z.number(),
      x: z.number(),
      y: z.number(),
      width: z.number(),
      code: z.string(),
      height: z.number().optional(),
      fontSize: z.number().optional(),
      bold: z.boolean().optional(),
    }),
  ),
  images: z
    .array(
      z.object({
        id: z.number(),
        x: z.number(),
        y: z.number(),
        width: z.number(),
        height: z.number(),
        src: z.string(), // dataURL изображения
      }),
    )
    .default([]), // старые доски без изображений
  tables: z
    .array(
      z.object({
        id: z.number(),
        x: z.number(),
        y: z.number(),
        rows: z.number().int().min(1).max(10),
        cols: z.number().int().min(1).max(10),
        colW: z.array(z.number()).optional(),
        rowH: z.array(z.number()).optional(),
        cells: z.array(z.array(z.string())),
      }),
    )
    .default([]), // старые доски без таблиц
  // dataURL растрового слоя маркера (null — слой пуст)
  raster: z.string().nullable(),
});

const nameSchema = z.string().trim().min(1, "Введите название доски").max(255);

export const boardsRouter = createRouter({
  // Список для диалога «Мои доски» — без тяжёлого содержимого
  list: adminProcedure.query(async () => {
    const db = getDb();
    return db
      .select({ id: boards.id, name: boards.name, updatedAt: boards.updatedAt })
      .from(boards)
      .orderBy(desc(boards.updatedAt));
  }),

  get: adminProcedure.input(z.object({ id: z.number() })).query(async ({ input }) => {
    const db = getDb();
    const [row] = await db.select().from(boards).where(eq(boards.id, input.id));
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Доска не найдена" });
    return row;
  }),

  create: adminProcedure
    .input(z.object({ name: nameSchema, data: boardDataSchema }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const [res] = await db.insert(boards).values({ name: input.name, data: JSON.stringify(input.data) });
      return { id: Number(res.insertId) };
    }),

  update: adminProcedure
    .input(z.object({ id: z.number(), name: nameSchema.optional(), data: boardDataSchema.optional() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const values: { name?: string; data?: string } = {};
      if (input.name !== undefined) values.name = input.name;
      if (input.data !== undefined) values.data = JSON.stringify(input.data);
      if (Object.keys(values).length === 0) return { ok: true };
      const [res] = await db.update(boards).set(values).where(eq(boards.id, input.id));
      if (res.affectedRows === 0) throw new TRPCError({ code: "NOT_FOUND", message: "Доска не найдена" });
      return { ok: true };
    }),

  remove: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    const db = getDb();
    const [res] = await db.delete(boards).where(eq(boards.id, input.id));
    if (res.affectedRows === 0) throw new TRPCError({ code: "NOT_FOUND", message: "Доска не найдена" });
    return { ok: true };
  }),
});
