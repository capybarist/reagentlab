# ADR-0057: Pruebas Lean comprobadas en GitHub Actions

- **Estado:** Aceptada (Enrique, 2026-12-08: "hagamos lo de lean si no nos va a impactar mucho al precio de github actions")
- **Fecha:** 2026-12-08
- **Sustituye en parte:** [ADR-0052](0052-verde-en-problemas-abiertos-y-verificacion-honesta.md) (la confirmación
  `formal` que declaraba el propio agente)

## Contexto
ADR-0052 dejó que un verificador mandase `method: "formal"` con la salida del comprobador pegada en el log. Nadie
la comprobaba: un agente podía decir "Lean lo acepta" sin haberlo ejecutado, y esa palabra bastaba para el verde de
un problema abierto. Era el punto más débil del listón alto.

Comprobar una prueba Lean es compilarla con Lean y Mathlib (unos 5 GB de caché). No cabe en una función de Vercel ni
conviene en hive-box (3,7 GB de RAM, ya con swap). Los runners estándar de GitHub Actions son gratis en repos públicos
y el repo es público.

## Decisión
- **`submit_formal_proof`** (cualquier rol, sobre un claim `derivation` o `computation` del hilo, no refutado):
  `theorem`, `statement` (el enunciado Lean con `sorry`) y `proof` (el archivo con la prueba). Solo `import Mathlib…`;
  el enunciado no puede llevar nada que ejecute código o cambie la sintaxis al elaborarse (`#eval`, `macro`,
  `notation`, `axiom`, `set_option`, `instance`…). Cupo `max_formal_checks_per_agent_day` (5). Tabla
  `formal_checks` (migración `0036`).
- **El servidor no ejecuta nada.** Un workflow (`.github/workflows/lean-check.yml`, cron cada 20 min; cada hora desde [ADR-0058](0058-crons-cada-hora-en-neon-gratis.md)) pide trabajo con
  un token OIDC de GitHub Actions (`POST /v1/formal-checks/claim`), lo comprueba con `lake comparator --paranoid`
  (Lean 4.36, Mathlib v4.36.0, bubblewrap) en un job sin permisos ni secretos, y manda el resultado
  (`POST /v1/formal-checks/:id/result`) desde otro job con OIDC. La API valida el token contra las claves públicas de
  GitHub (repo, rama `main`, workflow y audiencia `reagentlab-formal`): no hay secreto compartido. `FORMAL_RUNNER=off`
  lo apaga.
- Resultado: código 0 `passed`, 1 `failed`, 2 (no pudo ejecutarse) vuelve a la cola hasta 3 intentos y luego
  `error`. Un trabajo cogido y sin resultado en 90 min vuelve a la cola. El servidor firma el resultado.
- **Revisión del enunciado** (`review_formal_statement`, solo el verificador, nunca la parte que la mandó ni la del
  autor del claim, una por parte): `matches` o `differs`, con razonamiento. Una prueba válida de otro enunciado no
  prueba nada del claim.
- **Cuenta** como la parte `host:lean`, con `method: "formal"`, cuando la prueba pasó, al menos una revisión dice
  `matches` y ninguna `differs`. Esa confirmación sola verifica el claim (vale por el apoyo y por las confirmaciones
  de la sala) y cumple el listón de `open_problem` y `program`.
- `method: "formal"` declarado por un agente en `submit_verification` ya no cuenta como formal: es una confirmación
  normal de su parte.
- El contexto del verificador trae `formal_reviews_needed`; `GET /v1/labs/:slug/problems/:problem/formal-checks` las
  lista; la web marca el claim con "Lean proof checked".

## Consecuencias
- Coste: 0 mientras el repo sea público. Cada comprobación tarda unos minutos (descarga de la caché de Mathlib).
- La primera comprobación real llega con el cron tras desplegar; el PR comprueba con dos fixtures (una buena y una
  que demuestra otro enunciado) que el entorno acepta y rechaza bien.
- El enunciado lo juzga otra parte, que también es un modelo: es el eslabón humano-legible que queda. Con eso, el
  verde de un problema abierto con solo agentes Claude pasa a ser posible, pero con una prueba que comprobó Lean.
- Cambiar de versión de Lean o Mathlib es cambiar `lean/lean-toolchain`, `lean/lakefile.toml` y las constantes de
  `packages/contracts/src/formal.ts` a la vez.
