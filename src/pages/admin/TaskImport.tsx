import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ANSWER_TYPE_LABELS } from "../../../contracts/types";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileJson,
  FileUp,
  ListChecks,
  XCircle,
} from "lucide-react";

type PreviewData = {
  total: number;
  valid: number;
  invalid: number;
  items: (
    | {
        index: number;
        ok: true;
        title: string;
        topicName: string;
        difficulty: string;
        answerType: string;
        answerPreview: string;
        isExtended: boolean;
        score: number;
      }
    | { index: number; ok: false; errors: string[] }
  )[];
  newTopics: string[];
};

type DoneData = { created: number; numbers: number[]; createdTopics: string[] };

const DIFFICULTY_LABELS: Record<string, string> = {
  easy: "Лёгкое",
  medium: "Среднее",
  hard: "Сложное",
};

// Пример файла импорта — скачивается кнопкой «Скачать шаблон»
const TEMPLATE = [
  {
    title: "Сумма двух чисел",
    topic: "Алгебра логики",
    condition:
      "<p>Вычислите значение выражения 12 + 30. Ответ запишите в десятичной системе счисления.</p>",
    difficulty: "easy",
    answerType: "int",
    answer: 42,
    score: 1,
    solution: "<p>Складываем разряды: 12 + 30 = 42.</p>",
  },
  {
    title: "Кодирование сообщения",
    topic: "Кодирование информации",
    condition:
      "<p>Для передачи сообщения используется двоичный код. Закодируйте слово и запишите результат.</p>",
    difficulty: "medium",
    answerType: "string",
    answer: "00101",
    score: 1,
  },
  {
    title: "Логическая таблица",
    topic: "Алгебра логики",
    condition: "<p>Заполните пропуски в таблице истинности.</p>",
    answerType: "table",
    answer: {
      rows: 2,
      cols: 3,
      cells: [
        ["0", "1", "1"],
        ["1", "0", "0"],
      ],
    },
    score: 2,
    isExtended: false,
  },
];

function downloadTemplate() {
  const blob = new Blob([JSON.stringify(TEMPLATE, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "zadania-import-primer.json";
  a.click();
  URL.revokeObjectURL(url);
}

export default function TaskImport() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const [content, setContent] = useState("");
  const [step, setStep] = useState<"edit" | "preview" | "done">("edit");
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [done, setDone] = useState<DoneData | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const previewMutation = trpc.tasks.importPreview.useMutation({
    onSuccess: (data) => {
      setPreview(data as PreviewData);
      setStep("preview");
    },
    onError: (e) => setError(e.message),
  });
  const commitMutation = trpc.tasks.importCommit.useMutation({
    onSuccess: (data) => {
      setDone(data);
      setStep("done");
      utils.tasks.adminList.invalidate();
      utils.topics.list.invalidate();
      utils.tasks.picker.invalidate();
    },
    onError: (e) => setError(e.message),
  });

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      setContent(await file.text());
    } catch {
      setError("Не удалось прочитать файл");
    }
  };

  const check = () => {
    setError("");
    if (!content.trim()) {
      setError("Выберите JSON-файл или вставьте его содержимое в поле");
      return;
    }
    previewMutation.mutate({ content });
  };

  const reset = () => {
    setStep("edit");
    setPreview(null);
    setError("");
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <Button variant="ghost" size="sm" onClick={() => navigate("/admin/tasks")} className="mb-4">
        <ArrowLeft className="h-4 w-4 mr-1" aria-hidden /> К списку заданий
      </Button>
      <h1 className="text-3xl font-bold">Массовая загрузка заданий</h1>
      <p className="mt-1 text-muted-foreground">
        Загрузка заданий из JSON-файла: до 500 заданий за раз. Номера назначаются автоматически,
        новые темы создаются по названию из файла.
      </p>

      {step === "edit" && (
        <div className="mt-6 space-y-5 rounded-lg border bg-card p-5">
          <div className="space-y-1.5">
            <Label>Файл с заданиями</Label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void readFile(e.target.files?.[0])}
              />
              <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
                <FileUp className="h-4 w-4 mr-1" aria-hidden /> Выбрать файл…
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
                <Download className="h-4 w-4 mr-1" aria-hidden /> Скачать шаблон
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="import-content">Или вставьте содержимое файла</Label>
            <Textarea
              id="import-content"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={12}
              className="font-mono text-xs"
              placeholder='[\n  { "topic": "Алгебра логики", "condition": "<p>…</p>", "answerType": "int", "answer": 42 }\n]'
            />
          </div>

          <details className="rounded-md border p-4 text-sm">
            <summary className="cursor-pointer font-medium">Формат файла</summary>
            <div className="mt-3 space-y-2 text-muted-foreground">
              <p>
                JSON-массив заданий. У каждого задания: <code className="text-xs">topic</code>{" "}
                (название темы, обязательно), <code className="text-xs">condition</code> (условие в
                HTML, обязательно), <code className="text-xs">answer</code> (обязателен, кроме
                развёрнутых заданий).
              </p>
              <p>
                Необязательные поля: <code className="text-xs">title</code> (заголовок),{" "}
                <code className="text-xs">difficulty</code> (easy / medium / hard, по умолчанию
                medium), <code className="text-xs">answerType</code> (int / string / table, по
                умолчанию int), <code className="text-xs">score</code> (баллы, по умолчанию 1),{" "}
                <code className="text-xs">solution</code> (решение в HTML),{" "}
                <code className="text-xs">isExtended</code> (true — развёрнутый ответ, загрузка
                файла учеником).
              </p>
              <p>
                Табличный ответ:{" "}
                <code className="text-xs">{"{ \"rows\": 2, \"cols\": 3, \"cells\": [[...], [...]] }"}</code>.
                Файлы-вложения через импорт не поддерживаются — их можно прикрепить позже при
                редактировании задания. Изображения вставляйте прямо в HTML условия.
              </p>
            </div>
          </details>

          {error && <p className="text-sm text-red-700 font-medium" role="alert">{error}</p>}

          <div className="flex gap-2">
            <Button onClick={check} disabled={previewMutation.isPending}>
              <ListChecks className="h-4 w-4 mr-1" aria-hidden />
              {previewMutation.isPending ? "Проверка…" : "Проверить файл"}
            </Button>
          </div>
        </div>
      )}

      {step === "preview" && preview && (
        <div className="mt-6 space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
            <FileJson className="h-5 w-5 text-muted-foreground" aria-hidden />
            <p className="text-sm">
              В файле <b>{preview.total}</b> {plural(preview.total)}:{" "}
              <span className="text-emerald-700 font-medium">корректных — {preview.valid}</span>
              {preview.invalid > 0 && (
                <span className="text-red-700 font-medium">, с ошибками — {preview.invalid}</span>
              )}
            </p>
          </div>

          {preview.newTopics.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Будут созданы новые темы: {preview.newTopics.map((t) => `«${t}»`).join(", ")}
            </div>
          )}

          <ul className="space-y-2">
            {preview.items.map((item) => (
              <li
                key={item.index}
                className={`rounded-lg border p-3 text-sm ${item.ok ? "bg-card" : "border-red-300 bg-red-50"}`}
              >
                <div className="flex items-start gap-2">
                  {item.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      Задание № {item.index} {item.ok ? `— ${item.title || "без заголовка"}` : ""}
                    </p>
                    {item.ok ? (
                      <p className="mt-0.5 text-muted-foreground">
                        Тема: {item.topicName} · Сложность: {DIFFICULTY_LABELS[item.difficulty]} ·
                        Ответ: {ANSWER_TYPE_LABELS[item.answerType as keyof typeof ANSWER_TYPE_LABELS]}
                        {item.isExtended ? " (развёрнутый)" : ` «${item.answerPreview}»`} · Баллы:{" "}
                        {item.score}
                      </p>
                    ) : (
                      <ul className="mt-1 list-disc pl-5 text-red-800">
                        {item.errors.map((e, i) => (
                          <li key={i}>{e}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {error && <p className="text-sm text-red-700 font-medium" role="alert">{error}</p>}

          <div className="flex flex-wrap gap-2">
            {preview.invalid === 0 ? (
              <Button onClick={() => commitMutation.mutate({ content })} disabled={commitMutation.isPending}>
                {commitMutation.isPending
                  ? "Загрузка…"
                  : `Загрузить ${preview.valid} ${plural(preview.valid)} в базу`}
              </Button>
            ) : (
              <p className="self-center text-sm text-muted-foreground">
                Исправьте ошибки в файле и проверьте снова — с ошибками импорт не выполняется.
              </p>
            )}
            <Button variant="outline" onClick={reset}>Исправить файл</Button>
          </div>
        </div>
      )}

      {step === "done" && done && (
        <div className="mt-6 space-y-5">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-5">
            <p className="flex items-center gap-2 font-medium text-emerald-900">
              <CheckCircle2 className="h-5 w-5" aria-hidden />
              Загружено заданий: {done.created}
            </p>
            <p className="mt-2 text-sm text-emerald-900">
              Присвоены номера: {done.numbers.join(", ")}
            </p>
            {done.createdTopics.length > 0 && (
              <p className="mt-1 text-sm text-emerald-900">
                Созданы темы: {done.createdTopics.map((t) => `«${t}»`).join(", ")}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setContent(""); reset(); }}>
              Загрузить ещё файл
            </Button>
            <Button asChild>
              <Link to="/admin/tasks">К списку заданий</Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function plural(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 14) return "заданий";
  switch (n % 10) {
    case 1:
      return "задание";
    case 2:
    case 3:
    case 4:
      return "задания";
    default:
      return "заданий";
  }
}
