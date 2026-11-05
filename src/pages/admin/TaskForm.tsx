import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TableEditor, emptyTable, type TableData } from "@/components/TableEditor";
import { Checkbox } from "@/components/ui/checkbox";
import { RichTextEditor } from "@/components/RichTextEditor";
import { ANSWER_TYPE_LABELS } from "../../../contracts/types";
import { ArrowLeft, Paperclip, Trash2, UploadCloud } from "lucide-react";

type AnswerType = "int" | "string" | "table";
type Attachment = { key: string; name: string; size: number };

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

// Аудит хранилища не принимает PNG — перекодируем в JPEG (как в редакторе)
async function pngToJpeg(file: File): Promise<File> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.9));
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.png$/i, ".jpg"), { type: "image/jpeg" });
}

export default function TaskForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const topicsQuery = trpc.topics.list.useQuery();
  const editQuery = trpc.tasks.forEdit.useQuery(
    { id: Number(id) },
    { enabled: isEdit },
  );

  const [title, setTitle] = useState("");
  const [condition, setCondition] = useState("");
  const [topicId, setTopicId] = useState<string>("");
  const [difficulty, setDifficulty] = useState<string>("medium");
  const [score, setScore] = useState("1");
  const [answerType, setAnswerType] = useState<AnswerType>("int");
  const [isExtended, setIsExtended] = useState(false);
  const [intAnswer, setIntAnswer] = useState("");
  const [strAnswer, setStrAnswer] = useState("");
  const [tableAnswer, setTableAnswer] = useState<TableData>(() => emptyTable(2, 2));
  const [solution, setSolution] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploadError, setUploadError] = useState("");
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  // Заполнение формы при редактировании
  useEffect(() => {
    if (isEdit && editQuery.data && !loaded) {
      const t = editQuery.data;
      setTitle(t.title ?? "");
      setCondition(t.condition);
      setTopicId(String(t.topicId));
      setDifficulty(t.difficulty);
      setScore(String(t.score ?? 1));
      setAnswerType(t.answerType);
      setIsExtended(t.isExtended);
      if (t.answerType === "int") setIntAnswer(t.correctAnswer);
      if (t.answerType === "string") setStrAnswer(t.correctAnswer);
      if (t.answerType === "table") {
        try {
          setTableAnswer(JSON.parse(t.correctAnswer));
        } catch {
          setTableAnswer(emptyTable(2, 2));
        }
      }
      setSolution(t.solution ?? "");
      if (t.attachments) {
        try {
          const p = JSON.parse(t.attachments);
          setAttachments(Array.isArray(p) ? p : []);
        } catch {
          setAttachments([]);
        }
      }
      setLoaded(true);
    }
  }, [editQuery.data, isEdit, loaded]);

  const changeType = (newType: AnswerType) => {
    if (newType === answerType) return;
    const hasData =
      intAnswer.trim() !== "" || strAnswer.trim() !== "" || tableAnswer.cells.some((r) => r.some((c) => c.trim() !== ""));
    if (hasData && !window.confirm("При смене типа ответа введённые данные будут потеряны. Продолжить?")) {
      return;
    }
    setAnswerType(newType);
    setError("");
  };

  const saveMutation = trpc.tasks.create.useMutation({
    onSuccess: (res) => {
      window.alert(`Задание успешно добавлено. Общий номер: ${res.number}`);
      navigate("/admin/tasks");
    },
    onError: (e) => setError(e.message),
  });
  const updateMutation = trpc.tasks.update.useMutation({
    onSuccess: () => {
      window.alert("Изменения сохранены");
      navigate("/admin/tasks");
    },
    onError: (e) => setError(e.message),
  });

  const save = async () => {
    setError("");
    if (!condition.trim()) {
      setError("Введите условие задания");
      return;
    }
    if (!topicId) {
      setError("Выберите тему");
      return;
    }
    if (!/^\d+$/.test(score.trim()) || Number(score.trim()) < 1 || Number(score.trim()) > 100) {
      setError("Баллы за задание — целое число от 1 до 100");
      return;
    }
    // Для задания с развёрнутым ответом правильный ответ не требуется —
    // сервер пропускает проверку, балл выставляет администратор
    let answer: { type: AnswerType; value: unknown };
    if (isExtended) {
      answer = { type: answerType, value: "" };
    } else if (answerType === "int") {
      if (!/^-?\d+$/.test(intAnswer.trim())) {
        setError("Правильный ответ должен быть целым числом");
        return;
      }
      answer = { type: "int", value: intAnswer.trim() };
    } else if (answerType === "string") {
      if (!strAnswer.trim()) {
        setError("Введите правильный ответ (строку символов)");
        return;
      }
      answer = { type: "string", value: strAnswer };
    } else {
      if (tableAnswer.cells.some((r) => r.length !== tableAnswer.cols) || tableAnswer.cells.length !== tableAnswer.rows) {
        setError("Некорректная структура таблицы");
        return;
      }
      if (!tableAnswer.cells.some((r) => r.some((c) => c.trim() !== ""))) {
        setError("Заполните хотя бы одну ячейку таблицы");
        return;
      }
      answer = { type: "table", value: tableAnswer };
    }

    const input = {
      title: title.trim(),
      condition,
      topicId: Number(topicId),
      difficulty: difficulty as "easy" | "medium" | "hard",
      answerType,
      isExtended,
      score: Number(score.trim()),
      answer,
      solution,
      attachments,
    };
    if (isEdit) {
      await updateMutation.mutateAsync({ id: Number(id), ...input });
    } else {
      await saveMutation.mutateAsync(input);
    }
  };

  const busy = saveMutation.isPending || updateMutation.isPending;

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Button variant="ghost" size="sm" onClick={() => navigate("/admin/tasks")} className="mb-4">
        <ArrowLeft className="h-4 w-4 mr-1" aria-hidden /> К списку заданий
      </Button>
      <h1 className="text-3xl font-bold">{isEdit ? `Редактировать задание № ${editQuery.data?.number ?? ""}` : "Добавить задание"}</h1>
      <p className="mt-1 text-muted-foreground">
        {isEdit
          ? "Общий номер задания не изменяется при редактировании."
          : "Общий номер будет назначен автоматически."}
      </p>

      <div className="mt-6 space-y-5 rounded-lg border bg-card p-5">
        <div className="space-y-1.5">
          <Label htmlFor="t-title">Заголовок</Label>
          <Input id="t-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Краткое название задания" />
        </div>

        <div className="space-y-1.5">
          <Label id="t-condition-label" htmlFor="t-condition">Условие задания *</Label>
          <RichTextEditor
            key={isEdit ? `cond-${String(loaded)}` : "cond-new"}
            id="t-condition"
            value={condition}
            onChange={setCondition}
            placeholder="Введите условие задания. Можно вставить изображение или блок кода."
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="t-topic">Тема</Label>
            <Select value={topicId} onValueChange={setTopicId}>
              <SelectTrigger id="t-topic" aria-label="Тема задания" className="w-full min-w-0 overflow-hidden">
                <SelectValue placeholder="Выберите тему…" />
              </SelectTrigger>
              <SelectContent>
                {(topicsQuery.data ?? []).map((t) => (
                  <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-difficulty">Сложность</Label>
            <Select value={difficulty} onValueChange={setDifficulty}>
              <SelectTrigger id="t-difficulty" aria-label="Уровень сложности" className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="easy">Лёгкое</SelectItem>
                <SelectItem value="medium">Среднее</SelectItem>
                <SelectItem value="hard">Сложное</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-type">Тип ответа</Label>
            <Select value={answerType} onValueChange={(v) => changeType(v as AnswerType)}>
              <SelectTrigger id="t-type" aria-label="Тип ответа" className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["int", "string", "table"] as const).map((t) => (
                  <SelectItem key={t} value={t}>{ANSWER_TYPE_LABELS[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-score">Баллы за задание</Label>
            <Input
              id="t-score"
              value={score}
              onChange={(e) => setScore(e.target.value)}
              inputMode="numeric"
              placeholder="1"
              aria-label="Баллы за задание — целое число от 1"
            />
            <p className="text-xs text-muted-foreground">Суммируются при решении варианта.</p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-md border p-4">
          <Checkbox
            id="t-extended"
            checked={isExtended}
            onCheckedChange={(v) => setIsExtended(v === true)}
            aria-label="Задание с развёрнутым ответом"
          />
          <div className="space-y-1">
            <Label htmlFor="t-extended" className="font-medium cursor-pointer">
              Задание с развёрнутым ответом
            </Label>
            <p className="text-xs text-muted-foreground">
              Ученик загружает файл с выполненным заданием, администратор выставляет балл.
              Автоматическая проверка ответа не используется.
            </p>
          </div>
        </div>

        <div className="space-y-2 rounded-md border p-4">
          <p className="text-sm font-medium">Правильный ответ</p>
          {isExtended && (
            <p className="text-xs text-muted-foreground">
              Для задания с развёрнутым ответом правильный ответ не указывается.
            </p>
          )}
          {answerType === "int" && (
            <Input
              value={intAnswer}
              onChange={(e) => setIntAnswer(e.target.value)}
              inputMode="numeric"
              className="max-w-xs"
              placeholder="Целое число, например 42"
              aria-label="Правильный ответ — целое число"
              disabled={isExtended}
            />
          )}
          {answerType === "string" && (
            <Input
              value={strAnswer}
              onChange={(e) => setStrAnswer(e.target.value)}
              className="max-w-xs"
              placeholder="Строка символов, например 00101"
              aria-label="Правильный ответ — строка символов"
              disabled={isExtended}
            />
          )}
          {answerType === "table" && (
            <TableEditor value={tableAnswer} onChange={setTableAnswer} disabled={isExtended} />
          )}
        </div>

        <div className="space-y-1.5">
          <Label id="t-solution-label" htmlFor="t-solution">Решение</Label>
          <RichTextEditor
            key={isEdit ? `sol-${String(loaded)}` : "sol-new"}
            id="t-solution"
            value={solution}
            onChange={setSolution}
            minRows={4}
            placeholder="Пошаговое объяснение, вычисления, итоговый ответ"
          />
        </div>

        <div className="space-y-2 rounded-md border p-4">
          <Label>Прикреплённые файлы</Label>
          <p className="text-xs text-muted-foreground">
            Файлы, доступные ученикам на странице задания: TXT, CSV, JPEG, GIF, WebP (PNG автоматически
            конвертируется в JPEG). До 20 файлов, каждый не более 20 МБ.
          </p>
          {attachments.length > 0 && (
            <ul className="space-y-2">
              {attachments.map((a) => (
                <li key={a.key} className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2">
                  <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm">{a.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0">{formatSize(a.size)}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="size-8 shrink-0 p-0 text-destructive"
                    aria-label={`Удалить файл ${a.name}`}
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.key !== a.key))}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <FileUploadButton
            disabled={attachments.length >= 20}
            onUploaded={(a) => setAttachments((prev) => [...prev, a])}
            onError={setUploadError}
          />
          {uploadError && <p className="text-sm text-red-700 font-medium" role="alert">{uploadError}</p>}
        </div>

        {error && <p className="text-sm text-red-700 font-medium" role="alert">{error}</p>}

        <div className="flex gap-2">
          <Button onClick={save} disabled={busy}>
            {busy ? "Сохранение…" : isEdit ? "Сохранить изменения" : "Добавить задание"}
          </Button>
          <Button variant="outline" onClick={() => navigate("/admin/tasks")}>Отмена</Button>
        </div>
      </div>
    </div>
  );
}

function FileUploadButton({
  disabled,
  onUploaded,
  onError,
}: {
  disabled: boolean;
  onUploaded: (a: Attachment) => void;
  onError: (msg: string) => void;
}) {
  const uploadMutation = trpc.files.uploadAttachment.useMutation();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    onError("");
    let f = file;
    if (f.type === "image/png") {
      try {
        f = await pngToJpeg(f);
      } catch {
        onError("Не удалось обработать PNG-изображение");
        return;
      }
    }
    if (f.size > 20 * 1024 * 1024) {
      onError("Файл больше 20 МБ");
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
      onUploaded({ key: saved.key, name: file.name, size: saved.size });
    } catch (e) {
      onError(e instanceof Error ? e.message : "Не удалось загрузить файл");
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept=".txt,.csv,.jpg,.jpeg,.png,.gif,.webp"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled || uploadMutation.isPending}
        onClick={() => inputRef.current?.click()}
      >
        <UploadCloud className="h-4 w-4 mr-1" aria-hidden />
        {uploadMutation.isPending ? "Загрузка…" : "Прикрепить файл"}
      </Button>
    </>
  );
}
