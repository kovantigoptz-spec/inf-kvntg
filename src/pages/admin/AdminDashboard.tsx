import { useState } from "react";
import { trpc } from "@/providers/trpc";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  BarChart,
  ComposedChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import {
  LayoutDashboard,
  Users,
  BookOpen,
  FileQuestion,
  ClipboardList,
  Home,
  TrendingUp,
  AlertTriangle,
  Activity,
  CheckCircle2,
  Clock,
} from "lucide-react";

const C = {
  blue: "#2f6fed",
  emerald: "#10b981",
  amber: "#f59e0b",
  red: "#ef4444",
  violet: "#8b5cf6",
};

const PROVIDER_LABELS: Record<string, string> = { vk: "VK ID", yandex: "Яндекс ID" };

function pct(correct: number, total: number): number | null {
  return total > 0 ? Math.round((correct / total) * 100) : null;
}

function fmtPct(correct: number, total: number): string {
  const p = pct(correct, total);
  return p === null ? "—" : `${p}%`;
}

function fmtDate(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
}

function fmtDay(d: string): string {
  return `${d.slice(8, 10)}.${d.slice(5, 7)}`;
}

function AccuracyBar({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  const color = value >= 70 ? "bg-emerald-500" : value >= 40 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-2 min-w-[120px]">
      <div className="h-2 flex-1 rounded-full bg-muted overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${value}%` }} />
      </div>
      <span className="text-sm tabular-nums w-10 text-right">{value}%</span>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  hint,
  accent,
  compact = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  accent?: string;
  compact?: boolean;
}) {
  return (
    <Card>
      <CardContent className={compact ? "p-3" : "p-4"}>
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <span className={compact ? "[&>svg]:h-3.5 [&>svg]:w-3.5" : ""} style={accent ? { color: accent } : undefined}>
            {icon}
          </span>
          <span className={compact ? "text-xs leading-tight" : "text-sm"}>{label}</span>
        </div>
        <div className={`mt-1 font-bold tabular-nums ${compact ? "text-xl" : "text-2xl"}`}>{value}</div>
        {hint && <div className={`text-muted-foreground ${compact ? "text-[11px]" : "mt-0.5 text-xs"}`}>{hint}</div>}
      </CardContent>
    </Card>
  );
}

const ACTIVITY_CONFIG = {
  tasks: { label: "Попытки заданий", color: C.blue },
  variants: { label: "Варианты", color: C.emerald },
  homeworks: { label: "Домашние задания", color: C.amber },
  registrations: { label: "Регистрации", color: C.violet },
} satisfies ChartConfig;

const WEEKLY_CONFIG = {
  accuracy: { label: "Точность, %", color: C.blue },
  attempts: { label: "Попытки", color: C.amber },
} satisfies ChartConfig;

export default function AdminDashboard() {
  const overview = trpc.stats.overview.useQuery();
  const activity = trpc.stats.activity.useQuery({ days: 30 });
  const performance = trpc.stats.performance.useQuery();
  const students = trpc.stats.studentsList.useQuery();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const detail = trpc.stats.studentDetail.useQuery(
    { studentId: selectedId ?? 0 },
    { enabled: selectedId !== null },
  );

  const ov = overview.data;
  const taskPct = ov ? pct(ov.attempts.tasks.correct, ov.attempts.tasks.total) : null;
  const variantPct = ov
    ? pct(ov.attempts.variants.score, ov.attempts.variants.totalScore)
    : null;
  const homeworkPct = ov
    ? pct(ov.attempts.homeworks.score, ov.attempts.homeworks.totalScore)
    : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex items-center gap-3">
        <LayoutDashboard className="h-8 w-8 text-primary" aria-hidden />
        <div>
          <h1 className="text-3xl font-bold">Дашборд</h1>
          <p className="mt-1 text-muted-foreground">
            Общая статистика платформы и детализация по каждому ученику
          </p>
        </div>
      </div>

      {overview.isLoading && <p className="mt-6 text-muted-foreground">Загрузка…</p>}

      {ov && (
        <>
          {/* ===== Состав пользователей ===== */}
          <h2 className="mt-8 flex items-center gap-2 text-lg font-semibold">
            <Users className="h-5 w-5 text-primary" aria-hidden /> Пользователи
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard icon={<Users className="h-4 w-4" />} label="Всего" value={String(ov.users.total)} />
            <StatCard
              icon={<Activity className="h-4 w-4" />}
              label="Активных за 30 дней"
              value={String(ov.users.activeLast30d)}
              hint="решали хотя бы раз"
            />
            <StatCard
              icon={<TrendingUp className="h-4 w-4" />}
              label="Новых за 30 дней"
              value={String(ov.users.newLast30d)}
            />
            <StatCard
              icon={<AlertTriangle className="h-4 w-4" />}
              label="Заблокированных"
              value={String(ov.users.blocked)}
              accent={ov.users.blocked > 0 ? C.red : undefined}
            />
            <StatCard
              icon={<CheckCircle2 className="h-4 w-4" />}
              label="Входили через VK / Яндекс"
              value={String(ov.users.withOauth)}
            />
            <StatCard
              icon={<CheckCircle2 className="h-4 w-4" />}
              label="Email подтверждён"
              value={String(ov.users.emailVerified)}
            />
          </div>

          {/* ===== Платформа и успеваемость ===== */}
          <h2 className="mt-8 flex items-center gap-2 text-lg font-semibold">
            <BookOpen className="h-5 w-5 text-primary" aria-hidden /> Платформа и успеваемость
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard icon={<BookOpen className="h-4 w-4" />} label="Тем" value={String(ov.content.topics)} />
            <StatCard icon={<FileQuestion className="h-4 w-4" />} label="Заданий" value={String(ov.content.tasks)} />
            <StatCard icon={<ClipboardList className="h-4 w-4" />} label="Вариантов" value={String(ov.content.variants)} />
            <StatCard icon={<Home className="h-4 w-4" />} label="Домашних заданий" value={String(ov.content.homeworks)} />
            <StatCard
              icon={<Clock className="h-4 w-4" />}
              label="На проверке"
              value={String(ov.pendingGrading.variants + ov.pendingGrading.homeworks)}
              hint={`вариантов: ${ov.pendingGrading.variants}, домашек: ${ov.pendingGrading.homeworks}`}
              accent={ov.pendingGrading.variants + ov.pendingGrading.homeworks > 0 ? C.amber : undefined}
            />
            <StatCard
              icon={<TrendingUp className="h-4 w-4" />}
              label="Попыток всего"
              value={String(
                ov.attempts.tasks.total + ov.attempts.variants.total + ov.attempts.homeworks.total,
              )}
            />
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Card>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Точность ответов на задания
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold">{taskPct === null ? "—" : `${taskPct}%`}</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {ov.attempts.tasks.correct} верных из {ov.attempts.tasks.total} попыток
                </div>
                <div className="mt-2">
                  <AccuracyBar value={taskPct} />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Средний результат вариантов
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold">
                  {variantPct === null ? "—" : `${variantPct}%`}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {ov.attempts.variants.total} попыток
                </div>
                <div className="mt-2">
                  <AccuracyBar value={variantPct} />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Средний результат домашних заданий
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-2xl font-bold">
                  {homeworkPct === null ? "—" : `${homeworkPct}%`}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {ov.attempts.homeworks.total} попыток
                </div>
                <div className="mt-2">
                  <AccuracyBar value={homeworkPct} />
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}

      {/* ===== Активность по дням ===== */}
      <h2 className="mt-8 flex items-center gap-2 text-lg font-semibold">
        <Activity className="h-5 w-5 text-primary" aria-hidden /> Активность за последние 30 дней
      </h2>
      <Card className="mt-3">
        <CardContent className="p-4">
          {activity.data ? (
            <ChartContainer config={ACTIVITY_CONFIG} className="h-72 w-full">
              <ComposedChart data={activity.data.days} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="date"
                  tickFormatter={fmtDay}
                  tickLine={false}
                  axisLine={false}
                  interval="preserveStartEnd"
                  fontSize={12}
                />
                <YAxis tickLine={false} axisLine={false} allowDecimals={false} fontSize={12} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="tasks" fill="var(--color-tasks)" radius={[2, 2, 0, 0]} stackId="a" />
                <Bar dataKey="variants" fill="var(--color-variants)" radius={[2, 2, 0, 0]} stackId="a" />
                <Bar dataKey="homeworks" fill="var(--color-homeworks)" radius={[2, 2, 0, 0]} stackId="a" />
                <Line
                  type="monotone"
                  dataKey="registrations"
                  stroke="var(--color-registrations)"
                  strokeWidth={2}
                  dot={{ r: 2 }}
                />
              </ComposedChart>
            </ChartContainer>
          ) : (
            <p className="text-muted-foreground">Загрузка…</p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Столбцы: попытки (задания + варианты + домашки), линия: новые регистрации
          </p>
        </CardContent>
      </Card>

      {/* ===== Успеваемость ===== */}
      <h2 className="mt-8 flex items-center gap-2 text-lg font-semibold">
        <TrendingUp className="h-5 w-5 text-primary" aria-hidden /> Успеваемость
      </h2>
      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-base">Динамика точности по неделям</CardTitle>
            <CardDescription>Доля верных ответов на задания, последние 8 недель</CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            {performance.data ? (
              <ChartContainer config={WEEKLY_CONFIG} className="h-56 w-full">
                <LineChart
                  data={performance.data.weeklyAccuracy.map((w) => ({
                    week: fmtDay(w.week),
                    accuracy: pct(w.correct, w.attempts),
                    attempts: w.attempts,
                  }))}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="week" tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    fontSize={12}
                  />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        formatter={(value, name, item) =>
                          name === "accuracy"
                            ? [`${value}%`, "Точность"]
                            : [String(item.payload.attempts), "Попыток"]
                        }
                      />
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="accuracy"
                    stroke="var(--color-accuracy)"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls
                  />
                </LineChart>
              </ChartContainer>
            ) : (
              <p className="text-muted-foreground">Загрузка…</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-base">Точность по темам</CardTitle>
            <CardDescription>Все попытки по заданиям темы</CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            {performance.data ? (
              performance.data.byTopic.length === 0 ? (
                <p className="text-muted-foreground">Попыток пока не было.</p>
              ) : (
                <div className="space-y-2.5">
                  {performance.data.byTopic.map((t) => (
                    <div key={t.topicId} className="flex items-center gap-3">
                      <span className="min-w-0 flex-1 truncate text-sm" title={t.name}>
                        {t.name}
                      </span>
                      <span className="w-20 shrink-0 text-right text-xs text-muted-foreground">
                        {t.attempts} поп.
                      </span>
                      <div className="w-40 shrink-0">
                        <AccuracyBar value={pct(t.correct, t.attempts)} />
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <p className="text-muted-foreground">Загрузка…</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-base">Самые решаемые задания</CardTitle>
            <CardDescription>Топ-10 по числу попыток</CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            {performance.data && <TaskTable rows={performance.data.topTasks} emptyText="Попыток пока не было." />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden />
              Проблемные задания
            </CardTitle>
            <CardDescription>Минимальная точность (от 3 попыток)</CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            {performance.data && <TaskTable rows={performance.data.weakTasks} emptyText="Накопленной статистики пока недостаточно." />}
          </CardContent>
        </Card>
      </div>

      {/* ===== Пользователи ===== */}
      <h2 className="mt-8 flex items-center gap-2 text-lg font-semibold">
        <Users className="h-5 w-5 text-primary" aria-hidden /> Пользователи — клик по строке открывает детали
      </h2>
      <Card className="mt-3">
        <CardContent className="p-0 sm:p-4">
          {students.data ? (
            students.data.length === 0 ? (
              <p className="p-4 text-muted-foreground">Пользователей пока нет.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Пользователь</TableHead>
                      <TableHead className="hidden md:table-cell">Регистрация</TableHead>
                      <TableHead className="hidden lg:table-cell">Последняя активность</TableHead>
                      <TableHead className="text-right">Попытки</TableHead>
                      <TableHead className="hidden sm:table-cell">Точность</TableHead>
                      <TableHead className="hidden xl:table-cell">Варианты (ср.)</TableHead>
                      <TableHead className="hidden xl:table-cell">Домашки (ср.)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students.data.map((u) => {
                      const acc = pct(u.taskCorrect, u.taskAttempts);
                      const vAvg = pct(u.variantScore, u.variantTotal);
                      const hAvg = pct(u.homeworkScore, u.homeworkTotal);
                      return (
                        <TableRow
                          key={u.id}
                          className="cursor-pointer"
                          onClick={() => setSelectedId(u.id)}
                        >
                          <TableCell>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-medium">{u.username}</span>
                              {u.blockedAt && <Badge variant="destructive">заблокирован</Badge>}
                            </div>
                            <div className="text-xs text-muted-foreground truncate max-w-[220px]">
                              {u.email ?? "без email"}
                              {u.providers.length > 0 &&
                                ` · ${u.providers.map((p) => PROVIDER_LABELS[p] ?? p).join(", ")}`}
                            </div>
                          </TableCell>
                          <TableCell className="hidden md:table-cell text-sm">
                            {fmtDate(u.createdAt)}
                          </TableCell>
                          <TableCell className="hidden lg:table-cell text-sm">
                            {fmtDate(u.lastActiveAt)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {u.taskAttempts + u.variantAttempts + u.homeworkAttempts}
                          </TableCell>
                          <TableCell className="hidden sm:table-cell">
                            <AccuracyBar value={acc} />
                          </TableCell>
                          <TableCell className="hidden xl:table-cell tabular-nums">
                            {vAvg === null ? "—" : `${vAvg}%`}
                          </TableCell>
                          <TableCell className="hidden xl:table-cell tabular-nums">
                            {hAvg === null ? "—" : `${hAvg}%`}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )
          ) : (
            <p className="p-4 text-muted-foreground">Загрузка…</p>
          )}
        </CardContent>
      </Card>

      <StudentDetailDialog
        studentId={selectedId}
        onClose={() => setSelectedId(null)}
        detail={detail}
      />
    </div>
  );
}

function TaskTable({
  rows,
  emptyText,
}: {
  rows: { taskId: number; number: number; title: string | null; attempts: number; correct: number }[];
  emptyText: string;
}) {
  if (rows.length === 0) return <p className="text-muted-foreground">{emptyText}</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-16">№</TableHead>
          <TableHead>Название</TableHead>
          <TableHead className="w-20 text-right">Попытки</TableHead>
          <TableHead className="w-32 hidden sm:table-cell">Точность</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((t) => (
          <TableRow key={t.taskId}>
            <TableCell className="tabular-nums">{t.number}</TableCell>
            <TableCell>
              <span className="line-clamp-1" title={t.title ?? ""}>
                {t.title ?? "—"}
              </span>
            </TableCell>
            <TableCell className="text-right tabular-nums">{t.attempts}</TableCell>
            <TableCell className="hidden sm:table-cell">
              <AccuracyBar value={pct(t.correct, t.attempts)} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

type DetailRow = { id: number; name: string; score: number; total: number; status: string; createdAt: string | Date };

type StudentDetail = {
  student: {
    id: number;
    username: string;
    email: string | null;
    avatarUrl: string | null;
    blockedAt: string | Date | null;
    createdAt: string | Date;
  };
  providers: string[];
  totals: { taskAttempts: number; taskCorrect: number; attemptsLast30d: number };
  activity30d: { date: string; attempts: number }[];
  byTopic: { topicId: number; name: string; attempts: number; correct: number }[];
  variants: DetailRow[];
  homeworks: DetailRow[];
  weeklyAccuracy: { week: string; attempts: number; correct: number }[];
};

function StudentDetailDialog({
  studentId,
  onClose,
  detail,
}: {
  studentId: number | null;
  onClose: () => void;
  detail: { data?: StudentDetail; isLoading: boolean; isError: boolean };
}) {
  const d = detail.data;
  return (
    <Dialog open={studentId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-2rem)] h-[calc(100dvh-2rem)] max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 flex-wrap">
            {d?.student.username ?? "Загрузка…"}
            {d?.student.blockedAt && <Badge variant="destructive">заблокирован</Badge>}
          </DialogTitle>
          <DialogDescription>
            {d
              ? `${d.student.email ?? "без email"} · зарегистрирован ${fmtDate(d.student.createdAt)}${
                  d.providers.length > 0
                    ? ` · вход: ${d.providers.map((p) => PROVIDER_LABELS[p] ?? p).join(", ")}`
                    : ""
                }`
              : " "}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        {detail.isLoading && <p className="text-muted-foreground">Загрузка…</p>}
        {detail.isError && (
          <p className="text-red-700" role="alert">
            Не удалось загрузить статистику
          </p>
        )}

        {d && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <StatCard compact icon={<FileQuestion className="h-4 w-4" />} label="Всего попыток" value={String(d.totals.taskAttempts)} />
              <StatCard
                compact
                icon={<TrendingUp className="h-4 w-4" />}
                label="Точность"
                value={fmtPct(d.totals.taskCorrect, d.totals.taskAttempts)}
              />
              <StatCard
                compact
                icon={<Activity className="h-4 w-4" />}
                label="Попыток за 30 дней"
                value={String(d.totals.attemptsLast30d)}
              />
              <StatCard compact icon={<ClipboardList className="h-4 w-4" />} label="Варианты / домашки" value={`${d.variants.length} / ${d.homeworks.length}`} hint="последние 10" />
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <Card>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="text-sm font-medium">Активность за 30 дней</CardTitle>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  {d.activity30d.every((a) => a.attempts === 0) ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      Попыток за последние 30 дней не было.
                    </p>
                  ) : (
                  <ChartContainer
                    config={{ attempts: { label: "Попытки", color: C.blue } }}
                    className="h-40 w-full"
                  >
                    <BarChart
                      data={d.activity30d.map((a) => ({ date: fmtDay(a.date), attempts: a.attempts }))}
                      margin={{ top: 4, right: 4, left: -24, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="date" tickLine={false} axisLine={false} interval="preserveStartEnd" fontSize={11} />
                      <YAxis tickLine={false} axisLine={false} allowDecimals={false} fontSize={11} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="attempts" fill="var(--color-attempts)" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ChartContainer>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="text-sm font-medium">Точность по неделям</CardTitle>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  {d.weeklyAccuracy.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      Попыток пока не было — статистика появится после первых решений.
                    </p>
                  ) : (
                  <ChartContainer
                    config={{ accuracy: { label: "Точность, %", color: C.emerald } }}
                    className="h-40 w-full"
                  >
                    <LineChart
                      data={d.weeklyAccuracy.map((w) => ({
                        week: fmtDay(w.week),
                        accuracy: pct(w.correct, w.attempts),
                      }))}
                      margin={{ top: 4, right: 4, left: -24, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="week" tickLine={false} axisLine={false} fontSize={11} />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        fontSize={11}
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Line
                        type="monotone"
                        dataKey="accuracy"
                        stroke="var(--color-accuracy)"
                        strokeWidth={2}
                        dot={{ r: 3 }}
                        connectNulls
                      />
                    </LineChart>
                  </ChartContainer>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-sm font-medium">Точность по темам</CardTitle>
                <CardDescription>
                  По каждой теме: сколько всего было попыток (слева) и какой процент
                  ответов верный (полоса справа; зелёная — выше 70%, жёлтая — 40–70%, красная — ниже 40%).
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                {d.byTopic.length === 0 ? (
                  <p className="text-muted-foreground">Попыток не было.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2">
                    {d.byTopic.map((t) => (
                      <div key={t.topicId} className="flex items-center gap-3">
                        <span className="min-w-0 flex-1 truncate text-sm" title={t.name}>
                          {t.name}
                        </span>
                        <span className="w-16 shrink-0 text-right text-xs text-muted-foreground">
                          {t.attempts} поп.
                        </span>
                        <div className="w-32 shrink-0">
                          <AccuracyBar value={pct(t.correct, t.attempts)} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <Card>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="text-sm font-medium">Последние попытки вариантов</CardTitle>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  {d.variants.length === 0 ? (
                    <p className="text-muted-foreground">Не было.</p>
                  ) : (
                    <div className="space-y-2">
                      {d.variants.map((v) => (
                        <div key={v.id} className="flex items-center gap-2 text-sm">
                          <span className="min-w-0 flex-1 truncate" title={v.name}>
                            {v.name}
                          </span>
                          {v.status === "submitted" && (
                            <Badge variant="secondary">на проверке</Badge>
                          )}
                          <span className="tabular-nums shrink-0">
                            {v.score}/{v.total}
                          </span>
                          <span className="w-24 shrink-0 text-right text-xs text-muted-foreground">
                            {fmtDate(v.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="text-sm font-medium">Последние домашние задания</CardTitle>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  {d.homeworks.length === 0 ? (
                    <p className="text-muted-foreground">Не было.</p>
                  ) : (
                    <div className="space-y-2">
                      {d.homeworks.map((h) => (
                        <div key={h.id} className="flex items-center gap-2 text-sm">
                          <span className="min-w-0 flex-1 truncate" title={h.name}>
                            {h.name}
                          </span>
                          {h.status === "submitted" && (
                            <Badge variant="secondary">на проверке</Badge>
                          )}
                          <span className="tabular-nums shrink-0">
                            {h.score}/{h.total}
                          </span>
                          <span className="w-24 shrink-0 text-right text-xs text-muted-foreground">
                            {fmtDate(h.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
