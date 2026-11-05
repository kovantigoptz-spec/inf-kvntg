import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { trpc } from "@/providers/trpc";
import { useAuth } from "@/lib/auth";
import type { PublicTask } from "@/components/TaskCard";
import { HtmlContent } from "@/components/TaskCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StudentTableInput } from "@/components/TableEditor";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Paperclip, Flag, CheckCircle2, XCircle, MinusCircle, ChevronLeft, ChevronRight, Timer, Hourglass } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SolutionUpload, type UploadedFile } from "@/components/SolutionUpload";
import { DrawingOverlay } from "@/components/DrawingOverlay";

// Длительность экзамена — 150 минут
const EXAM_SECONDS = 150 * 60;

type AnswerValue =
  | { type: "int"; value: string }
  | { type: "string"; value: string }
  | { type: "table"; value: string[][] };

type TaskResult = { status: "correct" | "wrong" | "empty" };

function isEmptyAnswer(a: AnswerValue | undefined): boolean {
  if (!a) return true;
  if (a.type === "table") return !a.value.some((r) => r.some((c) => c.trim() !== ""));
  return !a.value.trim();
}

function formatAnswer(a: AnswerValue | undefined): string {
  if (!a) return "";
  if (a.type === "table") return a.value.map((r) => r.join(" ")).join("\n").trim();
  return a.value.trim();
}

export default function VariantTake() {
  const { id } = useParams<{ id: string }>();
  const variantId = Number(id);
  const query = trpc.variants.byId.useQuery({ id: variantId }, { enabled: Boolean(id) });
  const { student } = useAuth();
  const submitAttempt = trpc.variants.submitAttempt.useMutation();

  const [answers, setAnswers] = useState<Record<number, AnswerValue>>({});
  const [files, setFiles] = useState<Record<number, UploadedFile[]>>({});
  const [results, setResults] = useState<TaskResult[] | null>(null);
  const [submitInfo, setSubmitInfo] = useState<{ status: "submitted" | "graded"; score: number; total: number; grade: number | null } | null>(null);
  const [current, setCurrent] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(EXAM_SECONDS);
  const finishedRef = useRef(false);

  const data = query.data;
  const tasks = useMemo(() => data?.tasks ?? [], [data]);

  const reviewQuery = trpc.variants.review.useQuery(
    { id: variantId },
    { enabled: results !== null },
  );

  const setAnswer = (taskId: number, a: AnswerValue) =>
    setAnswers((prev) => ({ ...prev, [taskId]: a }));

  // Развёрнутое задание считается выполненным, когда прикреплён файл
  const isTaskDone = (t: PublicTask) =>
    t.isExtended ? (files[t.id]?.length ?? 0) > 0 : !isEmptyAnswer(answers[t.id]);
  const answeredCount = tasks.filter(isTaskDone).length;

  const goTo = (i: number) => setCurrent(Math.max(0, Math.min(tasks.length - 1, i)));

  const saveAndNext = () => {
    // переходим к следующему неотвеченному заданию, если оно есть
    for (let k = 1; k <= tasks.length; k++) {
      const j = (current + k) % tasks.length;
      if (!isTaskDone(tasks[j])) {
        goTo(j);
        return;
      }
    }
    goTo(current + 1);
  };

  const finish = async () => {
    if (!data || finishedRef.current) return;
    finishedRef.current = true;
    setChecking(true);
    setCheckError("");
    setConfirmOpen(false);
    try {
      const settled = await Promise.all(
        tasks.map(async (t) => {
          // Задания с развёрнутым ответом не проверяются автоматически —
          // ученик прикрепляет файл, балл выставляет администратор
          if (t.isExtended) return { status: "empty" as const };
          const a = answers[t.id];
          if (isEmptyAnswer(a)) return { status: "empty" as const };
          const answer =
            a.type === "table"
              ? { type: "table" as const, value: { rows: a.value.length, cols: a.value[0]?.length ?? 0, cells: a.value } }
              : a;
          const res = await trpcQueryCheck(t.number, answer);
          return { status: res.result === "correct" ? ("correct" as const) : ("wrong" as const) };
        }),
      );
      setResults(settled);
      // Отправляем ответы и файлы: итоговый балл по варианту выставит система
      // после проверки администратором заданий с развёрнутым ответом
      if (student) {
        const flatFiles = Object.entries(files).flatMap(([taskId, fs]) =>
          fs.map((f) => ({ taskId: Number(taskId), key: f.key, name: f.name, size: f.size })),
        );
        submitAttempt
          .mutateAsync({
            variantId,
            results: tasks.map((t, i) => ({ taskId: t.id, status: settled[i].status })),
            files: flatFiles,
          })
          .then((res) => setSubmitInfo({ status: res.status, score: res.score, total: res.total, grade: res.grade }))
          .catch(() => { /* статистика не сохранилась — не блокируем показ результата */ });
      }
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : "Не удалось проверить ответы");
    } finally {
      setChecking(false);
    }
  };

  // Таймер экзамена: обратный отсчёт 150 минут, по истечении — автозавершение
  useEffect(() => {
    if (results !== null || !data) return;
    const t = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          clearInterval(t);
          void finish();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, data]);

  if (query.isLoading) {
    return <div className="mx-auto max-w-3xl px-4 py-16 text-muted-foreground">Загрузка варианта…</div>;
  }
  if (query.isError || !data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="text-2xl font-bold">Вариант не найден</h1>
        <p className="mt-2 text-muted-foreground">
          Возможно, вариант был удалён.{" "}
          <Link to="/variants" className="text-primary underline underline-offset-2">К списку вариантов</Link>
        </p>
      </div>
    );
  }

  // ─── Экран результатов ───
  if (results) {
    return (
      <VariantResult
        name={data.name}
        variantId={variantId}
        tasks={tasks}
        answers={answers}
        results={results}
        review={reviewQuery.data?.tasks ?? null}
        submitInfo={submitInfo}
      />
    );
  }

  const task = tasks[current];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      {/* Верхняя панель */}
      <div className="glass flex flex-wrap items-center gap-3 rounded-3xl px-5 py-4 anim-in">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold sm:text-xl">{data.name}</h1>
          {data.description && <p className="truncate text-sm text-muted-foreground">{data.description}</p>}
        </div>
        <div
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold tabular-nums ${
            secondsLeft <= 600
              ? "border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400"
              : "border-border/60 text-foreground"
          }`}
          role="timer"
          aria-label={`Осталось времени: ${Math.floor(secondsLeft / 60)} минут ${secondsLeft % 60} секунд`}
        >
          <Timer className="h-4 w-4" aria-hidden />
          {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
        </div>
        <div className="text-sm font-semibold tabular-nums">
          Дано ответов <span className="text-primary">{answeredCount}/{tasks.length}</span>
        </div>
        <Button onClick={() => setConfirmOpen(true)} disabled={checking}>
          <Flag className="h-4 w-4 mr-1" aria-hidden />
          Завершить экзамен
        </Button>
      </div>

      {/* Мобильная лента номеров */}
      <div className="glass sticky top-0 z-20 -mx-4 mt-4 flex gap-1.5 overflow-x-auto px-4 py-2 sm:hidden">
        {tasks.map((t, i) => {
          const answered = isTaskDone(t);
          const active = i === current;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => goTo(i)}
              aria-current={active}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-semibold transition-all duration-300 ${
                active
                  ? "bg-primary text-primary-foreground"
                  : answered
                    ? "bg-emerald-500 text-white"
                    : "bg-background/70 text-muted-foreground"
              }`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row">
        {/* Боковая панель с номерами заданий */}
        <aside className="glass hidden w-32 shrink-0 self-start rounded-3xl p-3 sm:block lg:w-36">
          <div className="grid grid-cols-4 gap-1.5">
            {tasks.map((t, i) => {
              const answered = isTaskDone(t);
              const active = i === current;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => goTo(i)}
                  aria-label={`Задание ${i + 1}`}
                  aria-current={active}
                  className={`flex aspect-square items-center justify-center rounded-xl text-sm font-semibold transition-all duration-300 ${
                    active
                      ? answered
                        ? "bg-emerald-500 text-white shadow-[0_0_0_2px_hsl(var(--background)),0_0_0_4px_hsl(160_84%_39%)]"
                        : "bg-primary text-primary-foreground shadow-[0_0_0_2px_hsl(var(--background)),0_0_0_4px_hsl(var(--primary))]"
                      : answered
                        ? "bg-emerald-500 text-white hover:brightness-110"
                        : "bg-background/70 text-muted-foreground hover:bg-background hover:text-foreground"
                  }`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Текущее задание */}
        <div className="min-w-0 flex-1">
          <div className="glass rounded-3xl p-5 anim-in sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="text-lg font-bold sm:text-xl">
                Задание {current + 1} <span className="font-semibold text-muted-foreground">(№{task.number}).</span>
                {task.isExtended && (
                  <Badge className="ml-2 bg-amber-600 hover:bg-amber-600 align-middle">Развёрнутый ответ</Badge>
                )}
              </p>
              {/* Режим рисования: при переходе к новому заданию холст очищается */}
              <DrawingOverlay clearToken={current} />
            </div>
            {task.title && <p className="mt-1 font-semibold">{task.title}</p>}
            <div className="mt-3">
              <HtmlContent html={task.condition} />
            </div>
            {task.attachments.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2" aria-label="Прикреплённые файлы">
                {task.attachments.map((a) => (
                  <li key={a.key}>
                    <a
                      href={`/api/files/${a.key}`}
                      download={a.name}
                      className="inline-flex max-w-full items-center gap-2 rounded-full glass px-3.5 py-1.5 text-sm font-medium text-primary transition-all duration-300 hover:brightness-105"
                    >
                      <Paperclip className="h-4 w-4 shrink-0" aria-hidden />
                      <span className="truncate">{a.name}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Панель ответа */}
          <div className="glass mt-4 rounded-3xl p-5 anim-in-1">
            {task.isExtended ? (
              <SolutionUpload
                files={files[task.id] ?? []}
                onChange={(fs) => setFiles((prev) => ({ ...prev, [task.id]: fs }))}
                label="Файл с выполненным заданием"
              />
            ) : (
            <>
            <p className="text-sm font-medium">Ваш ответ</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {task.answerType === "int" && (
                <Input
                  value={answers[task.id]?.type === "int" ? answers[task.id].value as string : ""}
                  onChange={(e) => setAnswer(task.id, { type: "int", value: e.target.value })}
                  inputMode="numeric"
                  className="max-w-xs"
                  placeholder="Целое число"
                  aria-label={`Ответ на задание ${current + 1} — целое число`}
                />
              )}
              {task.answerType === "string" && (
                <Input
                  value={answers[task.id]?.type === "string" ? answers[task.id].value as string : ""}
                  onChange={(e) => setAnswer(task.id, { type: "string", value: e.target.value })}
                  className="max-w-xs"
                  placeholder="Строка символов"
                  aria-label={`Ответ на задание ${current + 1} — строка символов`}
                />
              )}
              {task.answerType === "table" && task.tableShape && (
                <StudentTableInput
                  rows={task.tableShape.rows}
                  cols={task.tableShape.cols}
                  value={
                    answers[task.id]?.type === "table"
                      ? answers[task.id].value as string[][]
                      : Array.from({ length: task.tableShape.rows }, () => Array<string>(task.tableShape!.cols).fill(""))
                  }
                  onChange={(v) => setAnswer(task.id, { type: "table", value: v })}
                />
              )}
              <Button onClick={saveAndNext}>
                Сохранить ответ
              </Button>
            </div>
            {checkError && <p className="mt-2 text-sm font-medium text-red-700 dark:text-red-400" role="alert">{checkError}</p>}
            </>
            )}
          </div>

          {/* Навигация */}
          <div className="mt-4 flex items-center justify-between">
            <Button variant="outline" onClick={() => goTo(current - 1)} disabled={current === 0} aria-label="Предыдущее задание">
              <ChevronLeft className="h-4 w-4 mr-1" aria-hidden />
              Назад
            </Button>
            <span className="text-sm font-medium text-muted-foreground tabular-nums">
              {current + 1} из {tasks.length}
            </span>
            <Button variant="outline" onClick={() => goTo(current + 1)} disabled={current === tasks.length - 1} aria-label="Следующее задание">
              Далее
              <ChevronRight className="h-4 w-4 ml-1" aria-hidden />
            </Button>
          </div>
        </div>
      </div>

      {/* Подтверждение завершения */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md">
          <DialogHeader>
            <DialogTitle>Завершить экзамен?</DialogTitle>
            <DialogDescription>
              Выполнено {answeredCount} из {tasks.length}.
              {answeredCount < tasks.length && " Невыполненные задания будут засчитаны как неверные."}{" "}
              Ответы и файлы будут отправлены на проверку.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Продолжить экзамен</Button>
            <Button onClick={() => void finish()} disabled={checking}>
              {checking ? "Проверка…" : "Завершить экзамен"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Экран результатов — как в бланке КЕГЭ
function VariantResult({
  name,
  variantId,
  tasks,
  answers,
  results,
  review,
  submitInfo,
}: {
  name: string;
  variantId: number;
  tasks: PublicTask[];
  answers: Record<number, AnswerValue>;
  results: TaskResult[];
  review: { id: number; number: number; display: string; isExtended: boolean }[] | null;
  submitInfo: { status: "submitted" | "graded"; score: number; total: number; grade: number | null } | null;
}) {
  // Если администратор уже выставил баллы — показываем итоговый результат
  const myAttemptQuery = trpc.variants.myAttempt.useQuery({ variantId });
  const graded = myAttemptQuery.data?.status === "graded" ? myAttemptQuery.data : null;
  const answered = tasks.filter((t, i) => (t.isExtended ? results[i].status !== "empty" || false : results[i].status !== "empty")).length;
  const autoEarned = results.reduce((acc, r, i) => (r.status === "correct" ? acc + tasks[i].score : acc), 0);
  const earned = graded ? graded.score : submitInfo?.status === "submitted" ? submitInfo.score : autoEarned;
  const grade = graded ? graded.grade : submitInfo?.status === "graded" ? submitInfo.grade : null;
  const total = tasks.reduce((acc, t) => acc + t.score, 0);
  const correctById = new Map((review ?? []).map((r) => [r.id, r.display]));
  const extendedIds = new Set((review ?? []).filter((r) => r.isExtended).map((r) => r.id));
  const hasExtended = tasks.some((t) => t.isExtended);
  const gradedByTask = new Map((graded?.tasks ?? []).map((t) => [t.taskId, t.score]));

  const columns: { tasks: { t: PublicTask; i: number }[] }[] = [];
  const perCol = Math.ceil(tasks.length / 2);
  for (let c = 0; c < 2; c++) {
    columns.push({
      tasks: tasks
        .map((t, i) => ({ t, i }))
        .slice(c * perCol, (c + 1) * perCol),
    });
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="glass rounded-3xl p-6 text-center anim-in sm:p-8">
        <h1 className="text-2xl font-bold">{name}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Дано ответов <span className="font-semibold text-foreground">{answered}/{tasks.length}</span>
        </p>
        <p className="mt-4 text-5xl font-bold tabular-nums">
          {earned}<span className="text-2xl font-semibold text-muted-foreground">/{total}</span>
        </p>
        <p className="mt-1 text-sm text-muted-foreground">баллов</p>
        {grade !== null && (
          <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-4 py-1.5 text-lg font-semibold text-primary">
            Оценка: {grade}
          </p>
        )}
        {hasExtended && (
          <div
            className={`mx-auto mt-4 flex max-w-lg items-start gap-2 rounded-2xl border px-4 py-3 text-sm ${
              graded
                ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300"
            }`}
            role="status"
          >
            <Hourglass className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              {graded
                ? "Задания с развёрнутым ответом проверены администратором. Балл выше — итоговый по варианту."
                : "Задания с развёрнутым ответом отправлены на проверку. Итоговый балл по варианту выставит администратор — результат появится в личном кабинете."}
            </span>
          </div>
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {columns.map((col, ci) => (
          <div key={ci} className="glass overflow-hidden rounded-3xl anim-in-1">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/60 text-muted-foreground">
                  <th className="px-3 py-2.5 text-left font-semibold">№</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Балл</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Ваш ответ</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Правильный ответ</th>
                </tr>
              </thead>
              <tbody>
                {col.tasks.map(({ t, i }) => {
                  const r = results[i];
                  const yours = formatAnswer(answers[t.id]);
                  const isExt = extendedIds.has(t.id) || t.isExtended;
                  const gradedScore = gradedByTask.get(t.id);
                  return (
                    <tr key={t.id} className="border-b border-border/40 last:border-0">
                      <td className="px-3 py-2 font-mono">{i + 1}</td>
                      <td className="px-3 py-2 text-center font-mono">
                        {isExt ? (
                          graded ? (
                            gradedScore ?? 0
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                              <Hourglass className="h-3.5 w-3.5" aria-hidden /> проверка
                            </span>
                          )
                        ) : r?.status === "correct" ? (
                          t.score
                        ) : (
                          0
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span className="inline-flex items-start gap-1.5">
                          {isExt ? (
                            <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                          ) : r?.status === "correct" ? (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                          ) : r?.status === "wrong" ? (
                            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
                          ) : (
                            <MinusCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                          )}
                          <span className="whitespace-pre-line break-words">{isExt ? "файл отправлен" : yours || "—"}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2 whitespace-pre-line break-words font-mono text-muted-foreground">
                        {isExt ? "—" : (correctById.get(t.id) ?? "—")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button asChild size="lg">
          <Link to="/variants">К списку вариантов</Link>
        </Button>
      </div>
    </div>
  );
}

// Проверка ответа через общую серверную процедуру (правильный ответ не покидает сервер)
async function trpcQueryCheck(
  number: number,
  answer: { type: "int"; value: string } | { type: "string"; value: string } | { type: "table"; value: { rows: number; cols: number; cells: string[][] } },
): Promise<{ result: "correct" | "wrong" | "empty" }> {
  const res = await fetch("/api/trpc/tasks.checkAnswer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ json: { number, answer } }),
  });
  const body = await res.json();
  if (!res.ok) {
    const msg = body?.error?.json?.message ?? "Не удалось проверить ответ";
    throw new Error(typeof msg === "string" ? msg : "Не удалось проверить ответ");
  }
  return body.result.data.json;
}
