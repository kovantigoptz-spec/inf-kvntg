import { useState } from "react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Pencil, Trash2 } from "lucide-react";

type Topic = { id: number; name: string; description: string | null; sortOrder: number; taskCount: number };

export default function AdminTopics() {
  const topicsQuery = trpc.topics.list.useQuery();
  const utils = trpc.useUtils();

  const [editing, setEditing] = useState<Topic | "new" | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  // Удаление: подтверждение + возможный перенос заданий
  const [deleting, setDeleting] = useState<Topic | null>(null);
  const [transferTo, setTransferTo] = useState<string>("");
  const [deleteError, setDeleteError] = useState("");

  const saveMutation = trpc.topics.create.useMutation({
    onSuccess: () => {
      setNotice("Тема успешно добавлена");
      closeForm();
      utils.topics.list.invalidate();
    },
    onError: (e) => setFormError(e.message),
  });
  const updateMutation = trpc.topics.update.useMutation({
    onSuccess: () => {
      setNotice("Изменения темы сохранены");
      closeForm();
      utils.topics.list.invalidate();
    },
    onError: (e) => setFormError(e.message),
  });
  const deleteMutation = trpc.topics.delete.useMutation({
    onSuccess: () => {
      setNotice("Тема успешно удалена");
      setDeleting(null);
      utils.topics.list.invalidate();
    },
    onError: (e) => setDeleteError(e.message),
  });

  const topics = topicsQuery.data ?? [];

  const openNew = () => {
    setEditing("new");
    setName("");
    setDescription("");
    setSortOrder(String(topics.length + 1));
    setFormError("");
  };
  const openEdit = (t: Topic) => {
    setEditing(t);
    setName(t.name);
    setDescription(t.description ?? "");
    setSortOrder(String(t.sortOrder));
    setFormError("");
  };
  const closeForm = () => setEditing(null);

  const save = async () => {
    setFormError("");
    const sort = Number(sortOrder);
    if (!Number.isInteger(sort) || sort < 0) {
      setFormError("Порядок отображения — неотрицательное целое число");
      return;
    }
    const input = { name: name.trim(), description: description.trim(), sortOrder: sort };
    if (editing === "new") {
      await saveMutation.mutateAsync(input);
    } else if (editing) {
      await updateMutation.mutateAsync({ id: editing.id, ...input });
    }
  };

  const confirmDelete = async () => {
    setDeleteError("");
    if (!deleting) return;
    await deleteMutation.mutateAsync({
      id: deleting.id,
      transferToId: transferTo && transferTo !== "none" ? Number(transferTo) : undefined,
    });
  };

  const others = topics.filter((t) => t.id !== deleting?.id);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold">Управление темами</h1>
          <p className="mt-1 text-muted-foreground">
            Добавляйте, редактируйте и удаляйте темы заданий.
          </p>
        </div>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4 mr-1" aria-hidden /> Добавить тему
        </Button>
      </div>

      {notice && (
        <p className="mt-4 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800" role="status">
          {notice}
        </p>
      )}

      <div className="mt-6 space-y-3">
        {topicsQuery.isLoading && <p className="text-muted-foreground">Загрузка…</p>}
        {topics.length === 0 && !topicsQuery.isLoading && (
          <p className="text-muted-foreground">Тем пока нет. Добавьте первую тему.</p>
        )}
        {topics.map((t) => (
          <div key={t.id} className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1 basis-40">
                <div className="font-medium">{t.name}</div>
                {t.description && (
                  <div className="text-sm text-muted-foreground truncate">{t.description}</div>
                )}
              </div>
              <span className="text-sm text-muted-foreground shrink-0">
                Порядок: {t.sortOrder} · Заданий: {t.taskCount}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => openEdit(t)}>
                <Pencil className="h-4 w-4 mr-1" aria-hidden /> Редактировать
              </Button>
              <Button variant="destructive" size="sm" onClick={() => { setDeleting(t); setTransferTo(""); setDeleteError(""); }}>
                <Trash2 className="h-4 w-4 mr-1" aria-hidden /> Удалить
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && closeForm()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Добавить тему" : "Редактировать тему"}</DialogTitle>
            <DialogDescription>
              Название обязательно. Новая тема сразу появится в базе заданий.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="topic-name">Название темы</Label>
              <Input id="topic-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-desc">Описание</Label>
              <Textarea id="topic-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="topic-order">Порядок отображения</Label>
              <Input id="topic-order" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} inputMode="numeric" />
            </div>
            {formError && <p className="text-sm text-red-700 font-medium" role="alert">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeForm}>Отмена</Button>
            <Button onClick={save} disabled={saveMutation.isPending || updateMutation.isPending}>
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Удалить тему «{deleting?.name}»?</DialogTitle>
            <DialogDescription>
              {deleting && deleting.taskCount > 0 ? (
                <>
                  К теме привязано заданий: {deleting.taskCount}. Выберите существующую тему,
                  в которую будут перенесены задания, или отмените удаление.
                </>
              ) : (
                "Тема не содержит заданий и будет удалена безвозвратно."
              )}
            </DialogDescription>
          </DialogHeader>
          {deleting && deleting.taskCount > 0 && (
            <div className="space-y-1.5 py-2">
              <Label htmlFor="transfer">Перенести задания в тему</Label>
              <Select value={transferTo} onValueChange={setTransferTo}>
                <SelectTrigger id="transfer" aria-label="Тема для переноса заданий" className="w-full min-w-0">
                  <SelectValue placeholder="Выберите тему…" />
                </SelectTrigger>
                <SelectContent>
                  {others.map((t) => (
                    <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {deleteError && <p className="text-sm text-red-700 font-medium" role="alert">{deleteError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Отмена</Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={deleteMutation.isPending || (Boolean(deleting && deleting.taskCount > 0) && !transferTo)}
            >
              Удалить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
