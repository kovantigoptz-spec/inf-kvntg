// Требования к паролю: минимум 12 символов; латинские буквы разных регистров,
// цифры и спецзнак. Только печатный ASCII без пробелов. Должно совпадать с
// passwordSchema на сервере (api/routers/auth.ts).
export const PASSWORD_HINT =
  "Минимум 12 символов: латинские буквы разных регистров, цифры и спецзнак";

export function validatePassword(password: string): string | null {
  if (password.length < 12) return "Пароль — минимум 12 символов";
  if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_])[\x21-\x7E]{12,100}$/.test(password)) {
    return PASSWORD_HINT;
  }
  return null;
}
