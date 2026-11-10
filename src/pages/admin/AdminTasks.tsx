import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { trpc } from "@/providers/trpc";
import { htmlToText } from "@contracts/sanitize";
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
import { DifficultyBadge } from "@/components/DifficultyBadge";
import { ANSWER_TYPE_LABELS } from "../../../contracts/types";
import { Plus, Pencil, Trash2, UploadCloud } from "lucide-react";

const PAGE_SIZE = 20;

export default function AdminTasks() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [topicId, setTopicId] = useState<string>("");
  const [difficulty, setDifficulty] = useState<string>("all");
  const [sort, setSort] = useState<string>("asc");
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState("");

  const topicsQuery = trpc.topics.list.useQuery();
  const listQuery = trpc.tasks.adminList.useQuery(
    {
      query: appliedQuery,
      topicId: Number(topicId),
      difficulty: difficulty === "all" ? undefined : (difficulty as "easy" | "medium" | "hard"),
      sort: sort as "asc" | "desc",
      page,
      pageSize: PAGE_SIZE,
    },
    { enabled: topicId !== "" },
  );
  const utils = trpc.useUtils();
  const deleteMutation = trpc.tasks.delete.useMutation({
    onSuccess: () => {
      setNotice("Задание успешно удалено");
      utils.tasks.adminList.invalidate();
    },
    onError: (e) => setNotice(`Ошибка: ${e.message}`),
  });

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const topicName = (id: number) => topicsQuery.data?.find((t) => t.id === id)?.name ?? "—";

  const applyFilters = () => {
    setPage(1);
    setAppliedQuery(query.trim());
  };

  const handleDelete = async (t: { id: number; number: number; title: string | null }) => {
    if (!window.confirm(`Удалить задание № ${t.number}${t.title ? ` «${t.title}»` : ""}? Это действие нельзя отменить.`)) return;
    await deleteMutation.mutateAsync({ id: t.id });
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold">Управление заданиями</h1>
          <p className="mt-1 text-muted-foreground">Поиск, редактирование и удаление заданий базы.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link to="/admin/tasks/import"><UploadCloud className="h-4 w-4 mr-1" aria-hidden /> Массовая загрузка</Link>
          </Button>
          <Button asChild>
            <Link to="/admin/tasks/new"><Plus className="h-4 w-4 mr-1" aria-hidden /> Добавить задание</Link>
          </Button>
        </div>
      </div>

      {notice && (
        <p className="mt-4 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800" role="status">
          {notice}
        </p>
      )}

      <div className="mt-6 grid gap-4 rounded-3xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="q">Поиск по номеру или заголовку</Label>
          <div className="flex gap-2">
            <Input
              id="q"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyFilters()}
              placeholder="Номер или текст…"
            />
            <Button variant="secondary" onClick={applyFilters}>Найти</Button>
          </div>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="f-topic">Тема</Label>
          <Select value={topicId} onValueChange={(v) => { setTopicId(v); setPage(1); }}>
            <SelectTrigger id="f-topic" aria-label="Фильтр по теме" className="w-full min-w-0 overflow-hidden">
              <SelectValue placeholder="Выберите тему" />
            </SelectTrigger>
            <SelectContent>
              {(topicsQuery.data ?? []).map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="f-difficulty">Сложность</Label>
          <Select value={difficulty} onValueChange={(v) => { setDifficulty(v); setPage(1); }}>
            <SelectTrigger id="f-difficulty" aria-label="Фильтр по сложности" className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Любая</SelectItem>
              <SelectItem value="easy">Лёгкое</SelectItem>
              <SelectItem value="medium">Среднее</SelectItem>
              <SelectItem value="hard">Сложное</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="f-sort">Сортировка по номеру</Label>
          <Select value={sort} onValueChange={(v) => { setSort(v); setPage(1); }}>
            <SelectTrigger id="f-sort" aria-label="Сортировка по номеру" className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="asc">По возрастанию</SelectItem>
              <SelectItem value="desc">По убыванию</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="mt-6 space-y-2">
        {topicId === "" ? (
          <p className="rounded-2xl border border-dashed bg-card px-4 py-6 text-center text-muted-foreground">
            Чтобы увидеть задания, выберите тему в фильтре выше.
          </p>
        ) : (
          <>
            {listQuery.isLoading && <p className="text-muted-foreground">Загрузка…</p>}
            {!listQuery.isLoading && items.length === 0 && (
              <p className="text-muted-foreground">Заданий не найдено.</p>
            )}
            {items.map((t) => (
          <div key={t.id} className="rounded-2xl border bg-card p-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-mono text-sm font-semibold shrink-0">№ {t.number}</span>
              <div className="min-w-0 flex-1 basis-40">
                <div className="truncate text-sm font-medium">{t.title || htmlToText(t.condition, 80) || "—"}</div>
                <div className="text-xs text-muted-foreground">
                  {topicName(t.topicId)} · {ANSWER_TYPE_LABELS[t.answerType]}
                  {t.solution ? " · есть решение" : ""}
                </div>
              </div>
              <DifficultyBadge difficulty={t.difficulty} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => navigate(`/admin/tasks/${t.id}/edit`)}>
                <Pencil className="h-4 w-4 mr-1" aria-hidden /> Редактировать
              </Button>
              <Button variant="destructive" size="sm" onClick={() => handleDelete(t)}>
                <Trash2 className="h-4 w-4 mr-1" aria-hidden /> Удалить
              </Button>
            </div>
          </div>
        ))}
            <div className="flex items-center justify-center gap-3 pt-3 text-sm text-muted-foreground">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Назад
              </Button>
              <span>Страница {page} · всего {total}</span>
              <Button variant="outline" size="sm" disabled={page * PAGE_SIZE >= total} onClick={() => setPage((p) => p + 1)}>
                Вперёд
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
