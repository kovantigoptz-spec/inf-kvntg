import { useMemo, useState } from "react";
import { Link } from "react-router";
import { trpc } from "@/providers/trpc";
import { useAuth, displayName } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  BarChart3, CheckCircle2, ChevronRight, ClipboardList, GraduationCap, Hourglass,
  MinusCircle, Paperclip, Play, Target, TrendingUp, XCircle,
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

const fmtDate = (d: Date | string, withTime = true) =>
  new Date(d).toLocaleString("ru-RU", withTime
    ? { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }
    : { day: "2-digit", month: "2-digit", year: "numeric" });

export default function Dashboard() {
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
  const myHomeworks = homeworksQuery.data ?? [];
  const myAssigned = assignedQuery.data ?? [];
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

  // Строки таблицы результатов для выбранного варианта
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
        <GraduationCap className="h-7 w-7 text-primary" aria-hidden /> Личный кабинет
      </h1>
      <p className="mt-2 text-muted-foreground">
        Здравствуйте, {displayName(student)}! Ваш прогресс подготовки к ОГЭ по информатике.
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

          <h2 className="mt-10 text-2xl font-bold">Домашние задания</h2>
          {myHomeworks.length === 0 ? (
            <div className="mt-4 rounded-3xl border bg-card p-6 text-muted-foreground">
              Домашние задания не назначены. Как только администратор назначит задание, оно появится здесь.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {myHomeworks.map((h) => {
                const percent = h.best && h.best.total > 0 ? Math.round((h.best.score / h.best.total) * 100) : 0;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setSelectedHw({ id: h.id, name: h.name })}
                    className="block w-full rounded-2xl border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
                      ) : (
                        <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-amber-600 dark:text-amber-400">
                          Не выполнено
                        </span>
                      )}
                      <span className="inline-flex items-center gap-0.5 text-sm font-medium text-primary shrink-0">
                        <BarChart3 className="h-4 w-4" aria-hidden />
                        Результаты
                        <ChevronRight className="h-4 w-4" aria-hidden />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <h2 className="mt-10 text-2xl font-bold">Назначенные варианты</h2>
          {myAssigned.length === 0 ? (
            <div className="mt-4 rounded-3xl border bg-card p-6 text-muted-foreground">
              Личные варианты не назначены. Как только администратор назначит вам вариант, он появится здесь.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {myAssigned.map((v) => {
                const percent = v.latest && v.latest.total > 0 ? Math.round((v.latest.score / v.latest.total) * 100) : 0;
                return (
                  <div key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-4">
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
                    ) : (
                      <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-amber-600 dark:text-amber-400">
                        Не решён
                      </span>
                    )}
                    <div className="flex shrink-0 items-center gap-2">
                      {v.latest && (
                        <Button variant="outline" size="sm" onClick={() => setSelectedVariant({ id: v.id, name: v.name })}>
                          <BarChart3 className="h-4 w-4 mr-1" aria-hidden /> Результат
                        </Button>
                      )}
                      <Button asChild size="sm" variant={v.latest ? "outline" : "default"}>
                        <Link to={`/variants/${v.id}`}>
                          <Play className="h-4 w-4 mr-1" aria-hidden /> {v.latest ? "Пройти ещё раз" : "Начать"}
                        </Link>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <h2 className="mt-10 text-2xl font-bold">Статистика по темам</h2>
          {data.topics.length === 0 ? (
            <div className="mt-4 rounded-3xl border bg-card p-6 text-muted-foreground">
              Пока нет решённых заданий. Выберите тему ниже и начните тренировку!
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-3xl border bg-card">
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
            <div className="mt-4 rounded-3xl border bg-card p-6 text-muted-foreground">
              Варианты ещё не проходились.{" "}
              <Link to="/variants" className="text-primary underline underline-offset-2">Перейти к вариантам</Link>
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-3xl border bg-card">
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

type ResultRow = {
  position: number;
  number: number;
  title: string | null;
  maxScore: number;
  isExtended: boolean;
  earned: number | null;
  files: { key: string; name: string }[];
};

// Окно с баллами по каждому заданию и итогами работы
function AttemptResultsDialog({
  open,
  onOpenChange,
  title,
  takeTo,
  loading,
  error,
  attempt,
  rows,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  takeTo: string;
  loading: boolean;
  error: boolean;
  attempt: { status: string; score: number; total: number; grade?: number | null; createdAt: Date | string } | null;
  rows: ResultRow[] | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-3xl sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Результаты выполнения: баллы по каждому заданию и итоговый балл.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto py-2">
          {loading ? (
            <p className="text-muted-foreground">Загрузка результатов…</p>
          ) : error ? (
            <p className="text-red-700" role="alert">Не удалось загрузить результаты. Попробуйте позже.</p>
          ) : !attempt ? (
            <div className="space-y-4 py-2">
              <p className="text-muted-foreground">Работа ещё не выполнена.</p>
              <Button asChild>
                <Link to={takeTo}>Приступить</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
                {attempt.status === "submitted" ? (
                  <span className="inline-flex items-center gap-1 text-sm rounded-full border border-amber-400 bg-amber-50 px-2 py-0.5 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                    <Hourglass className="h-3.5 w-3.5" aria-hidden /> На проверке
                  </span>
                ) : (
                  <span className="text-sm rounded-full border border-emerald-400 bg-emerald-50 px-2 py-0.5 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300">
                    Проверено
                  </span>
                )}
                <span className="text-sm text-muted-foreground">{fmtDate(attempt.createdAt)}</span>
                <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-muted-foreground">
                  Итоговый балл: {attempt.score} / {attempt.total}
                </span>
                {attempt.status === "graded" && attempt.grade != null && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-3 py-0.5 text-sm font-semibold text-primary">
                    <GraduationCap className="h-4 w-4" aria-hidden /> Оценка: {attempt.grade}
                  </span>
                )}
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">№</TableHead>
                      <TableHead>Задание</TableHead>
                      <TableHead className="w-16 text-center hidden sm:table-cell">Макс.</TableHead>
                      <TableHead className="w-24 sm:w-40">Результат</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(rows ?? []).map((t) => (
                      <TableRow key={t.position}>
                        <TableCell className="font-mono text-sm">{t.position}</TableCell>
                        <TableCell className="max-w-32 truncate text-sm sm:max-w-none sm:whitespace-normal sm:break-words">
                          {t.isExtended && (
                            <span className="mr-1.5 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                              развёрнутый
                            </span>
                          )}
                          {t.title ? `№ ${t.number} — ${t.title}` : `Задание базы № ${t.number}`}
                          {t.files.length > 0 && (
                            <span className="mt-1 flex flex-wrap gap-1.5">
                              {t.files.map((f) => (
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
                        <TableCell className="text-center font-mono text-sm hidden sm:table-cell">{t.maxScore}</TableCell>
                        <TableCell>
                          {t.isExtended ? (
                            t.earned === null ? (
                              <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                                <Hourglass className="h-3.5 w-3.5" aria-hidden /> <span className="hidden sm:inline">на проверке</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-sm">
                                {t.earned >= t.maxScore ? (
                                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
                                ) : t.earned === 0 ? (
                                  <XCircle className="h-4 w-4 text-red-600 dark:text-red-400" aria-hidden />
                                ) : (
                                  <MinusCircle className="h-4 w-4 text-amber-500 dark:text-amber-400" aria-hidden />
                                )}
                                <span className="font-mono hidden sm:inline">{t.earned} из {t.maxScore}</span>
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-sm">
                              {t.earned !== null && t.earned > 0 ? (
                                <>
                                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
                                  <span className="font-mono hidden sm:inline">{t.earned} из {t.maxScore}</span>
                                </>
                              ) : (
                                <>
                                  <XCircle className="h-4 w-4 text-red-600 dark:text-red-400" aria-hidden />
                                  <span className="font-mono hidden sm:inline">0 из {t.maxScore}</span>
                                </>
                              )}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
        {attempt && (
          <div className="flex justify-end">
            <Button asChild variant="outline" size="sm">
              <Link to={takeTo}>Перейти к заданию</Link>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
