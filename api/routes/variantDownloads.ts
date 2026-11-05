import { Hono } from "hono";
import { ZipArchive } from "archiver";
import { storage } from "../lib/storage";
import { buildVariantPdf, extractImageKeys } from "../lib/variantPdf";
import { loadVariantForExport, contentDisposition } from "../lib/variantExport";

// Публичная раздача материалов варианта: PDF с заданиями и ZIP с файлами.
// Доступна без авторизации — то, что получает ученик на экзамене.
export const variantDownloadsRoutes = new Hono();

async function loadOr404(c: { json: (b: unknown, s: number) => Response }, rawId: string) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return { error: c.json({ error: "Некорректный id варианта" }, 400) };
  const variant = await loadVariantForExport(id);
  if (!variant) return { error: c.json({ error: "Вариант не найден" }, 404) };
  return { variant };
}

variantDownloadsRoutes.get("/variants/:id/pdf", async (c) => {
  const { variant, error } = await loadOr404(c, c.req.param("id"));
  if (error) return error;
  try {
    const pdf = await buildVariantPdf(variant);
    const filename = `OGE_Informatika_${variant.name.replace(/[^\wа-яА-ЯёЁ -]+/g, "").trim().replace(/\s+/g, "_")}.pdf`;
    c.header("Content-Type", "application/pdf");
    c.header("Content-Disposition", contentDisposition(filename));
    return c.body(new Uint8Array(pdf));
  } catch (e) {
    console.error("PDF generation failed", e);
    return c.json({ error: "Не удалось сформировать PDF" }, 500);
  }
});

variantDownloadsRoutes.get("/variants/:id/archive", async (c) => {
  const { variant, error } = await loadOr404(c, c.req.param("id"));
  if (error) return error;

  const archive = new ZipArchive({ zlib: { level: 6 } });
  const chunks: Buffer[] = [];
  archive.on("data", (ch: Buffer) => chunks.push(ch));
  const done = new Promise<Buffer>((resolve, reject) => {
    archive.on("end", () => resolve(Buffer.concat(chunks)));
    archive.on("error", reject);
  });

  const readme = [
    `Вариант: ${variant.name}`,
    variant.description ? `Описание: ${variant.description}` : null,
    "",
    "Архив содержит файлы, необходимые для выполнения заданий варианта.",
    "Файлы разложены по папкам с номерами заданий.",
  ].filter((l) => l !== null).join("\n");
  archive.append(readme, { name: "README.txt" });

  let added = 0;
  const tryAdd = async (key: string, name: string) => {
    try {
      const bytes = await storage.readFile({ fileKey: key });
      archive.append(Buffer.from(bytes), { name });
      added += 1;
    } catch {
      // файл недоступен — пропускаем, архив остальных соберём
    }
  };

  for (const t of variant.tasks) {
    const folder = `Задание_${t.number}`;
    for (const a of t.attachments) {
      const safeName = a.name.replace(/[/\\]/g, "_");
      await tryAdd(a.key, `${folder}/${safeName}`);
    }
    for (const key of extractImageKeys(t.condition)) {
      const ext = key.split(".").pop() ?? "bin";
      await tryAdd(key, `${folder}/image_${added + 1}.${ext}`);
    }
  }

  await archive.finalize();
  const zip = await done;
  if (!added) {
    return c.json({ error: "К заданиям этого варианта файлы не прикреплены" }, 404);
  }
  const filename = `OGE_Informatika_${variant.name.replace(/[^\wа-яА-ЯёЁ -]+/g, "").trim().replace(/\s+/g, "_")}_files.zip`;
  c.header("Content-Type", "application/zip");
  c.header("Content-Disposition", contentDisposition(filename));
  return c.body(new Uint8Array(zip));
});
