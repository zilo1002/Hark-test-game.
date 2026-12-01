#!/bin/bash
# Build the Android APK with Gradle (including AndroidX Credential Manager), then apply the
# existing v3 signing lineage so upgrades retain the game's established signing identity.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
OUT_DIR=${OUT_DIR:-/workspace/work/out}
VERSION_CODE=112
VERSION_NAME=6.3.2
SDK=${SDK:-${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}}
if [ -z "$SDK" ]; then echo "Set ANDROID_HOME or SDK to an Android SDK (platform 35, build-tools 35.0.0)." >&2; exit 2; fi
export ANDROID_HOME="$SDK" ANDROID_SDK_ROOT="$SDK"
if [ -n "${GOOGLE_SERVER_CLIENT_ID:-}" ]; then
  "$HERE/gradlew" --no-daemon -p "$HERE" -PgoogleServerClientId="$GOOGLE_SERVER_CLIENT_ID" :app:assembleRelease
else
  "$HERE/gradlew" --no-daemon -p "$HERE" :app:assembleRelease
fi
B="$HERE/app/build/outputs/apk/release"
UNSIGNED="$B/app-release-unsigned.apk"
[ -f "$UNSIGNED" ] || { echo "Gradle did not produce $UNSIGNED" >&2; exit 3; }
# Keep only the unsigned package before signing to reduce the CI runner's temporary disk use.
rm -rf "$HERE/app/build/gameAssets" "$HERE/app/build/intermediates" "$HERE/app/build/tmp"
BT="$SDK/build-tools/35.0.0"; ZIPALIGN="$BT/zipalign"; APKSIGNER="$BT/lib/apksigner.jar"
"$ZIPALIGN" -f -p 4 "$UNSIGNED" "$B/aligned.apk"
KS="$HERE/debug.keystore"; RKS="$HERE/release.keystore"; RPW=$(cat "$HERE/release.pass")
LIN="$B/lineage.bin"
java -jar "$APKSIGNER" rotate --out "$LIN" \
  --old-signer --ks "$KS" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey \
  --new-signer --ks "$RKS" --ks-type PKCS12 --ks-pass pass:$RPW --key-pass pass:$RPW --ks-key-alias zilozarael
java -jar "$APKSIGNER" sign --v1-signing-enabled false --v2-signing-enabled false --v3-signing-enabled true \
  --min-sdk-version 28 --lineage "$LIN" \
  --ks "$KS" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey \
  --next-signer --ks "$RKS" --ks-type PKCS12 --ks-pass pass:$RPW --key-pass pass:$RPW --ks-key-alias zilozarael \
  --out "$B/banmu-harvest-debug.apk" "$B/aligned.apk"
java -jar "$APKSIGNER" verify -v --print-certs "$B/banmu-harvest-debug.apk" | head -20
mkdir -p "$OUT_DIR" && cp "$B/banmu-harvest-debug.apk" "$OUT_DIR/banmu-harvest-debug.apk"
python3 "$HERE/check-apk-doll-assets.py" "$B/banmu-harvest-debug.apk"
ls -lh "$B/banmu-harvest-debug.apk"
