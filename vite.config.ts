import devServer from "@hono/vite-dev-server"
import path from "path"
const __dirname = import.meta.dirname
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { inspectAttr } from 'kimi-plugin-inspect-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    devServer({ entry: "api/boot.ts", exclude: [/^\/(?!api\/).*$/] }),
    inspectAttr(), react()],
  server: {
    port: 3000,
  },
  // pdfkit/fontkit: ESM-сборка pdfkit (условие exports «node.import») тянет fontkit
  // через его же «import»-условие → ./dist/module.mjs, которого нет в пакете fontkit
  // (там только main.cjs) — любой /api-запрос в dev-режиме падал с 500. Заставляем
  // dev-сервер грузить CJS-сборку pdfkit: её require('fontkit') идёт по рабочему
  // «require»-условию. На прод-сборку (esbuild) не влияет.
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@contracts": path.resolve(__dirname, "./contracts"),
      "@db": path.resolve(__dirname, "./db"),
      "db": path.resolve(__dirname, "./db"),
    },
  },
  envDir: path.resolve(__dirname),
  build: {
    outDir: path.resolve(__dirname, "dist/public"),
    emptyOutDir: true,
  },
});
