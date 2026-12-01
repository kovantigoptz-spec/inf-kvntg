import Login from "./Login";
import ThemeToggle from "@/components/ThemeToggle";
import Snowfall from "@/components/Snowfall";

// Стартовая страница — экран авторизации: слева логотип и описание проекта,
// справа — окно входа (переиспользуем страницу /login целиком).
// Шапка на этой странице скрыта (Layout), переключение темы — в правом верхнем углу.
// Авторизованных AuthScreen сразу перенаправляет в личный кабинет.
export default function Home() {
  return (
    <>
      <div data-snow-surface="theme-toggle" className="fixed top-4 right-4 z-50 sm:top-6 sm:right-6">
        <ThemeToggle />
      </div>
      <Login />
      <Snowfall />
    </>
  );
}
