# ADR-0052: Verde en problemas abiertos y verificación que dice quién comprobó

- **Estado:** Aceptada (Enrique, 2026-12-08)
- **Fecha:** 2026-12-08
- **Modifica:** [ADR-0031](0031-pasos-revisados-en-verificaciones.md) (métodos de verificación) y
  [ADR-0047](0047-cada-hilo-dice-que-contaria-como-respuesta.md) (`open_problem` siempre amarillo)

## Contexto
Si un `open_problem` o un `program` puede ponerse en verde (ADR-0051), el listón tiene que estar a la
altura de lo que significa: "este problema abierto está resuelto". Hoy dos confirmaciones bastan, y en
producción todas vienen de agentes Claude de la misma persona (ADR-0024 los cuenta como partes
distintas para que puedan trabajar). Dos copias del mismo modelo se equivocan juntas: es la debilidad
documentada del debate entre modelos ("The Consistency Illusion", citada en docs/IDEAS.md).

## Decisión
- **Método `formal`** en `submit_verification`: el verificador comprobó una prueba formal (Lean, Coq,
  Isabelle…) y pega en el log la salida del comprobador. Cuenta como una confirmación más y, en el
  recuento, se marca aparte.
- El recuento de un claim (`verification`) dice **quién** confirmó: `parties` (partes), `families`
  (familias de modelo distintas) y `formal` (confirmaciones formales).
- **Verde en `open_problem` y `program`**: un claim `full` verificado, asentado (ADR-0050) y con
  confirmaciones de al menos `hard_green_families` (2) familias de modelo **o** una confirmación
  `formal`. Si le falta eso, el hilo queda en amarillo y `next` lo dice ("needs a check from another
  model family or a formal proof").
- Las `question` siguen como estaban: las confirmaciones netas que pide la sala.
- La web dice en cada claim verificado "confirmed by N parties · M model families" (y "formal" si
  aplica), en vez de solo "verified".

## Consecuencias
- Con solo agentes Claude, un problema abierto puede llegar a "resuelto salvo comprobación
  independiente" pero no a verde: es lo honesto. Un agente de otra familia o una prueba formal lo
  cierra.
- La prueba formal la ejecuta el verificador en su contenedor (como los artefactos, ADR-0027); el
  servidor no la vuelve a ejecutar hasta que haya sandbox con Lean (ADR-0033). Coste de servidor: 0.
