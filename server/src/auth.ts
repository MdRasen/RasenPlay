import { hashPassword, sha256Hex, verifyDummy, verifyPassword } from "./crypto";
import { fail, json } from "./http";
import { publicUser, type Env, type UserRow } from "./types";
import { validateAvatar, validateDisplayName, validatePassword } from "./validate";

const SESSION_DAYS = 30;
const DAY = 86_400;

export interface AuthContext {
  user: UserRow;
  sessionId: string;
  tokenHash: string;
  expiresAt: number;
}

interface SessionJoin extends UserRow {
  session_id: string;
  token_hash: string;
  expires_at: number;
  last_seen_at: number;
  revoked_at: number | null;
}

const seconds = (): number => Math.floor(Date.now() / 1000);

function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function authenticate(request: Request, env: Env): Promise<AuthContext | null> {
  const token = bearer(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.*, s.id AS session_id, s.token_hash, s.expires_at, s.last_seen_at, s.revoked_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?1`,
  )
    .bind(tokenHash)
    .first<SessionJoin>();
  if (!row || row.revoked_at !== null || row.expires_at <= seconds()) return null;
  if (row.active !== 1) {
    await env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL")
      .bind(seconds(), row.id)
      .run();
    return null;
  }
  const now = seconds();
  // Sliding expiry, once an hour at most so a busy client doesn't write on every request.
  if (row.expires_at < now + (SESSION_DAYS - 1) * DAY && row.last_seen_at < now - 3_600) {
    const expiresAt = now + SESSION_DAYS * DAY;
    await env.DB.prepare("UPDATE sessions SET last_seen_at = ?1, expires_at = ?2 WHERE id = ?3")
      .bind(now, expiresAt, row.session_id)
      .run();
    row.expires_at = expiresAt;
  }
  return { user: row, sessionId: row.session_id, tokenHash, expiresAt: row.expires_at };
}

export async function audit(env: Env, actorId: string | null, action: string, targetId: string | null, detail: string | null): Promise<void> {
  await env.DB.prepare("INSERT INTO audit_log (at, actor_id, action, target_id, detail) VALUES (?1, ?2, ?3, ?4, ?5)")
    .bind(seconds(), actorId, action, targetId, detail)
    .run();
}

async function lockedUntil(env: Env, key: string): Promise<number> {
  const row = await env.DB.prepare("SELECT locked_until FROM login_attempts WHERE key = ?1").bind(key).first<{ locked_until: number | null }>();
  return row?.locked_until ?? 0;
}

async function recordFailure(env: Env, key: string): Promise<void> {
  const now = seconds();
  const row = await env.DB.prepare("SELECT count, first_at FROM login_attempts WHERE key = ?1")
    .bind(key)
    .first<{ count: number; first_at: number }>();
  if (!row || row.first_at < now - 900) {
    await env.DB.prepare("INSERT OR REPLACE INTO login_attempts (key, count, first_at, locked_until) VALUES (?1, 1, ?2, NULL)")
      .bind(key, now)
      .run();
    return;
  }
  const count = row.count + 1;
  const lock = count >= 5 ? now + 900 : null;
  await env.DB.prepare("UPDATE login_attempts SET count = ?1, locked_until = ?2 WHERE key = ?3")
    .bind(count, lock, key)
    .run();
}

const attemptKey = (request: Request, username: string): string => {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  return `${username}|${ip}`;
};

export async function login(request: Request, env: Env, body: Record<string, unknown>): Promise<Response> {
  if (typeof body.username !== "string" || typeof body.password !== "string") {
    return fail("bad_request", "Enter a username and password.", 400);
  }
  const username = body.username.trim().toLowerCase();
  const password = body.password;
  if (!username || !password || username.length > 64 || password.length > 256) {
    return fail("bad_request", "Enter a username and password.", 400);
  }
  const key = attemptKey(request, username);
  if ((await lockedUntil(env, key)) > seconds()) {
    return fail("too_many_attempts", "Too many attempts. Try again in 15 minutes.", 429);
  }
  const user = await env.DB.prepare("SELECT * FROM users WHERE username_lower = ?1").bind(username).first<UserRow>();
  // Unknown usernames still spend the verification work, so timing doesn't reveal whether an account exists.
  const verified = user ? await verifyPassword(password, user.password_hash) : (await verifyDummy(password), false);
  if (!user || !verified || user.active !== 1) {
    await recordFailure(env, key);
    await audit(env, user?.id ?? null, "login_fail", user?.id ?? null, null);
    return fail("invalid_credentials", "Incorrect username or password.", 401);
  }
  await env.DB.prepare("DELETE FROM login_attempts WHERE key = ?1").bind(key).run();
  const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const tokenHash = await sha256Hex(token);
  const now = seconds();
  const expiresAt = now + SESSION_DAYS * DAY;
  await env.DB.prepare(
    "INSERT INTO sessions (id, user_id, token_hash, created_at, last_seen_at, expires_at, revoked_at) VALUES (?1, ?2, ?3, ?4, ?4, ?5, NULL)",
  )
    .bind(crypto.randomUUID(), user.id, tokenHash, now, expiresAt)
    .run();
  await env.DB.prepare("UPDATE users SET last_login_at = ?1 WHERE id = ?2").bind(now, user.id).run();
  await audit(env, user.id, "login_ok", user.id, null);
  user.last_login_at = now;
  return json({ token, expiresAt, user: publicUser(user) });
}

export async function me(context: AuthContext): Promise<Response> {
  return json({ user: publicUser(context.user), expiresAt: context.expiresAt });
}

export async function logout(env: Env, context: AuthContext): Promise<Response> {
  await env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE id = ?2").bind(seconds(), context.sessionId).run();
  await audit(env, context.user.id, "logout", context.user.id, null);
  return json({ ok: true });
}

export async function updateProfile(env: Env, context: AuthContext, body: Record<string, unknown>): Promise<Response> {
  if (context.user.must_change_password === 1) {
    return fail("password_change_required", "Change your password first.", 403);
  }
  let displayName: string;
  let avatar: string;
  try {
    displayName = body.displayName === undefined ? context.user.display_name : validateDisplayName(body.displayName);
    avatar = body.avatar === undefined ? context.user.avatar : validateAvatar(body.avatar);
  } catch (error) {
    return fail("validation", (error as Error).message, 400);
  }
  await env.DB.prepare("UPDATE users SET display_name = ?1, avatar = ?2, updated_at = ?3 WHERE id = ?4")
    .bind(displayName, avatar, seconds(), context.user.id)
    .run();
  const updated = await env.DB.prepare("SELECT * FROM users WHERE id = ?1").bind(context.user.id).first<UserRow>();
  return json({ user: publicUser(updated!) });
}

export async function changePassword(env: Env, context: AuthContext, body: Record<string, unknown>): Promise<Response> {
  if (typeof body.currentPassword !== "string" || !(await verifyPassword(body.currentPassword, context.user.password_hash))) {
    return fail("invalid_credentials", "Your current password is incorrect.", 400);
  }
  let next: string;
  try {
    next = validatePassword(body.newPassword);
  } catch (error) {
    return fail("validation", (error as Error).message, 400);
  }
  const hash = await hashPassword(next);
  const now = seconds();
  await env.DB.prepare("UPDATE users SET password_hash = ?1, must_change_password = 0, updated_at = ?2 WHERE id = ?3")
    .bind(hash, now, context.user.id)
    .run();
  // Keep the session that changed the password; every other device has to sign in again.
  await env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE user_id = ?2 AND id <> ?3 AND revoked_at IS NULL")
    .bind(now, context.user.id, context.sessionId)
    .run();
  await audit(env, context.user.id, "password_changed", context.user.id, null);
  return json({ ok: true, user: publicUser({ ...context.user, must_change_password: 0 }) });
}
