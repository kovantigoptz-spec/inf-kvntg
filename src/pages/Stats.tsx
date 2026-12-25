import { useMemo, useState } from "react";
import { Link } from "react-router";
import { trpc } from "@/providers/trpc";
import { useAuth, displayName } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AttemptResultsDialog,
  fmtDate,
  type ResultRow,
} from "@/components/AttemptResultsDialog";
import {
  BarChart3, BarChart3 as BarChartIcon, CheckCircle2, ClipboardList, Play, Target, TrendingUp,
} from "lucide-react";

function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-3xl border bg-card p-5 anim-in">
      <div className="flex items-center gap-2 text-muted-foreground">
        {icon}
        <span className="text-sm font-medium">{label}</span>
      </div>
      <p className="mt-2 text-3xl font-bold">{value}</p>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ProgressBar({ percent }: { percent: number }) {
  const color =
    percent >= 70 ? "bg-emerald-500" : percent >= 40 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="h-2 w-full min-w-14 sm:min-w-24 overflow-hidden rounded-full bg-muted">
      <div className={`h-full rounded-full ${color} transition-all duration-500`} style={{ width: `${percent}%` }} />
    </div>
  );
}

export default function Stats() {
  const { student } = useAuth();
  const dash = trpc.students.dashboard.useQuery();
  const homeworksQuery = trpc.homeworks.my.useQuery();
  const assignedQuery = trpc.variants.myAssigned.useQuery();

  const [selectedHw, setSelectedHw] = useState<{ id: number; name: string } | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<{ id: number; name: string } | null>(null);

  const hwDetail = trpc.homeworks.byId.useQuery(
    { id: selectedHw?.id ?? 0 },
    { enabled: selectedHw !== null },
  );
  const variantAttempt = trpc.variants.myAttempt.useQuery(
    { variantId: selectedVariant?.id ?? 0 },
    { enabled: selectedVariant !== null },
  );

  const data = dash.data;
  // Выполненные домашние задания (по ним есть попытки) и решённые личные варианты
  const doneHomeworks = (homeworksQuery.data ?? []).filter((h) => h.latest !== null);
  const solvedAssigned = (assignedQuery.data ?? []).filter((v) => v.latest !== null);

  const hwRows: ResultRow[] | null = useMemo(() => {
    const d = hwDetail.data;
    if (!d || !d.myAttempt) return null;
    const resByTask = new Map(d.myAttempt.tasks.map((t) => [t.taskId, t]));
    const filesByTask = new Map<number, { key: string; name: string }[]>();
    for (const f of d.myAttempt.files) {
      const list = filesByTask.get(f.taskId) ?? [];
      list.push({ key: f.key, name: f.name });
      filesByTask.set(f.taskId, list);
    }
    return d.tasks.map((t, i) => {
      const r = resByTask.get(t.id);
      return {
        position: i + 1,
        number: t.number,
        title: t.title,
        maxScore: t.score,
        isExtended: t.isExtended,
        earned: r?.score ?? null,
        files: filesByTask.get(t.id) ?? [],
      };
    });
  }, [hwDetail.data]);

  const variantRows: ResultRow[] | null = useMemo(() => {
    const a = variantAttempt.data;
    if (!a) return null;
    const filesByTask = new Map<number, { key: string; name: string }[]>();
    for (const f of a.files) {
      const list = filesByTask.get(f.taskId) ?? [];
      list.push({ key: f.key, name: f.name });
      filesByTask.set(f.taskId, list);
    }
    return a.tasks.map((t) => ({
      position: t.position,
      number: t.number,
      title: t.title,
      maxScore: t.maxScore,
      isExtended: t.isExtended,
      earned: t.score,
      files: filesByTask.get(t.taskId) ?? [],
    }));
  }, [variantAttempt.data]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="flex items-center gap-2 text-3xl font-bold">
        <BarChart3 className="h-7 w-7 text-primary" aria-hidden /> Статистика
      </h1>
      <p className="mt-2 text-muted-foreground">
        Прогресс подготовки{displayName(student) ? `, ${displayName(student)}` : ""}: результаты и успеваемость.
      </p>

      {dash.isLoading ? (
        <p className="mt-8 text-muted-foreground">Загрузка статистики…</p>
      ) : dash.isError ? (
        <p className="mt-8 text-red-700" role="alert">Не удалось загрузить статистику. Попробуйте позже.</p>
      ) : data && (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard icon={<Target className="h-4 w-4" aria-hidden />} label="Решено заданий" value={`${data.totals.correct} из ${data.totals.attempted}`} hint="заданий с верным ответом" />
            <StatCard icon={<CheckCircle2 className="h-4 w-4" aria-hidden />} label="Точность ответов" value={`${data.totals.percent}%`} hint={`попыток: ${data.totals.attempts}, верных: ${data.totals.correctAttempts} (${data.totals.attemptsPercent}%)`} />
            <StatCard icon={<ClipboardList className="h-4 w-4" aria-hidden />} label="Вариантов пройдено" value={String(data.totals.variantsCount)} />
            <StatCard icon={<TrendingUp className="h-4 w-4" aria-hidden />} label="Средний балл по вариантам" value={data.totals.variantsCount > 0 ? `${data.totals.variantsAvg}%` : "—"} />
          </div>

          <h2 className="mt-10 text-2xl font-bold">Статистика по темам</h2>
          {data.topics.length === 0 ? (
            <div className="mt-4 rounded-3xl border bg-card p-6 text-muted-foreground snow-cap">
              Пока нет решённых заданий. Выберите тему в{" "}
              <Link to="/tasks" className="text-primary underline underline-offset-2">базе заданий</Link>{" "}
              или потренируйтесь в <Link to="/trainer" className="text-primary underline underline-offset-2">тренажёре</Link>!
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-3xl border bg-card snow-cap">
              <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Тема</TableHead>
                    <TableHead className="w-16 sm:w-24 text-right">Заданий</TableHead>
                    <TableHead className="w-16 sm:w-24 text-right">Решено</TableHead>
                    <TableHead className="w-36 sm:w-48">Прогресс</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.topics.map((t) => (
                    <TableRow key={t.topicId}>
                      <TableCell className="font-medium">{t.topicName}</TableCell>
                      <TableCell className="text-right">{t.attempted}</TableCell>
                      <TableCell className="text-right">{t.correct}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <ProgressBar percent={t.percent} />
                          <span className="w-10 text-right text-sm text-muted-foreground">{t.percent}%</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
            </div>
          )}

          <h2 className="mt-10 text-2xl font-bold">Решённые варианты</h2>
          {data.variants.length === 0 ? (
            <div className="mt-4 rounded-3xl border bg-card p-6 text-muted-foreground snow-cap">
              Варианты ещё не проходились.{" "}
              <Link to="/variants" className="text-primary underline underline-offset-2">Перейти к вариантам</Link>
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-3xl border bg-card snow-cap">
              <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Вариант</TableHead>
                    <TableHead className="w-20 sm:w-32 text-right">Результат</TableHead>
                    <TableHead className="w-28 sm:w-48">Успешность</TableHead>
                    <TableHead className="w-24 sm:w-40 text-right">Дата</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.variants.map((v) => {
                    const percent = v.total > 0 ? Math.round((v.score / v.total) * 100) : 0;
                    return (
                      <TableRow
                        key={v.id}
                        className="cursor-pointer hover:bg-muted/50"
                        onClick={() => setSelectedVariant({ id: v.variantId, name: v.variantName })}
                      >
                        <TableCell className="font-medium">{v.variantName}</TableCell>
                        <TableCell className="text-right font-mono">
                          {v.score} / {v.total}
                          {v.status === "submitted" && (
                            <span className="ml-2 inline-flex items-center rounded-full border border-amber-400 bg-amber-50 px-2 py-0.5 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                              на проверке
                            </span>
                          )}
                          {v.status === "graded" && v.grade != null && (
                            <span className="ml-2 inline-flex items-center rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                              оценка {v.grade}
                            </span>
                          )}
                        </TableCell>
                        <TableCell><ProgressBar percent={percent} /></TableCell>
                        <TableCell className="text-right text-sm text-muted-foreground">
                          <span className="sm:hidden">{fmtDate(v.createdAt, false)}</span>
                          <span className="hidden sm:inline">{fmtDate(v.createdAt)}</span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              </div>
            </div>
          )}

          <h2 className="mt-10 text-2xl font-bold">Выполненные домашние задания</h2>
          {doneHomeworks.length === 0 ? (
            <div className="mt-4 rounded-3xl border bg-card p-6 text-muted-foreground snow-cap">
              Выполненных домашних заданий пока нет.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {doneHomeworks.map((h) => {
                const percent = h.best && h.best.total > 0 ? Math.round((h.best.score / h.best.total) * 100) : 0;
                return (
                  <div key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-4 snow-cap">
                    <div className="min-w-0 flex-1 basis-40">
                      <div className="font-medium">{h.name}</div>
                      {h.description && <div className="text-sm text-muted-foreground truncate">{h.description}</div>}
                    </div>
                    {h.latest?.status === "submitted" ? (
                      <span className="text-sm shrink-0 rounded-full border border-amber-400 bg-amber-50 px-2 py-0.5 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                        На проверке: {h.latest.score} / {h.latest.total}
                      </span>
                    ) : h.latest ? (
                      <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-muted-foreground">
                        Лучший результат: {h.best?.score ?? h.latest.score} / {h.best?.total ?? h.latest.total} ({percent}%)
                      </span>
                    ) : null}
                    <div className="flex shrink-0 items-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => setSelectedHw({ id: h.id, name: h.name })}>
                        <BarChartIcon className="h-4 w-4 mr-1" aria-hidden /> Результаты
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/homework/${h.id}`}>
                          <Play className="h-4 w-4 mr-1" aria-hidden /> Пройти ещё раз
                        </Link>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {solvedAssigned.length > 0 && (
            <>
              <h2 className="mt-10 text-2xl font-bold">Решённые назначенные варианты</h2>
              <div className="mt-4 space-y-3">
                {solvedAssigned.map((v) => {
                  const percent = v.latest && v.latest.total > 0 ? Math.round((v.latest.score / v.latest.total) * 100) : 0;
                  return (
                    <div key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-4 snow-cap">
                      <div className="min-w-0 flex-1 basis-40">
                        <div className="font-medium">{v.name}</div>
                        {v.description && <div className="text-sm text-muted-foreground truncate">{v.description}</div>}
                      </div>
                      <span className="text-sm text-muted-foreground shrink-0">Заданий: {v.taskCount}</span>
                      {v.latest?.status === "submitted" ? (
                        <span className="text-sm shrink-0 rounded-full border border-amber-400 bg-amber-50 px-2 py-0.5 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                          На проверке: {v.latest.score} / {v.latest.total}
                        </span>
                      ) : v.latest ? (
                        <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-muted-foreground">
                          Последний результат: {v.latest.score} / {v.latest.total} ({percent}%)
                        </span>
                      ) : null}
                      <div className="flex shrink-0 items-center gap-2">
                        <Button variant="outline" size="sm" onClick={() => setSelectedVariant({ id: v.id, name: v.name })}>
                          <BarChartIcon className="h-4 w-4 mr-1" aria-hidden /> Результат
                        </Button>
                        <Button asChild size="sm" variant="outline">
                          <Link to={`/variants/${v.id}`}>
                            <Play className="h-4 w-4 mr-1" aria-hidden /> Пройти ещё раз
                          </Link>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          <AttemptResultsDialog
            open={selectedHw !== null}
            onOpenChange={(o) => !o && setSelectedHw(null)}
            title={selectedHw?.name ?? ""}
            takeTo={`/homework/${selectedHw?.id ?? 0}`}
            loading={hwDetail.isLoading}
            error={hwDetail.isError}
            attempt={hwDetail.data?.myAttempt ?? null}
            rows={hwRows}
          />

          <AttemptResultsDialog
            open={selectedVariant !== null}
            onOpenChange={(o) => !o && setSelectedVariant(null)}
            title={selectedVariant?.name ?? ""}
            takeTo={`/variants/${selectedVariant?.id ?? 0}`}
            loading={variantAttempt.isLoading}
            error={variantAttempt.isError}
            attempt={variantAttempt.data ?? null}
            rows={variantRows}
          />
        </>
      )}
    </div>
  );
}
