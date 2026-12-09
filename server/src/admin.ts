import { authenticate, audit, type AuthContext } from "./auth";
import { hashPassword } from "./crypto";
import { fail, json } from "./http";
import { publicUser, type Env, type UserRow } from "./types";
import { generatePassword, validateActive, validatePassword, validateRole, validateUsername } from "./validate";

const seconds = (): number => Math.floor(Date.now() / 1000);

async function admin(request: Request, env: Env): Promise<AuthContext | Response> {
  const context = await authenticate(request, env);
  if (!context) return fail("auth_required", "Sign in to continue.", 401);
  if (context.user.must_change_password === 1) return fail("password_change_required", "Change your password first.", 403);
  if (context.user.role !== "admin") return fail("forbidden", "Only an admin can manage accounts.", 403);
  return context;
}

export async function listUsers(request: Request, env: Env): Promise<Response> {
  const context = await admin(request, env);
  if (context instanceof Response) return context;
  const rows = await env.DB.prepare(
    `SELECT * FROM users ORDER BY active DESC, role = 'admin' DESC, display_name COLLATE NOCASE, username COLLATE NOCASE LIMIT 500`,
  ).all<UserRow>();
  return json({ users: (rows.results ?? []).map(publicUser) });
}

export async function createUser(request: Request, env: Env, body: Record<string, unknown>): Promise<Response> {
  const context = await admin(request, env);
  if (context instanceof Response) return context;

  let username: string;
  let role: "admin" | "user";
  let active: boolean;
  let password: string;
  let generated: string | null = null;
  try {
    username = validateUsername(body.username);
    role = validateRole(body.role);
    active = validateActive(body.active);
    if (body.password === undefined || body.password === null || body.password === "") {
      generated = generatePassword();
      password = generated;
    } else {
      password = validatePassword(body.password);
    }
  } catch (error) {
    return fail("validation", (error as Error).message, 400);
  }

  const now = seconds();
  try {
    await env.DB.prepare(
      `INSERT INTO users
         (id, username, username_lower, display_name, password_hash, role, active, avatar,
          must_change_password, created_at, updated_at, last_login_at)
       VALUES (?1, ?2, ?3, ?2, ?4, ?5, ?6, 'default', 1, ?7, ?7, NULL)`,
    )
      .bind(crypto.randomUUID(), username, username.toLowerCase(), await hashPassword(password), role, active ? 1 : 0, now)
      .run();
  } catch (error) {
    if (String(error).toLowerCase().includes("unique")) return fail("username_taken", "That username is already taken.", 409);
    throw error;
  }
  const created = await env.DB.prepare("SELECT * FROM users WHERE username_lower = ?1").bind(username.toLowerCase()).first<UserRow>();
  await audit(env, context.user.id, "user_created", created?.id ?? null, role);
  return json({ user: publicUser(created!), generatedPassword: generated }, 201);
}

export async function updateUser(request: Request, env: Env, id: string, body: Record<string, unknown>): Promise<Response> {
  const context = await admin(request, env);
  if (context instanceof Response) return context;

  const target = await env.DB.prepare("SELECT * FROM users WHERE id = ?1").bind(id).first<UserRow>();
  if (!target) return fail("not_found", "That account no longer exists.", 404);

  let role: "admin" | "user";
  let active: boolean;
  try {
    role = body.role === undefined ? target.role : validateRole(body.role);
    active = body.active === undefined ? target.active === 1 : validateActive(body.active);
  } catch (error) {
    return fail("validation", (error as Error).message, 400);
  }

  const losesAdmin = target.role === "admin" && (role !== "admin" || !active);
  if (losesAdmin && context.user.id === target.id) {
    return fail("self_lockout", "You can't remove your own admin access.", 409);
  }
  if (losesAdmin && target.active === 1) {
    const others = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id <> ?1",
    )
      .bind(target.id)
      .first<{ n: number }>();
    if ((others?.n ?? 0) === 0) return fail("last_admin", "Keep at least one active admin.", 409);
  }

  const now = seconds();
  await env.DB.prepare("UPDATE users SET role = ?1, active = ?2, updated_at = ?3 WHERE id = ?4")
    .bind(role, active ? 1 : 0, now, target.id)
    .run();
  if (!active) {
    await env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL").bind(now, target.id).run();
  }
  await audit(env, context.user.id, losesAdmin ? "admin_removed" : "user_updated", target.id, `role=${role} active=${active}`);
  const updated = await env.DB.prepare("SELECT * FROM users WHERE id = ?1").bind(target.id).first<UserRow>();
  return json({ user: publicUser(updated!) });
}

export async function resetPassword(request: Request, env: Env, id: string, body: Record<string, unknown>): Promise<Response> {
  const context = await admin(request, env);
  if (context instanceof Response) return context;

  const target = await env.DB.prepare("SELECT * FROM users WHERE id = ?1").bind(id).first<UserRow>();
  if (!target) return fail("not_found", "That account no longer exists.", 404);

  let password: string;
  let generated: string | null = null;
  try {
    if (body.password === undefined || body.password === null || body.password === "") {
      generated = generatePassword();
      password = generated;
    } else {
      password = validatePassword(body.password);
    }
  } catch (error) {
    return fail("validation", (error as Error).message, 400);
  }

  const now = seconds();
  await env.DB.prepare("UPDATE users SET password_hash = ?1, must_change_password = 1, updated_at = ?2 WHERE id = ?3")
    .bind(await hashPassword(password), now, target.id)
    .run();
  await env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL").bind(now, target.id).run();
  await audit(env, context.user.id, "password_reset", target.id, null);
  return json({ ok: true, generatedPassword: generated });
}

export async function auditLog(request: Request, env: Env): Promise<Response> {
  const context = await admin(request, env);
  if (context instanceof Response) return context;
  const rows = await env.DB.prepare(
    "SELECT id, at, actor_id, action, target_id, detail FROM audit_log ORDER BY at DESC, id DESC LIMIT 200",
  ).all();
  return json({ entries: rows.results ?? [] });
}
