import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

const root = "https://accounts.test";
const SEED = "seed-admin-password-1";

// Each test gets an empty database, then the seeded admin is created on its first health check.
beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions"),
    env.DB.prepare("DELETE FROM login_attempts"),
    env.DB.prepare("DELETE FROM audit_log"),
    env.DB.prepare("DELETE FROM users"),
    env.DB.prepare("DELETE FROM meta"),
  ]);
});

const call = (path: string, init: RequestInit = {}) =>
  SELF.fetch(`${root}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });

const json = (response: Response): Promise<any> => response.json();

// Every test starts from a fresh copy of the migrated database, so the seeded admin is always present.
const ready = async () => {
  const body = await json(await call("/v1/health"));
  expect(body).toMatchObject({ ok: true, service: "rasenplay-accounts", initialized: true });
};

async function login(username: string, password: string) {
  const response = await call("/v1/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
  return { response, body: await json(response) };
}

async function adminToken(password = SEED): Promise<string> {
  const { response, body } = await login("admin", password);
  expect(response.status).toBe(200);
  return body.token;
}

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

describe("account server", () => {
  it("reports readiness without leaking the seed password", async () => {
    await ready();
    const body = await json(await call("/v1/health"));
    expect(JSON.stringify(body)).not.toContain(SEED);
  });

  it("signs the seeded admin in and asks for a new password", async () => {
    await ready();
    const { response, body } = await login("ADMIN", SEED);
    expect(response.status).toBe(200);
    expect(body.user).toMatchObject({ username: "admin", role: "admin", mustChangePassword: true });
    expect(body.user.passwordHash).toBeUndefined();
    expect(body.token.length).toBeGreaterThan(20);

    const me = await call("/v1/auth/me", { headers: auth(body.token) });
    expect(me.status).toBe(200);
    expect((await json(me)).user.username).toBe("admin");
  });

  it("gives the same answer for a wrong password and an unknown username", async () => {
    await ready();
    const wrong = await login("admin", "not-the-password");
    const missing = await login("nobody", "not-the-password");
    expect(wrong.response.status).toBe(401);
    expect(missing.response.status).toBe(401);
    expect(wrong.body).toEqual(missing.body);
  });

  it("locks a username and address after five failures", async () => {
    await ready();
    const ip = { "cf-connecting-ip": "198.51.100.7" };
    const attempt = () =>
      call("/v1/auth/login", {
        method: "POST",
        headers: ip,
        body: JSON.stringify({ username: "admin", password: "wrong-password" }),
      });
    for (let i = 0; i < 5; i += 1) await attempt();
    const locked = await call("/v1/auth/login", {
      method: "POST",
      headers: ip,
      body: JSON.stringify({ username: "admin", password: SEED }),
    });
    expect(locked.status).toBe(429);
    expect((await json(locked)).error.code).toBe("too_many_attempts");
  });

  it("runs the whole account lifecycle", async () => {
    await ready();
    const token = await adminToken();
    const secondDevice = await adminToken();

    // A password change keeps this session and revokes the others.
    const change = await call("/v1/auth/me/password", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ currentPassword: SEED, newPassword: "a-much-better-passphrase" }),
    });
    expect(change.status).toBe(200);
    expect((await json(change)).user.mustChangePassword).toBe(false);
    expect((await call("/v1/auth/me", { headers: auth(secondDevice) })).status).toBe(401);
    expect((await login("admin", SEED)).response.status).toBe(401);

    // Profile editing is limited to the display name and picture.
    const profile = await call("/v1/auth/me", {
      method: "PATCH",
      headers: auth(token),
      body: JSON.stringify({ displayName: "Head Admin", avatar: "aurora" }),
    });
    expect(profile.status).toBe(200);
    expect((await json(profile)).user).toMatchObject({ displayName: "Head Admin", avatar: "aurora" });

    const badAvatar = await call("/v1/auth/me", {
      method: "PATCH",
      headers: auth(token),
      body: JSON.stringify({ avatar: "not-a-picture" }),
    });
    expect(badAvatar.status).toBe(400);

    // Admin creates an account; without a password the server generates one.
    const createdResponse = await call("/v1/admin/users", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ username: "viewer", role: "user", active: true }),
    });
    expect(createdResponse.status).toBe(201);
    const created = await json(createdResponse);
    expect(created.generatedPassword).toMatch(/^Rz.{17}a9$/);
    expect(created.user).toMatchObject({ username: "viewer", role: "user", active: true });

    const taken = await call("/v1/admin/users", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ username: "VIEWER", role: "user", active: true, password: "another-long-pass" }),
    });
    expect(taken.status).toBe(409);

    // The new account has to change its password, so it can't reach admin endpoints yet either.
    const asUser = await login("viewer", created.generatedPassword);
    expect(asUser.response.status).toBe(200);
    expect(asUser.body.user.mustChangePassword).toBe(true);
    const forbidden = await call("/v1/admin/users", { headers: auth(asUser.body.token) });
    expect(forbidden.status).toBe(403);

    // Deactivating signs it out everywhere and blocks the next sign-in.
    const disabled = await call(`/v1/admin/users/${created.user.id}`, {
      method: "PATCH",
      headers: auth(token),
      body: JSON.stringify({ active: false }),
    });
    expect(disabled.status).toBe(200);
    expect((await call("/v1/auth/me", { headers: auth(asUser.body.token) })).status).toBe(401);
    expect((await login("viewer", created.generatedPassword)).response.status).toBe(401);

    // A reset password works again and must be changed at the next sign-in.
    const reset = await call(`/v1/admin/users/${created.user.id}/password`, {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ active: true, password: "reset-by-the-admin-1" }),
    });
    expect(reset.status).toBe(200);
    const reactivated = await call(`/v1/admin/users/${created.user.id}`, {
      method: "PATCH",
      headers: auth(token),
      body: JSON.stringify({ active: true }),
    });
    expect(reactivated.status).toBe(200);
    const signedIn = await login("viewer", "reset-by-the-admin-1");
    expect(signedIn.response.status).toBe(200);
    expect(signedIn.body.user.mustChangePassword).toBe(true);

    // Admins can't lock themselves out, and the last admin can't be removed.
    const me = await json(await call("/v1/auth/me", { headers: auth(token) }));
    const self = await call(`/v1/admin/users/${me.user.id}`, {
      method: "PATCH",
      headers: auth(token),
      body: JSON.stringify({ role: "user" }),
    });
    expect(self.status).toBe(409);
    expect((await json(self)).error.code).toBe("self_lockout");

    // Signing out revokes the session.
    expect((await call("/v1/auth/logout", { method: "POST", headers: auth(token) })).status).toBe(200);
    expect((await call("/v1/auth/me", { headers: auth(token) })).status).toBe(401);
  });

  it("shares the admin's video servers with every account", async () => {
    await ready();
    const token = await adminToken();
    const changed = await call("/v1/auth/me/password", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ currentPassword: SEED, newPassword: "a-much-better-passphrase" }),
    });
    expect(changed.status).toBe(200);

    expect((await json(await call("/v1/servers", { headers: auth(token) }))).servers).toEqual([]);

    const server = {
      name: "Home",
      movie: "https://video.test/movie/{tmdb_id}",
      tv: "https://video.test/tv/{tmdb_id}/{season}/{episode}",
      note: "1080p",
      accent: "#2563EB",
    };
    const saved = await call("/v1/servers", {
      method: "PUT",
      headers: auth(token),
      body: JSON.stringify({ servers: [server] }),
    });
    expect(saved.status).toBe(200);
    const savedBody = await json(saved);
    expect(savedBody.servers).toEqual([{ ...server, accent: "#2563eb" }]);
    expect(savedBody.updatedAt).toBeGreaterThan(0);

    const shared = { ...server, accent: "#2563eb" };
    expect((await json(await call("/v1/servers", { headers: auth(token) }))).servers).toEqual([shared]);

    for (const bad of [
      [{ name: "x", movie: "http://video.test/{tmdb_id}", tv: "https://video.test/{tmdb_id}/{season}/{episode}" }],
      [{ name: "x", movie: "https://video.test/{tmdb_id}", tv: "https://video.test/{tmdb_id}" }],
      [{ ...server, accent: "red" }],
      [{ ...server, name: "n".repeat(51) }],
      [{ ...server, note: "n".repeat(81) }],
    ]) {
      const rejected = await call("/v1/servers", { method: "PUT", headers: auth(token), body: JSON.stringify({ servers: bad }) });
      expect(rejected.status).toBe(400);
    }

    // No cap on how many servers the group shares.
    const many = Array.from({ length: 13 }, (_, i) => ({ ...server, name: `Server ${i + 1}` }));
    const longList = await call("/v1/servers", { method: "PUT", headers: auth(token), body: JSON.stringify({ servers: many }) });
    expect(longList.status).toBe(200);
    expect((await json(longList)).servers).toHaveLength(13);
    await call("/v1/servers", { method: "PUT", headers: auth(token), body: JSON.stringify({ servers: [server] }) });

    // A regular account reads the same list but can't change it.
    await call("/v1/admin/users", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ username: "viewer", role: "user", active: true, password: "viewer-long-pass" }),
    });
    const asUser = await login("viewer", "viewer-long-pass");
    expect(asUser.response.status).toBe(200);
    const personal = await call("/v1/auth/me/password", {
      method: "POST",
      headers: auth(asUser.body.token),
      body: JSON.stringify({ currentPassword: "viewer-long-pass", newPassword: "viewer-newpass-1" }),
    });
    expect(personal.status).toBe(200);
    expect((await json(await call("/v1/servers", { headers: auth(asUser.body.token) }))).servers).toEqual([shared]);
    const forbidden = await call("/v1/servers", {
      method: "PUT",
      headers: auth(asUser.body.token),
      body: JSON.stringify({ servers: [] }),
    });
    expect(forbidden.status).toBe(403);
    expect((await call("/v1/servers")).status).toBe(401);
  });

  it("rejects unknown routes and methods", async () => {
    await ready();
    expect((await call("/v1/nope")).status).toBe(404);
    expect((await call("/v1/auth/login")).status).toBe(405);
  });
});
