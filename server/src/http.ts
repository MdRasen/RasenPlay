const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

export function fail(code: string, message: string, status: number): Response {
  return json({ error: { code, message } }, status);
}

export function methodNotAllowed(): Response {
  return fail("method_not_allowed", "That method isn't supported here.", 405);
}

export function notFound(): Response {
  return fail("not_found", "Not found.", 404);
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 65_536) throw new Error("Request is too large.");
  const body = (await request.json().catch(() => null)) as unknown;
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Send a JSON object.");
  return body as Record<string, unknown>;
}
