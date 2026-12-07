# Releasing RasenPlay

This guide covers regular pushes, one-time GitHub setup, and publishing a new Windows installer release.

## One-time GitHub setup

1. **Repository visibility:** Keep the repository **Public** if users should be able to download installers from **Releases** (and to get unlimited GitHub Actions minutes on Windows runners).
2. **Actions secrets:** Under **Settings → Secrets and variables → Actions**, add the keys from your local `.env.local` (`.env.local` is git-ignored and never pushed):
   - `TMDB` — TMDB v3 API key (**required**)
   - `TRAKT` — Trakt client ID (**required**)
   - `TRAKT_REDIRECT_URI` — Trakt OAuth redirect URI (if registered on your Trakt app)

You do not need to re-add these secrets on future updates unless a key changes.

## Normal updates vs. releases

- **Pushing to `main`** runs [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) (`Rustfmt`, `UI tests`, `Clippy and tests`) using placeholder keys. It does **not** publish a release.
- **Pushing a `v*` tag** triggers [`.github/workflows/release.yml`](../.github/workflows/release.yml), which bakes the real repository secrets into the binary, builds `RasenPlay-Setup-x64.exe` and `RasenPlay-Portable-x64.zip`, generates their `.sha256` checksums, and creates the GitHub Release with auto-generated notes.

## Publish a new version

1. **Update the version number** in both files so they stay in sync:
   - `version` in [`src-tauri/tauri.conf.json`](../src-tauri/tauri.conf.json) (checked by `release.yml`)
   - `version` in [`src-tauri/Cargo.toml`](../src-tauri/Cargo.toml)

   > Use a plain version without a hyphen (for example `0.2.0`) to publish as **Latest**. Any version containing `-` (such as `0.2.0-beta.1`) is marked as a **Pre-release** and will not update `/releases/latest/download/` links.

2. **Commit and push to `main`:**

   ```powershell
   git add .
   git commit -m "Release v0.2.0"
   git push
   ```

   Wait for the **CI** workflow on `main` to pass.

3. **Tag and push the matching tag** (`v` + exact version from `src-tauri/tauri.conf.json`):

   ```powershell
   git tag v0.2.0
   git push origin v0.2.0
   ```

4. **Verify the release:** Watch **Actions → Release**. Once finished, check **Releases** to confirm `RasenPlay-Setup-x64.exe`, `RasenPlay-Portable-x64.zip`, and their `.sha256` files are attached.

## Fixing a failed or mistagged release

If a release build fails (for example, missing secrets or a version mismatch) and you need to re-run the same tag after fixing the issue:

```powershell
git tag -d v0.2.0
git push origin --delete v0.2.0
```

Then fix the issue, push to `main` if needed, and re-create and push the tag.
