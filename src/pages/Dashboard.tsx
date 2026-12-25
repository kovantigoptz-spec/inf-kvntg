import { Link } from "react-router";
import { trpc } from "@/providers/trpc";
import { useAuth, displayName } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ClipboardList, GraduationCap, NotebookPen, Play } from "lucide-react";

// Экран после входа: список невыполненных заданий ученика.
// Выполненные домашние задания и варианты здесь исчезают,
// их результаты доступны в разделе «Статистика».
export default function Dashboard() {
  const { student } = useAuth();
  const homeworksQuery = trpc.homeworks.my.useQuery();
  const assignedQuery = trpc.variants.myAssigned.useQuery();

  const pendingHomeworks = (homeworksQuery.data ?? []).filter((h) => h.latest === null);
  const pendingVariants = (assignedQuery.data ?? []).filter((v) => v.latest === null);
  const isLoading = homeworksQuery.isLoading || assignedQuery.isLoading;
  const isError = homeworksQuery.isError || assignedQuery.isError;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="flex items-center gap-2 text-3xl font-bold">
        <GraduationCap className="h-7 w-7 text-primary" aria-hidden /> Личный кабинет
      </h1>
      <p className="mt-2 text-muted-foreground">
        Здравствуйте, {displayName(student)}! Здесь собраны ваши невыполненные задания.
      </p>

      {isLoading ? (
        <p className="mt-8 text-muted-foreground">Загрузка заданий…</p>
      ) : isError ? (
        <p className="mt-8 text-red-700" role="alert">Не удалось загрузить задания. Попробуйте позже.</p>
      ) : (
        <>
          <h2 className="mt-8 flex items-center gap-2 text-2xl font-bold">
            <NotebookPen className="h-6 w-6 text-primary" aria-hidden /> Домашние задания
          </h2>
          {pendingHomeworks.length === 0 ? (
            <div className="mt-4 rounded-3xl border bg-card p-6 text-muted-foreground snow-cap">
              Все домашние задания выполнены. Новые задания появятся здесь, как только их назначит администратор.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {pendingHomeworks.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-4 snow-cap">
                  <div className="min-w-0 flex-1 basis-40">
                    <div className="font-medium">{h.name}</div>
                    {h.description && <div className="text-sm text-muted-foreground truncate">{h.description}</div>}
                  </div>
                  <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-amber-600 dark:text-amber-400">
                    Не выполнено
                  </span>
                  <Button asChild size="sm">
                    <Link to={`/homework/${h.id}`}>
                      <Play className="h-4 w-4 mr-1" aria-hidden /> Выполнить
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          )}

          <h2 className="mt-10 flex items-center gap-2 text-2xl font-bold">
            <ClipboardList className="h-6 w-6 text-primary" aria-hidden /> Назначенные варианты
          </h2>
          {pendingVariants.length === 0 ? (
            <div className="mt-4 rounded-3xl border bg-card p-6 text-muted-foreground snow-cap">
              Невыполненных вариантов нет. Результаты пройденных работ смотрите в{" "}
              <Link to="/stats" className="text-primary underline underline-offset-2">статистике</Link>.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {pendingVariants.map((v) => (
                <div key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-4 snow-cap">
                  <div className="min-w-0 flex-1 basis-40">
                    <div className="font-medium">{v.name}</div>
                    {v.description && <div className="text-sm text-muted-foreground truncate">{v.description}</div>}
                  </div>
                  <span className="text-sm text-muted-foreground shrink-0">Заданий: {v.taskCount}</span>
                  <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-amber-600 dark:text-amber-400">
                    Не решён
                  </span>
                  <Button asChild size="sm">
                    <Link to={`/variants/${v.id}`}>
                      <Play className="h-4 w-4 mr-1" aria-hidden /> Начать
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
