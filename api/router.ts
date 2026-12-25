import { createRouter, publicQuery } from "./middleware";
import { topicsRouter } from "./routers/topics";
import { tasksRouter } from "./routers/tasks";
import { filesRouter } from "./routers/files";
import { variantsRouter } from "./routers/variants";
import { studentsRouter } from "./routers/students";
import { homeworksRouter } from "./routers/homeworks";
import { boardsRouter } from "./routers/boards";
import { statsRouter } from "./routers/stats";
import { documentsRouter } from "./routers/documents";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  topics: topicsRouter,
  tasks: tasksRouter,
  files: filesRouter,
  variants: variantsRouter,
  students: studentsRouter,
  homeworks: homeworksRouter,
  boards: boardsRouter,
  stats: statsRouter,
  documents: documentsRouter,
});

export type AppRouter = typeof appRouter;
