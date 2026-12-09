# RasenPlay accounts

The identity provider for RasenPlay, on Cloudflare Workers + D1. One deployment serves one group of people:
an admin creates every account, and the desktop app asks this server who someone is. It stores no Trakt
tokens, watch history or personal preferences; those stay on each person's own device. It also keeps the
admin's shared video server presets, which every account reads.

## What it exposes

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| GET | `/v1/health` | anyone | Readiness, version, and whether an admin exists |
| POST | `/v1/auth/login` | anyone | Username + password → opaque session token |
| POST | `/v1/auth/logout` | signed in | Revoke this session |
| GET | `/v1/auth/me` | signed in | The current account |
| PATCH | `/v1/auth/me` | signed in | Display name and avatar id |
| POST | `/v1/auth/me/password` | signed in | Change own password; other sessions are revoked |
| GET | `/v1/servers` | signed in | The shared video server presets |
| PUT | `/v1/servers` | admin | Replace the shared video server presets |
| GET | `/v1/admin/users` | admin | List accounts |
| POST | `/v1/admin/users` | admin | Create an account (password optional, generated when empty) |
| PATCH | `/v1/admin/users/:id` | admin | Change role or active state |
| POST | `/v1/admin/users/:id/password` | admin | Reset a password and force a change |

There is deliberately no registration, no username change and no delete: accounts are deactivated instead.

## First deployment

```bash
cd server
npm ci

# 1. Create the database and paste the printed id into wrangler.jsonc.
npx wrangler d1 create rasenplay-accounts

# 2. Create the tables.
npm run db:migrate

# 3. Seed the first admin. These only matter while the users table is empty.
npx wrangler secret put SEED_ADMIN_USERNAME
npx wrangler secret put SEED_ADMIN_PASSWORD   # 12-128 characters

# 4. Ship it.
npm run deploy
```

The first request to `/v1/health` or `/v1/auth/login` creates the admin from the seed secrets, with
`must_change_password` set. Point the app at the Worker by setting `DEFAULT_SERVER_URL` in
`src-tauri/src/auth.rs` and rebuilding, or by having an admin change it in **Settings → RasenPlay account**.
Then sign in with the seeded credentials and change the password when the app asks.

`npm run dev` uses a local D1 database (`npm run db:migrate:local` first). Point the app at
`http://localhost:8787` for local development; the app only allows HTTP for localhost.

## Tests and types

```bash
npm test        # Vitest inside workerd, against a migrated local D1
npm run typecheck
```

## Security notes

- Passwords use PBKDF2-SHA256, 100,000 iterations (the Workers Web Crypto maximum), with a random 16-byte salt. The hash format is
  versioned (`pbkdf2_sha256$iterations$salt$hash`), so the cost can be raised later.
- Session tokens are 32 random bytes. Only their SHA-256 is stored, so a database leak doesn't leak
  sessions. Sessions last 30 days and slide forward while used.
- Five failed sign-ins for one username and address lock that pair for 15 minutes.
- Unknown usernames still spend a password verification, and every failure returns the same answer.
- Deactivating an account revokes its sessions. The last active admin can't be removed, and nobody can
  remove their own admin access.
- Every admin action is appended to `audit_log`.
- The app validates the server with `GET /v1/health` and requires the `rasenplay-accounts` service name.

## Shared video servers

The admin keeps one preset list for the whole group. `PUT /v1/servers` replaces it: the Worker requires
`https://` links with the right placeholders (`{tmdb_id}`, plus `{season}` and `{episode}` for TV), stores one
JSON document in the `meta` table under `video_servers`, and has no set limit on how many servers the list
holds. Every signed-in account reads it with `GET /v1/servers`, so the desktop app can cache it in
`account.json` and keep playing offline. Regular accounts can only read; a user's `PUT` returns
`403 forbidden`.
