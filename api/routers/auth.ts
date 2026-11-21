import { Hono } from "hono";
import { z } from "zod";
import {
  verifyPassword,
  hashPassword,
  findAdminByUsername,
  findStudentByUsername,
  findStudentByEmail,
  getAdminById,
  getStudentById,
  createSessionToken,
  createStudentSessionToken,
  parseSessionToken,
  parseStudentSessionToken,
  createStudent,
  usernameFromEmail,
  createEmailVerification,
  verifyEmailToken,
  recentVerificationsCount,
  lastVerificationCreatedAt,
  createPasswordReset,
  resetPasswordByToken,
  recentPasswordResetsCount,
  lastPasswordResetCreatedAt,
  updateAdminPassword,
  sessionCookieName,
} from "../auth";
import { sendPasswordResetEmail, sendVerificationEmail } from "../lib/mail";
import { verifyCaptcha, clientIp } from "../lib/captcha";
import { env } from "../lib/env";
import { log } from "../lib/logger";
import { randomBytes } from "crypto";

export const authRoutes = new Hono();

// Простое ограничение попыток входа: 10 неудач на 10 минут на пользователя+IP
const attempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 10 * 60 * 1000;

function attemptKey(username: string, ip: string) {
  return `${username.toLowerCase()}|${ip}`;
}

function isLimited(key: string): boolean {
  const a = attempts.get(key);
  if (!a) return false;
  if (a.resetAt < Date.now()) {
    attempts.delete(key);
    return false;
  }
  return a.count >= MAX_ATTEMPTS;
}

function recordFail(key: string) {
  const a = attempts.get(key);
  if (!a || a.resetAt < Date.now()) {
    attempts.set(key, { count: 1, resetAt: Date.now() + WINDOW_MS });
  } else {
    a.count += 1;
  }
}

// Атрибуты сессионной куки: HttpOnly всегда, Secure на HTTPS. SameSite=Lax —
// OAuth-редиректы идут top-level навигацией (Lax их пропускает), а куку не
// отправляют кросс-сайт POST/фреймы — лучше защита от CSRF, чем у None.
function sessionCookie(c: { req: { header: (n: string) => string | undefined; url: string } }, token: string, maxAge: number): string {
  const proto = c.req.header("x-forwarded-proto") ?? "";
  const secure = proto === "https" || new URL(c.req.url).protocol === "https:";
  const base = `${sessionCookieName()}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${maxAge}`;
  return secure ? `${base}; Secure; SameSite=Lax` : `${base}; SameSite=Lax`;
}

// Origin для ссылок в письмах. В проде — ТОЛЬКО из env (APP_ORIGIN):
// заголовок Host клиент подменяет элементарно, и если строить ссылку сброса
// пароля от него, ссылку можно отравить чужим доменом (password reset
// poisoning — токен утекает атакующему, когда жертва кликает «чистую» ссылку).
// Фолбэк на заголовки — только для локальной разработки без APP_ORIGIN.
function requestOrigin(c: {
  req: { header: (n: string) => string | undefined; url: string };
}): string {
  if (env.appOrigin) return env.appOrigin;
  const proto = c.req.header("x-forwarded-proto") ?? new URL(c.req.url).protocol.replace(":", "");
  const host = c.req.header("x-forwarded-host") ?? c.req.header("host") ?? new URL(c.req.url).host;
  return `${proto}://${host}`;
}

type StudentRow = {
  id: number;
  username: string;
  avatarUrl: string | null;
  email: string | null;
  emailVerifiedAt: Date | null;
};

function studentPayload(student: StudentRow) {
  return { id: student.id, username: student.username, avatarUrl: student.avatarUrl, email: student.email };
}

// Вход: идентификатор — email (если содержит @) или имя пользователя.
authRoutes.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      username: z.string().trim().min(1),
      password: z.string().min(1),
      captchaToken: z.string().optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Введите email и пароль" }, 400);
  }
  if (!(await verifyCaptcha(parsed.data.captchaToken ?? "", clientIp(c)))) {
    return c.json({ error: "Пройдите проверку CAPTCHA" }, 400);
  }
  const identifier = parsed.data.username;
  const ip = clientIp(c) ?? "local";
  const key = attemptKey(identifier, ip);
  if (isLimited(key)) {
    return c.json({ error: "Слишком много попыток. Попробуйте позже." }, 429);
  }
  const admin = await findAdminByUsername(identifier);
  if (admin && verifyPassword(parsed.data.password, admin.passwordHash)) {
    attempts.delete(key);
    const token = createSessionToken(admin.id);
    c.header("set-cookie", sessionCookie(c, token, 60 * 60 * 12));
    return c.json({ admin: { id: admin.id, username: admin.username } });
  }
  // Сначала ищем по email (он уникален для новых аккаунтов), затем по имени
  // пользователя — старые аккаунты, зарегистрированные до ввода email, продолжают работать.
  const student = identifier.includes("@")
    ? await findStudentByEmail(identifier)
    : ((await findStudentByUsername(identifier)) ?? (await findStudentByEmail(identifier)));
  if (!student || !verifyPassword(parsed.data.password, student.passwordHash)) {
    recordFail(key);
    return c.json({ error: "Неверный email или пароль" }, 401);
  }
  if (student.blockedAt) {
    return c.json({ error: "Учётная запись заблокирована администратором" }, 403);
  }
  if (student.email && !student.emailVerifiedAt) {
    return c.json(
      {
        error: "Email не подтверждён. Перейдите по ссылке из письма или отправьте его повторно.",
        code: "email_unverified",
      },
      403,
    );
  }
  attempts.delete(key);
  const token = createStudentSessionToken(student.id);
  c.header("set-cookie", sessionCookie(c, token, 60 * 60 * 12));
  return c.json({ student: studentPayload(student) });
});

const emailSchema = z
  .string()
  .trim()
  .min(3, "Введите email")
  .max(255, "Email слишком длинный")
  .transform((v) => v.toLowerCase())
  .pipe(z.string().email("Некорректный адрес email"));

// Требования к паролю: минимум 12 символов; латинские буквы разных регистров,
// цифры и спецзнак. Только печатный ASCII без пробелов.
const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_])[\x21-\x7E]{12,100}$/;
const passwordSchema = z
  .string()
  .min(12, "Пароль — минимум 12 символов")
  .max(100, "Пароль слишком длинный")
  .regex(
    PASSWORD_RE,
    "Пароль должен содержать латинские буквы разных регистров, цифры и спецзнак",
  );

// Регистрация по email: аккаунт создаётся сразу, но вход возможен только после
// перехода по ссылке из письма. Имя пользователя генерируется из email-адреса.
authRoutes.post("/register", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      email: emailSchema,
      password: passwordSchema,
      captchaToken: z.string().optional(),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Проверьте введённые данные" }, 400);
  }
  if (!(await verifyCaptcha(parsed.data.captchaToken ?? "", clientIp(c)))) {
    return c.json({ error: "Пройдите проверку CAPTCHA" }, 400);
  }
  const { email, password } = parsed.data;
  if (await findStudentByEmail(email)) {
    return c.json({ error: "Аккаунт с таким email уже существует" }, 409);
  }

  // Отображаемое имя из локальной части адреса: ivan.petrov@mail.ru → ivan.petrov.
  // При совпадении с существующим именем добавляем случайный суффикс.
  const base = usernameFromEmail(email);
  let username = base;
  for (let i = 0; i < 10 && (await findStudentByUsername(username)); i++) {
    username = `${base}_${randomBytes(2).toString("hex")}`;
  }
  if (await findStudentByUsername(username)) {
    username = `${base}_${randomBytes(6).toString("hex")}`;
  }
  if (await findAdminByUsername(username)) {
    username = `${username}_${randomBytes(2).toString("hex")}`;
  }

  let student;
  try {
    student = await createStudent(username, hashPassword(password), email);
  } catch (err) {
    log.error(`register: не удалось создать аккаунт для ${email}`, { error: String(err) });
    return c.json({ error: "Не удалось создать аккаунт. Попробуйте позже." }, 500);
  }
  const token = await createEmailVerification(student.id);
  const link = `${requestOrigin(c)}/verify-email?token=${token}`;
  try {
    await sendVerificationEmail({ to: email, link });
  } catch (err) {
    log.error(`register: не удалось отправить письмо на ${email}`, { error: String(err) });
    return c.json(
      { error: "Аккаунт создан, но письмо не отправилось. Попробуйте отправить его повторно через минуту." },
      502,
    );
  }
  return c.json({ sent: true, email }, 201);
});

// Подтверждение email по ссылке из письма (вызывается страницей /verify-email).
authRoutes.post("/verify-email", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ token: z.string().min(10).max(200) }).safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Некорректная ссылка подтверждения" }, 400);
  }
  const result = await verifyEmailToken(parsed.data.token);
  if (!result.ok) {
    const message =
      result.reason === "expired"
        ? "Ссылка подтверждения истекла. Запросите письмо повторно."
        : result.reason === "used"
          ? "Эта ссылка уже использована. Email подтверждён ранее — просто войдите."
          : "Ссылка подтверждения недействительна.";
    return c.json({ error: message, reason: result.reason }, 400);
  }
  const student = await getStudentById(result.studentId);
  return c.json({ verified: true, email: student?.email ?? null });
});

// Повторная отправка письма подтверждения.
// Всегда отвечает одинаково — не раскрываем, существует ли такой email.
const RESEND_COOLDOWN_MS = 60 * 1000; // не чаще раза в минуту
const RESEND_HOURLY_LIMIT = 3; // и не более трёх писем в час

authRoutes.post("/resend-verification", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ email: emailSchema }).safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Проверьте email" }, 400);
  }
  const student = await findStudentByEmail(parsed.data.email);
  if (student && student.email && !student.emailVerifiedAt && !student.blockedAt) {
    const lastAt = await lastVerificationCreatedAt(student.id);
    if (lastAt && Date.now() - lastAt.getTime() < RESEND_COOLDOWN_MS) {
      return c.json({ error: "Письмо уже отправлено. Подождите минуту и попробуйте снова." }, 429);
    }
    if ((await recentVerificationsCount(student.id)) >= RESEND_HOURLY_LIMIT) {
      return c.json({ error: "Слишком много писем за час. Попробуйте позже." }, 429);
    }
    const token = await createEmailVerification(student.id);
    const link = `${requestOrigin(c)}/verify-email?token=${token}`;
    try {
      await sendVerificationEmail({ to: student.email, link });
    } catch (err) {
      log.error(`resend: не удалось отправить письмо на ${student.email}`, { error: String(err) });
      return c.json({ error: "Не удалось отправить письмо. Попробуйте позже." }, 502);
    }
  }
  return c.json({ sent: true });
});

// Восстановление пароля, шаг 1: запрос ссылки на email.
// Всегда отвечает одинаково — не раскрываем, существует ли такой email.
// Лимиты те же, что у повторной отправки подтверждения: 1 письмо в минуту,
// не более 3 в час на аккаунт.
authRoutes.post("/forgot-password", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({ email: emailSchema, captchaToken: z.string().optional() })
    .safeParse(body);
  if (parsed.success && !(await verifyCaptcha(parsed.data.captchaToken ?? "", clientIp(c)))) {
    return c.json({ error: "Пройдите проверку CAPTCHA" }, 400);
  }
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Проверьте email" }, 400);
  }
  const student = await findStudentByEmail(parsed.data.email);
  if (student && student.email && !student.blockedAt) {
    const lastAt = await lastPasswordResetCreatedAt(student.id);
    if (lastAt && Date.now() - lastAt.getTime() < RESEND_COOLDOWN_MS) {
      return c.json({ error: "Письмо уже отправлено. Подождите минуту и попробуйте снова." }, 429);
    }
    if ((await recentPasswordResetsCount(student.id)) >= RESEND_HOURLY_LIMIT) {
      return c.json({ error: "Слишком много писем за час. Попробуйте позже." }, 429);
    }
    const token = await createPasswordReset(student.id);
    const link = `${requestOrigin(c)}/reset-password?token=${token}`;
    try {
      await sendPasswordResetEmail({ to: student.email, link });
    } catch (err) {
      log.error(`forgot-password: не удалось отправить письмо на ${student.email}`, { error: String(err) });
      return c.json({ error: "Не удалось отправить письмо. Попробуйте позже." }, 502);
    }
  }
  return c.json({ sent: true });
});

// Восстановление пароля, шаг 2: установка нового пароля по токену из письма.
// Токен одноразовый, живёт 1 час. Пароль сбрасывается только у подтверждённого
// email, поэтому заодно ставим emailVerifiedAt — и сразу авторизуем пользователя.
authRoutes.post("/reset-password", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      token: z.string().min(10).max(200),
      password: passwordSchema,
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Проверьте введённые данные" }, 400);
  }
  const result = await resetPasswordByToken(parsed.data.token, parsed.data.password);
  if (!result.ok) {
    const message =
      result.reason === "expired"
        ? "Ссылка для восстановления пароля истекла. Запросите её повторно."
        : result.reason === "used"
          ? "Эта ссылка уже использована. Если пароль не менялся, запросите новую."
          : "Ссылка для восстановления пароля недействительна.";
    return c.json({ error: message, reason: result.reason }, 400);
  }
  const student = await getStudentById(result.studentId);
  if (!student || student.blockedAt) {
    return c.json({ error: "Учётная запись недоступна" }, 403);
  }
  const token = createStudentSessionToken(student.id);
  c.header("set-cookie", sessionCookie(c, token, 60 * 60 * 12));
  return c.json({ student: studentPayload(student) });
});

authRoutes.post("/logout", (c) => {
  c.header("set-cookie", sessionCookie(c, "", 0));
  return c.json({ ok: true });
});

// Смена пароля администратора из личного кабинета. Требует действующей
// администраторской сессии; новый пароль — по общим требованиям (passwordSchema).
authRoutes.post("/admin/change-password", async (c) => {
  const cookieHeader = c.req.header("cookie") ?? "";
  const cookies = Object.fromEntries(
    cookieHeader
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const i = s.indexOf("=");
        return [s.slice(0, i), decodeURIComponent(s.slice(i + 1))];
      }),
  );
  const token = cookies[sessionCookieName()];
  const adminId = parseSessionToken(token);
  const admin = adminId ? await getAdminById(adminId) : null;
  if (!admin) {
    return c.json({ error: "Требуется авторизация администратора" }, 401);
  }
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      currentPassword: z.string().min(1, "Введите текущий пароль"),
      newPassword: passwordSchema,
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Проверьте введённые данные" }, 400);
  }
  if (!verifyPassword(parsed.data.currentPassword, admin.passwordHash)) {
    return c.json({ error: "Текущий пароль указан неверно" }, 400);
  }
  await updateAdminPassword(admin.id, hashPassword(parsed.data.newPassword));
  log.info(`admin: администратор ${admin.username} (id=${admin.id}) сменил пароль`);
  return c.json({ ok: true });
});

authRoutes.get("/me", async (c) => {
  const cookieHeader = c.req.header("cookie") ?? "";
  const cookies = Object.fromEntries(
    cookieHeader
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const i = s.indexOf("=");
        return [s.slice(0, i), decodeURIComponent(s.slice(i + 1))];
      }),
  );
  const token = cookies[sessionCookieName()];
  const adminId = parseSessionToken(token);
  if (adminId) {
    const admin = await getAdminById(adminId);
    if (admin) return c.json({ admin: { id: admin.id, username: admin.username }, student: null });
  }
  const studentId = parseStudentSessionToken(token);
  if (studentId) {
    const student = await getStudentById(studentId);
    if (student && !student.blockedAt) return c.json({ admin: null, student: studentPayload(student) });
  }
  return c.json({ admin: null, student: null });
});
