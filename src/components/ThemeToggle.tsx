import { useState } from "react";
import { Sun, Moon } from "lucide-react";
import { Button } from "@/components/ui/button";

// Кнопка переключения светлой/тёмной темы. Источник истины — класс dark
// на <html>; каждый экземпляр инициализируется из него, конфликтов
// между кнопками нет (видима одновременно только одна).
export default function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const toggle = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("znaikod-theme", next ? "dark" : "light");
      } catch {
        /* приватный режим — тема не сохранится */
      }
      return next;
    });
  };
  return (
    <Button
      variant="outline"
      size="sm"
      className={className ?? "size-9 p-0"}
      onClick={toggle}
      aria-label={dark ? "Включить светлую тему" : "Включить тёмную тему"}
      title={dark ? "Светлая тема" : "Тёмная тема"}
    >
      {dark ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
    </Button>
  );
}
