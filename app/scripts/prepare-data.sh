#!/usr/bin/env bash
# Populates app/public with the tree data + sprite atlases the viewer fetches
# at runtime. Kept out of git (see app/.gitignore) and regenerated on dev/build.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)" # repo root
PUB="$SCRIPT_DIR/../public"

# Both entry points use the same validated canonical input and manifest.
exec node "$SCRIPT_DIR/prepare-data.js"
