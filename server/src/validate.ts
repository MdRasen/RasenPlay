export const ROLES = ["user", "admin"] as const;
export type Role = (typeof ROLES)[number];

// Keep this list in step with ui/avatars.js.
export const AVATARS = [
  "default",
  "aurora",
  "comet",
  "ember",
  "forest",
  "lagoon",
  "mango",
  "orchid",
  "slate",
  "solar",
  "tide",
  "violet",
] as const;

const USERNAME = /^[A-Za-z0-9._-]{3,32}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

export function validateUsername(value: unknown): string {
  if (typeof value !== "string") throw new Error("Enter a username.");
  const username = value.trim();
  if (!USERNAME.test(username)) {
    throw new Error("Usernames are 3-32 letters, numbers, dots, dashes or underscores.");
  }
  return username;
}

export function validatePassword(value: unknown): string {
  if (typeof value !== "string") throw new Error("Enter a password.");
  if (value.length < 12 || value.length > 128) throw new Error("Passwords are 12-128 characters.");
  if (CONTROL.test(value)) throw new Error("That password contains a control character.");
  return value;
}

export function validateDisplayName(value: unknown): string {
  if (typeof value !== "string") throw new Error("Enter a display name.");
  const displayName = value.trim();
  if (displayName.length < 1 || displayName.length > 50) throw new Error("Display names are 1-50 characters.");
  if (CONTROL.test(displayName)) throw new Error("That display name contains a control character.");
  return displayName;
}

export function validateRole(value: unknown): Role {
  if (value !== "user" && value !== "admin") throw new Error("Choose a role.");
  return value;
}

export function validateAvatar(value: unknown): string {
  if (typeof value !== "string" || !AVATARS.includes(value as (typeof AVATARS)[number])) {
    throw new Error("Choose an avatar.");
  }
  return value;
}

export function validateActive(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Error("Choose whether the account is active.");
  return value;
}

export function generatePassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let password = "";
  for (const byte of bytes) password += alphabet[byte % alphabet.length];
  // Guarantee the documented classes even when the random characters happen to miss one.
  return `Rz${password.slice(0, 17)}a9`;
}
