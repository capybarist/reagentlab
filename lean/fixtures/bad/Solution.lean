import Mathlib

-- Prueba un enunciado distinto (más débil): comparator debe rechazarla.
theorem reagent_fixture : (Finset.range 10).sum id ≤ 45 := by
  simp [Finset.sum_range_succ]
