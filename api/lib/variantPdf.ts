import PDFDocument from "pdfkit";
import { spawn } from "node:child_process";
import { storage } from "./storage";
import {
  htmlToBlocks,
  extractImageKeys,
  FONT_REGULAR,
  FONT_BOLD,
  FONT_ITALIC,
  FONT_MONO,
  FONT_BOLD_ITALIC,
  type ExportVariant,
  type ExportTask,
  type ConditionBlock,
  type RunLine,
} from "./variantExport";
import { layoutFormula } from "./formulaPdf";

const PAGE_W = 595.28; // A4
const MARGIN = 56;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM_LIMIT = 841.89 - 72; // не рисуем ниже этой отметки (поле 64 + запас)

const FS = 11.5; // базовый кегль условия
// метрики DejaVu Sans: доли em (1901/2048 и 483/2048)
const TEXT_ASC = FS * 0.9282;
const TEXT_DESC = FS * 0.2358;

const INSTRUCTION = [
  "Работа состоит из двух частей, включающих в себя 15 заданий. Часть 1 содержит 10 заданий с кратким ответом; часть 2 содержит 5 заданий, которые необходимо выполнить на компьютере.",
  "На выполнение работы по информатике отводится 2 часа 30 минут (150 минут). Вы можете самостоятельно определять время, которое отводите на выполнение заданий, но рекомендуемое время на выполнение заданий части 1 — 30 минут, на выполнение заданий части 2 — 2 часа (120 минут).",
  "Ответы к заданиям 1–12 записываются в виде числа, слова, последовательности букв или цифр. Ответ запишите в поле ответа в тексте работы.",
  "Результатом выполнения каждого из заданий 13–15 является отдельный файл. Формат файла, его имя и каталог для сохранения Вам сообщат организаторы.",
  "При выполнении заданий можно пользоваться черновиком. Записи в черновике не учитываются при оценивании баллы, полученные Вами за выполненные задания.",
  "Постарайтесь выполнить как можно больше заданий и набрать наибольшее количество баллов.",
  "Желаем успеха!",
];

interface PdfImage {
  obj: unknown; // PDFImage из pdfkit
  w: number;
  h: number;
}

async function fetchImage(key: string): Promise<Buffer | null> {
  try {
    const [bytes, head] = await Promise.all([
      storage.readFile({ fileKey: key }),
      storage.headFile({ fileKey: key }),
    ]);
    const type = head.contentType ?? "";
    if (!type.includes("jpeg") && !type.includes("png") && !type.includes("jpg")) return null;
    return Buffer.from(bytes);
  } catch {
    return null;
  }
}

// Кэш внешних картинок между сборками PDF (сторонние сервисы не дёргаем часто)
const externalImageCache = new Map<string, { buf: Buffer | null; at: number }>();
const EXTERNAL_TTL_MS = 10 * 60 * 1000;

/** SVG → PNG через ImageMagick, если он есть в окружении. Иначе null. */
async function rasterizeSvg(svg: Buffer): Promise<Buffer | null> {
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      const child = spawn("convert", ["svg:-[0]", "-density", "150", "-background", "white", "-flatten", "png:-"], {
        stdio: ["pipe", "pipe", "ignore"],
      });
      const chunks: Buffer[] = [];
      let total = 0;
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error("convert timeout"));
      }, 20000);
      child.stdout.on("data", (c: Buffer) => {
        chunks.push(c);
        total += c.length;
        if (total > 64 * 1024 * 1024) {
          child.kill();
          reject(new Error("convert output too large"));
        }
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(Buffer.concat(chunks));
        else reject(new Error(`convert exited with ${code}`));
      });
      child.stdin.on("error", () => {
        /* convert недоступен — закроется через error/close */
      });
      child.stdin.write(svg);
      child.stdin.end();
    });
  } catch {
    return null;
  }
}

/** Внешняя картинка по http(s). PNG/JPEG — как есть; SVG — растеризуем. */
async function fetchExternalImage(url: string): Promise<Buffer | null> {
  const hit = externalImageCache.get(url);
  if (hit && Date.now() - hit.at < EXTERNAL_TTL_MS) return hit.buf;
  let result: Buffer | null = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) {
      const type = res.headers.get("content-type") ?? "";
      const bytes = Buffer.from(await res.arrayBuffer());
      if (type.includes("png") || type.includes("jpeg") || type.includes("jpg")) {
        result = bytes;
      } else if (type.includes("svg") || bytes.subarray(0, 200).toString("utf8").includes("<svg")) {
        result = await rasterizeSvg(bytes);
      }
    }
  } catch {
    result = null;
  }
  externalImageCache.set(url, { buf: result, at: Date.now() });
  return result;
}

function fitDims(img: PdfImage): { w: number; h: number } {
  const scale = Math.min(1, CONTENT_W / img.w, 320 / img.h);
  return { w: img.w * scale, h: img.h * scale };
}

export async function buildVariantPdf(variant: ExportVariant): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 64, bottom: 64, left: MARGIN, right: MARGIN },
    bufferPages: true,
    info: { Title: variant.name, Author: "inf_kvntg" },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));

  doc.registerFont("base", FONT_REGULAR);
  doc.registerFont("bold", FONT_BOLD);
  doc.registerFont("italic", FONT_ITALIC);
  doc.registerFont("mono", FONT_MONO);
  doc.registerFont("bolditalic", FONT_BOLD_ITALIC);

  // ---------- Подготовка заданий ----------
  // Черновые задания без условия и названия в PDF не включаем
  const prepared = variant.tasks
    .map((t) => ({ task: t, blocks: htmlToBlocks(t.condition) }))
    .filter((p) => p.blocks.length > 0 || (p.task.title ?? "").trim() !== "");
  const part1 = prepared.filter((p) => p.task.number <= 10);
  const part2 = prepared.filter((p) => p.task.number > 10);

  // Картинки подгягиваем заранее: нужны реальные размеры для оценки высоты задания.
  // Ключ кэша: внутренние файлы — по ключу хранилища, внешние — по URL.
  const imageCache = new Map<string, PdfImage | null>();
  const jobs = new Map<string, Promise<Buffer | null>>();
  const cacheKey = (b: { key: string | null; url: string | null }): string => (b.key ? `k:${b.key}` : `u:${b.url ?? ""}`);
  const addJob = (b: { key: string | null; url: string | null }) => {
    if (!b.key && !b.url) return;
    const ck = cacheKey(b);
    if (jobs.has(ck)) return;
    jobs.set(ck, b.key ? fetchImage(b.key) : fetchExternalImage(b.url as string));
  };
  for (const p of prepared) {
    for (const b of p.blocks) if (b.type === "image") addJob(b);
    for (const k of extractImageKeys(p.task.condition)) addJob({ key: k, url: null });
  }
  await Promise.all(
    [...jobs].map(async ([ck, job]) => {
      const buf = await job;
      if (!buf) {
        imageCache.set(ck, null);
        return;
      }
      try {
        const obj = (doc as unknown as { openImage: (b: Buffer) => { width: number; height: number } }).openImage(buf);
        imageCache.set(ck, { obj, w: obj.width, h: obj.height });
      } catch {
        imageCache.set(ck, null);
      }
    }),
  );

  // ---------- Вспомогательные функции вёрстки ----------
  const header = (title: string) => {
    doc.font("base").fontSize(9).fillColor("#666666").text(title, MARGIN, 30, { width: CONTENT_W, align: "left", lineGap: 0 });
    doc.moveTo(MARGIN, 44).lineTo(PAGE_W - MARGIN, 44).lineWidth(0.5).strokeColor("#888888").stroke();
  };

  const ensureSpace = (h: number) => {
    if (doc.y + h > BOTTOM_LIMIT) doc.addPage();
  };

  // Высота строки условия: для обычного текста — с переносами по ширине,
  // для формул — с учётом их реальной высоты (дроби/корни выше строки)
  const paraLineHeight = (line: RunLine, width: number): number => {
    const text = line.map((r) => r.text).join("");
    const textH = doc.font("base").fontSize(FS).heightOfString(text, { width });
    let h = textH;
    for (const r of line) {
      if (r.formula) {
        const box = layoutFormula(doc, r.formula, FS);
        h = Math.max(h, TEXT_ASC + box.h + Math.max(TEXT_DESC, box.d));
      }
    }
    return h;
  };

  // Оценка высоты блоков условия — чтобы решить, переносить ли задание целиком
  const estimateBlocksHeight = (blocks: ConditionBlock[]): number => {
    let h = 0;
    for (const b of blocks) {
      if (b.type === "para") {
        doc.font("base").fontSize(FS);
        if (b.lines.some((l) => l.some((r) => r.formula))) {
          for (const line of b.lines) h += paraLineHeight(line, CONTENT_W);
          h += 7;
        } else {
          const text = b.lines.map((l) => l.map((r) => r.text).join("")).join("\n");
          h += doc.heightOfString(text, { width: CONTENT_W }) + 7;
        }
      } else if (b.type === "code") {
        doc.font("base").fontSize(10.5);
        h += b.lines.reduce((a, l) => a + doc.heightOfString(l || " ", { width: CONTENT_W - 24 }) + 2, 0) + 22;
      } else if (b.type === "table") {
        doc.font("mono").fontSize(9.5);
        const colW = CONTENT_W / 2 - 20;
        for (const cells of b.rows) {
          const cellH = cells.map((c) => {
            const lines = c.split("\n");
            return lines.reduce((a, l) => a + doc.heightOfString(l || " ", { width: colW }) + 2, 0);
          });
          h += Math.max(...cellH, 12) + 4;
        }
        h += 22;
      } else {
        const img = imageCache.get(cacheKey(b));
        if (img) {
          h += fitDims(img).h + 14;
        } else if (b.alt) {
          doc.font("italic").fontSize(10.5);
          h += doc.heightOfString(b.alt, { width: CONTENT_W }) + 10;
        } else {
          h += 20;
        }
      }
    }
    return h;
  };

  const estimateTaskHeight = (t: ExportTask, blocks: ConditionBlock[]): number => {
    let h = 24; // рамка с номером
    h += 4 + estimateBlocksHeight(blocks);
    if (t.number <= 10) h += 28; // «Ответ:»
    h += 16; // отступ до следующего задания
    return h;
  };

  const drawBlocks = async (blocks: ConditionBlock[], indentUntilY = -1) => {
    let indent = indentUntilY > 0 ? 30 : 0;
    const syncIndent = () => {
      if (indent && doc.y > indentUntilY) indent = 0;
    };
    for (const b of blocks) {
      if (b.type === "para") {
        syncIndent();
        const w = CONTENT_W - indent;
        const paraH = b.lines.reduce((a, l) => a + paraLineHeight(l, w), 0) + 4;
        ensureSpace(paraH);
        // Абзац из «пробегов» (runs): у каждого свой шрифт и стиль. justify
        // pdfkit применяет только к последнему вызову continued-цепочки, поэтому
        // смешанные по стилю строки выравниваем влево, однородные — по ширине;
        // строки с формулами тоже влево — иначе формула уедет за поле.
        const multiRun = b.lines.some((l) => l.filter((r) => r.text.trim() !== "").length > 1);
        for (const line of b.lines) {
          const runs = line.filter((r) => r.text !== "");
          if (!runs.length) continue;
          const lineFormula = line.some((r) => r.formula);
          const align: "left" | "justify" = multiRun || lineFormula ? "left" : "justify";
          const y0 = doc.y;
          runs.forEach((run, ri) => {
            if (run.formula) {
              const box = layoutFormula(doc, run.formula, FS);
              const x = ri === 0 ? MARGIN + indent : doc.x;
              box.draw(x, y0 + TEXT_ASC);
              doc.x = x + box.w;
              return;
            }
            const font =
              run.bold && run.italic ? "bolditalic" : run.bold ? "bold" : run.italic ? "italic" : "base";
            doc.font(font).fontSize(FS);
            doc.text(run.text, ri === 0 ? MARGIN + indent : doc.x, doc.y, {
              width: w,
              align,
              lineGap: 2,
              continued: ri < runs.length - 1,
              underline: run.underline ?? false,
              strike: run.strike ?? false,
            });
          });
          // doc.text сам ставит курсор ниже (с учётом переносов строк);
          // поднимаем только если формула выше обычной строки
          const needed = y0 + paraLineHeight(line, w);
          if (needed > doc.y) doc.y = needed;
        }
        doc.x = MARGIN + indent;
        doc.moveDown(0.4);
      } else if (b.type === "code") {
        syncIndent();
        const padX = 12;
        const boxX = MARGIN + indent;
        const boxW = CONTENT_W - indent;
        const textW = boxW - padX * 2;
        doc.font("base").fontSize(10.5);
        const h = b.lines.reduce((acc, l) => acc + doc.heightOfString(l || " ", { width: textW }) + 2, 0) + 16;
        ensureSpace(h + 8);
        const y0 = doc.y;
        doc.roundedRect(boxX, y0, boxW, h, 4).fill("#f1f3f7");
        doc.fillColor("#111111");
        doc.x = boxX + padX;
        doc.y = y0 + 8;
        for (const line of b.lines) {
          doc.text(line || " ", { width: textW, lineGap: 2 });
        }
        doc.x = MARGIN;
        doc.y = y0 + h + 6;
      } else if (b.type === "table") {
        // Настоящие колонки: левая и правая ячейки рисуются каждая своим
        // текстовым блоком — строчки не «съезжают» друг относительно друга.
        syncIndent();
        const padX = 12;
        const colGap = 16;
        const boxX = MARGIN + indent;
        const boxW = CONTENT_W - indent;
        doc.font("mono").fontSize(9.5);
        const maxColW = boxW - padX * 2 - colGap;
        const leftW = Math.min(
          maxColW / 2 + 40,
          Math.max(
            90,
            ...b.rows.flatMap((cells) => (cells[0] ?? "").split("\n").map((l) => doc.widthOfString(l || " "))),
          ) + 12,
        );
        const rightX = boxX + padX + leftW + colGap;
        const rightW = boxX + boxW - padX - rightX;
        const cellHeight = (text: string, width: number) =>
          text.split("\n").reduce((a, l) => a + doc.heightOfString(l || " ", { width }) + 2, 0);
        const rowHeights = b.rows.map((cells) =>
          Math.max(cells[0] ? cellHeight(cells[0], leftW) : 0, cells[1] ? cellHeight(cells[1], rightW) : 0, 12) + 4,
        );
        const totalH = rowHeights.reduce((a, x) => a + x, 0) + 16;
        ensureSpace(totalH + 8);
        const y0 = doc.y;
        // Заливка + видимые границы: внешняя рамка, разделитель колонок,
        // линии между строками
        doc.roundedRect(boxX, y0, boxW, totalH, 4).fillAndStroke("#f1f3f7", "#444444");
        doc.lineWidth(0.6).strokeColor("#444444");
        const sepX = rightX - colGap / 2;
        doc.moveTo(sepX, y0 + 3).lineTo(sepX, y0 + totalH - 3).stroke();
        doc.fillColor("#111111"); // после fillAndStroke заливка светлая — текст затемняем
        let ry = y0 + 8;
        b.rows.forEach((cells, ri) => {
          if (cells[0] != null) doc.text(cells[0], boxX + padX, ry, { width: leftW, lineGap: 2 });
          if (cells[1] != null) doc.text(cells[1], rightX, ry, { width: rightW, lineGap: 2 });
          ry += rowHeights[ri];
          if (ri < b.rows.length - 1) {
            doc.moveTo(boxX + 4, ry - 2).lineTo(boxX + boxW - 4, ry - 2).stroke();
          }
        });
        doc.x = MARGIN;
        doc.y = y0 + totalH + 6;
      } else {
        const img = imageCache.get(cacheKey(b));
        ensureSpace(40);
        if (img) {
          const dims = fitDims(img);
          ensureSpace(dims.h + 8);
          const x = MARGIN + (CONTENT_W - dims.w) / 2;
          doc.image(img.obj as never, x, doc.y, { width: dims.w });
          doc.y += dims.h;
        } else if (b.alt) {
          // Внешнюю картинку не смогли получить/растеризовать — выводим
          // подпись (для формул сторонних сервисов alt содержит саму формулу)
          doc.font("italic").fontSize(10.5).text(b.alt, { width: CONTENT_W });
        } else {
          doc.font("italic").fontSize(10.5).text("[изображение задания см. в архиве с файлами]", { width: CONTENT_W });
        }
        doc.moveDown(0.4);
      }
    }
  };

  // ---------- Страница 1: шапка + инструкция (как в бланке СтатГрада) ----------
  // Колонтитул — на всех страницах, включая титульную
  header(`Информатика. 9 класс. ${variant.name}`);
  doc.y = doc.page.margins.top;
  doc.font("bold").fontSize(14).text("Тренировочная работа", { align: "center", lineGap: 0 });
  doc.text("по ИНФОРМАТИКЕ", { align: "center", lineGap: 0 });
  doc.moveDown(0.2);
  doc.fontSize(12).text("9 класс", { align: "center", lineGap: 0 });
  doc.moveDown(0.2);
  doc.fontSize(13).text(variant.name, { align: "center", lineGap: 0 });
  if (variant.description) {
    doc.moveDown(0.3);
    doc.font("base").fontSize(11).text(variant.description, { align: "center" });
  }
  doc.moveDown(0.8);
  doc.font("base").fontSize(11.5).text("Выполнил(а): ФИО ______________________________          Класс ______", { width: CONTENT_W });
  doc.moveTo(MARGIN, doc.y + 6).lineTo(PAGE_W - MARGIN, doc.y + 6).lineWidth(0.5).strokeColor("#444444").stroke();
  doc.moveDown(1.2);

  doc.font("bold").fontSize(13).text("Инструкция по выполнению работы", { align: "center" });
  doc.moveDown(0.8);
  doc.font("base").fontSize(11);
  for (const p of INSTRUCTION) {
    doc.text(p, { width: CONTENT_W, align: "justify", lineGap: 2 });
    doc.moveDown(0.7);
  }

  // ---------- Задания ----------
  const drawPart = async (label: string, note: string | null, list: typeof prepared) => {
    if (!list.length) return;
    doc.addPage();
    header(`Информатика. 9 класс. ${variant.name}`);
    // header() рисует шапку по абсолютной координате и оставляет курсор
    // внутри колонтитула — возвращаем курсор под верхнее поле, иначе
    // заголовок части налезает на шапку.
    doc.y = doc.page.margins.top;
    doc.font("bold").fontSize(16).text(label, { align: "center" });
    doc.moveDown(0.6);
    if (note) {
      // Примечание после объявления части: полужирный курсив в рамке
      const pad = 10;
      doc.font("bolditalic").fontSize(11);
      const nh = doc.heightOfString(note, { width: CONTENT_W - pad * 2 }) + pad * 2;
      ensureSpace(nh + 8);
      const ny = doc.y;
      doc.roundedRect(MARGIN, ny, CONTENT_W, nh, 4)
        .fillAndStroke("#f4f6fb", "#333333");
      doc.fillColor("#111111");
      doc.text(note, MARGIN + pad, ny + pad, { width: CONTENT_W - pad * 2, align: "justify", lineGap: 1 });
      doc.y = ny + nh;
    }
    doc.moveDown(1);
    for (const { task: t, blocks } of list) {
      // Задание целиком не влезает на остаток страницы — переносим на новую
      const est = estimateTaskHeight(t, blocks);
      if (est <= BOTTOM_LIMIT - 64 && doc.y + est > BOTTOM_LIMIT) {
        doc.addPage();
      } else {
        ensureSpace(70);
      }
      // Номер задания в рамке слева (заголовок задания в PDF не выводим);
      // условие начинается на одном уровне с номером
      const boxY = doc.y;
      const boxW = 26;
      const boxH = 22;
      doc.rect(MARGIN, boxY, boxW, boxH).lineWidth(0.9).strokeColor("#111111").stroke();
      doc.font("bold").fontSize(12).fillColor("#111111");
      const numLh = doc.currentLineHeight(true);
      doc.text(String(t.number), MARGIN, boxY + (boxH - numLh) / 2, { width: boxW, align: "center", lineBreak: false });
      // Первая строка условия — на одном уровне с верхом рамки номера
      doc.y = boxY;
      await drawBlocks(blocks, boxY + boxH + 2);
      if (t.number <= 10) {
        ensureSpace(30);
        doc.moveDown(0.3);
        doc.font("base").fontSize(11.5).text("Ответ: ___________________________", MARGIN + 30, doc.y, { width: CONTENT_W - 30 });
      }
      doc.moveDown(1.1);
    }
  };

  await drawPart(
    "Часть 1",
    "Ответами к заданиям 1–10 являются число, слово, последовательность букв или цифр. Запишите ответ в отведённом месте.",
    part1,
  );
  await drawPart(
    "Часть 2",
    "Задания этой части выполняются на компьютере. Результатом выполнения каждого задания является отдельный файл. Формат файла, его имя и каталог для сохранения Вам сообщат организаторы.",
    part2,
  );

  // ---------- Номера страниц ----------
  // Номер страницы — на всех страницах, включая титульную. Нижнее поле временно
  // обнуляем: иначе проверка переполнения в pdfkit (y + высота строки > maxY)
  // срабатывает до учёта переданной координаты и создаёт лишнюю страницу.
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font("base").fontSize(9).fillColor("#666666")
      .text(`${i + 1}`, MARGIN, doc.page.height - 40, {
        align: "left",
        width: CONTENT_W,
        lineBreak: false,
      });
    doc.page.margins.bottom = savedBottom;
  }

  const done = new Promise<void>((resolve) => doc.on("end", () => resolve()));
  doc.end();
  await done;
  return Buffer.concat(chunks);
}

export { extractImageKeys };
