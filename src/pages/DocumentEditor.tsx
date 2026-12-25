import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, Send, Save, CheckCircle2, Download } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DocumentTextEditor } from "@/components/DocumentTextEditor";

// Страница работы над документом: черновик можно сохранять и редактировать,
// при отправке на проверку сервер генерирует .docx и документ блокируется.
export default function DocumentEditor() {
  const { id } = useParams<{ id: string }>();
  const docId = Number(id);
  const utils = trpc.useUtils();

  const docQuery = trpc.documents.get.useQuery({ id: docId }, { enabled: Number.isFinite(docId) && docId > 0 });
  const saveMutation = trpc.documents.save.useMutation();
  const submitMutation = trpc.documents.submit.useMutation();

  const [title, setTitle] = useState("");
  const [content, setContent] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [stats, setStats] = useState({ words: 0, chars: 0 });
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const loaded = useRef(false);

  const doc = docQuery.data;
  const submitted = doc?.status === "submitted";

  // Первичная загрузка содержимого
  useEffect(() => {
    if (doc && !loaded.current) {
      loaded.current = true;
      setTitle(doc.title);
      setContent(doc.content);
    }
  }, [doc]);

  const doSave = async (): Promise<boolean> => {
    if (!content) return false;
    setError("");
    try {
      await saveMutation.mutateAsync({ id: docId, title: title.trim() || "Документ без названия", content });
      setDirty(false);
      setSavedAt(new Date());
      await utils.documents.my.invalidate();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить документ");
      return false;
    }
  };

  const doSubmit = async () => {
    if (!content) return;
    setError("");
    try {
      await submitMutation.mutateAsync({ id: docId, title: title.trim() || "Документ без названия", content });
      setDirty(false);
      await utils.documents.get.invalidate({ id: docId });
      await utils.documents.my.invalidate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отправить документ");
    }
  };

  // Ctrl+S — сохранение черновика (стандарт текстовых редакторов)
  useEffect(() => {
    if (submitted) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void doSave();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, title, submitted]);

  if (docQuery.isLoading || content === null) {
    return <div className="mx-auto max-w-5xl px-4 py-16 text-muted-foreground">Загрузка документа…</div>;
  }
  if (docQuery.isError || !doc) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16">
        <p className="text-red-700" role="alert">Документ не найден или нет доступа.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/editor"><ArrowLeft className="h-4 w-4 mr-1" aria-hidden /> К моим документам</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/editor"><ArrowLeft className="h-4 w-4 mr-1" aria-hidden /> Все документы</Link>
        </Button>
        <Input
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setDirty(true);
          }}
          disabled={submitted}
          maxLength={255}
          aria-label="Название документа"
          className="max-w-xs font-medium"
          placeholder="Название документа"
        />
        {submitted ? (
          <>
            <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-sm text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Отправлен на проверку
            </span>
            <span className="text-sm text-muted-foreground">
              {doc.submittedAt ? `Отправлен: ${new Date(doc.submittedAt).toLocaleString("ru-RU")}` : ""}
            </span>
            {doc.fileKey && (
              <Button asChild variant="outline" size="sm">
                <a href={`/api/files/${doc.fileKey}`} download>
                  <Download className="h-4 w-4 mr-1" aria-hidden /> Скачать .docx
                </a>
              </Button>
            )}
          </>
        ) : (
          <>
            <Button variant="outline" size="sm" onClick={() => void doSave()} disabled={saveMutation.isPending || !dirty}>
              <Save className="h-4 w-4 mr-1" aria-hidden />
              {saveMutation.isPending ? "Сохранение…" : "Сохранить"}
            </Button>
            <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={submitMutation.isPending || !dirty && stats.words === 0}>
              <Send className="h-4 w-4 mr-1" aria-hidden /> Отправить на проверку
            </Button>
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {saveMutation.isPending
                ? "Сохранение…"
                : dirty
                  ? "Есть несохранённые изменения"
                  : savedAt
                    ? `Сохранено ${savedAt.toLocaleTimeString("ru-RU")}`
                    : ""}
            </span>
          </>
        )}
      </div>

      {error && <p className="mb-3 text-sm text-red-700" role="alert">{error}</p>}
      {submitMutation.isPending && (
        <p className="mb-3 text-sm text-muted-foreground">Формируется .docx-файл и прикрепляется к заданию…</p>
      )}

      <DocumentTextEditor
        value={content}
        editable={!submitted}
        onChange={(json) => {
          setContent(json);
          setDirty(true);
        }}
        onStats={setStats}
      />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-sm text-muted-foreground">
        <span aria-live="polite">Слов: {stats.words} · Знаков (без пробелов): {stats.chars}</span>
        {submitted && <span>Документ доступен преподавателю для проверки.</span>}
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Отправить документ на проверку?</AlertDialogTitle>
            <AlertDialogDescription>
              Документ будет сохранён в формате .docx и прикреплён к заданию. После отправки
              редактирование станет недоступно — преподаватель получит именно эту версию.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={() => void doSubmit()}>Отправить</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
