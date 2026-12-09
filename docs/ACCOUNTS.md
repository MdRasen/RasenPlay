# Accounts

RasenPlay 0.4 added app accounts. An admin runs a small Cloudflare Worker (in [`server/`](../server/README.md))
and creates an account for each person. The app refuses to show anything until someone signs in.

The server is an identity provider, plus the one place the shared video server presets live. Trakt tokens,
history, cache and personal preferences never leave each device.

## Shape

- **Server:** Cloudflare Workers + D1, TypeScript, one deployment per admin group. See `server/`.
- **Client:** `src-tauri/src/auth.rs` talks to the Worker; the webview never does. The CSP still allows
  `connect-src` only to Tauri IPC, and the session token lives in Windows Credential Manager (or the mobile
  secret store), never in `localStorage`.
- **Gate:** every data command in Rust checks that an account is attached. Commands the login screen needs
  (`auth_*`) are the exception, and TMDB/Trakt/cache commands return `auth_required` otherwise.
- **Per-user data:** each account gets `users/<user-id>/library.json` and `users/<user-id>/rasenplay.sqlite3`
  under the app data folder. `db::Db::switch_to` swaps the SQLite file behind the same `Db`, so the rest of
  the backend didn't need to learn about accounts. Trakt tokens and the MDBList key use per-user secret names
  (`trakt-access:<id>`, `trakt-refresh:<id>`, `mdblist-key:<id>`).
- **Old data is untouched:** the pre-accounts `library.json`, `rasenplay.sqlite3`, `trakt-*` credentials and
  global `localStorage` keys are never read. `account.json` keeps the server address, a cached user snapshot
  and the cached video server presets; the token lives in the credential store.
- **Starting server:** `DEFAULT_SERVER_URL` in `auth.rs` points a fresh install at the official deployment
  (`https://rasenplay-accounts.dev-mrasen.workers.dev`) instead of asking for an address. Only an admin can
  change it, in **Settings → RasenPlay account → Account server**; the address is stored in `account.json`
  and overrides the default. A self-hoster can also change the constant.

## Video servers

- The video server presets are shared. An admin edits them in **Settings → Video servers**, and the app
  saves them with `PUT /v1/servers`; the Worker keeps one small JSON document in its `meta` table under
  `video_servers`. Every signed-in account reads the same list with `GET /v1/servers`.
- Only admins can write. The app hides the editor from everyone else, and the Worker rejects a non-admin
  write with `403 forbidden`. The list is cached in `account.json`, so playback and Settings still work
  offline; validate refreshes it once per launch. Changing the account server clears the cached list.
- Regular accounts still choose which server RasenPlay starts with (`server` in `localStorage`); that choice
  is personal, not part of the shared presets.

## Sessions

- A login returns an opaque 32-byte token. D1 stores only its SHA-256, and the raw token goes to the app.
- Sessions last 30 days and slide forward while used. The client refreshes the snapshot once per start and
  after sign-in; at most one validation request is made per launch.
- The app keeps working for 7 days after the last successful server check (`verified_at` in `account.json`).
  After that, or when the token expires, the login screen returns. A network failure is not a sign-out.
- Deactivating an account revokes its sessions on the server, and the next validation signs it out locally.
- Changing a password revokes every other session for that account.

## Rules

- No self-registration. `POST /v1/admin/users` is the only way an account appears.
- Usernames are immutable and unique case-insensitively. Accounts are deactivated, never deleted.
- Admins cannot remove their own admin access or deactivate themselves, and the last active admin cannot be
  deactivated or demoted.
- Admin-created and admin-reset accounts have `must_change_password`, so they cannot reach anything until the
  person chooses their own password.
- People can change only their display name, avatar (a built-in gallery, no uploads) and password.
- Unlock timing: five failures for one username + address lock that pair for 15 minutes; unknown usernames
  still spend a password verification and get the same answer.

## Security references

- [Cloudflare D1](https://developers.cloudflare.com/d1/) and [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Web Crypto `deriveBits` (PBKDF2)](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/deriveBits)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
  (PBKDF2-SHA256 at 100,000 iterations, the Workers Web Crypto maximum; OWASP's higher figure isn't
  available on Workers)
- [Workers Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/)
