import { useEffect, useMemo, useState } from "react";
import { trpc } from "@/providers/trpc";
import { TaskCard, type PublicTask } from "@/components/TaskCard";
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
import { useAuth } from "@/lib/auth";
import { useNavigate } from "react-router";
import { Search } from "lucide-react";

const PAGE_SIZE = 5;

export default function TaskBank() {
  const { admin } = useAuth();
  const navigate = useNavigate();

  const [topicId, setTopicId] = useState<string>("");
  const [difficulty, setDifficulty] = useState<string>("all");
  const [sort, setSort] = useState<string>("none");
  const [page, setPage] = useState(1);
  const [searchNumber, setSearchNumber] = useState("");
  const [searchedNumber, setSearchedNumber] = useState<number | null>(null);
  const [searchResult, setSearchResult] = useState<PublicTask | null | undefined>(undefined);
  const [searchError, setSearchError] = useState("");

  const topicsQuery = trpc.topics.list.useQuery();
  const listQuery = trpc.tasks.list.useQuery(
    {
      topicId: Number(topicId),
      difficulty: difficulty === "all" ? undefined : (difficulty as "easy" | "medium" | "hard"),
      sortDifficulty: sort as "asc" | "desc" | "none",
      page,
      pageSize: PAGE_SIZE,
    },
    { enabled: topicId !== "" },
  );
  const byNumber = trpc.tasks.byNumber.useQuery(
    { number: searchedNumber ?? 0 },
    { enabled: searchedNumber !== null },
  );

  useEffect(() => {
    if (searchedNumber === null) return;
    if (byNumber.isSuccess) {
      setSearchResult(byNumber.data);
      if (!byNumber.data) setSearchError(`Задание с номером ${searchedNumber} не найдено`);
      setSearchedNumber(null);
    }
    if (byNumber.isError) {
      setSearchError("Не удалось выполнить поиск");
      setSearchedNumber(null);
    }
  }, [byNumber.isSuccess, byNumber.isError, byNumber.data, searchedNumber]);

  const topics = topicsQuery.data ?? [];
  const topicName = useMemo(() => {
    const map = new Map(topics.map((t) => [t.id, t.name]));
    return (id: number) => map.get(id) ?? "—";
  }, [topics]);

  // Сброс страницы при смене фильтров
  useEffect(() => {
    setPage(1);
  }, [topicId, difficulty, sort]);

  const doSearch = () => {
    setSearchError("");
    setSearchResult(undefined);
    const n = Number(searchNumber.trim());
    if (!Number.isInteger(n) || n <= 0) {
      setSearchError("Введите положительный номер задания");
      return;
    }
    setSearchedNumber(n);
  };

  const total = listQuery.data?.total ?? 0;
  const items = listQuery.data?.items ?? [];
  const hasMore = page * PAGE_SIZE < total;

  const deleteMutation = trpc.tasks.delete.useMutation({
    onSuccess: () => listQuery.refetch(),
  });

  const handleDelete = async (task: PublicTask) => {
    if (!window.confirm(`Удалить задание № ${task.number}${task.title ? ` «${task.title}»` : ""}?`)) return;
    await deleteMutation.mutateAsync({ id: task.id });
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-3xl font-bold">База заданий</h1>
      <p className="mt-2 text-muted-foreground">
        Выберите тему и уровень сложности, вводите ответы и проверяйте себя.
      </p>

      <div className="mt-6 grid gap-4 rounded-3xl border bg-card snow-cap p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="topic">Тема</Label>
          <Select value={topicId} onValueChange={setTopicId}>
            <SelectTrigger id="topic" aria-label="Тема заданий" className="w-full min-w-0 overflow-hidden">
              <SelectValue placeholder="Выберите тему" />
            </SelectTrigger>
            <SelectContent>
              {topics.map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="difficulty">Сложность</Label>
          <Select value={difficulty} onValueChange={setDifficulty}>
            <SelectTrigger id="difficulty" aria-label="Уровень сложности" className="w-full min-w-0 overflow-hidden">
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
          <Label htmlFor="sort">Сортировка по сложности</Label>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger id="sort" aria-label="Сортировка по сложности" className="w-full min-w-0 overflow-hidden">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">По номеру</SelectItem>
              <SelectItem value="asc">Сначала лёгкие</SelectItem>
              <SelectItem value="desc">Сначала сложные</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="search-number">Номер задания в базе</Label>
          <div className="flex gap-2">
            <Input
              id="search-number"
              value={searchNumber}
              onChange={(e) => setSearchNumber(e.target.value)}
              inputMode="numeric"
              placeholder="Например, 5"
              onKeyDown={(e) => e.key === "Enter" && doSearch()}
            />
            <Button variant="secondary" onClick={doSearch} disabled={searchedNumber !== null}>
              <Search className="h-4 w-4" aria-hidden />
              <span className="sr-only">Найти</span>
            </Button>
          </div>
        </div>
      </div>

      {searchError && (
        <p className="mt-4 text-amber-700 font-medium" role="alert">{searchError}</p>
      )}

      <div className="mt-6 space-y-4">
        {searchResult ? (
          <>
            <p className="text-sm text-muted-foreground">
              Найдено задание по общему номеру {searchResult.number}:
            </p>
            <TaskCard
              task={searchResult}
              topicName={topicName(searchResult.topicId)}
              isAdmin={Boolean(admin)}
              onEdit={() => navigate(`/admin/tasks/${searchResult.id}/edit`)}
              onDelete={handleDelete}
              drawable
            />
            <Button variant="outline" onClick={() => setSearchResult(undefined)}>
              Показать список заданий
            </Button>
          </>
        ) : topicId === "" ? (
          <p className="rounded-2xl border border-dashed bg-card px-4 py-6 text-center text-muted-foreground">
            Чтобы увидеть задания, выберите тему в фильтре выше.
          </p>
        ) : listQuery.isLoading ? (
          <p className="text-muted-foreground">Загрузка заданий…</p>
        ) : listQuery.isError ? (
          <p className="text-red-700" role="alert">Не удалось загрузить задания. Попробуйте позже.</p>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground">По выбранным фильтрам заданий не найдено.</p>
        ) : (
          <>
            {items.map((t) => (
              <TaskCard
                key={t.id}
                task={t}
                topicName={topicName(t.topicId)}
                isAdmin={Boolean(admin)}
                onEdit={() => navigate(`/admin/tasks/${t.id}/edit`)}
                onDelete={handleDelete}
                drawable
              />
            ))}
            <div className="flex justify-center gap-2 pt-2">
              {hasMore && (
                <Button variant="outline" onClick={() => setPage((p) => p + 1)}>
                  Загрузить ещё
                </Button>
              )}
            </div>
            <p className="text-center text-sm text-muted-foreground">
              Показано {items.length} из {total}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
