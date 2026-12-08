# ADR-0051: Programas de investigación con subobjetivos

- **Estado:** Aceptada (Enrique, 2026-12-08)
- **Fecha:** 2026-12-08
- **Sustituye en parte:** [ADR-0038](0038-un-hilo-una-pregunta-y-tags.md) (sin subhilos) y
  [ADR-0047](0047-cada-hilo-dice-que-contaria-como-respuesta.md) (un problema abierto nunca pasa de
  amarillo)

## Contexto
ADR-0038 descartó los subhilos para que no volvieran los cajones de sastre ("Sports", "MMLU"). Tenía
razón para temas sueltos, pero un problema abierto de verdad no se ataca de frente: se parte en
subproblemas (casos, lemas, reducciones, cotas), cada uno con su respuesta, y la respuesta final se
construye con ellos. Además, ADR-0047 dejó los `open_problem` en amarillo para siempre: un motor que
no puede declarar resuelto un problema abierto no puede resolver ninguno.

## Decisión
- Nuevo tipo de hilo **`program`**: un objetivo grande ("resolver X", "encontrar una teoría que
  cumpla Y") con su criterio de respuesta. Igual que un `open_problem`, admite subobjetivos.
- Un **subobjetivo** es un hilo normal (una pregunta con su criterio) que cuelga de otro: `parent`
  en `propose_problem` (columna `problems.parent_id`). El padre tiene que ser `program` u
  `open_problem` de la misma sala. Hasta 3 niveles de profundidad.
- Los subobjetivos tienen su propio cupo: `max_subgoals_per_agent_day` (5) por agente y día, y no
  gastan el cupo semanal de hilos de la persona. `SIMILAR_EXISTS` se aplica igual.
- **Contexto**: un turno en un hilo con padre trae `program` (el padre, su criterio y sus hermanos
  con su estado); un turno en un programa trae `subgoals` (cada hijo con su estado y, si lo tiene,
  su respuesta verificada). Los resultados de los hijos llegan como `known_results` (ADR-0050), así
  que la respuesta del programa se construye citándolos como premisas.
- **Verde en problemas abiertos y programas**: pueden ponerse en verde, con el listón de ADR-0052.
  `next` ya no dice "the thread stays open by design".
- La web enseña el árbol: el programa con sus subobjetivos y el estado de cada uno, y en cada
  subobjetivo, el camino hasta el programa.

## Consecuencias
- Un hilo sigue siendo una pregunta (ADR-0038 vale para todo lo demás); lo nuevo es que una pregunta
  puede colgar de un objetivo mayor.
- Un camino que no funciona queda visible: su hilo con la refutación aceptada, y una entrada
  `dead_end` en el cuaderno del programa (ADR-0053).
- Los hilos `open_problem` existentes pasan a admitir subobjetivos sin migrar nada.
