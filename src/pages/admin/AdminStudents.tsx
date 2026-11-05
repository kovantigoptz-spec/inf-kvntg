import { useState } from "react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Ban, Trash2, UserCheck, Users } from "lucide-react";

type User = {
  id: number;
  username: string;
  email: string | null;
  avatarUrl: string | null;
  blockedAt: Date | null;
  createdAt: Date;
  providers: string[];
  taskAttempts: number;
  variantAttempts: number;
  homeworks: number;
  lastActivityAt: Date | null;
};

const PROVIDER_LABELS: Record<string, string> = { vk: "VK ID", yandex: "Яндекс ID" };

function formatDate(d: Date | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
}

export default function AdminStudents() {
  const usersQuery = trpc.students.adminList.useQuery();
  const utils = trpc.useUtils();

  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  const [blocking, setBlocking] = useState<User | null>(null);
  const [deleting, setDeleting] = useState<User | null>(null);

  const invalidate = () => utils.students.adminList.invalidate();

  const blockMutation = trpc.students.setBlocked.useMutation({
    onSuccess: (_data, vars) => {
      setNotice(vars.blocked ? "Пользователь заблокирован" : "Пользователь разблокирован");
      setBlocking(null);
      invalidate();
    },
    onError: (e) => setActionError(e.message),
  });

  const deleteMutation = trpc.students.remove.useMutation({
    onSuccess: () => {
      setNotice("Пользователь удалён вместе со всеми данными");
      setDeleting(null);
      invalidate();
    },
    onError: (e) => setActionError(e.message),
  });

  const users = usersQuery.data ?? [];

  const confirmBlock = async () => {
    if (!blocking) return;
    setActionError("");
    await blockMutation.mutateAsync({ id: blocking.id, blocked: !blocking.blockedAt });
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setActionError("");
    await deleteMutation.mutateAsync({ id: deleting.id });
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex items-center gap-3 flex-wrap">
        <Users className="h-8 w-8 text-primary" aria-hidden />
        <div>
          <h1 className="text-3xl font-bold">Пользователи</h1>
          <p className="mt-1 text-muted-foreground">
            Блокируйте или удаляйте учеников. Удаление необратимо и стирает всю историю ученика.
          </p>
        </div>
      </div>

      {notice && (
        <p className="mt-4 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800" role="status">
          {notice}
        </p>
      )}
      {actionError && (
        <p className="mt-4 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-red-800" role="alert">
          {actionError}
        </p>
      )}

      <div className="mt-6 space-y-3">
        {usersQuery.isLoading && <p className="text-muted-foreground">Загрузка…</p>}
        {users.length === 0 && !usersQuery.isLoading && (
          <p className="text-muted-foreground">Пользователей пока нет.</p>
        )}
        {users.map((u) => (
          <div key={u.id} className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1 basis-48">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium">{u.username}</span>
                  {u.blockedAt && (
                    <Badge variant="destructive" className="shrink-0">заблокирован</Badge>
                  )}
                </div>
                <div className="text-sm text-muted-foreground truncate">
                  {u.email ?? "email не указан"}
                  {u.providers.length > 0 && (
                    <> · {u.providers.map((p) => PROVIDER_LABELS[p] ?? p).join(", ")}</>
                  )}
                </div>
              </div>
              <span className="text-sm text-muted-foreground min-w-0 basis-full sm:basis-auto">
                Решено заданий: {u.taskAttempts} · Вариантов: {u.variantAttempts} · Домашних: {u.homeworks}
              </span>
              <span className="text-sm text-muted-foreground min-w-0 basis-full sm:basis-auto">
                Регистрация: {formatDate(u.createdAt)} · Активность: {formatDate(u.lastActivityAt)}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {u.blockedAt ? (
                <Button variant="outline" size="sm" onClick={() => { setBlocking(u); setActionError(""); }}>
                  <UserCheck className="h-4 w-4 mr-1" aria-hidden /> Разблокировать
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => { setBlocking(u); setActionError(""); }}>
                  <Ban className="h-4 w-4 mr-1" aria-hidden /> Заблокировать
                </Button>
              )}
              <Button variant="destructive" size="sm" onClick={() => { setDeleting(u); setActionError(""); }}>
                <Trash2 className="h-4 w-4 mr-1" aria-hidden /> Удалить
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Dialog open={blocking !== null} onOpenChange={(o) => !o && setBlocking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {blocking?.blockedAt
                ? `Разблокировать «${blocking?.username}»?`
                : `Заблокировать «${blocking?.username}»?`}
            </DialogTitle>
            <DialogDescription>
              {blocking?.blockedAt
                ? "Пользователь снова сможет входить на сайт по паролю и через VK ID / Яндекс ID."
                : "Пользователь не сможет войти на сайт, а действующая сессия будет завершена. Все данные ученика сохранятся."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBlocking(null)}>Отмена</Button>
            <Button
              variant={blocking?.blockedAt ? "default" : "destructive"}
              onClick={confirmBlock}
              disabled={blockMutation.isPending}
            >
              {blocking?.blockedAt ? "Разблокировать" : "Заблокировать"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Удалить «{deleting?.username}»?</DialogTitle>
            <DialogDescription>
              Будут удалены без возможности восстановления: аккаунт, привязки к VK ID / Яндекс ID,
              решённые заданий: {deleting?.taskAttempts}, попытки вариантов: {deleting?.variantAttempts},
              домашние задания: {deleting?.homeworks} и все загруженные файлы.
            </DialogDescription>
          </DialogHeader>
          {actionError && <p className="text-sm text-red-700 font-medium" role="alert">{actionError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Отмена</Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={deleteMutation.isPending}>
              Удалить навсегда
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
