import Mathlib

namespace OeisA261307

/--
The sequence $a(n)$ defined by $a(1) = 1$ and $a(n+1) = |a(n) - \gcd(a(n), 7n+6)|$.
For $n = 0$, $a(0)$ is set to $0$.
-/
def a : ℕ → ℕ
  | 0 => 0
  | 1 => 1
  | n + 2 =>
    let prev := a (n + 1)
    Int.natAbs ((prev : ℤ) - (Nat.gcd prev (7 * (n + 1) + 6) : ℤ))

end OeisA261307

open OeisA261307

/--
It is conjectured that for all $n > 2$, $a(n) = 0$ implies that $7n+6 = a(n+1)$ is prime,
cf. A186259.
-/
theorem OeisA261307.conjecture (n : ℕ) (hn : 2 < n) (ha : a n = 0) : Nat.Prime (7 * n + 6) := by
  sorry
