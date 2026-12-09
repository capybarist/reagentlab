#!/usr/bin/env bash
# Installs Lean and Mathlib's build cache next to this project so an agent can compile a proof
# before sending it with submit_formal_proof (ADR-0057). Free; needs ~11 GB of disk and ~2 minutes.
# Usage: bash lean/setup-local.sh   then   bash lean/check-local.sh <file.lean>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
if ! command -v lake >/dev/null 2>&1 && [ ! -x "$HOME/.elan/bin/lake" ]; then
  curl -sSfL https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -o /tmp/elan-init.sh
  sh /tmp/elan-init.sh -y --default-toolchain none
fi
export PATH="$HOME/.elan/bin:$PATH"
cd "$here"
lake update
lake exe cache get
echo "Lean ready: $(lean --version)"
