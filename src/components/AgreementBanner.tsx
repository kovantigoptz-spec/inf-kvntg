import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { FileText } from "lucide-react";

const STORAGE_KEY = "agreementAccepted"; // дата принятия соглашения, например "2026-11-02"

// Баннер Пользовательского соглашения: появляется внизу страницы при каждом
// открытии сайта, пока посетитель не нажмёт «Принимаю». Повторно не показывается.
export default function AgreementBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(STORAGE_KEY)) setVisible(true);
    } catch {
      setVisible(true); // приватный режим — показываем каждый раз
    }
  }, []);

  if (!visible) return null;

  const accept = () => {
    try {
      localStorage.setItem(STORAGE_KEY, new Date().toISOString().slice(0, 10));
    } catch {
      /* не сохранилось — покажем снова при следующем визите */
    }
    setVisible(false);
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 px-4 pb-4 anim-in" role="dialog" aria-label="Пользовательское соглашение">
      <div className="glass-strong snow-cap mx-auto flex max-w-3xl flex-col gap-3 rounded-3xl p-4 shadow-[0_18px_50px_-12px_rgb(15_35_95/0.4)] sm:flex-row sm:items-center">
        <div className="flex items-start gap-3 flex-1">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
            <FileText className="h-4 w-4" aria-hidden />
          </span>
          <p className="text-sm leading-snug text-foreground">
            Продолжая использовать сайт, вы принимаете{" "}
            <Link to="/agreement" className="font-medium text-primary underline underline-offset-2">
              Пользовательское соглашение
            </Link>{" "}
            и даёте согласие на обработку персональных данных.
          </p>
        </div>
        <div className="flex shrink-0 gap-2 sm:flex-col sm:items-stretch">
          <Button size="sm" onClick={accept} className="flex-1 sm:flex-none">
            Принимаю
          </Button>
          <Button size="sm" variant="outline" asChild className="flex-1 sm:flex-none">
            <Link to="/agreement" onClick={() => setVisible(false)}>Подробнее</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
