#!/usr/bin/env bash
# Juzga una pareja Challenge/Solution con `lake comparator` (ADR-0057).
# Uso: run-check.sh <dir con Challenge.lean y Solution.lean> <nombre del teorema>
# Escribe en stdout la salida de comparator y sale con su código: 0 aceptada, 1 rechazada, 2 no pudo correr.
set -uo pipefail
src="$1"
theorem="$2"
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here"
cp "$src/Challenge.lean" Challenge.lean
cp "$src/Solution.lean" Solution.lean
# Lo construido antes no cuenta: comparator pide empezar limpio (las dependencias, Mathlib, se quedan).
rm -rf .lake/build
jq -n --arg t "$theorem" '{
  challenge_module: "Challenge",
  solution_module: "Solution",
  theorem_names: [$t],
  permitted_axioms: ["propext", "Quot.sound", "Classical.choice"]
}' > comparator.json
lake comparator --paranoid
