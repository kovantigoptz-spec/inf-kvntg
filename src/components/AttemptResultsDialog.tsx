import { Link } from "react-router";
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
  CheckCircle2, GraduationCap, Hourglass, MinusCircle, Paperclip, XCircle,
} from "lucide-react";

export const fmtDate = (d: Date | string, withTime = true) =>
  new Date(d).toLocaleString("ru-RU", withTime
    ? { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }
    : { day: "2-digit", month: "2-digit", year: "numeric" });

export type ResultRow = {
  position: number;
  number: number;
  title: string | null;
  maxScore: number;
  isExtended: boolean;
  earned: number | null;
  files: { key: string; name: string }[];
};

// Окно с баллами по каждому заданию и итогами работы
export function AttemptResultsDialog({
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
