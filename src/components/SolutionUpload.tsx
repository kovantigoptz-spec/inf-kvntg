import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/providers/trpc";
import { Paperclip, Trash2, UploadCloud } from "lucide-react";

export type UploadedFile = { key: string; name: string; size: number };

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

// Расширения, разрешённые для файлов с выполненными заданиями
const ACCEPT = [
  ".doc", ".docx", ".odt", ".ppt", ".pptx", ".odp", ".xls", ".xlsx", ".ods",
  ".kum", ".py", ".txt", ".csv", ".zip", ".rar",
  ".jpg", ".jpeg", ".png", ".gif", ".webp",
].join(",");

// Загрузка файла с выполненным заданием (задания с развёрнутым ответом)
export function SolutionUpload({
  files,
  onChange,
  disabled,
  label = "Ваш файл",
}: {
  files: UploadedFile[];
  onChange: (files: UploadedFile[]) => void;
  disabled?: boolean;
  label?: string;
}) {
  const uploadMutation = trpc.files.uploadSubmission.useMutation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    const f = file;
    if (f.size > 50 * 1024 * 1024) {
      setError("Файл больше 50 МБ");
      return;
    }
    try {
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
        reader.readAsDataURL(f);
      });
      const saved = await uploadMutation.mutateAsync({
        name: f.name,
        contentType: f.type || "application/octet-stream",
        contentBase64,
      });
      onChange([...files, { key: saved.key, name: file.name, size: saved.size }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить файл");
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      {files.length > 0 && (
        <ul className="space-y-2">
          {files.map((a) => (
            <li key={a.key} className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2">
              <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm">{a.name}</span>
              <span className="text-xs text-muted-foreground shrink-0">{formatSize(a.size)}</span>
              {!disabled && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="size-8 shrink-0 p-0 text-destructive"
                  aria-label={`Удалить файл ${a.name}`}
                  onClick={() => onChange(files.filter((x) => x.key !== a.key))}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <>
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            accept={ACCEPT}
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={uploadMutation.isPending}
            onClick={() => inputRef.current?.click()}
          >
            <UploadCloud className="h-4 w-4 mr-1" aria-hidden />
            {uploadMutation.isPending ? "Загрузка…" : files.length ? "Прикрепить ещё файл" : "Прикрепить файл"}
          </Button>
          <p className="text-xs text-muted-foreground">
            DOC, DOCX, ODT, PPT, PPTX, ODP, XLS, XLSX, ODS, KUM, PY, TXT, CSV, ZIP, RAR, изображения (до 50 МБ).
            Ответ проверяет администратор.
          </p>
        </>
      )}
      {error && <p className="text-sm text-red-700 font-medium" role="alert">{error}</p>}
    </div>
  );
}
