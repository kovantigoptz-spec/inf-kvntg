import { Hono } from "hono";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { env } from "../lib/env";
import { log } from "../lib/logger";
import {
  createStudentSessionToken,
  findOrCreateOauthStudent,
  sessionCookieName,
} from "../auth";

export const oauthRoutes = new Hono();

// ---------------------------------------------------------------------------
// Общие helpers
// ---------------------------------------------------------------------------

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function signValue(value: string): string {
  return createHmac("sha256", env.appSecret).update(value).digest("base64url");
}

function randomToken(bytes = 32): string {
  return base64url(randomBytes(bytes));
}

// redirect_uri OAuth-флоу. В проде — ТОЛЬКО из env (APP_ORIGIN): значение
// должно точно совпадать с зарегистрированным у провайдера, а Host клиент
// подменяет элементарно (host header injection). Фолбэк на заголовки — для
// локальной разработки без APP_ORIGIN.
function requestOrigin(c: {
  req: { header: (n: string) => string | undefined; url: string };
}): string {
  if (env.appOrigin) return env.appOrigin;
  const proto = c.req.header("x-forwarded-proto") ?? new URL(c.req.url).protocol.replace(":", "");
  const host = c.req.header("x-forwarded-host") ?? c.req.header("host") ?? new URL(c.req.url).host;
  return `${proto}://${host}`;
}

// Атрибуты сессионной куки ученика — зеркалят логику api/routers/auth.ts
function sessionCookie(
  c: { req: { header: (n: string) => string | undefined; url: string } },
  token: string,
  maxAge: number,
): string {
  const proto = c.req.header("x-forwarded-proto") ?? "";
  const secure = proto === "https" || new URL(c.req.url).protocol === "https:";
  const base = `${sessionCookieName()}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${maxAge}`;
  return secure ? `${base}; Secure; SameSite=Lax` : `${base}; SameSite=Lax`;
}

type OauthState = { state: string; verifier?: string; exp: number };

function setOauthStateCookie(c: { header: (name: string, value: string, opts?: { append?: boolean }) => void }, name: string, payload: OauthState) {
  const body = base64url(Buffer.from(JSON.stringify(payload), "utf8"));
  c.header("set-cookie", `${name}=${body}.${signValue(body)}; Path=/; HttpOnly; Max-Age=600; SameSite=Lax`);
}

function readOauthStateCookie(
  c: { req: { header: (n: string) => string | undefined } },
  name: string,
): OauthState | null {
  const raw = (c.req.header("cookie") ?? "")
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${name}=`));
  if (!raw) return null;
  const value = decodeURIComponent(raw.slice(name.length + 1));
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  const expected = signValue(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as OauthState;
    if (!payload.state || typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function clearOauthStateCookie(c: { header: (name: string, value: string, opts?: { append?: boolean }) => void }, name: string) {
  c.header("set-cookie", `${name}=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax`);
}

function redirectToLogin(c: { redirect: (url: string) => Response }, message: string) {
  return c.redirect(`/login?oauth_error=${encodeURIComponent(message)}`);
}

async function jsonOrNull(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Конфигурация для фронтенда (показывать ли кнопки входа)
// ---------------------------------------------------------------------------

oauthRoutes.get("/config", (c) => {
  return c.json({
    vk: Boolean(env.vkIdClientId && vkServiceToken()),
    yandex: Boolean(env.yandexClientId && env.yandexClientSecret),
  });
});

// Сервисный ключ доступа из кабинета VK ID (устаревшее имя — клиентский секрет)
function vkServiceToken(): string {
  return env.vkIdServiceToken || env.vkIdClientSecret;
}

// ---------------------------------------------------------------------------
// VK ID — OAuth 2.1 с обязательным PKCE
// ---------------------------------------------------------------------------

oauthRoutes.get("/vk", (c) => {
  if (!env.vkIdClientId || !vkServiceToken()) {
    return c.text(
      "Вход через VK ID не настроен. Задайте VK_ID_CLIENT_ID и VK_ID_SERVICE_TOKEN.",
      503,
    );
  }
  const state = randomToken(16);
  const verifier = randomToken(48);
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  setOauthStateCookie(c, "oauth_vk", { state, verifier, exp: Date.now() + 10 * 60 * 1000 });
  const url = new URL("https://id.vk.ru/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", env.vkIdClientId);
  url.searchParams.set("redirect_uri", `${requestOrigin(c)}/api/auth/oauth/vk/callback`);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "email");
  return c.redirect(url.toString());
});

oauthRoutes.get("/vk/callback", async (c) => {
  const fail = (msg: string) => redirectToLogin(c, msg);
  const code = c.req.query("code");
  const state = c.req.query("state") ?? "";
  const deviceId = c.req.query("device_id") ?? "";
  const providerError =
    c.req.query("error_description") ?? c.req.query("error") ?? "";
  clearOauthStateCookie(c, "oauth_vk");

  if (!code) {
    return fail(providerError ? `Вход через VK ID отменён: ${providerError}` : "VK ID не вернул код авторизации.");
  }
  const saved = readOauthStateCookie(c, "oauth_vk");
  if (!saved || saved.state !== state) {
    return fail("Не удалось проверить состояние входа. Попробуйте войти ещё раз.");
  }
  if (!deviceId) {
    return fail("VK ID не вернул идентификатор устройства.");
  }

  let tokenRes: Response;
  try {
    tokenRes = await fetch("https://id.vk.ru/oauth2/auth", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: env.vkIdClientId,
        service_token: vkServiceToken(),
        code,
        code_verifier: saved.verifier ?? "",
        device_id: deviceId,
        redirect_uri: `${requestOrigin(c)}/api/auth/oauth/vk/callback`,
        state,
      }),
    });
  } catch (e) {
    log.error(`oauth vk: ошибка обмена кода: ${String(e)}`);
    return fail("Не удалось связаться с VK ID. Попробуйте позже.");
  }
  const tokenData = await jsonOrNull(tokenRes);
  const accessToken = tokenData?.access_token;
  if (!tokenRes.ok || typeof accessToken !== "string" || !accessToken) {
    log.warn(`oauth vk: отказ при обмене кода: HTTP ${tokenRes.status}`);
    return fail("VK ID отклонил запрос на вход. Попробуйте ещё раз.");
  }

  const infoRes = await fetch(
    `https://id.vk.ru/oauth2/user_info?client_id=${encodeURIComponent(env.vkIdClientId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ access_token: accessToken }),
    },
  );
  const info = await jsonOrNull(infoRes);
  const user = (info?.user ?? null) as Record<string, unknown> | null;
  const providerUserId = user?.user_id;
  if (!providerUserId) {
    return fail("VK ID не вернул данные пользователя.");
  }
  const firstName = typeof user?.first_name === "string" ? user.first_name : "";
  const lastName = typeof user?.last_name === "string" ? user.last_name : "";
  const preferred = [firstName, lastName].filter(Boolean).join(" ").trim() || `vk_${providerUserId}`;
  const vkAvatar =
    (typeof user?.avatar === "string" && user.avatar) ||
    (typeof user?.photo === "string" && user.photo) ||
    null;
  // Email приходит в ответе на обмен кода (если пользователь разрешил доступ)
  const vkEmail =
    (typeof tokenData?.email === "string" && tokenData.email) ||
    (typeof user?.email === "string" && user.email) ||
    null;
  let student;
  try {
    student = await findOrCreateOauthStudent("vk", String(providerUserId), preferred, vkAvatar, vkEmail);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Не удалось выполнить вход. Попробуйте позже.");
  }
  c.header("set-cookie", sessionCookie(c, createStudentSessionToken(student.id), 60 * 60 * 12));
  return c.redirect("/dashboard");
});

// ---------------------------------------------------------------------------
// Яндекс ID — OAuth 2.0
// ---------------------------------------------------------------------------

oauthRoutes.get("/yandex", (c) => {
  if (!env.yandexClientId || !env.yandexClientSecret) {
    return c.text(
      "Вход через Яндекс не настроен. Задайте YANDEX_CLIENT_ID и YANDEX_CLIENT_SECRET.",
      503,
    );
  }
  const state = randomToken(16);
  setOauthStateCookie(c, "oauth_ya", { state, exp: Date.now() + 10 * 60 * 1000 });
  const url = new URL("https://oauth.yandex.ru/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", env.yandexClientId);
  url.searchParams.set("redirect_uri", `${requestOrigin(c)}/api/auth/oauth/yandex/callback`);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "login:info login:email");
  return c.redirect(url.toString());
});

oauthRoutes.get("/yandex/callback", async (c) => {
  const fail = (msg: string) => redirectToLogin(c, msg);
  const code = c.req.query("code");
  const state = c.req.query("state") ?? "";
  const providerError = c.req.query("error_description") ?? c.req.query("error") ?? "";
  clearOauthStateCookie(c, "oauth_ya");

  if (!code) {
    return fail(providerError ? `Вход через Яндекс отменён: ${providerError}` : "Яндекс не вернул код авторизации.");
  }
  const saved = readOauthStateCookie(c, "oauth_ya");
  if (!saved || saved.state !== state) {
    return fail("Не удалось проверить состояние входа. Попробуйте войти ещё раз.");
  }

  let tokenRes: Response;
  try {
    tokenRes = await fetch("https://oauth.yandex.ru/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: env.yandexClientId,
        client_secret: env.yandexClientSecret,
      }),
    });
  } catch (e) {
    log.error(`oauth yandex: ошибка обмена кода: ${String(e)}`);
    return fail("Не удалось связаться с Яндексом. Попробуйте позже.");
  }
  const tokenData = await jsonOrNull(tokenRes);
  const accessToken = tokenData?.access_token;
  if (!tokenRes.ok || typeof accessToken !== "string" || !accessToken) {
    log.warn(`oauth yandex: отказ при обмене кода: HTTP ${tokenRes.status}`);
    return fail("Яндекс отклонил запрос на вход. Попробуйте ещё раз.");
  }

  const infoRes = await fetch("https://login.yandex.ru/info?format=json", {
    headers: { Authorization: `OAuth ${accessToken}` },
  });
  const info = await jsonOrNull(infoRes);
  const providerUserId = info?.id;
  if (!providerUserId) {
    return fail("Яндекс не вернул данные пользователя.");
  }
  const displayName =
    (typeof info?.real_name === "string" && info.real_name) ||
    (typeof info?.first_name === "string" &&
    typeof info?.last_name === "string" &&
    info.first_name &&
    info.last_name
      ? `${info.first_name} ${info.last_name}`
      : "") ||
    (typeof info?.first_name === "string" && info.first_name) ||
    (typeof info?.display_name === "string" && info.display_name) ||
    (typeof info?.login === "string" && info.login) ||
    `ya_${providerUserId}`;
  const yaAvatarId = typeof info?.default_avatar_id === "string" ? info.default_avatar_id : "";
  const yaAvatar = yaAvatarId
    ? `https://avatars.mds.yandex.net/get-yapic/${yaAvatarId}/islands-200`
    : null;
  const yaEmails = Array.isArray(info?.emails) ? (info.emails as unknown[]) : [];
  const yaEmail =
    (typeof info?.default_email === "string" && info.default_email) ||
    (typeof yaEmails[0] === "string" ? yaEmails[0] : null);
  let student;
  try {
    student = await findOrCreateOauthStudent("yandex", String(providerUserId), displayName, yaAvatar, yaEmail);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Не удалось выполнить вход. Попробуйте позже.");
  }
  c.header("set-cookie", sessionCookie(c, createStudentSessionToken(student.id), 60 * 60 * 12));
  return c.redirect("/dashboard");
});
