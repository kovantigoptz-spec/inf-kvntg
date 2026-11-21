import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value && process.env.NODE_ENV === "production") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value ?? "";
}

function optional(name: string): string {
  return process.env[name] ?? "";
}

export const env = {
  appId: required("APP_ID"),
  appSecret: required("APP_SECRET"),
  isProduction: process.env.NODE_ENV === "production",
  databaseUrl: required("DATABASE_URL"),
  // OAuth-провайдеры (необязательны; без них кнопки входа скрыты)
  vkIdClientId: optional("VK_ID_CLIENT_ID"),
  vkIdClientSecret: optional("VK_ID_CLIENT_SECRET"),
  vkIdServiceToken: optional("VK_ID_SERVICE_TOKEN"),
  yandexClientId: optional("YANDEX_CLIENT_ID"),
  yandexClientSecret: optional("YANDEX_CLIENT_SECRET"),
  // Отправка писем (подтверждение email и т.п.).
  // Без SMTP_HOST письма не отправляются — ссылка подтверждения пишется в лог сервера (режим разработки).
  smtpHost: optional("SMTP_HOST"),
  smtpPort: Number(optional("SMTP_PORT") || 465),
  smtpUser: optional("SMTP_USER"),
  smtpPass: optional("SMTP_PASS"),
  smtpFrom: optional("SMTP_FROM") || "inf_kvntg <noreply@inf-kvntg.ru>",
  // Яндекс SmartCaptcha (CAPTCHA на формах регистрации/входа/восстановления).
  // Без серверного ключа проверка не выполняется — режим разработки.
  smartCaptchaServerKey: optional("SMARTCAPTCHA_SERVER_KEY"),
  // Канонический origin сайта (https://inf-kvntg.ru). Ссылки в письмах
  // (подтверждение email, сброс пароля) и OAuth redirect_uri строим ТОЛЬКО
  // отсюда, а не от заголовка Host: иначе возможен host header injection —
  // отравление ссылки сброса пароля (password reset poisoning).
  appOrigin: optional("APP_ORIGIN"),
};
