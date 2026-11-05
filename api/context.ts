import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import {
  parseSessionToken,
  parseStudentSessionToken,
  getAdminById,
  getStudentById,
  sessionCookieName,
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
  const adminId = parseSessionToken(token);
  if (adminId) {
    admin = await getAdminById(adminId);
  }

  let student: StudentUser | null = null;
  if (!admin) {
    const studentId = parseStudentSessionToken(token);
    if (studentId) {
      student = await getStudentById(studentId);
      // Заблокированного ученика считаем неавторизованным: studentProcedure вернёт 401,
      // интерфейс покажет форму входа. Сама кука при этом остаётся валидной.
      if (student && student.blockedAt) student = null;
    }
  }

  return { req: opts.req, resHeaders: opts.resHeaders, admin, student };
}
