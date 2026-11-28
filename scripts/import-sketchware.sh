#!/usr/bin/env bash
set -euo pipefail
umask 077
apk=${1:?Usage: bash scripts/import-sketchware.sh /path/to/app.apk}
root="$(cd "$(dirname "$0")/.." && pwd)"
dest="${SW_TOOLCHAIN:-$root/.toolchain}"
case "$(uname -m)" in
 aarch64|arm64) abi=arm64-v8a;;
 armv7*|armv8l) abi=armeabi-v7a;;
 x86_64) abi=x86_64;;
 i?86) abi=x86;;
 *) echo "Unsupported architecture" >&2; exit 1;;
esac
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
unzip -p "$apk" "assets/aapt/aapt2-$abi" > "$tmp/aapt2"
unzip -p "$apk" assets/libs/android.jar.zip > "$tmp/platform.zip"
unzip -p "$tmp/platform.zip" android.jar > "$tmp/android.jar"
test -s "$tmp/aapt2"
test -s "$tmp/android.jar"
unzip -tq "$tmp/android.jar"
chmod 700 "$tmp/aapt2"
"$tmp/aapt2" version
mkdir -p "$dest"
install -m 700 "$tmp/aapt2" "$dest/aapt2"
install -m 600 "$tmp/android.jar" "$dest/android.jar"
echo "Imported AAPT2 and Android platform. Java, D8 and signing still require the existing toolchain setup."
