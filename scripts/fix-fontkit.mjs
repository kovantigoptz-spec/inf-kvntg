// fontkit@2.0.4 поставляется с битыми ESM-exports: условие «node.import» указывает
// на dist/module.mjs, которого нет в пакете. Из-за этого любой ESM-импорт pdfkit
// (а значит, весь /api в dev-режиме vite и прод-сборка с динамическим импортом)
// падает с «Cannot find module fontkit». Создаём недостающий файл-shim, который
// реэкспортирует именованные экспорты из CJS-сборки (main.cjs).
// Скрипт идемпотентен, выполняется через postinstall при каждом npm install.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const fontkitDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../node_modules/fontkit");
const pkgPath = path.join(fontkitDir, "package.json");
const shimPath = path.join(fontkitDir, "dist/module.mjs");

if (!fs.existsSync(pkgPath)) {
  console.log("fix-fontkit: fontkit не установлен, пропуск");
  process.exit(0);
}

const shim = `// Автогенерировано scripts/fix-fontkit.mjs — shim для битых ESM-exports fontkit@2.0.4.
import fk from "./main.cjs";
export default fk;
export const {
  logErrors,
  registerFormat,
  create,
  defaultLanguage,
  setDefaultLanguage,
  openSync,
  open,
} = fk;
`;
fs.mkdirSync(path.dirname(shimPath), { recursive: true });
fs.writeFileSync(shimPath, shim);

const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
if (pkg?.exports?.node?.import && pkg.exports.node.import !== "./dist/module.mjs") {
  pkg.exports.node.import = "./dist/module.mjs";
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  console.log("fix-fontkit: exports.node.import возвращён на ./dist/module.mjs");
}
console.log("fix-fontkit: dist/module.mjs создан");
