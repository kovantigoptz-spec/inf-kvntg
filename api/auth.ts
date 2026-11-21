import { scryptSync, randomBytes, timingSafeEqual, createHmac, createHash } from "crypto";
import { getDb } from "./queries/connection";
import { admins, students, studentOauthAccounts, emailVerifications, passwordResets } from "../db/schema";
import { and, desc, eq, gt } from "drizzle-orm";
import { env } from "./lib/env";

const SESSION_COOKIE = "oge_session";
// Сессия живёт 30 дней, а при активности пользователя продлевается сама
// (скользящее продление в createContext: кука перевыпускается, пока срок
// больше половины не прошёл). По запросу владельца «чтобы не выбрасывало»:
// раньше было 12 часов.
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;
export const SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000;
// Продлеваем сессию, когда до конца срока осталось меньше 2/3 TTL
// (т.е. пользователь, заходящий хотя бы раз в ~20 дней, не замечает сброса).
const SESSION_RENEW_THRESHOLD_MS = (SESSION_TTL_MS * 2) / 3;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function sign(value: string): string {
  return createHmac("sha256", env.appSecret).update(value).digest("hex");
}

export function createSessionToken(adminId: number): string {
  const expiry = Date.now() + SESSION_TTL_MS;
  const payload = `${adminId}.${expiry}`;
  return `${payload}.${sign(payload)}`;
}

export function parseSessionToken(token: string | undefined): number | null {
  return parseSessionTokenFull(token)?.id ?? null;
}

// Полный разбор админского токена: id и срок, для скользящего продления сессии.
export function parseSessionTokenFull(token: string | undefined): { id: number; expiry: number } | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [idStr, expiryStr, sig] = parts;
  const payload = `${idStr}.${expiryStr}`;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const expiry = Number(expiryStr);
  if (!Number.isFinite(expiry) || expiry < Date.now()) return null;
  const id = Number(idStr);
  if (!Number.isInteger(id) || id <= 0) return null;
  return { id, expiry };
}

// Строка Set-Cookie для сессии — единая для login/OAuth/продления в context.ts.
export function buildSessionCookie(token: string, maxAgeSec: number, secure: boolean): string {
  const base = `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${maxAgeSec}`;
  return secure ? `${base}; Secure; SameSite=Lax` : `${base}; SameSite=Lax`;
}

// Скользящее продление: true, если сессию пора перевыпустить (срок вышел за
// порог — до конца осталось меньше SESSION_RENEW_THRESHOLD_MS).
export function shouldRenewSession(expiry: number): boolean {
  return expiry - Date.now() < SESSION_RENEW_THRESHOLD_MS;
}

export function sessionCookieName(): string {
  return SESSION_COOKIE;
}

// --- Ученики: отдельный тип сессионного токена (префикс «s.») ---
export function createStudentSessionToken(studentId: number): string {
  const expiry = Date.now() + SESSION_TTL_MS;
  const payload = `s.${studentId}.${expiry}`;
  return `${payload}.${sign(payload)}`;
}

export function parseStudentSessionToken(token: string | undefined): number | null {
  return parseStudentSessionTokenFull(token)?.id ?? null;
}

// Полный разбор студенческого токена: id и срок (для скользящего продления).
export function parseStudentSessionTokenFull(token: string | undefined): { id: number; expiry: number } | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "s") return null;
  const payload = parts.slice(0, 3).join(".");
  const expected = sign(payload);
  const a = Buffer.from(parts[3]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const expiry = Number(parts[2]);
  if (!Number.isFinite(expiry) || expiry < Date.now()) return null;
  const id = Number(parts[1]);
  if (!Number.isInteger(id) || id <= 0) return null;
  return { id, expiry };
}

export async function getStudentById(id: number) {
  const db = getDb();
  const rows = await db.select().from(students).where(eq(students.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function findStudentByUsername(username: string) {
  const db = getDb();
  const rows = await db.select().from(students).where(eq(students.username, username)).limit(1);
  return rows[0] ?? null;
}

// База для отображаемого имени из локальной части адреса: ivan.petrov@mail.ru → ivan.petrov.
export function usernameFromEmail(email: string): string {
  const base = email
    .split("@")[0]
    .replace(/[^\p{L}\p{N}_.-]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  return base || "user";
}

export async function findStudentByEmail(email: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(students)
    .where(eq(students.email, email.trim().toLowerCase()))
    .limit(1);
  return rows[0] ?? null;
}

export async function createStudent(username: string, passwordHash: string, email?: string | null) {
  const db = getDb();
  await db.insert(students).values({ username, passwordHash, email: email ?? null });
  const rows = await db.select().from(students).where(eq(students.username, username)).limit(1);
  return rows[0];
}

// --- Подтверждение email при регистрации ---

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000; // ссылка живёт 24 часа

// Генерирует одноразовый токен подтверждения. В БД кладём только sha256-хеш.
export async function createEmailVerification(studentId: number): Promise<string> {
  const db = getDb();
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await db.insert(emailVerifications).values({
    studentId,
    tokenHash,
    expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
  });
  return token;
}

export type EmailVerificationResult =
  | { ok: true; studentId: number }
  | { ok: false; reason: "invalid" | "expired" | "used" };

// Проверяет токен из ссылки подтверждения и при успехе помечает email подтверждённым.
export async function verifyEmailToken(token: string): Promise<EmailVerificationResult> {
  const db = getDb();
  if (!/^[0-9a-f]{64}$/i.test(token)) return { ok: false, reason: "invalid" };
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const rows = await db
    .select()
    .from(emailVerifications)
    .where(eq(emailVerifications.tokenHash, tokenHash))
    .limit(1);
  const row = rows[0];
  if (!row) return { ok: false, reason: "invalid" };
  if (row.usedAt) return { ok: false, reason: "used" };
  if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };
  await db
    .update(emailVerifications)
    .set({ usedAt: new Date() })
    .where(eq(emailVerifications.id, row.id));
  await db
    .update(students)
    .set({ emailVerifiedAt: new Date() })
    .where(eq(students.id, row.studentId));
  return { ok: true, studentId: row.studentId };
}

// Сколько верификационных писем отправлено студенту за последний час (анти-спам).
export async function recentVerificationsCount(studentId: number): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({ id: emailVerifications.id })
    .from(emailVerifications)
    .where(
      and(
        eq(emailVerifications.studentId, studentId),
        gt(emailVerifications.createdAt, new Date(Date.now() - 60 * 60 * 1000)),
      ),
    );
  return rows.length;
}

// Момент последней отправки верификационного письма (для кулдауна повторной отправки).
export async function lastVerificationCreatedAt(studentId: number): Promise<Date | null> {
  const db = getDb();
  const rows = await db
    .select({ createdAt: emailVerifications.createdAt })
    .from(emailVerifications)
    .where(eq(emailVerifications.studentId, studentId))
    .orderBy(desc(emailVerifications.createdAt))
    .limit(1);
  return rows[0]?.createdAt ?? null;
}

// --- Восстановление пароля ---

export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // ссылка живёт 1 час

export async function createPasswordReset(studentId: number): Promise<string> {
  const db = getDb();
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await db.insert(passwordResets).values({
    studentId,
    tokenHash,
    expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
  });
  return token;
}

export type PasswordResetResult =
  | { ok: true; studentId: number }
  | { ok: false; reason: "invalid" | "expired" | "used" };

// Проверяет токен из ссылки восстановления, при успехе ставит новый пароль
// (и заодно подтверждает email — владение адресом доказано переходом по ссылке).
export async function resetPasswordByToken(token: string, newPassword: string): Promise<PasswordResetResult> {
  const db = getDb();
  if (!/^[0-9a-f]{64}$/i.test(token)) return { ok: false, reason: "invalid" };
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const rows = await db
    .select()
    .from(passwordResets)
    .where(eq(passwordResets.tokenHash, tokenHash))
    .limit(1);
  const row = rows[0];
  if (!row) return { ok: false, reason: "invalid" };
  if (row.usedAt) return { ok: false, reason: "used" };
  if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };
  await db
    .update(passwordResets)
    .set({ usedAt: new Date() })
    .where(eq(passwordResets.id, row.id));
  await db
    .update(students)
    .set({
      passwordHash: hashPassword(newPassword),
      emailVerifiedAt: new Date(),
    })
    .where(eq(students.id, row.studentId));
  return { ok: true, studentId: row.studentId };
}

// Сколько писем о восстановлении отправлено студенту за последний час (анти-спам).
export async function recentPasswordResetsCount(studentId: number): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({ id: passwordResets.id })
    .from(passwordResets)
    .where(
      and(
        eq(passwordResets.studentId, studentId),
        gt(passwordResets.createdAt, new Date(Date.now() - 60 * 60 * 1000)),
      ),
    );
  return rows.length;
}

// Момент последнего письма о восстановлении (для кулдауна повторной отправки).
export async function lastPasswordResetCreatedAt(studentId: number): Promise<Date | null> {
  const db = getDb();
  const rows = await db
    .select({ createdAt: passwordResets.createdAt })
    .from(passwordResets)
    .where(eq(passwordResets.studentId, studentId))
    .orderBy(desc(passwordResets.createdAt))
    .limit(1);
  return rows[0]?.createdAt ?? null;
}

export async function getAdminById(id: number) {  const db = getDb();
  const rows = await db.select().from(admins).where(eq(admins.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function findAdminByUsername(username: string) {
  const db = getDb();
  const rows = await db.select().from(admins).where(eq(admins.username, username)).limit(1);
  return rows[0] ?? null;
}

export async function updateAdminPassword(adminId: number, passwordHash: string) {
  const db = getDb();
  await db.update(admins).set({ passwordHash }).where(eq(admins.id, adminId));
}

// --- OAuth-провайдеры (VK ID, Яндекс) ---

export type OauthProvider = "vk" | "yandex";

export async function findOauthStudent(provider: OauthProvider, providerUserId: string) {
  const db = getDb();
  const rows = await db
    .select({ student: students })
    .from(studentOauthAccounts)
    .innerJoin(students, eq(students.id, studentOauthAccounts.studentId))
    .where(
      and(
        eq(studentOauthAccounts.provider, provider),
        eq(studentOauthAccounts.providerUserId, providerUserId),
      ),
    )
    .limit(1);
  return rows[0]?.student ?? null;
}

// Приводим отображаемое имя из провайдера к допустимому username.
// Если имя пустое или занято — используем технический префикс provider_id.
async function uniqueOauthUsername(provider: OauthProvider, providerUserId: string, preferred: string) {
  const cleaned = preferred
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} _.-]+/gu, "_")
    .replace(/\s+/g, " ")
    .replace(/^_+|_+$/g, "")
    .trim()
    .slice(0, 50);
  const fallback = `${provider}_${providerUserId}`.slice(0, 50);
  const db = getDb();
  for (const candidate of [cleaned, fallback]) {
    if (!candidate) continue;
    const taken =
      (await db.select({ id: students.id }).from(students).where(eq(students.username, candidate)).limit(1))
        .length > 0 ||
      (await db.select({ id: admins.id }).from(admins).where(eq(admins.username, candidate)).limit(1))
        .length > 0;
    if (!taken) return candidate;
  }
  // Крайний случай: fallback занят — добавляем случайный суффикс
  return `${fallback}_${randomBytes(4).toString("hex")}`.slice(0, 50);
}

// Находит или создаёт ученика по аккаунту провайдера.
// Пароль для OAuth-аккаунтов генерируется случайным — войти по паролю нельзя.
export async function findOrCreateOauthStudent(
  provider: OauthProvider,
  providerUserId: string,
  preferredName: string,
  avatarUrl?: string | null,
  email?: string | null,
) {
  const db = getDb();
  const existing0 = await findOauthStudent(provider, providerUserId);
  if (existing0?.blockedAt) {
    throw new Error("Учётная запись заблокирована администратором");
  }
  // Аватарку и email обновляем при каждом входе — они могли измениться в профиле провайдера
  if (avatarUrl || email) {
    const existing = existing0;
    if (existing) {
      const patch: Partial<typeof students.$inferInsert> = {};
      if (avatarUrl && existing.avatarUrl !== avatarUrl) patch.avatarUrl = avatarUrl;
      if (email && existing.email !== email) patch.email = email;
      if (Object.keys(patch).length > 0) {
        await db.update(students).set(patch).where(eq(students.id, existing.id));
        Object.assign(existing, patch);
      }
      return existing;
    }
  } else {
    if (existing0) return existing0;
  }
  const username = await uniqueOauthUsername(provider, providerUserId, preferredName);
  const passwordHash = hashPassword(randomBytes(24).toString("hex"));
  await db.insert(students).values({ username, passwordHash, avatarUrl: avatarUrl ?? null, email: email ?? null });
  const student = (await db.select().from(students).where(eq(students.username, username)).limit(1))[0];
  await db.insert(studentOauthAccounts).values({ studentId: student.id, provider, providerUserId });
  return student;
}
