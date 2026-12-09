//! Local accounts: a Cloudflare Worker is the account authority, while this module keeps the session,
//! enforces the login gate for the rest of the app, and switches the per-user data directory.

use crate::{ratings::MdbState, trakt};
use reqwest::{Method, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::State;
use tokio::sync::Mutex;

const TOKEN_ENTRY: &str = "auth-token";
const OFFLINE_DAYS: i64 = 7;
const DAY: i64 = 86_400;
// The official build ships with this account server, so sign-in needs no URL typing. The login
// screen's "Change server" still overrides it, and a self-hoster should change this constant.
const DEFAULT_SERVER_URL: &str = "https://rasenplay-accounts.dev-mrasen.workers.dev";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountUser {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub role: String,
    pub active: bool,
    pub avatar: String,
    pub must_change_password: bool,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub last_login_at: Option<i64>,
}

impl AccountUser {
    pub fn is_admin(&self) -> bool {
        self.role == "admin"
    }
}

/// A video server preset. The account server's admin sets these, and every account plays from them.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerEntry {
    pub name: String,
    pub movie: String,
    pub tv: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthError {
    pub code: String,
    pub message: String,
}

impl AuthError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self { code: code.into(), message: message.into() }
    }

    pub fn auth_required() -> Self {
        Self::new("auth_required", "Sign in to continue.")
    }

    pub fn network(message: impl Into<String>) -> Self {
        Self::new("server_unreachable", message)
    }
}

impl std::fmt::Display for AuthError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for AuthError {}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Stored {
    server_url: Option<String>,
    user: Option<AccountUser>,
    expires_at: i64,
    verified_at: i64,
    #[serde(default)]
    servers: Vec<ServerEntry>,
    #[serde(default)]
    servers_updated_at: i64,
}

#[derive(Default)]
struct Inner {
    server_url: Option<String>,
    user: Option<AccountUser>,
    token: Option<String>,
    expires_at: i64,
    verified_at: i64,
    servers: Vec<ServerEntry>,
    servers_updated_at: i64,
}

pub struct AuthState {
    dir: PathBuf,
    http: reqwest::Client,
    inner: Mutex<Inner>,
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

fn safe_user_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn loopback(host: Option<&str>) -> bool {
    matches!(host, Some("localhost" | "127.0.0.1" | "::1" | "[::1]"))
}

/// Turns what someone typed into the one form the client stores. HTTPS is required except for a local dev server.
pub fn normalize_server_url(input: &str) -> Result<String, String> {
    let input = input.trim();
    if input.is_empty() {
        return Err("Enter the account server's address.".into());
    }
    let url = Url::parse(input).map_err(|_| "That doesn't look like a web address.".to_string())?;
    if url.scheme() != "https" && !(url.scheme() == "http" && loopback(url.host_str())) {
        return Err("The account server must use HTTPS (HTTP is only allowed for localhost).".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Don't put a username or password in the address.".into());
    }
    if url.host_str().is_none() {
        return Err("The address needs a host name.".into());
    }
    if url.query().is_some() || url.fragment().is_some() {
        return Err("The address can't include a query or fragment.".into());
    }
    Ok(url.as_str().trim_end_matches('/').to_string())
}

fn status_error(status: u16, body: &Value) -> AuthError {
    let code = body.pointer("/error/code").and_then(Value::as_str);
    let message = body.pointer("/error/message").and_then(Value::as_str);
    let fallback = match status {
        401 => "Sign in to continue.",
        403 => "That isn't allowed.",
        404 => "Not found.",
        429 => "Too many attempts. Try again shortly.",
        _ => "The account server couldn't complete that request.",
    };
    AuthError::new(code.unwrap_or("server_error"), message.unwrap_or(fallback))
}

// A fresh install has no saved address, so it starts at the official server. The sign-in screen's
// "Change server" link stores a different one.
fn initial_server_url(stored: Option<String>) -> Option<String> {
    stored.or_else(|| Some(DEFAULT_SERVER_URL.to_string()))
}

impl AuthState {
    pub fn new(dir: PathBuf) -> Self {
        let stored: Stored =
            std::fs::read(dir.join("account.json")).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default();
        let token = crate::secrets::get(TOKEN_ENTRY);
        Self {
            dir,
            http: trakt::http_builder()
                .connect_timeout(std::time::Duration::from_secs(10))
                .timeout(std::time::Duration::from_secs(20))
                .build()
                .unwrap_or_default(),
            inner: Mutex::new(Inner {
                server_url: initial_server_url(stored.server_url),
                user: stored.user,
                token,
                expires_at: stored.expires_at,
                verified_at: stored.verified_at,
                servers: stored.servers,
                servers_updated_at: stored.servers_updated_at,
            }),
        }
    }

    fn user_dir(&self, id: &str) -> PathBuf {
        self.dir.join("users").join(id)
    }

    fn save(&self, inner: &Inner) {
        let stored = Stored {
            server_url: inner.server_url.clone(),
            user: inner.user.clone(),
            expires_at: inner.expires_at,
            verified_at: inner.verified_at,
            servers: inner.servers.clone(),
            servers_updated_at: inner.servers_updated_at,
        };
        let path = self.dir.join("account.json");
        if let Ok(raw) = serde_json::to_vec_pretty(&stored)
            && let Err(e) = std::fs::write(&path, raw)
        {
            eprintln!("could not save the account session: {e}");
        }
    }

    fn base(&self, inner: &Inner) -> Result<String, AuthError> {
        inner.server_url.clone().ok_or_else(|| AuthError::new("server_not_set", "Choose the account server first."))
    }

    async fn send(&self, method: Method, path: &str, body: Option<Value>) -> Result<(u16, Value), AuthError> {
        let inner = self.inner.lock().await;
        let base = self.base(&inner)?;
        let token = inner.token.clone();
        drop(inner);
        let mut request =
            self.http.request(method, format!("{base}{path}")).header("user-agent", concat!("RasenPlay/", env!("CARGO_PKG_VERSION")));
        if let Some(token) = token {
            request = request.bearer_auth(token);
        }
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response =
            request.send().await.map_err(|e| AuthError::network(format!("Couldn't reach the account server: {}", e.without_url())))?;
        let status = response.status().as_u16();
        let body = response.json::<Value>().await.unwrap_or(Value::Null);
        Ok((status, body))
    }

    async fn clear_session(&self) {
        let mut inner = self.inner.lock().await;
        inner.user = None;
        inner.token = None;
        inner.expires_at = 0;
        inner.verified_at = 0;
        drop(inner);
        let _ = crate::secrets::delete(TOKEN_ENTRY);
        let saved = self.inner.lock().await;
        self.save(&saved);
    }

    pub async fn require(&self) -> Result<AccountUser, String> {
        let inner = self.inner.lock().await;
        let Some(user) = inner.user.clone() else { return Err("auth_required: Sign in to continue.".into()) };
        if inner.token.is_none() || inner.expires_at <= now() || inner.verified_at + OFFLINE_DAYS * DAY <= now() {
            return Err("auth_expired: Sign in again.".into());
        }
        Ok(user)
    }

    /// Makes the account's Trakt tokens, SQLite file and library path current. Called on every start and sign-in.
    async fn ensure_attached(&self, user: &AccountUser, trakt: &trakt::State, md: &MdbState) -> Result<(), AuthError> {
        if trakt.current_user().await.as_deref() == Some(user.id.as_str()) {
            return Ok(());
        }
        let dir = self.user_dir(&user.id);
        std::fs::create_dir_all(&dir).map_err(|e| AuthError::new("storage", format!("Couldn't create this account's data folder: {e}")))?;
        trakt.attach_user(&user.id, &dir).await.map_err(|e| AuthError::new("storage", e))?;
        md.attach(&user.id).await;
        Ok(())
    }

    // ---------- shared video server presets

    async fn server_snapshot(&self) -> (Vec<ServerEntry>, i64) {
        let inner = self.inner.lock().await;
        (inner.servers.clone(), inner.servers_updated_at)
    }

    async fn store_servers(&self, body: &Value) {
        let servers = serde_json::from_value::<Vec<ServerEntry>>(body["servers"].clone()).unwrap_or_default();
        let updated_at = body["updatedAt"].as_i64().unwrap_or(0);
        let mut inner = self.inner.lock().await;
        inner.servers = servers;
        inner.servers_updated_at = updated_at;
        self.save(&inner);
    }

    // Best effort: a failed refresh keeps the cached presets, so playback works while offline.
    async fn refresh_servers(&self) {
        if let Ok((200, body)) = self.send(Method::GET, "/v1/servers", None).await {
            self.store_servers(&body).await;
        }
    }

    pub async fn servers(&self) -> Result<Value, AuthError> {
        let (status, body) = self.send(Method::GET, "/v1/servers", None).await?;
        if status != 200 {
            return Err(status_error(status, &body));
        }
        self.store_servers(&body).await;
        let (servers, updated_at) = self.server_snapshot().await;
        Ok(json!({ "servers": servers, "updatedAt": updated_at }))
    }

    pub async fn save_servers(&self, servers: Vec<ServerEntry>) -> Result<Value, AuthError> {
        let user = self.require().await.map_err(|_| AuthError::auth_required())?;
        if !user.is_admin() {
            return Err(AuthError::new("forbidden", "Only an admin can change video servers."));
        }
        let (status, body) = self.send(Method::PUT, "/v1/servers", Some(json!({ "servers": servers }))).await?;
        if status != 200 {
            return Err(status_error(status, &body));
        }
        self.store_servers(&body).await;
        let (servers, updated_at) = self.server_snapshot().await;
        Ok(json!({ "servers": servers, "updatedAt": updated_at }))
    }

    pub async fn state(&self, trakt: &trakt::State, md: &MdbState) -> Result<Value, AuthError> {
        let (valid, user, server_url, expires_at, verified_at, servers, servers_updated_at) = {
            let mut inner = self.inner.lock().await;
            let valid = inner.token.is_some() && inner.expires_at > now() && inner.verified_at + OFFLINE_DAYS * DAY > now();
            if !valid {
                inner.user = None;
                inner.token = None;
            }
            (
                valid,
                inner.user.clone(),
                inner.server_url.clone(),
                inner.expires_at,
                inner.verified_at,
                inner.servers.clone(),
                inner.servers_updated_at,
            )
        };
        if !valid {
            let _ = crate::secrets::delete(TOKEN_ENTRY);
            let saved = self.inner.lock().await;
            self.save(&saved);
            drop(saved);
            // No account is signed in, so nothing may stay attached to one.
            trakt.detach_user().await;
            md.detach().await;
            return Ok(json!({ "serverUrl": server_url, "user": null }));
        }
        if let Some(user) = &user {
            // The data folder is local, so this costs no request and the first page can load before validation.
            self.ensure_attached(user, trakt, md).await?;
        }
        let left = verified_at + OFFLINE_DAYS * DAY - now();
        Ok(json!({
            "serverUrl": server_url,
            "user": user,
            "expiresAt": expires_at,
            "offline": false,
            "offlineSecondsLeft": left.max(0),
            "servers": servers,
            "serversUpdatedAt": servers_updated_at,
        }))
    }

    pub async fn set_server(&self, value: &str) -> Result<Value, AuthError> {
        let url = normalize_server_url(value).map_err(|e| AuthError::new("validation", e))?;
        let inner = self.inner.lock().await;
        if inner.user.is_some() {
            return Err(AuthError::new("sign_out_first", "Sign out before changing the account server."));
        }
        drop(inner);
        let (status, body) = self.health_at(&url).await?;
        if status != 200 || body["ok"] != true || body["service"] != "rasenplay-accounts" {
            return Err(AuthError::new("server_invalid", "That address isn't a RasenPlay account server."));
        }
        if body["initialized"] != true {
            return Err(AuthError::new(
                "server_not_initialized",
                "The server is running but has no admin yet. Set its seed secrets, then try again.",
            ));
        }
        {
            let mut inner = self.inner.lock().await;
            inner.server_url = Some(url.clone());
            // Presets belong to the address that served them, so another server starts clean.
            inner.servers.clear();
            inner.servers_updated_at = 0;
            self.save(&inner);
        }
        Ok(json!({ "serverUrl": url, "version": body["version"] }))
    }

    async fn health_at(&self, base: &str) -> Result<(u16, Value), AuthError> {
        let response = self
            .http
            .get(format!("{base}/v1/health"))
            .header("user-agent", concat!("RasenPlay/", env!("CARGO_PKG_VERSION")))
            .send()
            .await
            .map_err(|e| AuthError::network(format!("Couldn't reach that address: {}", e.without_url())))?;
        let status = response.status().as_u16();
        let body = response.json::<Value>().await.unwrap_or(Value::Null);
        Ok((status, body))
    }

    pub async fn login(&self, trakt: &trakt::State, md: &MdbState, username: &str, password: &str) -> Result<Value, AuthError> {
        let (status, body) = self.send(Method::POST, "/v1/auth/login", Some(json!({ "username": username, "password": password }))).await?;
        if status != 200 {
            return Err(status_error(status, &body));
        }
        let token = body["token"].as_str().ok_or_else(|| AuthError::new("server_error", "The server sent no session token."))?.to_string();
        let user: AccountUser = serde_json::from_value(body["user"].clone())
            .map_err(|_| AuthError::new("server_error", "The server sent an unexpected account."))?;
        let expires_at = body["expiresAt"].as_i64().unwrap_or(now() + 30 * DAY);
        if !safe_user_id(&user.id) {
            return Err(AuthError::new("server_error", "The server sent an invalid account id."));
        }
        crate::secrets::set(TOKEN_ENTRY, &token).map_err(|e| AuthError::new("storage", e))?;
        {
            let mut inner = self.inner.lock().await;
            inner.user = Some(user.clone());
            inner.token = Some(token);
            inner.expires_at = expires_at;
            inner.verified_at = now();

            self.save(&inner);
        }
        self.ensure_attached(&user, trakt, md).await?;
        self.refresh_servers().await;
        let (servers, servers_updated_at) = self.server_snapshot().await;
        Ok(json!({
            "user": user,
            "expiresAt": expires_at,
            "offline": false,
            "servers": servers,
            "serversUpdatedAt": servers_updated_at,
        }))
    }

    pub async fn validate(&self, trakt: &trakt::State, md: &MdbState) -> Result<Value, AuthError> {
        let response = self.send(Method::GET, "/v1/auth/me", None).await;
        match response {
            Ok((200, body)) => {
                let user: AccountUser = serde_json::from_value(body["user"].clone())
                    .map_err(|_| AuthError::new("server_error", "The server sent an unexpected account."))?;
                let expires_at = body["expiresAt"].as_i64().unwrap_or(now() + 30 * DAY);
                {
                    let mut inner = self.inner.lock().await;
                    inner.user = Some(user.clone());
                    inner.expires_at = expires_at;
                    inner.verified_at = now();
                    self.save(&inner);
                }
                // A role or activation change takes effect without signing in again.
                if !user.active {
                    self.clear_session().await;
                    trakt.detach_user().await;
                    md.detach().await;
                    return Err(AuthError::new("account_disabled", "This account is no longer active."));
                }
                self.ensure_attached(&user, trakt, md).await?;
                self.refresh_servers().await;
                let (servers, servers_updated_at) = self.server_snapshot().await;
                Ok(json!({
                    "user": user,
                    "expiresAt": expires_at,
                    "offline": false,
                    "servers": servers,
                    "serversUpdatedAt": servers_updated_at,
                }))
            }
            Ok((status @ (401 | 403), body)) => {
                self.clear_session().await;
                trakt.detach_user().await;
                md.detach().await;
                Err(status_error(status, &body))
            }
            Ok((status, body)) => Err(status_error(status, &body)),
            Err(e) => {
                // No network is not a sign-out; cached sessions keep working until the grace period ends.
                let inner = self.inner.lock().await;
                if inner.user.is_some() && inner.expires_at > now() && inner.verified_at + OFFLINE_DAYS * DAY > now() {
                    Ok(json!({
                        "user": inner.user,
                        "expiresAt": inner.expires_at,
                        "offline": true,
                        "error": e.message,
                        "servers": inner.servers,
                        "serversUpdatedAt": inner.servers_updated_at,
                    }))
                } else {
                    Err(e)
                }
            }
        }
    }

    pub async fn logout(&self, trakt: &trakt::State, md: &MdbState) -> Result<(), AuthError> {
        let _ = self.send(Method::POST, "/v1/auth/logout", None).await;
        self.clear_session().await;
        trakt.detach_user().await;
        md.detach().await;
        Ok(())
    }

    pub async fn update_profile(&self, display_name: &str, avatar: &str) -> Result<Value, AuthError> {
        let (status, body) =
            self.send(Method::PATCH, "/v1/auth/me", Some(json!({ "displayName": display_name, "avatar": avatar }))).await?;
        if status != 200 {
            return Err(status_error(status, &body));
        }
        let user: AccountUser = serde_json::from_value(body["user"].clone())
            .map_err(|_| AuthError::new("server_error", "The server sent an unexpected account."))?;
        {
            let mut inner = self.inner.lock().await;
            inner.user = Some(user.clone());
            inner.verified_at = now();

            self.save(&inner);
        }
        Ok(json!({ "user": user }))
    }

    pub async fn change_password(&self, current: &str, next: &str) -> Result<Value, AuthError> {
        let (status, body) =
            self.send(Method::POST, "/v1/auth/me/password", Some(json!({ "currentPassword": current, "newPassword": next }))).await?;
        if status != 200 {
            return Err(status_error(status, &body));
        }
        let user: Option<AccountUser> = serde_json::from_value(body["user"].clone()).ok();
        {
            let mut inner = self.inner.lock().await;
            if let Some(user) = user {
                inner.user = Some(user);
            } else if let Some(user) = inner.user.as_mut() {
                user.must_change_password = false;
            }
            inner.verified_at = now();

            self.save(&inner);
            let user = inner.user.clone();
            Ok(json!({ "user": user }))
        }
    }

    async fn admin(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, AuthError> {
        let user = self.require().await.map_err(|_| AuthError::auth_required())?;
        if !user.is_admin() {
            return Err(AuthError::new("forbidden", "Only an admin can manage accounts."));
        }
        let (status, body) = self.send(method, path, body).await?;
        if status >= 400 {
            return Err(status_error(status, &body));
        }
        Ok(body)
    }

    pub async fn admin_users(&self) -> Result<Value, AuthError> {
        self.admin(Method::GET, "/v1/admin/users", None).await
    }

    pub async fn admin_create_user(&self, body: Value) -> Result<Value, AuthError> {
        self.admin(Method::POST, "/v1/admin/users", Some(body)).await
    }

    pub async fn admin_update_user(&self, id: &str, body: Value) -> Result<Value, AuthError> {
        self.admin(Method::PATCH, &format!("/v1/admin/users/{id}"), Some(body)).await
    }

    pub async fn admin_reset_password(&self, id: &str, body: Value) -> Result<Value, AuthError> {
        self.admin(Method::POST, &format!("/v1/admin/users/{id}/password"), Some(body)).await
    }
}

// ---------- Tauri commands

#[tauri::command]
pub async fn auth_state(s: State<'_, AuthState>, trakt: State<'_, trakt::State>, md: State<'_, MdbState>) -> Result<Value, AuthError> {
    s.state(&trakt, &md).await
}

#[tauri::command]
pub async fn auth_set_server(s: State<'_, AuthState>, url: String) -> Result<Value, AuthError> {
    s.set_server(&url).await
}

#[tauri::command]
pub async fn auth_login(
    s: State<'_, AuthState>,
    trakt: State<'_, trakt::State>,
    md: State<'_, MdbState>,
    username: String,
    password: String,
) -> Result<Value, AuthError> {
    s.login(&trakt, &md, username.trim(), &password).await
}

#[tauri::command]
pub async fn auth_validate(s: State<'_, AuthState>, trakt: State<'_, trakt::State>, md: State<'_, MdbState>) -> Result<Value, AuthError> {
    s.validate(&trakt, &md).await
}

#[tauri::command]
pub async fn auth_logout(s: State<'_, AuthState>, trakt: State<'_, trakt::State>, md: State<'_, MdbState>) -> Result<(), AuthError> {
    s.logout(&trakt, &md).await
}

#[tauri::command]
pub async fn auth_update_profile(s: State<'_, AuthState>, display_name: String, avatar: String) -> Result<Value, AuthError> {
    s.update_profile(display_name.trim(), &avatar).await
}

#[tauri::command]
pub async fn auth_change_password(s: State<'_, AuthState>, current_password: String, new_password: String) -> Result<Value, AuthError> {
    s.change_password(&current_password, &new_password).await
}

#[tauri::command]
pub async fn auth_servers(s: State<'_, AuthState>) -> Result<Value, AuthError> {
    s.servers().await
}

#[tauri::command]
pub async fn auth_save_servers(s: State<'_, AuthState>, servers: Vec<ServerEntry>) -> Result<Value, AuthError> {
    s.save_servers(servers).await
}

#[tauri::command]
pub async fn auth_admin_list_users(s: State<'_, AuthState>) -> Result<Value, AuthError> {
    s.admin_users().await
}

#[tauri::command]
pub async fn auth_admin_create_user(s: State<'_, AuthState>, body: Value) -> Result<Value, AuthError> {
    s.admin_create_user(body).await
}

#[tauri::command]
pub async fn auth_admin_update_user(s: State<'_, AuthState>, id: String, body: Value) -> Result<Value, AuthError> {
    s.admin_update_user(&id, body).await
}

#[tauri::command]
pub async fn auth_admin_reset_password(s: State<'_, AuthState>, id: String, body: Value) -> Result<Value, AuthError> {
    s.admin_reset_password(&id, body).await
}

// ---------- tests

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn server_urls_must_be_https_or_localhost() {
        assert_eq!(normalize_server_url("https://accounts.example.com/").unwrap(), "https://accounts.example.com");
        assert_eq!(normalize_server_url("http://localhost:8787/").unwrap(), "http://localhost:8787");
        assert!(normalize_server_url("http://accounts.example.com").is_err());
        assert!(normalize_server_url("https://user:pass@example.com").is_err());
        assert!(normalize_server_url("https://example.com/?x=1").is_err());
        assert!(normalize_server_url("not a url").is_err());
    }

    #[test]
    fn user_ids_cannot_escape_the_data_folder() {
        assert!(safe_user_id("123e4567-e89b-12d3-a456-426614174000"));
        assert!(!safe_user_id("../other"));
        assert!(!safe_user_id("a/b"));
        assert!(!safe_user_id(""));
    }

    #[test]
    fn a_fresh_install_starts_at_the_official_server() {
        assert_eq!(initial_server_url(None).as_deref(), Some(DEFAULT_SERVER_URL));
        assert_eq!(initial_server_url(Some("https://mine.example.com".into())).as_deref(), Some("https://mine.example.com"));
    }

    #[test]
    fn video_server_presets_round_trip_and_old_accounts_still_load() {
        let servers: Vec<ServerEntry> = serde_json::from_value(json!([{
            "name": "Home",
            "movie": "https://video.example.com/movie/{tmdb_id}",
            "tv": "https://video.example.com/tv/{tmdb_id}/{season}/{episode}",
            "note": "1080p",
            "accent": "#2563eb"
        }]))
        .unwrap();
        assert_eq!(servers[0].name, "Home");
        assert_eq!(servers[0].accent.as_deref(), Some("#2563eb"));
        assert_eq!(serde_json::to_value(&servers).unwrap()[0]["movie"], "https://video.example.com/movie/{tmdb_id}");

        let stored: Stored =
            serde_json::from_value(json!({ "serverUrl": "https://accounts.example.com", "user": null, "expiresAt": 0, "verifiedAt": 0 }))
                .unwrap();
        assert!(stored.servers.is_empty());
        assert_eq!(stored.servers_updated_at, 0);
    }

    #[test]
    fn admin_role_is_read_from_the_server() {
        let user = AccountUser {
            id: "1".into(),
            username: "admin".into(),
            display_name: "Admin".into(),
            role: "admin".into(),
            active: true,
            avatar: "default".into(),
            must_change_password: false,
            created_at: 0,
            last_login_at: None,
        };
        assert!(user.is_admin());
    }
}
