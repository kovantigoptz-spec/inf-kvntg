import { config } from "dotenv";
config({ path: "/mnt/agents/output/app/.env" });
process.env.NODE_ENV = "production";
const { storage } = await import("./api/lib/storage.ts").catch(() => import("./dist/boot.js"));
