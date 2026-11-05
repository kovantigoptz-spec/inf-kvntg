import { createTransport, type Transporter } from "nodemailer";
import { env } from "./env";
import { log } from "./logger";

// Отправка транзакционных писем через SMTP (почтовый ящик на хостинге reg.ru).
// Если SMTP_HOST не задан (локальная разработка/превью), письмо не уходит —
// ссылка подтверждения пишется в лог сервера, чтобы можно было проверить флоу.

let transporter: Transporter | null | undefined;

function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  if (!env.smtpHost) {
    transporter = null;
    return null;
  }
  transporter = createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpPort === 465, // 465 — implicit TLS; 587 — STARTTLS
    auth: env.smtpUser ? { user: env.smtpUser, pass: env.smtpPass } : undefined,
  });
  return transporter;
}

export type VerificationEmail = { to: string; link: string };

function verificationText({ link }: VerificationEmail): string {
  return [
    "Здравствуйте!",
    "",
    "Вы зарегистрировались на платформе inf_kvntg (подготовка к ОГЭ по информатике).",
    "Чтобы завершить регистрацию, подтвердите адрес электронной почты, перейдя по ссылке:",
    link,
    "",
    "Ссылка действует 24 часа и может быть использована один раз.",
    "Если вы не регистрировались на inf-kvntg.ru — просто проигнорируйте это письмо.",
    "",
    "С уважением, команда inf_kvntg",
    "https://inf-kvntg.ru",
  ].join("\n");
}

function verificationHtml({ link }: VerificationEmail): string {
  return `<!DOCTYPE html>
<html lang="ru">
<head><meta charset="utf-8"><title>Подтверждение email</title></head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;">
        <tr><td style="background:#0077FF;padding:20px 28px;">
          <span style="color:#ffffff;font-size:18px;font-weight:bold;">inf_kvntg</span>
          <span style="color:rgba(255,255,255,.85);font-size:13px;">&nbsp;· подготовка к ОГЭ по информатике</span>
        </td></tr>
        <tr><td style="padding:28px;">
          <h1 style="margin:0 0 14px;font-size:20px;color:#111827;">Подтвердите адрес электронной почты</h1>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#374151;">
            Вы зарегистрировались на платформе <b>inf_kvntg</b>. Нажмите кнопку ниже,
            чтобы завершить регистрацию и получить доступ к личному кабинету.
          </p>
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#0077FF;">
            <a href="${link}" style="display:inline-block;padding:12px 26px;color:#ffffff;font-size:14px;font-weight:bold;text-decoration:none;border-radius:10px;">
              Подтвердить email
            </a>
          </td></tr></table>
          <p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">
            Если кнопка не работает, скопируйте ссылку в браузер:<br>
            <a href="${link}" style="color:#0077FF;word-break:break-all;">${link}</a>
          </p>
          <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">
            Ссылка действует 24 часа и может быть использована один раз.<br>
            Если вы не регистрировались на inf-kvntg.ru — просто проигнорируйте это письмо.
          </p>
        </td></tr>
        <tr><td style="padding:16px 28px;background:#f9fafb;border-top:1px solid #eef1f5;">
          <span style="font-size:11px;color:#9ca3af;">inf_kvntg · <a href="https://inf-kvntg.ru" style="color:#9ca3af;">inf-kvntg.ru</a></span>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export async function sendVerificationEmail(mail: VerificationEmail): Promise<void> {
  const t = getTransporter();
  if (!t) {
    // Режим разработки: ссылку не отправляем, а пишем в лог. Сырой токен (64 hex)
    // логируем отдельно — скраббер логов маскирует подстроку «?token=…» в ссылке.
    const token = mail.link.split("token=")[1] ?? "";
    log.warn(
      `mail: SMTP не настроен — письмо для ${mail.to} не отправлено. Ссылка подтверждения: ${mail.link} (токен: ${token})`,
    );
    return;
  }
  await t.sendMail({
    from: env.smtpFrom,
    to: mail.to,
    subject: "Подтверждение email на inf_kvntg",
    text: verificationText(mail),
    html: verificationHtml(mail),
  });
}

export type PasswordResetEmail = { to: string; link: string };

function passwordResetText({ link }: PasswordResetEmail): string {
  return [
    "Здравствуйте!",
    "",
    "Вы запросили восстановление пароля на платформе inf_kvntg.",
    "Чтобы задать новый пароль, перейдите по ссылке:",
    link,
    "",
    "Ссылка действует 1 час и может быть использована один раз.",
    "Если вы этого не запрашивали — просто проигнорируйте это письмо, ваш пароль не изменится.",
    "",
    "С уважением, команда inf_kvntg",
    "https://inf-kvntg.ru",
  ].join("\n");
}

function passwordResetHtml({ link }: PasswordResetEmail): string {
  return `<!DOCTYPE html>
<html lang="ru">
<head><meta charset="utf-8"><title>Восстановление пароля</title></head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;">
        <tr><td style="background:#0077FF;padding:20px 28px;">
          <span style="color:#ffffff;font-size:18px;font-weight:bold;">inf_kvntg</span>
          <span style="color:rgba(255,255,255,.85);font-size:13px;">&nbsp;· подготовка к ОГЭ по информатике</span>
        </td></tr>
        <tr><td style="padding:28px;">
          <h1 style="margin:0 0 14px;font-size:20px;color:#111827;">Восстановление пароля</h1>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#374151;">
            Вы запросили сброс пароля на платформе <b>inf_kvntg</b>. Нажмите кнопку ниже,
            чтобы задать новый пароль.
          </p>
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#0077FF;">
            <a href="${link}" style="display:inline-block;padding:12px 26px;color:#ffffff;font-size:14px;font-weight:bold;text-decoration:none;border-radius:10px;">
              Задать новый пароль
            </a>
          </td></tr></table>
          <p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">
            Если кнопка не работает, скопируйте ссылку в браузер:<br>
            <a href="${link}" style="color:#0077FF;word-break:break-all;">${link}</a>
          </p>
          <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">
            Ссылка действует 1 час и может быть использована один раз.<br>
            Если вы этого не запрашивали — проигнорируйте письмо, пароль не изменится.
          </p>
        </td></tr>
        <tr><td style="padding:16px 28px;background:#f9fafb;border-top:1px solid #eef1f5;">
          <span style="font-size:11px;color:#9ca3af;">inf_kvntg · <a href="https://inf-kvntg.ru" style="color:#9ca3af;">inf-kvntg.ru</a></span>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export async function sendPasswordResetEmail(mail: PasswordResetEmail): Promise<void> {
  const t = getTransporter();
  if (!t) {
    // Режим разработки: письмо не уходит, ссылка пишется в лог (см. sendVerificationEmail).
    const token = mail.link.split("token=")[1] ?? "";
    log.warn(
      `mail: SMTP не настроен — письмо для ${mail.to} не отправлено. Ссылка сброса пароля: ${mail.link} (токен: ${token})`,
    );
    return;
  }
  await t.sendMail({
    from: env.smtpFrom,
    to: mail.to,
    subject: "Восстановление пароля на inf_kvntg",
    text: passwordResetText(mail),
    html: passwordResetHtml(mail),
  });
}
