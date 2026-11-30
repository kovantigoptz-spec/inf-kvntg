import { useEffect, useRef, useState } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { withVisibleSpaces } from "../lib/latexSpace";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DifficultyBadge } from "./DifficultyBadge";
import { DrawingOverlay } from "./DrawingOverlay";
import { StudentTableInput } from "./TableEditor";
import { trpc } from "@/providers/trpc";
import { sanitizeHtml, looksLikeHtml } from "../../contracts/sanitize";
import { Pencil, Trash2, ChevronDown, XCircle, Paperclip, SkipForward } from "lucide-react";

export type PublicTask = {
  id: number;
  number: number;
  title: string | null;
  condition: string;
  topicId: number;
  difficulty: "easy" | "medium" | "hard";
  answerType: "int" | "string" | "table";
  score: number;
  isExtended: boolean;
  hasSolution: boolean;
  solution: string | null;
  tableShape: { rows: number; cols: number } | null;
  attachments: { key: string; name: string; size: number }[];
};

// Условие и решение — HTML из редактора; старые задания хранили plain text.
// Формулы (<span data-latex>) рендерим KaTeX после вставки HTML.
export function HtmlContent({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const isHtml = looksLikeHtml(html);

  useEffect(() => {
    if (!isHtml || !ref.current) return;
    const els = Array.from(ref.current.querySelectorAll<HTMLElement>("span[data-latex]"));
    for (const el of els) {
      if (el.getAttribute("data-rendered")) continue;
      try {
        katex.render(withVisibleSpaces(el.getAttribute("data-latex") ?? ""), el, { throwOnError: false });
        el.setAttribute("data-rendered", "1");
      } catch {
        /* оставляем исходный текст */
      }
    }
    // Скролл-режим — только для реально непомещающихся формул. Inline-элемент
    // сам не накапливает scrollable overflow (он уходит на уровень выше), поэтому
    // меряем факт: правый край формулы vs правый край контейнера условия.
    // Запас 4px — отрисованный хвост индексов KaTeX выпирает за layout-ширину
    // на ~2px (у vlist margin-right отрицательный).
    const root = ref.current;
    const refresh = () => {
      const limit = root.getBoundingClientRect().right - 4;
      for (const el of els) {
        el.classList.toggle("math-scroll", el.getBoundingClientRect().right > limit);
      }
    };
    refresh();
    document.fonts?.ready.then(refresh).catch(() => {});
  }, [html, isHtml]);

  if (isHtml) {
    return (
      <div
        ref={ref}
        className="task-html"
        // содержимое предварительно очищено на сервере (DOMPurify) и повторно здесь
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }}
      />
    );
  }
  return <p className="whitespace-pre-wrap leading-relaxed">{html}</p>;
}

type CheckState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "correct" }
  | { status: "wrong" }
  | { status: "error"; message: string };

export function TaskCard({
  task,
  topicName,
  isAdmin,
  onEdit,
  onDelete,
  drawable = false,
  onCorrect,
  onSkip,
  hideSolution = false,
}: {
  task: PublicTask;
  topicName: string;
  isAdmin: boolean;
  onEdit?: (task: PublicTask) => void;
  onDelete?: (task: PublicTask) => void;
  /** Кнопка режима рисования поверх карточки (база заданий, вариант) */
  drawable?: boolean;
  /** Вызывается при верном ответе (режим «Тренажёр») */
  onCorrect?: () => void;
  /** Если передан, после трёх неверных попыток появляется кнопка «Пропустить задачу» */
  onSkip?: () => void;
  /** Скрыть кнопку «Посмотреть решение» (режим «Тренажёр») */
  hideSolution?: boolean;
}) {
  const [intAnswer, setIntAnswer] = useState("");
  const [strAnswer, setStrAnswer] = useState("");
  const [tableCells, setTableCells] = useState<string[][]>(() =>
    Array.from({ length: task.tableShape?.rows ?? 1 }, () => Array(task.tableShape?.cols ?? 1).fill("")),
  );
  const [check, setCheck] = useState<CheckState>({ status: "idle" });
  const [wrongAttempts, setWrongAttempts] = useState(0);
  const [solutionOpen, setSolutionOpen] = useState(false);

  const checkMutation = trpc.tasks.checkAnswer.useMutation();

  // Подсветка поля ответа: зелёная при верном ответе, красная при неверном.
  // Поля ввода перекрашиваются через data-answer (стили в index.css перебивают
  // «стеклянную» рамку с !important), обёртка таблицы — через классы.
  const answerBorder =
    check.status === "correct"
      ? "border-emerald-500 ring-1 ring-emerald-500/30"
      : check.status === "wrong"
        ? "border-red-500 ring-1 ring-red-500/30"
        : "";
  const answerState =
    check.status === "correct" ? "correct" : check.status === "wrong" ? "wrong" : undefined;

  // Решение открывается после трёх неверных попыток (или сразу у администратора)
  const solutionAllowed =
    task.isExtended || isAdmin || wrongAttempts >= 3 || check.status === "correct";
  const attemptsLeft = Math.max(0, 3 - wrongAttempts);

  const doCheck = async () => {
    setCheck({ status: "checking" });
    try {
      let answer;
      if (task.answerType === "int") {
        if (!intAnswer.trim()) {
          setCheck({ status: "error", message: "Введите ответ" });
          return;
        }
        answer = { type: "int" as const, value: intAnswer };
      } else if (task.answerType === "string") {
        if (!strAnswer.trim()) {
          setCheck({ status: "error", message: "Введите ответ" });
          return;
        }
        answer = { type: "string" as const, value: strAnswer };
      } else {
        const rows = task.tableShape?.rows ?? 0;
        const cols = task.tableShape?.cols ?? 0;
        if (!tableCells.some((r) => r.some((c) => c.trim() !== ""))) {
          setCheck({ status: "error", message: "Введите ответ" });
          return;
        }
        answer = { type: "table" as const, value: { rows, cols, cells: tableCells } };
      }
      const res = await checkMutation.mutateAsync({ number: task.number, answer });
      if (res.result === "correct") {
        setCheck({ status: "correct" });
        onCorrect?.();
      }
      else if (res.result === "empty") setCheck({ status: "error", message: "Введите ответ" });
      else {
        setCheck({ status: "wrong" });
        setWrongAttempts((w) => w + 1);
      }
    } catch (e) {
      setCheck({
        status: "error",
        message: e instanceof Error ? e.message : "Не удалось проверить ответ",
      });
    }
  };

  return (
    <Card className="anim-in">
      <CardContent className="pt-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="font-mono text-sm">
            Задание № {task.number}
          </Badge>
          <Badge variant="outline" className="whitespace-normal max-w-full text-left">{topicName}</Badge>
          <DifficultyBadge difficulty={task.difficulty} />
          <Badge variant={task.isExtended ? "default" : "outline"} className={task.isExtended ? "bg-amber-600 hover:bg-amber-600" : ""}>
            {task.isExtended ? "Развёрнутый ответ" : "Краткий ответ"}
          </Badge>
          <span className="flex-1" />
          {drawable && <DrawingOverlay />}
          {isAdmin && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => onEdit?.(task)}>
                <Pencil className="h-4 w-4 mr-1" aria-hidden /> Редактировать
              </Button>
              <Button variant="destructive" size="sm" onClick={() => onDelete?.(task)}>
                <Trash2 className="h-4 w-4 mr-1" aria-hidden /> Удалить
              </Button>
            </div>
          )}
        </div>

        {task.title && <h3 className="font-semibold text-lg">{task.title}</h3>}

        <HtmlContent html={task.condition} />

        {task.attachments.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Прикреплённые файлы">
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
          <div className="rounded-2xl bg-muted px-4 py-3 text-sm leading-relaxed text-muted-foreground">
            Задание с развёрнутым ответом: результат проверяет администратор. Ответ вводится в
            составе домашнего задания или варианта — прикрепите файл с выполненным заданием.
          </div>
        ) : (
        <div className="space-y-2">
          <p className="text-sm font-medium">Ваш ответ</p>
          {task.answerType === "int" && (
            <Input
              value={intAnswer}
              onChange={(e) => {
                setIntAnswer(e.target.value);
                setCheck({ status: "idle" });
              }}
              inputMode="numeric"
              className="max-w-xs"
              data-answer={answerState}
              placeholder="Целое число"
              aria-label="Ответ — целое число"
              aria-invalid={check.status === "wrong"}
            />
          )}
          {task.answerType === "string" && (
            <Input
              value={strAnswer}
              onChange={(e) => {
                setStrAnswer(e.target.value);
                setCheck({ status: "idle" });
              }}
              className="max-w-xs"
              data-answer={answerState}
              placeholder="Строка символов"
              aria-label="Ответ — строка символов"
              aria-invalid={check.status === "wrong"}
            />
          )}
          {task.answerType === "table" && task.tableShape && (
            <div className={`inline-block max-w-full overflow-x-auto rounded-2xl p-1 ${answerBorder}`}>
              <StudentTableInput
                rows={task.tableShape.rows}
                cols={task.tableShape.cols}
                value={tableCells}
                answerState={answerState}
                onChange={(v) => {
                  setTableCells(v);
                  setCheck({ status: "idle" });
                }}
              />
            </div>
          )}
        </div>
        )}

        {hideSolution ? (
          !task.isExtended && (
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={doCheck} disabled={check.status === "checking"}>
                {check.status === "checking" ? "Проверка…" : "Проверить ответ"}
              </Button>
              {onSkip && wrongAttempts >= 3 && check.status !== "correct" && (
                <Button variant="outline" onClick={onSkip}>
                  <SkipForward className="h-4 w-4 mr-1" aria-hidden /> Пропустить задачу
                </Button>
              )}
            </div>
          )
        ) : (
        <Collapsible open={solutionOpen} onOpenChange={setSolutionOpen}>
          <div className="flex flex-wrap items-center gap-3">
            {!task.isExtended && (
              <Button onClick={doCheck} disabled={check.status === "checking"}>
                {check.status === "checking" ? "Проверка…" : "Проверить ответ"}
              </Button>
            )}
            {onSkip && wrongAttempts >= 3 && check.status !== "correct" && (
              <Button variant="outline" onClick={onSkip}>
                <SkipForward className="h-4 w-4 mr-1" aria-hidden /> Пропустить задачу
              </Button>
            )}
            <CollapsibleTrigger asChild>
              <Button variant="outline" disabled={!solutionAllowed}>
                <ChevronDown
                  className={`h-4 w-4 mr-1 transition-transform duration-300 ${solutionOpen ? "rotate-180" : ""}`}
                  aria-hidden
                />
                {solutionOpen ? "Скрыть решение" : "Посмотреть решение"}
              </Button>
            </CollapsibleTrigger>
            {!solutionAllowed && (
              <span className="text-sm text-muted-foreground" role="note">
                До открытия решения осталось попыток: {attemptsLeft}
              </span>
            )}
          </div>
          <CollapsibleContent className="pt-3">
            <div className="rounded-2xl bg-muted p-4 text-sm leading-relaxed">
              {task.hasSolution && task.solution ? (
                <HtmlContent html={task.solution} />
              ) : (
                <p className="text-muted-foreground">
                  Решение для этого задания пока не добавлено.
                </p>
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>
        )}

        {check.status === "error" && (
          <div className="flex items-center gap-2 text-amber-700 font-medium" role="alert">
            <XCircle className="h-5 w-5" aria-hidden /> {check.message}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
