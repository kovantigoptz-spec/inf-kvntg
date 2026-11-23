import { Link } from "react-router";
import { trpc } from "@/providers/trpc";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ClipboardList, Play } from "lucide-react";

export default function Variants() {
  // Только общие варианты; личные (назначенные) живут в личном кабинете
  const listQuery = trpc.variants.list.useQuery();
  const variants = listQuery.data ?? [];
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="text-3xl font-bold">Варианты</h1>
      <p className="mt-2 text-muted-foreground">
        Пробные варианты ОГЭ из базы заданий. Выберите вариант и решайте прямо на сайте.
      </p>

      {listQuery.isLoading && <p className="mt-8 text-muted-foreground">Загрузка…</p>}
      {!listQuery.isLoading && variants.length === 0 && (
        <p className="mt-8 text-muted-foreground">Вариантов пока нет — загляните позже.</p>
      )}

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {variants.map((v, i) => (
          <div key={v.id} className={`glass rounded-3xl p-6 anim-in-${(i % 3) + 1}`}>
            <p className="inline-flex items-center gap-2 rounded-full border border-white/60 bg-white/50 px-3 py-1 text-xs font-medium text-primary backdrop-blur-xl dark:border-white/15 dark:bg-white/10 dark:text-blue-300">
              <ClipboardList className="h-3.5 w-3.5" aria-hidden />
              Пробный вариант ОГЭ
            </p>
            <h2 className="mt-3 text-xl font-semibold">{v.name}</h2>
            {v.description && <p className="mt-1.5 text-sm text-muted-foreground line-clamp-2">{v.description}</p>}
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">Заданий: {v.taskCount}</span>
              {user && (
                <Button asChild size="sm">
                  <Link to={`/variants/${v.id}`}>
                    <Play className="h-4 w-4 mr-1" aria-hidden /> Начать
                  </Link>
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
