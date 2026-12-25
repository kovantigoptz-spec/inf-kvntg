import { Link } from "react-router";
import { FilePlus2, FileText, PenLine } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { Input } from "@/components/ui/input";

// Текстовый редактор (практическое задание «набор и форматирование текста»):
// список документов ученика с созданием новых и переходом к редактированию.
export default function Editor() {
  const utils = trpc.useUtils();
  const myQuery = trpc.documents.my.useQuery();
  const createMutation = trpc.documents.create.useMutation();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");

  const create = async () => {
    setError("");
    const name = title.trim() || "Документ без названия";
    try {
      const { id } = await createMutation.mutateAsync({ title: name });
      await utils.documents.my.invalidate();
      window.location.href = `/editor/${id}`;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось создать документ");
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="flex items-center gap-2 text-3xl font-bold">
        <PenLine className="h-7 w-7 text-primary" aria-hidden /> Текстовый редактор
      </h1>
      <p className="mt-2 text-muted-foreground">
        Набирайте и форматируйте тексты как в LibreOffice Writer. При отправке на проверку
        документ сохраняется в формате .docx и попадает к преподавателю.
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {creating ? (
          <form
            className="flex w-full max-w-md flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Название документа"
              maxLength={255}
              className="flex-1"
              aria-label="Название документа"
            />
            <Button type="submit" size="sm" disabled={createMutation.isPending}>
              Создать
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setCreating(false)}>
              Отмена
            </Button>
          </form>
        ) : (
          <Button onClick={() => setCreating(true)}>
            <FilePlus2 className="h-4 w-4 mr-1" aria-hidden /> Новый документ
          </Button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}

      {myQuery.isLoading ? (
        <p className="mt-8 text-muted-foreground">Загрузка документов…</p>
      ) : myQuery.isError ? (
        <p className="mt-8 text-red-700" role="alert">Не удалось загрузить документы. Попробуйте позже.</p>
      ) : (myQuery.data ?? []).length === 0 ? (
        <div className="mt-6 rounded-3xl border bg-card p-6 text-muted-foreground snow-cap">
          Документов пока нет. Создайте первый — он появится здесь и в личном кабинете преподавателя
          после отправки на проверку.
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {(myQuery.data ?? []).map((d) => (
            <div key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-4 snow-cap">
              <FileText className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0 flex-1 basis-40">
                <div className="font-medium truncate">{d.title}</div>
                <div className="text-sm text-muted-foreground">
                  Изменён: {new Date(d.updatedAt).toLocaleString("ru-RU")}
                </div>
              </div>
              {d.status === "submitted" ? (
                <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-emerald-600 dark:text-emerald-400">
                  Отправлен на проверку
                </span>
              ) : (
                <span className="text-sm shrink-0 rounded-full border px-2 py-0.5 text-amber-600 dark:text-amber-400">
                  Черновик
                </span>
              )}
              <Button asChild size="sm">
                <Link to={`/editor/${d.id}`}>{d.status === "submitted" ? "Открыть" : "Редактировать"}</Link>
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
