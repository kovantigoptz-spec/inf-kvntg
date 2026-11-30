import { useMemo, useState } from "react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown, X, Search, BarChart3, Hourglass, Paperclip, Save, ChevronDown, Wand2, UserPlus, Users } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type PickerTask = { id: number; number: number; title: string | null; topicId: number; difficulty: string; score: number; isExtended: boolean };

const fmtDateTime = (d: Date | string) =>
  new Date(d).toLocaleString("ru-RU", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });

type VariantAttemptDto = {
  id: number;
  status: string;
  score: number;
  total: number;
  grade: number | null;
  createdAt: Date | string;
  studentUsername: string;
  tasks: {
    taskId: number;
    number: number;
    title: string | null;
    score: number;
    isExtended: boolean;
    earned: number | null;
  }[];
  files: { taskId: number; key: string; name: string; size: number }[];
};

export default function AdminVariants() {
  const utils = trpc.useUtils();
  const listQuery = trpc.variants.list.useQuery();
  const pickerQuery = trpc.tasks.picker.useQuery();

  const [editing, setEditing] = useState<{ id: number; name: string; description: string; taskIds: number[] } | "new" | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  // Шкала оценок: порог баллов для каждой оценки; пустая строка — планка не задана
  const [gradeScale, setGradeScale] = useState<Record<5 | 4 | 3 | 2, string>>({ 5: "", 4: "", 3: "", 2: "" });
  const [selected, setSelected] = useState<number[]>([]);
  const [query, setQuery] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [showAssigned, setShowAssigned] = useState(false);
  const [resultsFor, setResultsFor] = useState<{ id: number; name: string } | null>(null);
  const attemptsQuery = trpc.variants.attempts.useQuery(
    { variantId: resultsFor?.id ?? 0 },
    { enabled: resultsFor !== null },
  );
  const topicsQuery = trpc.topics.list.useQuery();
  // Назначение варианта ученикам: выбранный вариант и выбранные ученики
  const studentsQuery = trpc.homeworks.students.useQuery();
  const [assignFor, setAssignFor] = useState<{ id: number; name: string } | null>(null);
  const [assignStudentIds, setAssignStudentIds] = useState<number[]>([]);
  const [assignQuery, setAssignQuery] = useState("");
  const [assignError, setAssignError] = useState("");
  const assignMutation = trpc.variants.assign.useMutation({
    onSuccess: (d) => {
      setNotice(d.count > 1 ? `Вариант назначен ${d.count} ученикам` : "Вариант назначен ученику");
      setAssignFor(null);
      setAssignStudentIds([]);
      setAssignQuery("");
      setAssignError("");
      utils.variants.list.invalidate();
    },
    onError: (e) => setAssignError(e.message),
  });
  // Случайная генерация: отмеченные темы и количество заданий по каждой теме
  const [genOpen, setGenOpen] = useState(false);
  const [genChecked, setGenChecked] = useState<Set<number>>(new Set());
  const [genCounts, setGenCounts] = useState<Record<number, string>>({});
  const [genError, setGenError] = useState("");

  const createMutation = trpc.variants.create.useMutation({
    onSuccess: () => {
      setNotice("Вариант успешно добавлен");
      closeForm();
      utils.variants.list.invalidate();
    },
    onError: (e) => setFormError(e.message),
  });
  const updateMutation = trpc.variants.update.useMutation({
    onSuccess: () => {
      setNotice("Изменения варианта сохранены");
      closeForm();
      utils.variants.list.invalidate();
    },
    onError: (e) => setFormError(e.message),
  });
  const deleteMutation = trpc.variants.delete.useMutation({
    onSuccess: () => {
      setNotice("Вариант успешно удалён");
      utils.variants.list.invalidate();
    },
    onError: (e) => setNotice(`Ошибка: ${e.message}`),
  });

  const variants = useMemo(
    () => (listQuery.data ?? []).filter((v) => showAssigned || v.studentId === null),
    [listQuery.data, showAssigned],
  );
  const assignedCount = useMemo(
    () => (listQuery.data ?? []).filter((v) => v.studentId !== null).length,
    [listQuery.data],
  );
  const picker = pickerQuery.data ?? [];
  const pickerById = useMemo(() => new Map(picker.map((t) => [t.id, t])), [picker]);
  const topicsList = topicsQuery.data ?? [];

  const resetGen = () => {
    setGenOpen(false);
    setGenChecked(new Set());
    setGenCounts({});
    setGenError("");
  };

  const studentsList = studentsQuery.data ?? [];
  const aq = assignQuery.trim().toLowerCase();
  const filteredAssignStudents = studentsList.filter(
    (s) => !aq || s.username.toLowerCase().includes(aq) || (s.email ?? "").toLowerCase().includes(aq),
  );
  const toggleAssignStudent = (id: number, checked: boolean) => {
    setAssignStudentIds((prev) =>
      checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id),
    );
  };
  const openAssign = (v: { id: number; name: string }) => {
    setAssignFor(v);
    setAssignStudentIds([]);
    setAssignQuery("");
    setAssignError("");
  };
  const submitAssign = () => {
    setAssignError("");
    if (!assignStudentIds.length) {
      setAssignError("Выберите хотя бы одного ученика");
      return;
    }
    if (!assignFor) return;
    assignMutation.mutateAsync({ variantId: assignFor.id, studentIds: assignStudentIds });
  };

  const openNew = () => {
    setEditing("new");
    setName("");
    setDescription("");
    setGradeScale({ 5: "", 4: "", 3: "", 2: "" });
    setSelected([]);
    setQuery("");
    setFormError("");
    resetGen();
  };
  const openEdit = async (v: { id: number; name: string; description: string | null; taskCount: number }) => {
    setFormError("");
    const data = await utils.variants.forEdit.fetch({ id: v.id });
    setEditing({ id: data.id, name: data.name, description: data.description, taskIds: data.taskIds });
    setName(data.name);
    setDescription(data.description);
    const scale = { 5: "", 4: "", 3: "", 2: "" };
    for (const s of data.gradeScale) {
      if (s.grade === 5 || s.grade === 4 || s.grade === 3 || s.grade === 2) scale[s.grade] = String(s.minScore);
    }
    setGradeScale(scale);
    setSelected(data.taskIds);
    setQuery("");
    resetGen();
  };
  const closeForm = () => setEditing(null);

  const save = async () => {
    setFormError("");
    if (!name.trim()) {
      setFormError("Введите название варианта");
      return;
    }
    if (!selected.length) {
      setFormError("Добавьте хотя бы одно задание");
      return;
    }
    const scale: { grade: number; minScore: number }[] = [];
    for (const g of [5, 4, 3, 2] as const) {
      const raw = gradeScale[g].trim();
      if (raw === "") continue;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0) {
        setFormError(`Порог для оценки «${g}» должен быть целым неотрицательным числом`);
        return;
      }
      scale.push({ grade: g, minScore: n });
    }
    const input = { name: name.trim(), description: description.trim(), taskIds: selected, gradeScale: scale };
    if (editing === "new") {
      await createMutation.mutateAsync(input);
    } else if (editing) {
      await updateMutation.mutateAsync({ id: editing.id, ...input });
    }
  };

  const handleDelete = async (v: { id: number; name: string }) => {
    if (!window.confirm(`Удалить вариант «${v.name}»? Задания в базе останутся.`)) return;
    await deleteMutation.mutateAsync({ id: v.id });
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

  const toggleGenTopic = (id: number, checked: boolean) => {
    setGenChecked((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  // Случайная подборка: из каждой отмеченной темы берём указанное число заданий без повторов
  const generateRandom = () => {
    setGenError("");
    const picked: number[] = [];
    const problems: string[] = [];
    for (const t of topicsList) {
      if (!genChecked.has(t.id)) continue;
      const raw = (genCounts[t.id] ?? "").trim();
      const n = raw === "" ? 0 : Number(raw);
      if (!Number.isInteger(n) || n < 1) {
        problems.push(`«${t.name}» — укажите целое количество от 1`);
        continue;
      }
      const pool = picker.filter((p) => p.topicId === t.id);
      if (n > pool.length) {
        problems.push(`«${t.name}» — запрошено ${n}, в базе всего ${pool.length}`);
        continue;
      }
      // Перемешивание Фишера—Йетса, затем первые n элементов
      const shuffled = [...pool];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      picked.push(...shuffled.slice(0, n).map((p) => p.id));
    }
    if (problems.length) {
      setGenError(problems.join("; "));
      return;
    }
    if (!picked.length) {
      setGenError("Отметьте хотя бы одну тему и укажите количество заданий");
      return;
    }
    if (selected.length > 0) {
      const ok = window.confirm(
        `Случайная подборка заменит уже выбранные задания (${selected.length} шт.). Продолжить?`,
      );
      if (!ok) return;
    }
    setSelected(picked);
    setGenOpen(false);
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
          <h1 className="text-3xl font-bold">Управление вариантами</h1>
          <p className="mt-1 text-muted-foreground">Составляйте варианты из заданий базы.</p>
        </div>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4 mr-1" aria-hidden /> Добавить вариант
        </Button>
      </div>

      {notice && (
        <p className="mt-4 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-300" role="status">
          {notice}
        </p>
      )}

      <div className="mt-6 space-y-3">
        {assignedCount > 0 && (
          <div className="flex items-center gap-2">
            <Checkbox
              id="show-assigned"
              checked={showAssigned}
              onCheckedChange={(c) => setShowAssigned(c === true)}
            />
            <Label htmlFor="show-assigned" className="text-sm font-normal cursor-pointer">
              Показывать назначенные лично ({assignedCount})
            </Label>
          </div>
        )}
        {listQuery.isLoading && <p className="text-muted-foreground">Загрузка…</p>}
        {!listQuery.isLoading && variants.length === 0 && assignedCount === 0 && (
          <p className="text-muted-foreground">Вариантов пока нет. Добавьте первый вариант.</p>
        )}
        {!listQuery.isLoading && variants.length === 0 && assignedCount > 0 && (
          <p className="text-muted-foreground">
            Назначенные лично варианты скрыты. Включите показ выше, чтобы увидеть их.
          </p>
        )}
        {variants.map((v) => (
          <div key={v.id} className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1 basis-40">
                <div className="font-medium">
                  {v.name}
                  {v.studentId !== null && (
                    <span className="ml-2 inline-flex items-center rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                      <UserPlus className="h-3 w-3 mr-1" aria-hidden />
                      Назначен: {v.studentUsername}
                    </span>
                  )}
                </div>
                {v.description && <div className="text-sm text-muted-foreground truncate">{v.description}</div>}
              </div>
              <span className="text-sm text-muted-foreground shrink-0">Заданий: {v.taskCount}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {v.studentId === null && (
                <Button variant="outline" size="sm" onClick={() => openAssign({ id: v.id, name: v.name })}>
                  <UserPlus className="h-4 w-4 mr-1" aria-hidden /> Назначить ученику
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setResultsFor({ id: v.id, name: v.name })}>
                <BarChart3 className="h-4 w-4 mr-1" aria-hidden /> Результаты
              </Button>
              <Button variant="outline" size="sm" onClick={() => void openEdit(v)}>
                <Pencil className="h-4 w-4 mr-1" aria-hidden /> Редактировать
              </Button>
              <Button variant="destructive" size="sm" onClick={() => void handleDelete(v)}>
                <Trash2 className="h-4 w-4 mr-1" aria-hidden /> Удалить
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && closeForm()}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-2rem)] h-[calc(100dvh-2rem)] max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle>{editing === "new" ? "Добавить вариант" : "Редактировать вариант"}</DialogTitle>
            <DialogDescription>
              Название обязательно. Выберите задания из базы и задайте порядок их следования.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-2 pr-1">
            <div className="space-y-1.5">
              <Label htmlFor="v-name">Название варианта</Label>
              <Input id="v-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, Тренировочный вариант № 1" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="v-desc">Описание</Label>
              <Textarea id="v-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Необязательно" />
            </div>
            <div className="space-y-1.5">
              <Label>Шкала оценок (необязательно)</Label>
              <p className="text-xs text-muted-foreground">
                Укажите минимальный балл для каждой оценки. Оценка ученику ставится по итоговому
                баллу за вариант автоматически. Оставьте поля пустыми, чтобы не выставлять оценки.
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {([5, 4, 3, 2] as const).map((g) => (
                  <div key={g} className="flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5">
                    <span className="text-sm font-medium shrink-0">{g}</span>
                    <span className="text-xs text-muted-foreground shrink-0">от</span>
                    <Input
                      value={gradeScale[g]}
                      onChange={(e) => setGradeScale((prev) => ({ ...prev, [g]: e.target.value }))}
                      inputMode="numeric"
                      className="h-7 w-full min-w-0 px-1.5 text-center"
                      placeholder="—"
                      aria-label={`Минимальный балл для оценки ${g}`}
                    />
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-2 rounded-2xl border border-dashed p-3">
              <div className="flex items-center justify-between gap-2">
                <Label>Случайная генерация</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setGenOpen((o) => !o);
                    setGenError("");
                  }}
                >
                  <Wand2 className="h-4 w-4 mr-1" aria-hidden />
                  {genOpen ? "Скрыть" : "Подобрать задания"}
                </Button>
              </div>
              {!genOpen && (
                <p className="text-xs text-muted-foreground">
                  Отметьте темы и укажите, сколько случайных заданий взять из каждой, — подборка
                  попадёт в список заданий варианта, её можно скорректировать вручную.
                </p>
              )}
              {genOpen && (
                <div className="space-y-2">
                  {topicsList.length === 0 && (
                    <p className="text-sm text-muted-foreground">Тем пока нет — сначала создайте темы и задания.</p>
                  )}
                  <ul className="max-h-48 space-y-1 overflow-y-auto pr-1">
                    {topicsList.map((t) => {
                      const checked = genChecked.has(t.id);
                      return (
                        <li key={t.id} className="flex items-center gap-2.5 rounded-xl border px-2.5 py-1.5">
                          <Checkbox
                            id={`gen-topic-${t.id}`}
                            checked={checked}
                            onCheckedChange={(v) => toggleGenTopic(t.id, v === true)}
                            aria-label={`Тема «${t.name}»`}
                          />
                          <label htmlFor={`gen-topic-${t.id}`} className="min-w-0 flex-1 cursor-pointer truncate text-sm">
                            {t.name}
                            <span className="ml-1.5 text-xs text-muted-foreground">заданий в базе: {t.taskCount}</span>
                          </label>
                          <Input
                            value={genCounts[t.id] ?? ""}
                            onChange={(e) => {
                              setGenCounts((prev) => ({ ...prev, [t.id]: e.target.value }));
                              if (e.target.value.trim() !== "") toggleGenTopic(t.id, true);
                            }}
                            inputMode="numeric"
                            className="h-7 w-16 shrink-0 px-1.5 text-center"
                            placeholder="0"
                            aria-label={`Сколько заданий взять из темы «${t.name}»`}
                          />
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" onClick={generateRandom}>
                      <Wand2 className="h-4 w-4 mr-1" aria-hidden /> Сгенерировать подборку
                    </Button>
                    {genError && <p className="text-sm text-red-700 font-medium" role="alert">{genError}</p>}
                  </div>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label>Задания в варианте ({selected.length})</Label>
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
              <ul className="max-h-96 space-y-1 overflow-y-auto pr-1">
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
          <DialogFooter className="shrink-0">
            <Button variant="outline" onClick={closeForm}>Отмена</Button>
            <Button onClick={() => void save()} disabled={createMutation.isPending || updateMutation.isPending}>
              {editing === "new" ? "Добавить вариант" : "Сохранить изменения"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={assignFor !== null}
        onOpenChange={(o) => {
          if (!o) {
            setAssignFor(null);
            setAssignStudentIds([]);
            setAssignQuery("");
            setAssignError("");
          }
        }}
      >
        <DialogContent className="w-[calc(100%-2rem)] max-w-xl">
          <DialogHeader>
            <DialogTitle>Назначить вариант «{assignFor?.name}»</DialogTitle>
            <DialogDescription>
              Для каждого выбранного ученика будет создана личная копия варианта — она появится
              у него на странице «Варианты», а результаты решения попадут в общую статистику.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Ученики (выбрано: {assignStudentIds.length} из {studentsList.length})</Label>
              <div className="rounded-xl border p-2.5 space-y-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden />
                  <Input
                    value={assignQuery}
                    onChange={(e) => setAssignQuery(e.target.value)}
                    placeholder="Поиск по имени или email…"
                    className="pl-9"
                    aria-label="Поиск ученика"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setAssignStudentIds((prev) => [...new Set([...prev, ...filteredAssignStudents.map((s) => s.id)])])
                    }
                  >
                    <Users className="h-4 w-4 mr-1" aria-hidden />
                    Выбрать всех{aq ? " по запросу" : ""}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setAssignStudentIds([])}>
                    Снять выбор
                  </Button>
                </div>
                <ul className="max-h-44 space-y-1 overflow-y-auto pr-1">
                  {filteredAssignStudents.map((s) => (
                    <li key={s.id} className="flex items-center gap-2.5 rounded-xl border px-2.5 py-1.5">
                      <Checkbox
                        id={`assign-st-${s.id}`}
                        checked={assignStudentIds.includes(s.id)}
                        onCheckedChange={(v) => toggleAssignStudent(s.id, v === true)}
                        aria-label={`Ученик ${s.username}`}
                      />
                      <label htmlFor={`assign-st-${s.id}`} className="min-w-0 flex-1 cursor-pointer truncate text-sm">
                        {s.username}
                        <span className="ml-1.5 text-xs text-muted-foreground">{s.email}</span>
                      </label>
                    </li>
                  ))}
                  {filteredAssignStudents.length === 0 && (
                    <li className="px-1 py-2 text-sm text-muted-foreground">Нет учеников по этому запросу.</li>
                  )}
                </ul>
              </div>
            </div>
            {assignError && <p className="text-sm text-red-700 font-medium" role="alert">{assignError}</p>}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAssignFor(null);
                setAssignStudentIds([]);
                setAssignQuery("");
                setAssignError("");
              }}
            >
              Отмена
            </Button>
            <Button
              onClick={() => void submitAssign()}
              disabled={assignMutation.isPending || assignStudentIds.length === 0}
            >
              {assignMutation.isPending
                ? "Назначение…"
                : assignStudentIds.length > 1
                  ? `Назначить ${assignStudentIds.length} ученикам`
                  : "Назначить ученику"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={resultsFor !== null} onOpenChange={(o) => !o && setResultsFor(null)}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-5xl sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Результаты — {resultsFor?.name}</DialogTitle>
            <DialogDescription>
              Отправки учеников: автоматическая проверка кратких заданий и выставление
              баллов за задания с развёрнутым ответом. Итоговый балл по варианту подсчитывается системой.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto space-y-4 py-2">
            {attemptsQuery.isLoading && <p className="text-muted-foreground">Загрузка…</p>}
            {attemptsQuery.data && attemptsQuery.data.attempts.length === 0 && (
              <p className="text-muted-foreground">Этот вариант ещё никто не решал.</p>
            )}
            {attemptsQuery.data?.attempts.map((a) => (
              <VariantAttemptCard key={a.id} attempt={a} />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Карточка попытки варианта: свёрнутая запись, по клику раскрывается детализация
function VariantAttemptCard({ attempt }: { attempt: VariantAttemptDto }) {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const extended = attempt.tasks.filter((t) => t.isExtended);
  const [scores, setScores] = useState<Record<number, string>>(() =>
    Object.fromEntries(extended.map((t) => [t.taskId, t.earned === null ? "" : String(t.earned)])),
  );
  const [error, setError] = useState("");
  const gradeMutation = trpc.variants.gradeAttempt.useMutation({
    onSuccess: () => {
      setError("");
      void utils.variants.attempts.invalidate();
    },
    onError: (e) => setError(e.message),
  });

  const filesByTask = useMemo(() => {
    const m = new Map<number, VariantAttemptDto["files"]>();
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
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left"
      >
        <span className="font-medium">{attempt.studentUsername}</span>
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
          Итоговый балл: {attempt.score} / {attempt.total}
        </span>
        {attempt.grade !== null && (
          <span className="text-sm shrink-0 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 font-semibold text-primary">
            Оценка: {attempt.grade}
          </span>
        )}
        {attempt.files.length > 0 && (
          <span className="inline-flex items-center gap-1 text-sm text-muted-foreground shrink-0">
            <Paperclip className="h-3.5 w-3.5" aria-hidden />
            {attempt.files.length}
          </span>
        )}
        <ChevronDown
          className={`h-4 w-4 shrink-0 ml-auto text-muted-foreground transition-transform duration-300 ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>
      {open && (
        <div className="border-t px-2 pb-3">
          {error && <p className="px-2 pt-2 text-sm text-red-700 font-medium" role="alert">{error}</p>}
          <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">№</TableHead>
              <TableHead>Задание</TableHead>
              <TableHead className="w-16 text-center">Макс.</TableHead>
              <TableHead className="w-44">Балл</TableHead>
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
                      </span>
                    ) : (
                      <span className="font-mono text-sm">{t.earned ?? 0}</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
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
        </div>
      )}
    </div>
  );
}
