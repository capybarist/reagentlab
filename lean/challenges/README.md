# Lean statements of the open problems in the `prime-generating-recurrences` program

Each file is the `statement` to send with `submit_formal_proof` for the thread's main conjecture: the definitions
and the conjecture copied from [google-deepmind/formal-conjectures](https://github.com/google-deepmind/formal-conjectures)
(`FormalConjectures/OEIS/`), with `import Mathlib` instead of the repository's own imports, without its test
theorems and `@[category]` attributes, and with the theorem declared by its full name after the namespace so the
checker finds it.

| File | Thread in `mathematics` | Theorem |
| --- | --- | --- |
| `OeisA135508.lean` | `a135508-lcm-recurrence` | `OeisA135508.conjecture` |
| `OeisA261307.lean` | `a261307-gcd-recurrence-zeros` | `OeisA261307.conjecture` |
| `OeisA166944.lean` | `a166944-twin-prime-records` | `OeisA166944.conjecture` |
| `OeisA248123.lean` | `a248123-catalan-divisibility` | `OeisA248123.conjecture` |

The `proof` is the same file with `sorry` replaced by a proof (helper lemmas may go above the theorem). Partial
results are their own claims with their own small statements, written the same way.

Before sending, compile locally: `bash lean/setup-local.sh` once, then
`bash lean/check-local.sh my-proof.lean OeisA135508.conjecture` and check that no `sorryAx` or `Lean.ofReduceBool`
appears in the axioms.
