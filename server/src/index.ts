import { auditLog, createUser, listUsers, resetPassword, updateUser } from "./admin";
import { authenticate, changePassword, login, logout, me, updateProfile } from "./auth";
import { fail, json, methodNotAllowed, notFound, readJson } from "./http";
import { ensureSeeded, initialized } from "./seed";
import { getServers, saveServers } from "./servers";
import type { Env } from "./types";

const VERSION = "1";

function withHeaders(response: Response): Response {
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("referrer-policy", "no-referrer");
  return response;
}

async function body(request: Request): Promise<Record<string, unknown> | Response> {
  try {
    return await readJson(request);
  } catch (error) {
    return fail("bad_request", (error as Error).message, 400);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";
      const method = request.method.toUpperCase();

      if (method === "OPTIONS") return new Response(null, { status: 204 });

      if (path === "/v1/health") {
        if (method !== "GET") return withHeaders(methodNotAllowed());
        const ready = await initialized(env);
        return withHeaders(json({ ok: true, service: "rasenplay-accounts", version: env.ACCOUNT_VERSION ?? VERSION, initialized: ready }));
      }

      if (path === "/v1/auth/login") {
        if (method !== "POST") return withHeaders(methodNotAllowed());
        await ensureSeeded(env);
        const payload = await body(request);
        return withHeaders(payload instanceof Response ? payload : await login(request, env, payload));
      }

      if (path === "/v1/auth/logout" && method === "POST") {
        const context = await authenticate(request, env);
        if (!context) return withHeaders(fail("auth_required", "Sign in to continue.", 401));
        return withHeaders(await logout(env, context));
      }

      if (path === "/v1/auth/me") {
        const context = await authenticate(request, env);
        if (!context) return withHeaders(fail("auth_required", "Sign in to continue.", 401));
        if (method === "GET") return withHeaders(await me(context));
        if (method === "PATCH") {
          const payload = await body(request);
          return withHeaders(payload instanceof Response ? payload : await updateProfile(env, context, payload));
        }
        return withHeaders(methodNotAllowed());
      }

      if (path === "/v1/auth/me/password" && method === "POST") {
        const context = await authenticate(request, env);
        if (!context) return withHeaders(fail("auth_required", "Sign in to continue.", 401));
        const payload = await body(request);
        return withHeaders(payload instanceof Response ? payload : await changePassword(env, context, payload));
      }

      if (path === "/v1/servers") {
        if (method === "GET") return withHeaders(await getServers(request, env));
        if (method === "PUT") {
          const payload = await body(request);
          return withHeaders(payload instanceof Response ? payload : await saveServers(request, env, payload));
        }
        return withHeaders(methodNotAllowed());
      }

      if (path === "/v1/admin/users") {
        if (method === "GET") return withHeaders(await listUsers(request, env));
        if (method === "POST") {
          const payload = await body(request);
          return withHeaders(payload instanceof Response ? payload : await createUser(request, env, payload));
        }
        return withHeaders(methodNotAllowed());
      }

      const match = path.match(/^\/v1\/admin\/users\/([0-9a-f-]{36})(\/password)?$/i);
      if (match) {
        if (match[2]) {
          if (method !== "POST") return withHeaders(methodNotAllowed());
          const payload = await body(request);
          return withHeaders(payload instanceof Response ? payload : await resetPassword(request, env, match[1], payload));
        }
        if (method !== "PATCH") return withHeaders(methodNotAllowed());
        const payload = await body(request);
        return withHeaders(payload instanceof Response ? payload : await updateUser(request, env, match[1], payload));
      }

      if (path === "/v1/admin/audit" && method === "GET") {
        return withHeaders(await auditLog(request, env));
      }

      return withHeaders(notFound());
    } catch (error) {
      console.error("account server error", error);
      return withHeaders(fail("internal", "The account server hit an unexpected error.", 500));
    }
  },
};
