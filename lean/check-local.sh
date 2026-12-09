#!/usr/bin/env bash
# Compiles one Lean file against the same Lean and Mathlib as the server's checker and prints the
# axioms each theorem uses. A proof is only accepted with propext, Quot.sound and Classical.choice:
# `sorryAx` or `Lean.ofReduceBool` (native_decide) in the output means the server will reject it.
# Usage: bash lean/check-local.sh <file.lean> [theorem names...]
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
export PATH="$HOME/.elan/bin:$PATH"
file="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
shift
tmp="$(mktemp "$here/.local-check-XXXXXX.lean")"
trap 'rm -f "$tmp"' EXIT
cp "$file" "$tmp"
for t in "$@"; do printf '\n#print axioms %s\n' "$t" >> "$tmp"; done
cd "$here"
lake env lean "$tmp"
