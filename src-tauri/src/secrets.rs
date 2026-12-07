//! Platform secret storage: Windows Credential Manager on Windows, private sandboxed 0o600 JSON on mobile/Unix.

use std::path::Path;

#[cfg(not(windows))]
static SECRETS_FILE: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();
#[cfg(not(windows))]
static FILE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(windows)]
pub fn init(_data_dir: &Path) -> Result<(), String> {
    keyring_core::set_default_store(windows_native_keyring_store::Store::new().map_err(|e| e.to_string())?);
    Ok(())
}

#[cfg(not(windows))]
pub fn init(data_dir: &Path) -> Result<(), String> {
    let _ = SECRETS_FILE.set(data_dir.join("secrets.json"));
    Ok(())
}

#[cfg(windows)]
pub fn get(name: &str) -> Option<String> {
    keyring_core::Entry::new("rasenplay", name).ok()?.get_password().ok()
}

#[cfg(windows)]
pub fn set(name: &str, value: &str) -> Result<(), String> {
    keyring_core::Entry::new("rasenplay", name).map_err(|e| e.to_string())?.set_password(value).map_err(|e| e.to_string())
}

#[cfg(windows)]
pub fn delete(name: &str) -> Result<(), String> {
    if let Ok(entry) = keyring_core::Entry::new("rasenplay", name) {
        let _ = entry.delete_credential();
    }
    Ok(())
}

#[cfg(not(windows))]
fn read_map(path: &Path) -> std::collections::BTreeMap<String, String> {
    let Ok(raw) = std::fs::read_to_string(path) else { return Default::default() };
    serde_json::from_str(&raw).unwrap_or_default()
}

#[cfg(not(windows))]
fn write_map(path: &Path, map: &std::collections::BTreeMap<String, String>) -> Result<(), String> {
    let json = serde_json::to_string(map).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn get(name: &str) -> Option<String> {
    let path = SECRETS_FILE.get()?;
    let _guard = FILE_LOCK.lock().ok()?;
    read_map(path).get(name).cloned()
}

#[cfg(not(windows))]
pub fn set(name: &str, value: &str) -> Result<(), String> {
    let path = SECRETS_FILE.get().ok_or("Secret store not initialized.")?;
    let _guard = FILE_LOCK.lock().map_err(|_| "Secret store lock poisoned.")?;
    let mut map = read_map(path);
    map.insert(name.to_string(), value.to_string());
    write_map(path, &map)
}

#[cfg(not(windows))]
pub fn delete(name: &str) -> Result<(), String> {
    let Some(path) = SECRETS_FILE.get() else { return Ok(()) };
    let _guard = FILE_LOCK.lock().map_err(|_| "Secret store lock poisoned.")?;
    let mut map = read_map(path);
    if map.remove(name).is_some() {
        write_map(path, &map)?;
    }
    Ok(())
}
