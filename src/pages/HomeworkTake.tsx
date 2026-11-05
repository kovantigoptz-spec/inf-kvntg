import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { trpc } from "@/providers/trpc";
import { useAuth } from "@/lib/auth";
import type { PublicTask } from "@/components/TaskCard";
import { HtmlContent } from "@/components/TaskCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DifficultyBadge } from "@/components/DifficultyBadge";
import { StudentTableInput } from "@/components/TableEditor";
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
  TableFooter,
} from "@/components/ui/table";
import { Paperclip, Flag, CheckCircle2, XCircle, MinusCircle, ListChecks, Hourglass } from "lucide-react";
import { SolutionUpload, type UploadedFile } from "@/components/SolutionUpload";

type AnswerValue =
  | { type: "int"; value: string }
  | { type: "string"; value: string }
  | { type: "table"; value: string[][] };

type TaskResult = { status: "correct" | "wrong" | "empty" };

export default function HomeworkTake() {
  const { id } = useParams<{ id: string }>();
  const homeworkId = Number(id);
  const query = trpc.homeworks.byId.useQuery({ id: homeworkId }, { enabled: Boolean(id) });
  const { student } = useAuth();
  const saveAttempt = trpc.homeworks.saveAttempt.useMutation();

  const [answers, setAnswers] = useState<Record<number, AnswerValue>>({});
  const [files, setFiles] = useState<Record<number, UploadedFile[]>>({});
  const [results, setResults] = useState<TaskResult[] | null>(null);
  const [submitStatus, setSubmitStatus] = useState<{ status: "submitted" | "graded"; score: number; total: number } | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");

  const data = query.data;
  const tasks = useMemo(() => data?.tasks ?? [], [data]);

  const setAnswer = (taskId: number, a: AnswerValue) =>
    setAnswers((prev) => ({ ...prev, [taskId]: a }));

  const finish = async () => {
    if (!data) return;
    setChecking(true);
    setCheckError("");
    try {
      const settled = await Promise.all(
        tasks.map(async (t) => {
          // Задания с развёрнутым ответом не проверяются автоматически —
          // ученик прикрепляет файл, балл выставляет администратор
          if (t.isExtended) return { status: "empty" as const };
          const a = answers[t.id];
          if (!a || (a.type !== "table" && !a.value.trim()) || (a.type === "table" && !a.value.some((r) => r.some((c) => c.trim() !== "")))) {
            return { status: "empty" as const };
          }
          const answer =
            a.type === "table"
              ? { type: "table" as const, value: { rows: a.value.length, cols: a.value[0]?.length ?? 0, cells: a.value } }
              : a;
          const res = await trpcQueryCheck(t.number, answer);
          return { status: res.result === "correct" ? ("correct" as const) : ("wrong" as const) };
        }),
      );
      setResults(settled);
      setFinishOpen(true);
      // Отправляем результат: краткие задания — автоподсчёт, развёрнутые — файлы на проверку
      if (student) {
        const flatFiles = Object.entries(files).flatMap(([taskId, fs]) =>
          fs.map((f) => ({ taskId: Number(taskId), key: f.key, name: f.name, size: f.size })),
        );
        saveAttempt
          .mutateAsync({
            homeworkId,
            results: tasks.map((t, i) => ({ taskId: t.id, status: settled[i].status })),
            files: flatFiles,
          })
          .then((res) => setSubmitStatus({ status: res.status, score: res.score, total: res.total }))
          .catch(() => { /* статистика не сохранилась — не блокируем показ результата */ });
        void query.refetch();
      }
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : "Не удалось проверить ответы");
    } finally {
      setChecking(false);
    }
  };

  if (query.isLoading) {
    return <div className="mx-auto max-w-3xl px-4 py-16 text-muted-foreground">Загрузка домашнего задания…</div>;
  }
  if (query.isError || !data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="text-2xl font-bold">Домашнее задание не найдено</h1>
        <p className="mt-2 text-muted-foreground">
          Возможно, задание было удалено или назначено другому ученику.{" "}
          <Link to="/dashboard" className="text-primary underline underline-offset-2">К личному кабинету</Link>
        </p>
      </div>
    );
  }

  const correctCount = results?.filter((r) => r.status === "correct").length ?? 0;
  // Баллы: сумма за верные ответы и сумма по всем заданиям варианта
  const earnedPoints = results
    ? results.reduce((acc, r, i) => (r.status === "correct" ? acc + tasks[i].score : acc), 0)
    : 0;
  const totalPoints = tasks.reduce((acc, t) => acc + t.score, 0);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Link to="/dashboard" className="text-sm text-primary underline underline-offset-2">← К личному кабинету</Link>
      <h1 className="mt-3 text-3xl font-bold">{data.name}</h1>
      {data.description && <p className="mt-2 text-muted-foreground">{data.description}</p>}
      <p className="mt-2 text-sm text-muted-foreground">
        Заданий: {tasks.length}. Введите ответы и прикрепите файлы ко всем заданиям, затем нажмите «Завершить».
      </p>
      {data.myAttempt && (
        <div
          className={`mt-4 flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm ${
            data.myAttempt.status === "submitted"
              ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300"
              : "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300"
          }`}
          role="status"
        >
          <Hourglass className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            {data.myAttempt.status === "submitted" ? (
              <>Последняя отправка: <b>на проверке</b>. Баллы за задания с развёрнутым ответом выставит администратор.</>
            ) : (
              <>Последнее решение проверено: <b>{data.myAttempt.score} из {data.myAttempt.total} баллов</b>.</>
            )}
          </span>
        </div>
      )}
      {data.myAttempt && (
        <div className="mt-4 overflow-hidden rounded-2xl border bg-card">
          <div className="border-b px-4 py-3 font-semibold">
            Итоговый результат: {data.myAttempt.score} из {data.myAttempt.total} баллов
            {data.myAttempt.status === "submitted" && (
              <span className="ml-2 inline-flex items-center rounded-full border border-amber-400 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                на проверке
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">№</TableHead>
                  <TableHead>Задание</TableHead>
                  <TableHead className="w-24 text-center">Макс.</TableHead>
                  <TableHead className="w-36">Балл</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tasks.map((t, i) => {
                  const r = data.myAttempt!.tasks.find((x) => x.taskId === t.id);
                  return (
                    <TableRow key={t.id}>
                      <TableCell className="font-mono text-sm">{i + 1}</TableCell>
                      <TableCell className="text-sm">
                        {t.isExtended && (
                          <span className="mr-1.5 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                            развёрнутый
                          </span>
                        )}
                        {t.title ?? `Задание базы № ${t.number}`}
                      </TableCell>
                      <TableCell className="text-center font-mono text-sm">{t.score}</TableCell>
                      <TableCell>
                        {t.isExtended ? (
                          r?.score !== null && r?.score !== undefined ? (
                            <span className="font-mono text-sm font-semibold">{r.score} из {t.score}</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-sm font-medium text-amber-700 dark:text-amber-400">
                              <Hourglass className="h-4 w-4" aria-hidden /> На проверке
                            </span>
                          )
                        ) : r?.correct ? (
                          <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-4 w-4" aria-hidden /> Верно ({r.score ?? t.score})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-sm font-medium text-red-700 dark:text-red-400">
                            <XCircle className="h-4 w-4" aria-hidden /> Неверно (0)
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
      <div className="mt-4">
        <Button onClick={() => void finish()} disabled={checking}>
          <Flag className="h-4 w-4 mr-1" aria-hidden />
          {checking ? "Проверка…" : "Завершить"}
        </Button>
      </div>

      <div className="mt-6 space-y-4">
        {tasks.map((t, i) => (
          <VariantTaskItem
            key={t.id}
            index={i}
            task={t}
            answer={answers[t.id]}
            onAnswer={(a) => setAnswer(t.id, a)}
            files={files[t.id] ?? []}
            onFiles={(fs) => setFiles((prev) => ({ ...prev, [t.id]: fs }))}
            result={results?.[i]}
          />
        ))}
      </div>

      <div className="mt-6 flex items-center gap-3">
        <Button onClick={() => void finish()} disabled={checking} size="lg">
          <Flag className="h-4 w-4 mr-1" aria-hidden />
          {checking ? "Проверка…" : "Завершить"}
        </Button>
        {checkError && <p className="text-sm text-red-700 font-medium" role="alert">{checkError}</p>}
      </div>

      <Dialog open={finishOpen} onOpenChange={setFinishOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ListChecks className="h-5 w-5" aria-hidden /> Результат домашнего задания
            </DialogTitle>
            <DialogDescription>
              «{data.name}» — верно {correctCount} из {tasks.length} заданий,{" "}
              {submitStatus?.status === "submitted" ? submitStatus.score : earnedPoints} из {totalPoints} баллов
              (без учёта заданий на проверке).
            </DialogDescription>
          </DialogHeader>
          {tasks.some((t) => t.isExtended) && (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300" role="status">
              <Hourglass className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                Задания с развёрнутым ответом отправлены на проверку. Итоговый балл выставит администратор —
                результат появится в личном кабинете.
              </span>
            </div>
          )}
          <div className="max-h-[60vh] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">№</TableHead>
                  <TableHead>Задание</TableHead>
                  <TableHead className="w-16 text-center">Баллы</TableHead>
                  <TableHead className="w-32">Результат</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tasks.map((t, i) => {
                  const r = results?.[i];
                  return (
                    <TableRow key={t.id}>
                      <TableCell className="font-mono text-sm">{i + 1}</TableCell>
                      <TableCell className="text-sm">
                        {t.title ?? `Задание базы № ${t.number}`}
                      </TableCell>
                      <TableCell className="text-center font-mono text-sm">{t.score}</TableCell>
                      <TableCell>
                        {t.isExtended ? (
                          <span className="inline-flex items-center gap-1 text-sm font-medium text-amber-700 dark:text-amber-400">
                            <Hourglass className="h-4 w-4" aria-hidden /> На проверке
                          </span>
                        ) : r?.status === "correct" ? (
                          <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-4 w-4" aria-hidden /> Верно
                          </span>
                        ) : r?.status === "wrong" ? (
                          <span className="inline-flex items-center gap-1 text-sm font-medium text-red-700 dark:text-red-400">
                            <XCircle className="h-4 w-4" aria-hidden /> Неверно
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground">
                            <MinusCircle className="h-4 w-4" aria-hidden /> Нет ответа
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2} className="font-semibold">Итого</TableCell>
                  <TableCell className="text-center font-mono font-semibold">{totalPoints}</TableCell>
                  <TableCell className="font-semibold">
                    {submitStatus?.status === "submitted" ? `${submitStatus.score} из ${submitStatus.total} (без проверяемых)` : `${earnedPoints} из ${totalPoints} баллов`}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button asChild>
              <Link to="/dashboard">К личному кабинету</Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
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

function VariantTaskItem({
  index,
  task,
  answer,
  onAnswer,
  files,
  onFiles,
  result,
}: {
  index: number;
  task: PublicTask;
  answer: AnswerValue | undefined;
  onAnswer: (a: AnswerValue) => void;
  files: UploadedFile[];
  onFiles: (files: UploadedFile[]) => void;
  result?: TaskResult;
}) {
  const rows = task.tableShape?.rows ?? 0;
  const cols = task.tableShape?.cols ?? 0;
  const tableValue: string[][] =
    answer?.type === "table"
      ? answer.value
      : Array.from({ length: rows }, () => Array<string>(cols).fill(""));

  // Проверка краткого ответа сразу на странице (правильный ответ не покидает сервер)
  const checkMutation = trpc.tasks.checkAnswer.useMutation();
  const [selfCheck, setSelfCheck] = useState<"idle" | "checking" | "correct" | "wrong" | "error">("idle");
  const doCheck = async () => {
    if (
      !answer ||
      (answer.type === "table" && !answer.value.some((r) => r.some((c) => c.trim() !== ""))) ||
      (answer.type !== "table" && !answer.value.trim())
    ) {
      setSelfCheck("error");
      return;
    }
    setSelfCheck("checking");
    try {
      const payload =
        answer.type === "table"
          ? { type: "table" as const, value: { rows: answer.value.length, cols: answer.value[0]?.length ?? 0, cells: answer.value } }
          : answer;
      const res = await checkMutation.mutateAsync({ number: task.number, answer: payload });
      setSelfCheck(res.result === "correct" ? "correct" : "wrong");
    } catch {
      setSelfCheck("error");
    }
  };

  return (
    <div className="rounded-3xl border bg-card p-5 anim-in">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary" className="font-mono text-sm">Задание {index + 1}</Badge>
        <Badge variant="outline" className="font-mono text-sm">{task.score} б.</Badge>
        <DifficultyBadge difficulty={task.difficulty} />
        {task.isExtended && (
          <Badge className="bg-amber-600 hover:bg-amber-600">Развёрнутый ответ</Badge>
        )}
        {result?.status === "correct" && (
          <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" aria-hidden /> Верно
          </span>
        )}
        {result?.status === "wrong" && (
          <span className="inline-flex items-center gap-1 text-sm font-medium text-red-700 dark:text-red-400">
            <XCircle className="h-4 w-4" aria-hidden /> Неверно
          </span>
        )}
        {result?.status === "empty" && (
          <span className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground">
            <MinusCircle className="h-4 w-4" aria-hidden /> Нет ответа
          </span>
        )}
      </div>
      {task.title && <h3 className="mt-3 font-semibold text-lg">{task.title}</h3>}
      <div className="mt-2">
        <HtmlContent html={task.condition} />
      </div>
      {task.attachments.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label="Прикреплённые файлы">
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
      {task.isExtended ? (
        <div className="mt-4">
          <SolutionUpload
            files={files}
            onChange={onFiles}
            disabled={result !== undefined}
            label="Файл с выполненным заданием"
          />
        </div>
      ) : (
      <div className="mt-4 space-y-2">
        <p className="text-sm font-medium">Ваш ответ</p>
        {task.answerType === "int" && (
          <Input
            value={answer?.type === "int" ? answer.value : ""}
            onChange={(e) => onAnswer({ type: "int", value: e.target.value })}
            inputMode="numeric"
            className="max-w-xs"
            placeholder="Целое число"
            aria-label={`Ответ на задание ${index + 1} — целое число`}
            disabled={result !== undefined}
          />
        )}
        {task.answerType === "string" && (
          <Input
            value={answer?.type === "string" ? answer.value : ""}
            onChange={(e) => onAnswer({ type: "string", value: e.target.value })}
            className="max-w-xs"
            placeholder="Строка символов"
            aria-label={`Ответ на задание ${index + 1} — строка символов`}
            disabled={result !== undefined}
          />
        )}
        {task.answerType === "table" && task.tableShape && (
          <StudentTableInput
            rows={rows}
            cols={cols}
            value={tableValue}
            onChange={(v) => onAnswer({ type: "table", value: v })}
          />
        )}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void doCheck()}
            disabled={selfCheck === "checking" || result !== undefined}
          >
            {selfCheck === "checking" ? "Проверка…" : "Проверить"}
          </Button>
          {selfCheck === "correct" && (
            <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400" role="status">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Верно
            </span>
          )}
          {selfCheck === "wrong" && (
            <span className="inline-flex items-center gap-1 text-sm font-medium text-red-700 dark:text-red-400" role="status">
              <XCircle className="h-4 w-4" aria-hidden /> Неверно
            </span>
          )}
          {selfCheck === "error" && (
            <span className="inline-flex items-center gap-1 text-sm font-medium text-amber-700 dark:text-amber-400" role="alert">
              Введите ответ
            </span>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
