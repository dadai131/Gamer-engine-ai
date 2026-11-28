#!/bin/sh
set -eu
if [ "$#" -ne 3 ]; then
    printf '%s\n' 'Uso: scripts/package-portable.sh NODE_DIST JRE_ARCHIVE OUTPUT.tar.gz' >&2
    exit 2
fi
root=$(CDPATH='' cd -- "${0%/*}/.." && pwd)
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT HUP INT TERM
app="$stage/sketchware-engine-mcp"
mkdir -p "$app/runtime/node/bin" "$app/.toolchain/jre"
cp -R "$root/src" "$root/test" "$root/config" "$root/scripts" "$root/node_modules" "$app/"
cp "$root/package.json" "$root/package-lock.json" "$root/.gitignore" "$root"/*.md "$root/sketchware-mcp" "$app/"
cp "$1/bin/node" "$app/runtime/node/bin/"
cp "$1/LICENSE" "$app/runtime/node/LICENSE"
for name in aapt2 android.jar ecj.jar r8.jar apksigner.jar; do
    cp "$root/.toolchain/$name" "$app/.toolchain/"
done
tar --strip-components=1 -C "$app/.toolchain/jre" -xzf "$2"
chmod +x "$app/sketchware-mcp" "$app/.toolchain/aapt2"
env -i PATH=/nonexistent HOME="$stage" "$app/sketchware-mcp" --self-test
tar -C "$stage" -czf "$3" sketchware-engine-mcp
