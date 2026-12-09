export interface Env {
  DB: D1Database;
  SEED_ADMIN_USERNAME?: string;
  SEED_ADMIN_PASSWORD?: string;
  ACCOUNT_VERSION?: string;
}

export interface UserRow {
  id: string;
  username: string;
  username_lower: string;
  display_name: string;
  password_hash: string;
  role: "admin" | "user";
  active: number;
  avatar: string;
  must_change_password: number;
  created_at: number;
  updated_at: number;
  last_login_at: number | null;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: "admin" | "user";
  active: boolean;
  avatar: string;
  mustChangePassword: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

export const publicUser = (u: UserRow): PublicUser => ({
  id: u.id,
  username: u.username,
  displayName: u.display_name,
  role: u.role,
  active: u.active === 1,
  avatar: u.avatar,
  mustChangePassword: u.must_change_password === 1,
  createdAt: u.created_at,
  lastLoginAt: u.last_login_at,
});

export const now = (): number => Math.floor(Date.now() / 1000);
