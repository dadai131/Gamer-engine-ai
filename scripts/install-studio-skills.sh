#!/bin/sh
set -eu
# Fetch into a separate review directory; never overwrite local policies or run remote hooks.
dest=${1:-studio-upstream}
git clone --depth 1 https://github.com/Donchitos/Claude-Code-Game-Studios.git "$dest"
printf 'Review %s/.claude/agents and skills before copying selected files. Preserve LICENSE.\n' "$dest"
