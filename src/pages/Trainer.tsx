import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { trpc } from "@/providers/trpc";
import { TaskCard } from "@/components/TaskCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Dumbbell, PartyPopper, SkipForward } from "lucide-react";

// Режим «Тренажёр»: случайная задача из базы, три попытки на ответ,
// после трёх промахов — кнопка «Пропустить задачу». Верный ответ или
// пропуск открывают следующую случайную задачу.
export default function Trainer() {
  const topicsQuery = trpc.topics.list.useQuery();
  const [round, setRound] = useState(0);
  const [prevNumber, setPrevNumber] = useState<number | undefined>(undefined);
  const [solved, setSolved] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [justSolved, setJustSolved] = useState(false);
  const timerRef = useRef<number | null>(null);

  const { data, isLoading, isError } = trpc.tasks.random.useQuery({
    excludeNumber: prevNumber,
    round,
  });

  const topics = topicsQuery.data ?? [];
  const topicName = (id: number) => topics.find((t) => t.id === id)?.name ?? "Тема не указана";

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  // Новая задача — возвращаемся к началу страницы
  useEffect(() => {
    if (data?.number) window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [data?.number]);

  const nextTask = (number: number) => {
    setPrevNumber(number);
    setRound((r) => r + 1);
  };

  const handleCorrect = (number: number) => {
    setSolved((s) => s + 1);
    setJustSolved(true);
    // Небольшая пауза на поздравление, затем следующая задача
    timerRef.current = window.setTimeout(() => {
      setJustSolved(false);
      nextTask(number);
    }, 1600);
  };

  const handleSkip = (number: number) => {
    setSkipped((s) => s + 1);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    nextTask(number);
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Dumbbell className="h-6 w-6 text-primary" aria-hidden />
          Тренажёр
        </h1>
        <span className="flex-1" />
        <Badge variant="secondary" className="gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
          Решено: {solved}
        </Badge>
        <Badge variant="secondary" className="gap-1.5">
          <SkipForward className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          Пропущено: {skipped}
        </Badge>
      </div>
      <p className="mb-6 text-sm text-muted-foreground">
        Случайные задания из базы. У вас три попытки на ответ — после трёх неверных попыток
        можно пропустить задачу. Правильный ответ сразу открывает новую.
      </p>

      {justSolved ? (
        <div className="anim-in flex flex-col items-center gap-3 rounded-3xl border border-emerald-500/30 bg-emerald-500/10 px-6 py-14 text-center">
          <PartyPopper className="h-10 w-10 text-emerald-600" aria-hidden />
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400">Верно!</p>
          <p className="text-sm text-muted-foreground">Загружаем следующую задачу…</p>
        </div>
      ) : isLoading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Загрузка задачи">
          <div className="h-8 w-2/3 animate-pulse rounded-xl bg-muted" />
          <div className="h-40 animate-pulse rounded-2xl bg-muted" />
          <div className="h-10 w-40 animate-pulse rounded-xl bg-muted" />
        </div>
      ) : isError ? (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/10 px-5 py-8 text-center">
          <p className="font-medium">Не удалось загрузить задачу</p>
          <Button className="mt-4" variant="outline" onClick={() => setRound((r) => r + 1)}>
            Попробовать снова
          </Button>
        </div>
      ) : !data ? (
        <div className="rounded-2xl border border-border/70 px-5 py-10 text-center">
          <p className="font-medium">Пока недостаточно заданий для тренажёра</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Загляните позже или порешайте задания из{" "}
            <Link to="/tasks" className="text-primary underline underline-offset-4">
              базы заданий
            </Link>
            .
          </p>
        </div>
      ) : (
        <TaskCard
          key={data.number}
          task={data}
          topicName={topicName(data.topicId)}
          isAdmin={false}
          drawable
          hideSolution
          onCorrect={() => handleCorrect(data.number)}
          onSkip={() => handleSkip(data.number)}
        />
      )}
    </div>
  );
}
