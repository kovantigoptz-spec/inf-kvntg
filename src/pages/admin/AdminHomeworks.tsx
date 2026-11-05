import { useMemo, useState } from "react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown, X, Search, BarChart3, CheckCircle2, XCircle, Hourglass, Paperclip, Save, ChevronDown } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const fmtDateTime = (d: Date | string) =>
  new Date(d).toLocaleString("ru-RU", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });

type PickerTask = { id: number; number: number; title: string | null; topicId: number; difficulty: string; score: number; isExtended: boolean };

type AttemptDto = {
  id: number;
  status: string;
  score: number;
  total: number;
  createdAt: Date | string;
  tasks: {
    taskId: number;
    number: number;
    title: string | null;
    score: number;
    isExtended: boolean;
    correct: boolean;
    earned: number | null;
  }[];
  files: { taskId: number; key: string; name: string; size: number }[];
};

export default function AdminHomeworks() {
  const utils = trpc.useUtils();
  const listQuery = trpc.homeworks.list.useQuery();
  const pickerQuery = trpc.tasks.picker.useQuery();
  const studentsQuery = trpc.homeworks.students.useQuery();

  const [editing, setEditing] = useState<{ id: number; name: string; description: string; studentId: number; taskIds: number[] } | "new" | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [studentId, setStudentId] = useState<string>("");
  const [selected, setSelected] = useState<number[]>([]);
  const [query, setQuery] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [resultsFor, setResultsFor] = useState<{ id: number; name: string } | null>(null);
  const attemptsQuery = trpc.homeworks.attempts.useQuery(
    { homeworkId: resultsFor?.id ?? 0 },
    { enabled: resultsFor !== null },
  );

  const createMutation = trpc.homeworks.create.useMutation({
    onSuccess: () => {
      setNotice("Домашнее задание назначено ученику");
      closeForm();
      utils.homeworks.list.invalidate();
    },
    onError: (e) => setFormError(e.message),
  });
  const updateMutation = trpc.homeworks.update.useMutation({
    onSuccess: () => {
      setNotice("Изменения домашнего задания сохранены");
      closeForm();
      utils.homeworks.list.invalidate();
    },
    onError: (e) => setFormError(e.message),
  });
  const deleteMutation = trpc.homeworks.delete.useMutation({
    onSuccess: () => {
      setNotice("Домашнее задание удалено");
      utils.homeworks.list.invalidate();
    },
    onError: (e) => setNotice(`Ошибка: ${e.message}`),
  });

  const homeworks = listQuery.data ?? [];
  const picker = pickerQuery.data ?? [];
  const students = studentsQuery.data ?? [];
  const pickerById = useMemo(() => new Map(picker.map((t) => [t.id, t])), [picker]);

  const openNew = () => {
    setEditing("new");
    setName("");
    setDescription("");
    setStudentId("");
    setSelected([]);
    setQuery("");
    setFormError("");
  };
  const openEdit = async (h: { id: number; name: string; description: string | null }) => {
    setFormError("");
    const data = await utils.homeworks.forEdit.fetch({ id: h.id });
    setEditing({ id: data.id, name: data.name, description: data.description, studentId: data.studentId, taskIds: data.taskIds });
    setName(data.name);
    setDescription(data.description);
    setStudentId(String(data.studentId));
    setSelected(data.taskIds);
    setQuery("");
  };
  const closeForm = () => setEditing(null);

  const save = async () => {
    setFormError("");
    if (!name.trim()) {
      setFormError("Введите название домашнего задания");
      return;
    }
    if (!studentId) {
      setFormError("Выберите ученика, которому назначается задание");
      return;
    }
    if (!selected.length) {
      setFormError("Добавьте хотя бы одно задание");
      return;
    }
    const input = { name: name.trim(), description: description.trim(), studentId: Number(studentId), taskIds: selected };
    if (editing === "new") {
      await createMutation.mutateAsync(input);
    } else if (editing) {
      await updateMutation.mutateAsync({ id: editing.id, ...input });
    }
  };

  const handleDelete = async (h: { id: number; name: string }) => {
    if (!window.confirm(`Удалить домашнее задание «${h.name}»?`)) return;
    await deleteMutation.mutateAsync({ id: h.id });
  };

  const move = (index: number, dir: -1 | 1) => {
    setSelected((prev) => {
      const next = [...prev];
      const j = index + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  };

  const q = query.trim().toLowerCase();
  const available = picker.filter(
    (t) =>
      !selected.includes(t.id) &&
      (!q || String(t.number).includes(q) || (t.title ?? "").toLowerCase().includes(q)),
  );

  const taskLabel = (t: PickerTask | undefined) =>
    t ? `№ ${t.number}${t.isExtended ? " (развёрнутый ответ)" : ""}${t.title ? ` — ${t.title}` : ""}` : "—";

  const taskScore = (t: PickerTask | undefined) => (t?.score ?? 1);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold">Домашние задания</h1>
          <p className="mt-1 text-muted-foreground">Назначайте задания конкретному ученику.</p>
        </div>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4 mr-1" aria-hidden /> Назначить задание
        </Button>
      </div>

      {notice && (
        <p className="mt-4 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-300" role="status">
          {notice}
        </p>
      )}

      <div className="mt-6 space-y-3">
        {listQuery.isLoading && <p className="text-muted-foreground">Загрузка…</p>}
        {homeworks.length === 0 && !listQuery.isLoading && (
          <p className="text-muted-foreground">Домашних заданий пока нет. Назначьте первое задание.</p>
        )}
        {homeworks.map((h) => (
          <div key={h.id} className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1 basis-40">
                <div className="font-medium">{h.name}</div>
                {h.description && <div className="text-sm text-muted-foreground truncate">{h.description}</div>}
              </div>
              <span className="text-sm text-muted-foreground shrink-0">Ученик: {h.studentUsername}</span>
              <span className="text-sm text-muted-foreground shrink-0">Заданий: {h.taskCount}</span>
              {h.best && (
                <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-muted-foreground">
                  Лучший результат: {h.best.score} / {h.best.total}
                </span>
              )}
              {h.pending > 0 && (
                <span className="text-sm shrink-0 rounded-full border border-amber-400 bg-amber-50 px-2 py-0.5 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                  На проверке: {h.pending}
                </span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setResultsFor({ id: h.id, name: h.name })}>
                <BarChart3 className="h-4 w-4 mr-1" aria-hidden /> Результаты
              </Button>
              <Button variant="outline" size="sm" onClick={() => void openEdit(h)}>
                <Pencil className="h-4 w-4 mr-1" aria-hidden /> Редактировать
              </Button>
              <Button variant="destructive" size="sm" onClick={() => void handleDelete(h)}>
                <Trash2 className="h-4 w-4 mr-1" aria-hidden /> Удалить
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && closeForm()}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Назначить домашнее задание" : "Редактировать домашнее задание"}</DialogTitle>
            <DialogDescription>
              Выберите ученика, добавьте задания из базы и задайте порядок их следования.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="h-name">Название</Label>
              <Input id="h-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, Домашнее задание № 1" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="h-desc">Описание</Label>
              <Textarea id="h-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Необязательно" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="h-student">Ученик</Label>
              <Select value={studentId} onValueChange={setStudentId}>
                <SelectTrigger id="h-student" aria-label="Ученик" className="w-full">
                  <SelectValue placeholder={students.length ? "Выберите ученика…" : "Нет зарегистрированных учеников"} />
                </SelectTrigger>
                <SelectContent>
                  {students.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>{s.email ?? s.username}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Задания ({selected.length})</Label>
              {selected.length > 0 && (
                <ul className="space-y-1.5">
                  {selected.map((id, i) => (
                    <li key={id} className="flex items-center gap-1.5 rounded-xl bg-muted px-2.5 py-1.5">
                      <span className="w-6 text-sm text-muted-foreground shrink-0">{i + 1}.</span>
                      <span className="min-w-0 flex-1 truncate text-sm">{taskLabel(pickerById.get(id))}</span>
                      <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{taskScore(pickerById.get(id))} б.</span>
                      <Button type="button" variant="ghost" size="sm" className="size-7 p-0" aria-label="Переместить выше" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button type="button" variant="ghost" size="sm" className="size-7 p-0" aria-label="Переместить ниже" disabled={i === selected.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button type="button" variant="ghost" size="sm" className="size-7 p-0 text-destructive" aria-label="Убрать задание" onClick={() => setSelected((prev) => prev.filter((x) => x !== id))}>
                        <X className="h-4 w-4" aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Поиск по номеру или названию…"
                  className="pl-9"
                  aria-label="Поиск задания для добавления"
                />
              </div>
              <ul className="max-h-56 space-y-1 overflow-y-auto pr-1">
                {available.slice(0, 50).map((t) => (
                  <li key={t.id} className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-sm">{taskLabel(t)}</span>
                    <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={() => setSelected((prev) => [...prev, t.id])}>
                      <Plus className="h-4 w-4 mr-1" aria-hidden /> Добавить
                    </Button>
                  </li>
                ))}
                {available.length === 0 && (
                  <li className="text-sm text-muted-foreground px-1 py-2">Нет доступных заданий по этому запросу.</li>
                )}
              </ul>
            </div>
            {formError && <p className="text-sm text-red-700 font-medium" role="alert">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeForm}>Отмена</Button>
            <Button onClick={() => void save()} disabled={createMutation.isPending || updateMutation.isPending}>
              {editing === "new" ? "Назначить задание" : "Сохранить изменения"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={resultsFor !== null} onOpenChange={(o) => !o && setResultsFor(null)}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-5xl sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Результаты — {resultsFor?.name}</DialogTitle>
            <DialogDescription>
              Дата и время каждого выполнения, автоматическая проверка кратких заданий и
              выставление баллов за задания с развёрнутым ответом.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto space-y-4 py-2">
            {attemptsQuery.isLoading && <p className="text-muted-foreground">Загрузка…</p>}
            {attemptsQuery.data && attemptsQuery.data.attempts.length === 0 && (
              <p className="text-muted-foreground">Ученик ещё не выполнял это задание.</p>
            )}
            {attemptsQuery.data?.attempts.map((a, idx) => (
              <AttemptCard
                key={a.id}
                attempt={a}
                index={attemptsQuery.data.attempts.length - idx}
              />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Запись о попытке: свёрнутая в списке, по клику разворачивается детализация
// выполненной работы с файлами и выставлением баллов за развёрнутые задания
function AttemptCard({ attempt, index }: { attempt: AttemptDto; index: number }) {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const extended = attempt.tasks.filter((t) => t.isExtended);
  const [scores, setScores] = useState<Record<number, string>>(() =>
    Object.fromEntries(extended.map((t) => [t.taskId, t.earned === null ? "" : String(t.earned)])),
  );
  const [error, setError] = useState("");
  const gradeMutation = trpc.homeworks.gradeAttempt.useMutation({
    onSuccess: () => {
      setError("");
      void utils.homeworks.attempts.invalidate();
      void utils.homeworks.list.invalidate();
    },
    onError: (e) => setError(e.message),
  });

  const filesByTask = useMemo(() => {
    const m = new Map<number, AttemptDto["files"]>();
    for (const f of attempt.files) {
      const list = m.get(f.taskId) ?? [];
      list.push(f);
      m.set(f.taskId, list);
    }
    return m;
  }, [attempt.files]);

  const saveScores = async () => {
    const payload = extended
      .filter((t) => scores[t.taskId] !== undefined && scores[t.taskId] !== "")
      .map((t) => ({ taskId: t.taskId, score: Number(scores[t.taskId]) }));
    if (!payload.length) {
      setError("Введите баллы за развёрнутые задания");
      return;
    }
    for (const p of payload) {
      const t = extended.find((x) => x.taskId === p.taskId);
      if (t && p.score > t.score) {
        setError(`Балл за задание № ${t.number} не может превышать ${t.score}`);
        return;
      }
    }
    await gradeMutation.mutateAsync({ attemptId: attempt.id, scores: payload });
  };

  return (
    <div className="rounded-2xl border bg-card">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-muted/50 rounded-2xl"
      >
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300 ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
        <span className="font-medium">Попытка {index}</span>
        <span className="text-sm text-muted-foreground">{fmtDateTime(attempt.createdAt)}</span>
        {attempt.status === "submitted" ? (
          <span className="inline-flex items-center gap-1 text-sm shrink-0 rounded-full border border-amber-400 bg-amber-50 px-2 py-0.5 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
            <Hourglass className="h-3.5 w-3.5" aria-hidden /> На проверке
          </span>
        ) : (
          <span className="text-sm shrink-0 rounded-full border border-emerald-400 bg-emerald-50 px-2 py-0.5 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300">
            Проверено
          </span>
        )}
        <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-muted-foreground">
          {attempt.score} / {attempt.total} баллов
        </span>
        {attempt.files.length > 0 && (
          <span className="inline-flex items-center gap-1 text-sm text-muted-foreground shrink-0">
            <Paperclip className="h-3.5 w-3.5" aria-hidden /> {attempt.files.length}
          </span>
        )}
      </button>
      {open && (
      <div className="border-t px-2 pb-3">
        {error && <p className="px-2 pt-2 text-sm text-red-700 font-medium" role="alert">{error}</p>}
        <div className="overflow-x-auto">
          {attempt.tasks.length === 0 && (
            <p className="px-2 pb-2 text-sm text-muted-foreground">
              Детализация по заданиям недоступна для этой попытки — она была выполнена до внедрения разбора по заданиям.
            </p>
          )}
          <Table className={attempt.tasks.length === 0 ? "hidden" : undefined}>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">№</TableHead>
                <TableHead>Задание</TableHead>
                <TableHead className="w-16 text-center">Макс.</TableHead>
                <TableHead className="w-44">Результат / Балл</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {attempt.tasks.map((t, i) => {
                const files = filesByTask.get(t.taskId) ?? [];
                return (
                  <TableRow key={t.taskId}>
                    <TableCell className="font-mono text-sm">{i + 1}</TableCell>
                    <TableCell className="break-words text-sm">
                      {t.isExtended && (
                        <span className="mr-1.5 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                          развёрнутый
                        </span>
                      )}
                      {t.title ? `№ ${t.number} — ${t.title}` : `Задание базы № ${t.number}`}
                      {files.length > 0 && (
                        <span className="mt-1 flex flex-wrap gap-1.5">
                          {files.map((f) => (
                            <a
                              key={f.key}
                              href={`/api/files/${f.key}`}
                              download={f.name}
                              className="inline-flex max-w-56 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium text-primary hover:brightness-105"
                            >
                              <Paperclip className="h-3 w-3 shrink-0" aria-hidden />
                              <span className="truncate">{f.name}</span>
                            </a>
                          ))}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-center font-mono text-sm">{t.score}</TableCell>
                    <TableCell>
                      {t.isExtended ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Input
                            value={scores[t.taskId] ?? ""}
                            onChange={(e) => setScores((prev) => ({ ...prev, [t.taskId]: e.target.value }))}
                            inputMode="numeric"
                            className="h-8 w-16 text-center"
                            placeholder="—"
                            aria-label={`Балл за задание ${i + 1} (максимум ${t.score})`}
                          />
                          <span className="text-xs text-muted-foreground">из {t.score}</span>
                          {t.earned !== null && attempt.status === "graded" && (
                            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">зачтено</span>
                          )}
                        </span>
                      ) : t.correct ? (
                        <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-4 w-4" aria-hidden /> Верно
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-sm font-medium text-red-700 dark:text-red-400">
                          <XCircle className="h-4 w-4" aria-hidden /> Неверно
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        {extended.length > 0 && (
          <div className="flex justify-end px-2 pt-2">
            <Button
              size="sm"
              disabled={gradeMutation.isPending}
              onClick={() => void saveScores()}
            >
              <Save className="h-4 w-4 mr-1" aria-hidden />
              {gradeMutation.isPending ? "Сохранение…" : "Сохранить баллы"}
            </Button>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
