import { audit, authenticate, type AuthContext } from "./auth";
import { fail, json } from "./http";
import type { Env } from "./types";

// The video servers are shared by every account: an admin sets them once, and the app uses them
// everywhere. They live in the meta table as one small JSON document.
const META_KEY = "video_servers";
const CONTROL = /[\u0000-\u001f\u007f]/;

export interface VideoServer {
  name: string;
  movie: string;
  tv: string;
  note?: string;
  accent?: string;
}

const clean = (value: unknown, field: string, max: number): string => {
  if (typeof value !== "string") throw new Error(`${field} must be text.`);
  const text = value.trim();
  if (!text) throw new Error(`${field} is required.`);
  if (text.length > max) throw new Error(`${field} is too long.`);
  if (CONTROL.test(text) || text.includes("|")) throw new Error(`${field} can't contain | or control characters.`);
  return text;
};

const optional = (value: unknown, field: string, max: number): string => {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Error(`${field} must be text.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${field} is too long.`);
  if (CONTROL.test(text) || text.includes("|")) throw new Error(`${field} can't contain | or control characters.`);
  return text;
};

const link = (value: unknown, field: string, parts: string[]): string => {
  const text = typeof value === "string" ? value.trim() : "";
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error(`${field} must be an https:// link.`);
  }
  if (parsed.protocol !== "https:" || /[\s|]/.test(text)) throw new Error(`${field} must be an https:// link.`);
  for (const part of parts) if (!text.includes(part)) throw new Error(`${field} needs ${part}.`);
  return text;
};

function validateServer(raw: unknown, index: number): VideoServer {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`Server ${index + 1} is not valid.`);
  const entry = raw as Record<string, unknown>;
  const n = index + 1;
  const server: VideoServer = {
    name: clean(entry.name, `Server ${n} name`, 50),
    movie: link(entry.movie, `Server ${n} movie link`, ["{tmdb_id}"]),
    tv: link(entry.tv, `Server ${n} TV link`, ["{tmdb_id}", "{season}", "{episode}"]),
  };
  const note = optional(entry.note, `Server ${n} note`, 80);
  if (note) server.note = note;
  if (entry.accent !== undefined && entry.accent !== null && entry.accent !== "") {
    if (typeof entry.accent !== "string" || !/^#[0-9a-f]{6}$/i.test(entry.accent)) {
      throw new Error(`Server ${n} accent must be a hex colour like #2563eb.`);
    }
    server.accent = entry.accent.toLowerCase();
  }
  return server;
}

export function validateServers(value: unknown): VideoServer[] {
  if (!Array.isArray(value)) throw new Error("Send the server list as an array.");
  return value.map(validateServer);
}

async function stored(env: Env): Promise<{ servers: VideoServer[]; updatedAt: number }> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = ?1").bind(META_KEY).first<{ value: string }>();
  if (!row) return { servers: [], updatedAt: 0 };
  try {
    const parsed = JSON.parse(row.value) as { servers?: unknown; updatedAt?: unknown };
    return { servers: validateServers(parsed.servers ?? []), updatedAt: Number(parsed.updatedAt) || 0 };
  } catch {
    return { servers: [], updatedAt: 0 };
  }
}

// Any signed-in account can read the presets. They are public links between the admin and their group.
export async function getServers(request: Request, env: Env): Promise<Response> {
  const context = await authenticate(request, env);
  if (!context) return fail("auth_required", "Sign in to continue.", 401);
  return json(await stored(env));
}

export async function saveServers(request: Request, env: Env, body: Record<string, unknown>): Promise<Response> {
  const context: AuthContext | null = await authenticate(request, env);
  if (!context) return fail("auth_required", "Sign in to continue.", 401);
  if (context.user.must_change_password === 1) return fail("password_change_required", "Change your password first.", 403);
  if (context.user.role !== "admin") return fail("forbidden", "Only an admin can change video servers.", 403);

  let servers: VideoServer[];
  try {
    servers = validateServers(body.servers);
  } catch (error) {
    return fail("validation", (error as Error).message, 400);
  }
  const updatedAt = Math.floor(Date.now() / 1000);
  await env.DB.prepare("INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .bind(META_KEY, JSON.stringify({ servers, updatedAt }))
    .run();
  await audit(env, context.user.id, "servers_updated", null, `${servers.length} servers`);
  return json({ servers, updatedAt });
}
