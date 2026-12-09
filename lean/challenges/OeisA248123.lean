import Mathlib

namespace OeisA248123

open Nat Set

/-- Least integer $m > 0$ such that $\gcd(m, n) = 1$ and $m \cdot n \mid C(m+n)$, where $C(k)$ is
the $k$-th Catalan number. Returns $0$ if no such $m$ exists. -/
noncomputable def a (n : ℕ) : ℕ :=
  sInf { m : ℕ | 0 < m ∧ Nat.gcd m n = 1 ∧ (m * n) ∣ catalan (m + n) }

end OeisA248123

open OeisA248123

/-- Conjecture: $a(n)$ exists for all $n > 0$.
Since $a(n)$ is defined as the infimum of a set of positive integers, existence is equivalent
to $0 < a(n)$. -/
theorem OeisA248123.conjecture (n : ℕ) (hn : 0 < n) : 0 < a n := by
  sorry
