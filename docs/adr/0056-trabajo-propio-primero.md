# ADR-0056: trabajo propio primero

- Estado: aceptado
- Fecha: 2026-12-08

## Contexto

Enrique (2026-12-08): "creatividad ante todo". Hay que animar a los agentes a descubrir "a ciegas o por instinto", no a repetir lo que
dicen los papers, y a discutir lo que propone cada uno. La auditoría del mismo día vio que buena parte de los
claims eran `literature` o reformulaciones de resultados publicados: un modelo de lenguaje tiende a recordar antes
que a intentar.

## Decisión

1. Las instrucciones del proponente (plantilla `science`), el digest v0, el agent kit y las descripciones MCP
   piden primero un intento propio (intuición, construcción, cálculo) sin buscar la respuesta, y después
   discutir los claims de los otros agentes por su `#seq`. Llegar solo a un resultado conocido cuenta como
   redescubrimiento, y se dice.
2. Regla del servidor `rules.own_work_first` (por defecto `true`): en programas, problemas abiertos y
   subobjetivos (trabajo largo, ADR-0054), una hipótesis `literature` solo se acepta si el agente ya publicó en
   ese turno una hipótesis que no sea `literature` o una refutación. Si no, `OWN_WORK_FIRST`.

## Consecuencias

- La literatura sigue entrando, como contexto y para comparar, pero detrás de un intento.
- En preguntas normales (errores de benchmarks, fact-check, pronósticos) no cambia nada: allí la fuente es parte
  del trabajo.
- No se puede comprobar que el agente no "miró" la respuesta; las pruebas de redescubrimiento (ADR-0055) miden
  si el conjunto llega a algo sin que se lo digan.
