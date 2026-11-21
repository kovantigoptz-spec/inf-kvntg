import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import {
  parseSessionTokenFull,
  parseStudentSessionTokenFull,
  createSessionToken,
  createStudentSessionToken,
  buildSessionCookie,
  shouldRenewSession,
  getAdminById,
  getStudentById,
  sessionCookieName,
  SESSION_TTL_SECONDS,
} from "./auth";
import type { admins, students } from "../db/schema";

export type AdminUser = typeof admins.$inferSelect;
export type StudentUser = typeof students.$inferSelect;

export type TrpcContext = {
  req: Request;
  resHeaders: Headers;
  admin: AdminUser | null;
  student: StudentUser | null;
};

function parseCookies(cookieHeader: string): Record<string, string> {
  return Object.fromEntries(
    cookieHeader
      .split(";")
      .map((c) => c.trim())
      .filter(Boolean)
      .map((c) => {
        const idx = c.indexOf("=");
        return [c.slice(0, idx), decodeURIComponent(c.slice(idx + 1))];
      }),
  );
}

export async function createContext(
  opts: FetchCreateContextFnOptions,
): Promise<TrpcContext> {
  const cookies = parseCookies(opts.req.headers.get("cookie") ?? "");
  const token = cookies[sessionCookieName()];

  let admin: AdminUser | null = null;
  const adminSession = parseSessionTokenFull(token);
  if (adminSession) {
    admin = await getAdminById(adminSession.id);
  }

  let student: StudentUser | null = null;
  let studentSession: { id: number; expiry: number } | null = null;
  if (!admin) {
    studentSession = parseStudentSessionTokenFull(token);
    if (studentSession) {
      student = await getStudentById(studentSession.id);
      // Заблокированного ученика считаем неавторизованным: studentProcedure вернёт 401,
      // интерфейс покажет форму входа. Сама кука при этом остаётся валидной.
      if (student && student.blockedAt) student = null;
    }
  }

  // Скользящее продление сессии: пока пользователь активен, сброса нет —
  // кука перевыпускается с полным сроком, когда старый подходит к порогу.
  const actor = admin ? ({ kind: "admin" as const, session: adminSession }) : student ? ({ kind: "student" as const, session: studentSession }) : null;
  if (actor?.session && shouldRenewSession(actor.session.expiry)) {
    const fresh =
      actor.kind === "admin"
        ? createSessionToken(actor.session.id)
        : createStudentSessionToken(actor.session.id);
    const secure = (opts.req.headers.get("x-forwarded-proto") ?? "") === "https";
    opts.resHeaders.append("set-cookie", buildSessionCookie(fresh, SESSION_TTL_SECONDS, secure));
  }

  return { req: opts.req, resHeaders: opts.resHeaders, admin, student };
}
