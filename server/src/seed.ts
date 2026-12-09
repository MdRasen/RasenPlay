import { hashPassword } from "./crypto";
import type { Env } from "./types";
import { validatePassword, validateUsername } from "./validate";

const seconds = (): number => Math.floor(Date.now() / 1000);

/**
 * Creates the seeded admin on the first request when the users table is empty.
 * A meta row claims the work so two simultaneous requests cannot both seed.
 */
export async function ensureSeeded(env: Env): Promise<void> {
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  if ((count?.n ?? 0) > 0) return;
  if (!env.SEED_ADMIN_USERNAME || !env.SEED_ADMIN_PASSWORD) return;

  const username = validateUsername(env.SEED_ADMIN_USERNAME);
  const password = validatePassword(env.SEED_ADMIN_PASSWORD);
  const claim = await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('seed', 'running') ON CONFLICT (key) DO NOTHING").run();
  if ((claim.meta.changes ?? 0) === 0) return;

  try {
    const now = seconds();
    await env.DB.prepare(
      `INSERT INTO users
         (id, username, username_lower, display_name, password_hash, role, active, avatar,
          must_change_password, created_at, updated_at, last_login_at)
       VALUES (?1, ?2, ?3, ?2, ?4, 'admin', 1, 'default', 1, ?5, ?5, NULL)`,
    )
      .bind(crypto.randomUUID(), username, username.toLowerCase(), await hashPassword(password), now)
      .run();
    await env.DB.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seed', 'done')").run();
  } catch (error) {
    await env.DB.prepare("DELETE FROM meta WHERE key = 'seed'").run();
    throw error;
  }
}

export async function initialized(env: Env): Promise<boolean> {
  try {
    await ensureSeeded(env);
  } catch (error) {
    console.error("seed failed", error);
  }
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  return (count?.n ?? 0) > 0;
}
