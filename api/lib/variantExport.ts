import path from "node:path";
import { eq, asc } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { tasks, variants, variantTasks } from "../../db/schema";

export interface TaskAttachment {
  key: string;
  name: string;
  size: number;
}

export interface ExportTask {
  id: number;
  number: number;
  title: string | null;
  condition: string;
  attachments: TaskAttachment[];
}

export interface ExportVariant {
  id: number;
  name: string;
  description: string | null;
  tasks: ExportTask[];
}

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

export async function loadVariantForExport(variantId: number): Promise<ExportVariant | null> {
  const db = getDb();
  const [v] = await db.select().from(variants).where(eq(variants.id, variantId)).limit(1);
  if (!v) return null;
  const rows = await db
    .select({ task: tasks })
    .from(variantTasks)
    .innerJoin(tasks, eq(tasks.id, variantTasks.taskId))
    .where(eq(variantTasks.variantId, v.id))
    .orderBy(asc(variantTasks.position), asc(variantTasks.id));
  return {
    id: v.id,
    name: v.name,
    description: v.description,
    tasks: rows.map((r) => ({
      id: r.task.id,
      number: r.task.number,
      title: r.task.title,
      condition: r.task.condition,
      attachments: parseAttachments(r.task.attachments),
    })),
  };
}

/** Ключи файлов из условия: <img src="/api/files/<key>"> */
export function extractImageKeys(html: string): string[] {
  const keys: string[] = [];
  const re = /src="\/api\/files\/([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    keys.push(m[1]);
  }
  return keys;
}

export type RunStyle = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean };
export type Run = { text: string; /** исходный LaTeX — для математической вёрстки в PDF */ formula?: string } & RunStyle;
export type RunLine = Run[];

/** Картинка в условии: внутренняя (ключ в хранилище) или внешняя по URL.
 *  Внешние SVG (формулы сторонних сервисов) в PDF превращаются в alt-текст. */
export type ConditionImage = { key: string | null; url: string | null; alt: string };

export type ConditionBlock =
  | { type: "para"; lines: RunLine[] }
  | { type: "code"; lines: string[] }
  | { type: "table"; rows: string[][] }
  | { type: "image" } & ConditionImage;

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Формула из data-latex — упрощаем до читаемого текста для PDF */
function latexToText(latex: string): string {
  let s = latex.trim();
  // \frac{...}{...} с одним уровнем вложенности скобок
  const BRACED = String.raw`(?:[^{}]|\{[^{}]*\})*`;
  s = s.replace(new RegExp(String.raw`\\frac\{(${BRACED})\}\{(${BRACED})\}`, "g"), "($1)/($2)");
  s = s.replace(/\\sqrt\{([^{}]*)\}/g, "√($1)");
  s = s.replace(/\\sqrt(?![a-zA-Z])/g, "√");
  // Верхние/нижние индексы — в юникод-символы (b^2 → b², x_1 → x₁)
  const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", "n": "ⁿ", "i": "ⁱ" };
  const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", "a": "ₐ", "e": "ₑ", "o": "ₒ", "x": "ₓ" };
  s = s.replace(/\^\{?([^{}^\s])\}?/g, (m, ch: string) => SUP[ch] ?? m);
  s = s.replace(/_\{?([^{}_\s])\}?/g, (m, ch: string) => SUB[ch] ?? m);
  s = s
    .replace(/\\leq/g, "≤")
    .replace(/\\geq/g, "≥")
    .replace(/\\le\b/g, "≤")
    .replace(/\\ge\b/g, "≥")
    .replace(/\\neq/g, "≠")
    .replace(/\\approx/g, "≈")
    .replace(/\\pm/g, "±")
    .replace(/\\mp/g, "∓")
    .replace(/\\cdot/g, "·")
    .replace(/\\times/g, "×")
    .replace(/\\div/g, "÷")
    .replace(/\\rightarrow|\\to/g, "→")
    .replace(/\\leftarrow/g, "←")
    .replace(/\\infty/g, "∞")
    .replace(/\\sum/g, "Σ")
    .replace(/\\prod/g, "Π")
    .replace(/\\pi/g, "π")
    .replace(/\\alpha/g, "α")
    .replace(/\\beta/g, "β")
    .replace(/\\gamma/g, "γ")
    .replace(/\\Delta/g, "Δ")
    .replace(/\\delta/g, "δ")
    .replace(/\\lambda/g, "λ")
    .replace(/\\mu/g, "μ")
    .replace(/\\omega/g, "ω")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .replace(/\\[,;!\s]/g, " ")
    .replace(/\\([a-zA-Z]+)/g, "$1");
  return s;
}

const INLINE_RE =
  /<(br)\b[^>]*\/?>|<(strong|b|em|i|u|s|strike|del|span|a)\b[^>]*>|<\/(strong|b|em|i|u|s|strike|del|span|a)>|([^<]+)/gi;

/**
 * Inline-разметка абзаца: жирный/курсив/подчёркивание/зачёркивание,
 * ссылки, формулы.
 */
function parseInline(html: string, base: RunStyle = {}): Run[] {
  const runs: Run[] = [];
  const stack: RunStyle[] = [];
  let style: RunStyle = { ...base };
  INLINE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_RE.exec(html)) !== null) {
    if (m[1]) {
      // <br> — явный перенос строки
      runs.push({ text: "\n", ...style });
      continue;
    }
    if (m[4] !== undefined) {
      const text = decodeEntities(m[4]);
      if (text) runs.push({ text, ...style });
      continue;
    }
    if (m[2]) {
      const tag = m[2].toLowerCase();
      if (tag === "span") {
        const lm = /data-latex="([^"]*)"/.exec(m[0]);
        if (lm) runs.push({ text: latexToText(lm[1]), italic: true, formula: lm[1] });
        // span без формулы — прозрачная обёртка
        continue;
      }
      if (tag === "a") {
        // ссылка: текст сохраняется, сам href не нужен
        continue;
      }
      stack.push({ ...style });
      if (tag === "strong" || tag === "b") style = { ...style, bold: true };
      else if (tag === "em" || tag === "i") style = { ...style, italic: true };
      else if (tag === "u") style = { ...style, underline: true };
      else if (tag === "s" || tag === "strike" || tag === "del") style = { ...style, strike: true };
      continue;
    }
    if (m[3]) {
      const prev = stack.pop();
      if (prev) style = prev;
      continue;
    }
  }
  return runs;
}

function splitRunsIntoLines(runs: Run[]): RunLine[] {
  const lines: RunLine[] = [[]];
  for (const run of runs) {
    const parts = run.text.split("\n");
    parts.forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ ...run, text: part });
    });
  }
  return lines;
}

const BLOCK_TAG_RE = /<\/?(p|div|li|ul|ol|h[1-6]|blockquote|hr)\b[^>]*>/gi;

/**
 * Условие хранится как HTML (tiptap). Разбиваем на блоки для вёрстки PDF:
 * абзацы с inline-форматированием (жирный/курсив/подчёркивание/формулы),
 * заголовки (полужирные), списки (маркированные и нумерованные), цитаты
 * (курсив), блоки кода, таблицы и картинки.
 */
export function htmlToBlocks(html: string): ConditionBlock[] {
  let src = html;
  const images: ConditionImage[] = [];
  src = src.replace(/<img[^>]*src="([^"]+)"[^>]*\/?>/g, (whole, srcUrl: string) => {
    const am = /\balt="([^"]*)"/.exec(whole);
    const alt = am ? decodeEntities(am[1]).trim() : "";
    const key = srcUrl.startsWith("/api/files/") ? srcUrl.slice("/api/files/".length) : null;
    const url = /^https?:\/\//.test(srcUrl) ? srcUrl : null;
    images.push({ key, url, alt });
    return `\nIMG${images.length - 1}\n`;
  });

  // Таблицы (например, программа на двух языках) — собираем построчно,
  // ячейки внутри строки соединяем, чтобы колонки не расползались
  const tableBlocks: string[][][] = [];
  src = src.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_all, body: string) => {
    const rows: string[][] = [];
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rowRe.exec(body)) !== null) {
      const cells: string[] = [];
      const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(rm[1])) !== null) {
        const cellText = decodeEntities(
          cm[1]
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/(p|div|li|tr|h1|h2|h3|h4)>/gi, "\n")
            .replace(/<[^>]+>/g, ""),
        );
        cells.push(cellText);
      }
      if (cells.length) rows.push(cells);
    }
    tableBlocks.push(rows);
    return `\nTABLE${tableBlocks.length - 1}\n`;
  });

  // Код — извлекаем до обработки остального, чтобы внутри не трогать теги
  const codeBlocks: string[] = [];
  src = src.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_all, body: string) => {
    const text = decodeEntities(body.replace(/<[^>]+>/g, ""));
    codeBlocks.push(text);
    return `\nCODE${codeBlocks.length - 1}\n`;
  });

  const blocks: ConditionBlock[] = [];
  const flushItem = (itemHtml: string, style: RunStyle, prefix: string) => {
    if (itemHtml.includes("TABLE")) {
      const idx = Number(itemHtml.replace(/.*TABLE(\d+).*/, "$1"));
      const rows = tableBlocks[idx]
        .map((cells) => cells.map((c) => c.trim()).filter((c) => c !== ""))
        .filter((cells) => cells.length > 0);
      if (rows.length) blocks.push({ type: "table", rows });
      return;
    }
    if (itemHtml.includes("CODE")) {
      const idx = Number(itemHtml.replace(/.*CODE(\d+).*/, "$1"));
      const lines = codeBlocks[idx].split("\n");
      if (lines.some((l) => l.trim() !== "")) blocks.push({ type: "code", lines });
      return;
    }
    if (itemHtml.includes("IMG")) {
      const idx = Number(itemHtml.replace(/.*IMG(\d+).*/, "$1"));
      const im = images[idx];
      blocks.push({ type: "image", key: im.key, url: im.url, alt: im.alt });
      return;
    }
    const runs = parseInline(prefix + itemHtml, style);
    let lines = splitRunsIntoLines(runs);
    // убираем пустые строки по краям
    while (lines.length && !lines[0].some((r) => r.text.trim() !== "")) lines = lines.slice(1);
    while (lines.length && !lines[lines.length - 1].some((r) => r.text.trim() !== "")) lines = lines.slice(0, -1);
    if (!lines.length) return;
    blocks.push({ type: "para", lines });
  };

  // Разбираем остаток на блочные элементы, помня контекст списков.
  // Идём по тегам: текст перед тегом — содержимое текущего открытого элемента.
  // Элемент открывается li/hN/blockquote/p; вложенный <p> внутри li передаёт
  // содержимое текущему элементу, не сбрасывая префикс/стиль.
  const tags: { name: string; closing: boolean; text: string }[] = [];
  BLOCK_TAG_RE.lastIndex = 0;
  let last = 0;
  let tm: RegExpExecArray | null;
  while ((tm = BLOCK_TAG_RE.exec(src)) !== null) {
    tags.push({
      name: (tm[1] ?? "").toLowerCase(),
      closing: tm[0].startsWith("</"),
      text: src.slice(last, tm.index),
    });
    last = tm.index + tm[0].length;
  }
  const tail = src.slice(last);

  const listStack: { kind: "ul" | "ol"; counter: number }[] = [];
  let itemHtml = "";
  let itemStyle: RunStyle = {};
  let itemPrefix = "";
  let itemOpen = false;

  // Вывести элемент и полностью сбросить контекст
  const reset = () => {
    if (itemOpen || itemHtml.trim() !== "") flushItem(itemHtml, itemStyle, itemPrefix);
    itemHtml = "";
    itemStyle = {};
    itemPrefix = "";
    itemOpen = false;
  };

  for (const tag of tags) {
    const { name, closing, text } = tag;
    const stray = text.trim() !== "";

    if (name === "ul" || name === "ol") {
      reset();
      if (!closing) listStack.push({ kind: name as "ul" | "ol", counter: 1 });
      else listStack.pop();
      continue;
    }
    if (name === "li") {
      if (closing) {
        itemHtml += text; // li без вложенного <p>
        reset();
        continue;
      }
      reset();
      itemOpen = true;
      const top = listStack[listStack.length - 1];
      if (top?.kind === "ol") itemPrefix = `${top.counter++}. `;
      else if (top?.kind === "ul") itemPrefix = "– ";
      continue;
    }
    if (name === "hr") {
      reset();
      continue;
    }
    if (name === "blockquote" || /^h[1-6]$/.test(name)) {
      if (closing) {
        itemHtml += text;
        reset();
        continue;
      }
      reset();
      itemOpen = true;
      itemStyle = name === "blockquote" ? { italic: true } : { bold: true };
      continue;
    }
    // p / div
    if (closing) {
      itemHtml += text;
      reset();
      continue;
    }
    if (stray) itemHtml += text; // текст/маркер перед тегом не теряем
    if (itemHtml.trim() !== "") reset(); // новый блок закрывает прежний
    itemOpen = true;
  }
  itemHtml += tail;
  reset();

  return blocks;
}

export const FONTS_DIR = path.join(process.cwd(), "api", "assets", "fonts");
export const FONT_REGULAR = path.join(FONTS_DIR, "DejaVuSans.ttf");
export const FONT_BOLD = path.join(FONTS_DIR, "DejaVuSans-Bold.ttf");
export const FONT_ITALIC = path.join(FONTS_DIR, "DejaVuSans-Oblique.ttf");
export const FONT_MONO = path.join(FONTS_DIR, "DejaVuSansMono.ttf");
export const FONT_BOLD_ITALIC = path.join(FONTS_DIR, "DejaVuSans-BoldOblique.ttf");

/** Имя файла для Content-Disposition с поддержкой кириллицы */
export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
