import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
  convertInchesToTwip,
} from "docx";
import { storage } from "./storage";
import { getDb } from "../queries/connection";
import { submissionFileBlobs, submissionFileChunks } from "../../db/schema";
import { asc, eq } from "drizzle-orm";

// Конвертер документа редактора (JSON TipTap) в .docx.
// Покрывает функционал панели инструментов: шрифты (гарнитура, кегль, цвет,
// выделение, начертания), выравнивание и отступы абзацев, списки, таблицы,
// изображения, разрывы, цитаты и блоки кода.

type TTMark = { type: string; attrs?: Record<string, unknown> };
type TTNode = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: TTMark[];
  content?: TTNode[];
};

const HEADING_BY_LEVEL: Record<number, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
  4: HeadingLevel.HEADING_4,
  5: HeadingLevel.HEADING_5,
  6: HeadingLevel.HEADING_6,
};

// ---------- утилиты ----------

function hexColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const m = value.trim().match(/^#?([0-9a-fA-F]{6})$/);
  return m ? m[1].toUpperCase() : undefined;
}

// fontSize хранится как строка со единицей («16px», «12pt»); в .docx кегль
// задаётся в полу-пунктах
function fontSizeHalfPoints(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined;
  const s = String(value).trim();
  const m = s.match(/^([\d.]+)(px|pt)?$/);
  if (!m) return undefined;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const pt = m[2] === "pt" ? n : n * 0.75; // px → pt
  return Math.round(pt * 2);
}

function stripFontName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.replace(/^["']|["']$/g, "").trim();
  return name || undefined;
}

// ---------- размеры изображений ----------

function pngSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24 || buf.toString("ascii", 1, 4) !== "PNG") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function jpegSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let off = 2;
  while (off + 9 < buf.length) {
    if (buf[off] !== 0xff) return null;
    const marker = buf[off + 1];
    // SOF0–SOF15 кроме DHT/DAC/RST: здесь лежат размеры кадра
    if (
      marker >= 0xc0 && marker <= 0xcf &&
      marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    ) {
      return { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) };
    }
    off += 2 + buf.readUInt16BE(off + 2);
  }
  return null;
}

function gifSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 10 || buf.toString("ascii", 0, 3) !== "GIF") return null;
  return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
}

function webpSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") return null;
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8X" && buf.length >= 30) {
    return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  }
  if (chunk === "VP8 " && buf.length >= 30) {
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    const b = buf.readUInt32LE(21);
    return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
  }
  return null;
}

function imageSize(buf: Buffer): { width: number; height: number } {
  return pngSize(buf) ?? jpegSize(buf) ?? gifSize(buf) ?? webpSize(buf) ?? { width: 600, height: 400 };
}

// docx-тип изображения (ImageRun принимает только эти форматы)
const DOCX_IMG_TYPE: Record<string, "jpg" | "png" | "gif" | "bmp"> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/bmp": "bmp",
};

// Изображения в документах лежат либо в объектном хранилище (загрузка
// через documents.uploadImage — ключ /api/files/<key>), либо в таблице блобов.
async function loadImage(src: string): Promise<{ buf: Buffer; docxType: "jpg" | "png" | "gif" | "bmp" } | null> {
  const m = src.match(/\/api\/files\/(.+)$/);
  const key = m ? decodeURIComponent(m[1]) : "";
  if (!key || key.length > 600 || key.includes("..")) return null;
  const ext = key.includes(".") ? key.slice(key.lastIndexOf(".")).toLowerCase() : "";
  const mimeGuess =
    { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp" }[ext] ??
    "image/png";
  const fromStorage = async (): Promise<{ buf: Buffer; contentType: string } | null> => {
    try {
      const bytes = await storage.readFile({ fileKey: key });
      return { buf: Buffer.from(bytes), contentType: mimeGuess };
    } catch {
      return null;
    }
  };
  const fromDb = async (): Promise<{ buf: Buffer; contentType: string } | null> => {
    try {
      const db = getDb();
      const [row] = await db.select().from(submissionFileBlobs).where(eq(submissionFileBlobs.key, key)).limit(1);
      if (!row) return null;
      let bytes = row.content;
      if (bytes.length === 0 && row.size > 0) {
        const chunks = await db
          .select({ data: submissionFileChunks.data })
          .from(submissionFileChunks)
          .where(eq(submissionFileChunks.fileKey, key))
          .orderBy(asc(submissionFileChunks.seq));
        bytes = Buffer.concat(chunks.map((c) => c.data));
      }
      return { buf: bytes, contentType: row.contentType || mimeGuess };
    } catch {
      return null;
    }
  };
  const loaded = (await fromStorage()) ?? (await fromDb());
  if (!loaded) return null;
  // Тип определяем по сигнатуре байтов, а не расширению: ключи после
  // перекодирования PNG→JPEG на клиенте всегда .jpg, но MIME надёжнее.
  const docxType =
    DOCX_IMG_TYPE[loaded.contentType] ??
    (jpegSize(loaded.buf) ? "jpg" : pngSize(loaded.buf) ? "png" : gifSize(loaded.buf) ? "gif" : null);
  if (!docxType) return null;
  return { buf: loaded.buf, docxType };
}

// ---------- преобразование узлов ----------

type ListCtx = { reference: string; level: number } | null;

// Каждый нумерованный список получает свой экземпляр нумерации (numId),
// чтобы счётчик нового списка начинался с 1, а не продолжал предыдущий.
type ConvCtx = { numCounter: number; maxNum: number };

function countOrderedLists(nodes: TTNode[] | undefined): number {
  let n = 0;
  for (const node of nodes ?? []) {
    if (node.type === "orderedList") n += 1;
    n += countOrderedLists(node.content);
  }
  return n;
}

type RunProps = {
  bold?: boolean;
  italics?: boolean;
  underline?: { type: (typeof UnderlineType)["SINGLE"] };
  strike?: boolean;
  font?: string;
  size?: number;
  color?: string;
  shading?: { type: (typeof ShadingType)["CLEAR"]; color: string; fill: string };
};

function marksToRunProps(marks: TTMark[] | undefined, forceBold: boolean): RunProps {
  const p: RunProps = {};
  for (const mark of marks ?? []) {
    switch (mark.type) {
      case "bold":
        p.bold = true;
        break;
      case "italic":
        p.italics = true;
        break;
      case "underline":
        p.underline = { type: UnderlineType.SINGLE };
        break;
      case "strike":
        p.strike = true;
        break;
      case "code":
        p.font = "Courier New";
        p.shading = { type: ShadingType.CLEAR, color: "auto", fill: "F2F2F2" };
        break;
      case "link":
        p.color = "0563C1";
        p.underline = { type: UnderlineType.SINGLE };
        break;
      case "highlight": {
        const fill = hexColor(mark.attrs?.color);
        if (fill) p.shading = { type: ShadingType.CLEAR, color: "auto", fill };
        break;
      }
      case "textStyle": {
        const a = mark.attrs ?? {};
        const font = stripFontName(a.fontFamily);
        if (font) p.font = font;
        const size = fontSizeHalfPoints(a.fontSize);
        if (size) p.size = size;
        const color = hexColor(a.color);
        if (color) p.color = color;
        const bg = hexColor(a.backgroundColor);
        if (bg) p.shading = { type: ShadingType.CLEAR, color: "auto", fill: bg };
        break;
      }
    }
  }
  if (forceBold) p.bold = true;
  return p;
}

function alignmentOf(attrs: Record<string, unknown> | undefined) {
  switch (attrs?.textAlign) {
    case "center": return AlignmentType.CENTER;
    case "right": return AlignmentType.RIGHT;
    case "justify": return AlignmentType.JUSTIFIED;
    default: return undefined;
  }
}

// margin-left из редактора — 40px на уровень; в .docx отступ — в твипах (1/20 пт)
function indentTwips(level: unknown): number {
  const n = Number(level ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(8, n) * 600;
}

type Inline = TextRun | ImageRun;

async function inlineToRuns(nodes: TTNode[] | undefined, forceBold: boolean): Promise<Inline[]> {
  const runs: Inline[] = [];
  for (const node of nodes ?? []) {
    if (node.type === "hardBreak") {
      runs.push(new TextRun({ break: 1 }));
      continue;
    }
    if (node.type === "image") {
      try {
        const loaded = node.attrs?.src ? await loadImage(String(node.attrs.src)) : null;
        if (loaded) {
          const { width, height } = imageSize(loaded.buf);
          // Масштабируем к ширине текстовой колонки (~15.5 см), пропорции сохраняем
          const maxWidthPx = 6.1 * 96;
          const scale = Math.min(1, maxWidthPx / width);
          runs.push(new ImageRun({
            type: loaded.docxType,
            data: loaded.buf,
            transformation: {
              width: Math.max(48, Math.round(width * scale)),
              height: Math.max(48, Math.round(height * scale)),
            },
          }));
          continue;
        }
      } catch {
        // не смогли встроить изображение — оставляем подпись ниже
      }
      const alt = typeof node.attrs?.alt === "string" && node.attrs.alt ? node.attrs.alt : "Изображение";
      runs.push(new TextRun({ text: `[${alt}]`, italics: true, color: "808080" }));
      continue;
    }
    if (typeof node.text === "string") {
      runs.push(new TextRun({ text: node.text, ...marksToRunProps(node.marks, forceBold) }));
    }
  }
  return runs;
}

type ParaOpts = {
  children: Inline[];
  alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
  indent?: { left: number };
  numbering?: { reference: string; level: number };
  heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel];
  shading?: { type: (typeof ShadingType)["CLEAR"]; color: string; fill: string };
  border?: { bottom: { style: (typeof BorderStyle)["SINGLE"]; size: number; color: string; space: number } };
  spacing?: { after: number };
  contextualSpacing?: boolean;
};

async function paragraphFrom(
  node: TTNode,
  list: ListCtx,
  forceBold: boolean,
  extraIndent = 0,
  heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel],
): Promise<Paragraph> {
  const opts: ParaOpts = {
    children: await inlineToRuns(node.content, forceBold),
    alignment: alignmentOf(node.attrs),
    spacing: { after: 120 },
    contextualSpacing: true,
  };
  const indent = indentTwips(node.attrs?.indent) + extraIndent;
  if (indent) opts.indent = { left: indent };
  if (list) opts.numbering = { reference: list.reference, level: list.level };
  if (heading) opts.heading = heading;
  return new Paragraph(opts as ConstructorParameters<typeof Paragraph>[0]);
}

type Block = Paragraph | Table;

async function nodeToBlocks(node: TTNode, list: ListCtx, cctx: ConvCtx, forceBold = false): Promise<Block[]> {
  switch (node.type) {
    case "paragraph":
      return [await paragraphFrom(node, list, forceBold)];
    case "heading": {
      const level = Number(node.attrs?.level ?? 1);
      return [await paragraphFrom(node, list, forceBold, 0, HEADING_BY_LEVEL[Math.min(6, Math.max(1, level))])];
    }
    case "blockquote": {
      // Цитата = содержимое с дополнительным отступом слева (~0.3 дюйма)
      const blocks: Block[] = [];
      for (const child of node.content ?? []) {
        if (child.type === "paragraph") {
          blocks.push(await paragraphFrom(child, list, forceBold, convertInchesToTwip(0.3)));
        } else if (child.type === "heading") {
          const level = Number(child.attrs?.level ?? 1);
          blocks.push(await paragraphFrom(child, list, forceBold, convertInchesToTwip(0.3), HEADING_BY_LEVEL[Math.min(6, Math.max(1, level))]));
        } else {
          blocks.push(...(await nodeToBlocks(child, list, cctx, forceBold)));
        }
      }
      return blocks;
    }
    case "codeBlock": {
      const text = flattenText(node.content);
      return [new Paragraph({
        spacing: { after: 120 },
        shading: { type: ShadingType.CLEAR, color: "auto", fill: "F2F2F2" },
        children: [new TextRun({ text, font: "Courier New", size: 20 })],
      })];
    }
    case "horizontalRule":
      return [new Paragraph({
        spacing: { after: 120 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } },
        children: [],
      })];
    case "bulletList": {
      const lctx: ListCtx = { reference: "bullet", level: (list?.level ?? -1) + 1 };
      return await childrenToBlocks(node.content, lctx, cctx, forceBold);
    }
    case "orderedList": {
      const ref = `num-${Math.min(cctx.numCounter, cctx.maxNum - 1)}`;
      if (cctx.numCounter < cctx.maxNum) cctx.numCounter += 1;
      const lctx: ListCtx = { reference: ref, level: (list?.level ?? -1) + 1 };
      return await childrenToBlocks(node.content, lctx, cctx, forceBold);
    }
    case "listItem":
      return await childrenToBlocks(node.content, list, cctx, forceBold);
    case "table":
      return [await tableToDocx(node)];
    default:
      // Неизвестные узлы — пропускаем их содержимое плоско
      if (node.content?.length) return await childrenToBlocks(node.content, list, cctx, forceBold);
      return [];
  }
}

async function childrenToBlocks(content: TTNode[] | undefined, list: ListCtx, cctx: ConvCtx, forceBold: boolean): Promise<Block[]> {
  const blocks: Block[] = [];
  for (const child of content ?? []) {
    blocks.push(...(await nodeToBlocks(child, list, cctx, forceBold)));
  }
  return blocks;
}

// Добавить марку bold ко всем текстовым узлам (для шапки таблицы)
function withBoldMark(node: TTNode): TTNode {
  if (typeof node.text === "string") {
    const marks = [...(node.marks ?? [])];
    if (!marks.some((m) => m.type === "bold")) marks.push({ type: "bold" });
    return { ...node, marks };
  }
  return { ...node, content: node.content?.map(withBoldMark) };
}

function flattenText(nodes: TTNode[] | undefined): string {
  let out = "";
  for (const n of nodes ?? []) {
    if (typeof n.text === "string") out += n.text;
    if (n.type === "hardBreak") out += "\n";
    out += flattenText(n.content);
  }
  return out;
}

async function tableToDocx(node: TTNode): Promise<Table> {
  const colCount = countCols(node);
  const rows: TableRow[] = [];
  for (const row of node.content ?? []) {
    if (row.type !== "tableRow") continue;
    const cells: TableCell[] = [];
    for (const cell of row.content ?? []) {
      if (cell.type !== "tableCell" && cell.type !== "tableHeader") continue;
      const isHeader = cell.type === "tableHeader";
      const blocks: Block[] = [];
      for (const p of cell.content ?? []) {
        blocks.push(...(await nodeToBlocks(isHeader ? withBoldMark(p) : p, null, { numCounter: 0, maxNum: 8 }, false)));
      }
      // Ячейка без содержимого — пустой абзац (docx требует ≥1 блока)
      if (blocks.length === 0) blocks.push(new Paragraph({ children: [] }));
      cells.push(new TableCell({
        width: { size: Math.max(1, Math.floor(100 / colCount)), type: WidthType.PERCENTAGE },
        children: blocks,
      }));
    }
    if (cells.length) rows.push(new TableRow({ children: cells }));
  }
  const border = { style: BorderStyle.SINGLE, size: 4, color: "808080" };
  return new Table({
    rows,
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
  });
}

function countCols(table: TTNode): number {
  for (const row of table.content ?? []) {
    if (row.type === "tableRow") {
      return Math.max(1, (row.content ?? []).filter((c) => c.type === "tableCell" || c.type === "tableHeader").length);
    }
  }
  return 1;
}

function hasText(nodes: TTNode[] | undefined): boolean {
  return (nodes ?? []).some((n) =>
    (typeof n.text === "string" && n.text.trim() !== "") || hasText(n.content),
  );
}

// ---------- публичный API ----------

// Проверка перед отправкой: документ не должен быть пустым
export function documentIsEmpty(contentJson: string): boolean {
  try {
    const doc = JSON.parse(contentJson) as TTNode;
    return !hasText(doc.content);
  } catch {
    return true;
  }
}

export async function buildDocx(title: string, studentName: string, contentJson: string): Promise<Buffer> {
  const parsed = JSON.parse(contentJson) as TTNode;
  const numCount = Math.min(64, Math.max(4, countOrderedLists(parsed.content)));
  const cctx: ConvCtx = { numCounter: 0, maxNum: numCount };
  const children = await childrenToBlocks(parsed.content ?? [], null, cctx, false);

  const bulletLevels = Array.from({ length: 8 }, (_, i) => ({
    level: i,
    format: LevelFormat.BULLET,
    text: "•",
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: convertInchesToTwip(0.5 * (i + 1)), hanging: convertInchesToTwip(0.25) } } },
  }));
  const numberLevels = Array.from({ length: 8 }, (_, i) => ({
    level: i,
    format: LevelFormat.DECIMAL,
    text: i === 0 ? "%1." : Array.from({ length: i + 1 }, (_, j) => `%${j + 1}.`).join(""),
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: convertInchesToTwip(0.5 * (i + 1)), hanging: convertInchesToTwip(0.25) } } },
  }));

  const doc = new Document({
    creator: studentName,
    title,
    styles: {
      default: {
        document: { run: { font: "Calibri", size: 22 } }, // 11pt, как в редакторе
      },
    },
    numbering: { config: [
      { reference: "bullet", levels: bulletLevels },
      ...Array.from({ length: numCount }, (_, i) => ({ reference: `num-${i}`, levels: numberLevels })),
    ] },
    sections: [{
      properties: {
        page: {
          margin: { top: convertInchesToTwip(1), bottom: convertInchesToTwip(1), left: convertInchesToTwip(1.18), right: convertInchesToTwip(0.79) },
        },
      },
      children,
    }],
  });

  return await Packer.toBuffer(doc);
}
