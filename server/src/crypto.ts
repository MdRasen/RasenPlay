const encoder = new TextEncoder();

// Cloudflare Workers' Web Crypto rejects PBKDF2 above 100,000 iterations, so this is the platform
// maximum rather than the higher desktop-oriented figure. The versioned hash format lets the cost be
// raised later if the runtime limit changes.
const ITERATIONS = 100_000;

// A valid PBKDF2 hash for an arbitrary string, used to spend the same time on unknown usernames.
const DUMMY_HASH = "pbkdf2_sha256$100000$qMD4z+7cCc35HixkcSUMwQ==$1H6OTAscm2YAkSqYjlE1OZqZEPsSUk4NMStw/n4Uc4A=";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomToken(bytes = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  return `pbkdf2_sha256$${ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a[i] ^ b[i];
  return difference === 0;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algorithm, iterations, salt, hash] = stored.split("$");
  if (algorithm !== "pbkdf2_sha256" || !iterations || !salt || !hash) return false;
  const rounds = Number(iterations);
  if (!Number.isInteger(rounds) || rounds < 100_000 || rounds > 2_000_000) return false;
  try {
    const derived = await derive(password, fromBase64(salt), rounds);
    return timingSafeEqual(derived, fromBase64(hash));
  } catch {
    return false;
  }
}

export const verifyDummy = (password: string): Promise<boolean> => verifyPassword(password, DUMMY_HASH);
