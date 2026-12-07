#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TAURI_DIR="${ROOT_DIR}/src-tauri"
NDK_VERSION="27.2.12479018"

if [ -z "${ANDROID_NDK_HOME:-}" ] || [ ! -d "${ANDROID_NDK_HOME}" ]; then
  yes | "${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager" --install "ndk;${NDK_VERSION}" >/dev/null
  export ANDROID_NDK_HOME="${ANDROID_HOME}/ndk/${NDK_VERSION}"
fi
export NDK_HOME="${ANDROID_NDK_HOME}"

if [ ! -f "${ROOT_DIR}/.env.local" ]; then
  {
    printf 'TMDB=%s\n' "${TMDB:-ci-placeholder}"
    printf 'TRAKT=%s\n' "${TRAKT:-ci-placeholder}"
    if [ -n "${TRAKT_REDIRECT_URI:-}" ]; then printf 'TRAKT_REDIRECT_URI=%s\n' "${TRAKT_REDIRECT_URI}"; fi
  } > "${ROOT_DIR}/.env.local"
fi

cd "${TAURI_DIR}"
cargo tauri android init --ci
cargo tauri icon icons/icon.png
cp android-overlay/MainActivity.kt gen/android/app/src/main/java/app/rasenplay/desktop/MainActivity.kt

node -e '
  const fs = require("fs");
  const p = "gen/android/app/src/main/AndroidManifest.xml";
  let xml = fs.readFileSync(p, "utf8");
  if (!xml.includes("android:configChanges")) {
    xml = xml.replace("<activity", "<activity\n            android:hardwareAccelerated=\"true\"\n            android:configChanges=\"orientation|screenSize|screenLayout|smallestScreenSize|keyboard|keyboardHidden|navigation\"");
    fs.writeFileSync(p, xml);
  }
'

cat <<'EOF' >> gen/android/app/proguard-rules.pro

-keep class app.rasenplay.desktop.MainActivity { *; }
-keep class app.rasenplay.desktop.TauriActivity { *; }
-keep class * extends app.tauri.TauriActivity {
  public app.tauri.plugin.PluginManager getPluginManager();
}
EOF

# Support 16 KB page sizes on Android 15+ devices
export CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384 ${CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS:-}"
export CARGO_TARGET_X86_64_LINUX_ANDROID_RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384 ${CARGO_TARGET_X86_64_LINUX_ANDROID_RUSTFLAGS:-}"

cargo tauri android build --apk --ci
mkdir -p "${ROOT_DIR}/dist-android"
APK_IN=$(find gen/android/app/build/outputs/apk/universal -name "*.apk" | head -n 1)
APKSIGNER=$(ls "${ANDROID_HOME}"/build-tools/*/apksigner | sort -V | tail -n 1)
ZIPALIGN=$(ls "${ANDROID_HOME}"/build-tools/*/zipalign 2>/dev/null | sort -V | tail -n 1 || true)

if [ -n "${ZIPALIGN}" ]; then
  if ! "${ZIPALIGN}" -f -P 16 4 "${APK_IN}" /tmp/aligned.apk 2>/dev/null; then
    "${ZIPALIGN}" -f 4 "${APK_IN}" /tmp/aligned.apk
  fi
  APK_IN="/tmp/aligned.apk"
fi

if [ -n "${ANDROID_KEYSTORE_BASE64:-}" ]; then
  echo "$ANDROID_KEYSTORE_BASE64" | base64 --decode > /tmp/release.jks
  "$APKSIGNER" sign --ks /tmp/release.jks --ks-pass "pass:${ANDROID_KEYSTORE_PASS}" --ks-key-alias "${ANDROID_KEY_ALIAS}" --key-pass "pass:${ANDROID_KEY_PASS}" --out "${ROOT_DIR}/dist-android/RasenPlay-Android.apk" "$APK_IN"
else
  keytool -genkeypair -v -keystore /tmp/dev.jks -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=RasenPlay,O=RasenPlay"
  "$APKSIGNER" sign --ks /tmp/dev.jks --ks-pass pass:android --ks-key-alias androiddebugkey --key-pass pass:android --out "${ROOT_DIR}/dist-android/RasenPlay-Android.apk" "$APK_IN"
fi

(cd "${ROOT_DIR}/dist-android" && sha256sum RasenPlay-Android.apk > RasenPlay-Android.apk.sha256)
ls -lh "${ROOT_DIR}/dist-android"
