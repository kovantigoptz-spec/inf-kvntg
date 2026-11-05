import { describe, expect, it } from "vitest";
import { usernameFromEmail } from "../auth";

describe("usernameFromEmail", () => {
  it("возвращает локальную часть адреса", () => {
    expect(usernameFromEmail("ivan.petrov@mail.ru")).toBe("ivan.petrov");
    expect(usernameFromEmail("student123@yandex.ru")).toBe("student123");
  });

  it("заменяет недопустимые символы на подчёркивания", () => {
    expect(usernameFromEmail("маша+огэ@gmail.com")).toBe("маша_огэ");
    expect(usernameFromEmail("!!!@example.com")).toBe("user");
  });

  it("обрезает до 50 символов", () => {
    const long = "a".repeat(80);
    expect(usernameFromEmail(`${long}@example.com`)).toHaveLength(50);
  });
});
