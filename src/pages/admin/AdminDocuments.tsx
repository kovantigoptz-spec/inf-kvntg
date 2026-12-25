import { Download, FileText, Inbox } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";

// Отправленные на проверку текстовые документы учеников: скачивание .docx.
export default function AdminDocuments() {
  const listQuery = trpc.documents.adminList.useQuery();

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="flex items-center gap-2 text-3xl font-bold">
        <Inbox className="h-7 w-7 text-primary" aria-hidden /> Документы учеников
      </h1>
      <p className="mt-2 text-muted-foreground">
        Работы из текстового редактора, отправленные на проверку. Каждая работа — .docx-файл,
        отформатированный учеником в редакторе сайта.
      </p>

      {listQuery.isLoading ? (
        <p className="mt-8 text-muted-foreground">Загрузка…</p>
      ) : listQuery.isError ? (
        <p className="mt-8 text-red-700" role="alert">Не удалось загрузить список. Попробуйте позже.</p>
      ) : (listQuery.data ?? []).length === 0 ? (
        <div className="mt-6 rounded-3xl border bg-card p-6 text-muted-foreground snow-cap">
          Пока нет отправленных документов. Как только ученик отправит работу на проверку,
          она появится здесь.
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {(listQuery.data ?? []).map((d) => (
            <div key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-4 snow-cap">
              <FileText className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0 flex-1 basis-48">
                <div className="font-medium truncate">{d.title}</div>
                <div className="text-sm text-muted-foreground">
                  {d.email ?? d.username}
                  {d.submittedAt && <> · Отправлен: {new Date(d.submittedAt).toLocaleString("ru-RU")}</>}
                </div>
              </div>
              {typeof d.fileSize === "number" && (
                <span className="text-sm text-muted-foreground shrink-0">
                  {(d.fileSize / 1024).toFixed(0)} КБ
                </span>
              )}
              {d.fileKey && (
                <Button asChild size="sm" variant="outline">
                  <a href={`/api/files/${d.fileKey}`} download>
                    <Download className="h-4 w-4 mr-1" aria-hidden /> Скачать .docx
                  </a>
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {listQuery.data && listQuery.data.length > 0 && (
        <p className="mt-4 text-sm text-muted-foreground">Всего отправлено: {listQuery.data.length}</p>
      )}
    </div>
  );
}
