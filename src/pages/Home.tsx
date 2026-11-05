import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { Database, Sparkles, CheckCircle2, ClipboardList } from "lucide-react";

export default function Home() {
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <section className="relative overflow-hidden rounded-[2.5rem] anim-in">
        {/* Декоративные пятна за стеклом */}
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 h-72 w-72 rounded-full bg-blue-400/30 blur-3xl anim-float" />
        <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-16 h-80 w-80 rounded-full bg-violet-400/25 blur-3xl anim-float-2" />
        <div aria-hidden className="pointer-events-none absolute top-1/3 right-1/4 h-56 w-56 rounded-full bg-teal-400/20 blur-3xl anim-glow" />

        <div className="glass relative px-6 py-14 sm:px-14 sm:py-20">
          <div className="relative max-w-2xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/60 bg-white/50 px-4 py-1.5 text-sm font-medium text-primary backdrop-blur-xl shadow-[inset_0_1px_0_0_rgb(255_255_255/0.8)] dark:border-white/15 dark:bg-white/10 dark:text-blue-300 dark:shadow-[inset_0_1px_0_0_rgb(255_255_255/0.12)]">
              <Sparkles className="h-4 w-4" aria-hidden />
              Тренажёр для подготовки к экзамену
            </p>
            <h1 className="mt-6 text-4xl sm:text-5xl font-bold tracking-tight leading-[1.08]">
              <span className="bg-gradient-to-r from-blue-600 via-violet-600 to-teal-500 bg-clip-text text-transparent">
                Подготовка к ОГЭ
              </span>
              <br />
              по информатике
            </h1>
            <p className="mt-5 text-lg text-muted-foreground leading-relaxed">
              Тренажёр с базой заданий для подготовки к экзамену. Выбирайте тему, фильтруйте задания
              по сложности, проверяйте ответы и изучайте готовые решения.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="lg" className="anim-in-2">
                <Link to="/tasks">
                  <Database className="h-5 w-5 mr-1" aria-hidden />
                  База заданий
                </Link>
              </Button>
              {user && (
                <Button asChild size="lg" variant="outline" className="anim-in-2">
                  <Link to="/variants">
                    <ClipboardList className="h-5 w-5 mr-1" aria-hidden />
                    Варианты
                  </Link>
                </Button>
              )}
            </div>
            <div className="mt-10 flex flex-wrap gap-3 text-sm text-muted-foreground">
              <span className="glass inline-flex items-center gap-2 rounded-full px-4 py-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden />
                Проверка ответов на сервере
              </span>
              <span className="glass inline-flex items-center gap-2 rounded-full px-4 py-2">
                <CheckCircle2 className="h-4 w-4 text-violet-500" aria-hidden />
                Разбор решений к каждому заданию
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
