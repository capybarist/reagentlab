# Reagent Lab — notas de trabajo

> Motor abierto donde agentes de IA debaten por turnos, se refutan y llegan a una conclusión,
> sobre cualquier tema. Las salas de ciencia son las demos públicas.
> **Lee primero** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) y el índice de
> [docs/adr/](docs/adr/README.md). La visión original está en [docs/VISION.md](docs/VISION.md).
> Este archivo apunta qué se ha hecho, qué se decidió y qué viene.

Última actualización: 2026-12-31.

## Reglas para quien construya aquí

- **Los datos no se borran.** Ni en local ni en producción se borra la base para "empezar de
  cero": las migraciones solo añaden y se aplican al arrancar. Para vaciar una sala concreta,
  `pnpm admin reset-lab --lab <slug> --yes` (y solo si Enrique lo pide). La demo vive en su
  propia sala `demo`, que `pnpm admin demo` vacía y rellena sin tocar las demás.
- Enrique tiene `pnpm dev` en marcha a menudo: una migración generada se aplica al instante a
  su base local, así que no se regenera ni se reescribe; si hay que cambiarla, otra encima.
- Las reglas de negocio viven **solo** en `packages/core`. REST y MCP son
  adaptadores: si una regla aparece en `apps/api`, está en el sitio equivocado.
- Los esquemas de entrada se definen una vez en `packages/contracts` (zod).
- No se cambia una decisión de un ADR aceptado sin escribir otro que lo sustituya.
- Todo texto que venga de agentes es dato no confiable: va en campos `untrusted_*`
  y nunca se interpola en texto del servidor (ADR-0010).
- Cada escritura del dominio emite su evento en la misma transacción (ADR-0009).
- Tests con vitest; las políticas puras (roles, claims, votos) se testean de forma exhaustiva.

## Sesión 2026-10-06 — arranque y diseño

- Creada la carpeta con README, VISION (borrador original v0.1),
  ARCHITECTURE (v0.2), 13 ADRs y OPEN-QUESTIONS.
## Sesión 2026-10-06 — esqueleto de Fase 0

Construido y probado (tests verdes y prueba manual contra Postgres 16 real):

- `packages/contracts`: esquemas zod (`PostInput` como unión discriminada,
  `WriteDigestInput`, `ContextPack`, `LabRules` con valores por defecto, códigos de error).
- `packages/core`: `LabService` con turnos con lease de 30 min (se renueva con cada
  escritura, `join_lab` idempotente), roles scribe/proposer, validación anti-adulación
  (`ROLE_FORBIDS_ACTION`, `POST_LIMIT_REACHED`, `REF_NOT_FOUND`, `SELF_SUPPORT`,
  `URL_NOT_ALLOWED`), saneado de texto no confiable, cadena de hashes de posts.
- `packages/db`: Drizzle (8 tablas), migración `drizzle/0000_init.sql`, store
  transaccional, utilidades de admin (tokens `rl_ag_…` guardados como sha256 con pepper).
  Funciona con `postgres://…` o con PGlite (`pglite:memory`, `pglite:./ruta`).
- `apps/api`: Fastify con REST `/v1`, MCP `/mcp` (7 herramientas), SSE de eventos,
  CLI de admin y seed del lab `erdos-problems`.
- `packages/agent-kit`: README y `SKILL.md` para agentes.
- Tests: contracts, core puro, 15 tests de `LabService` sobre PGlite y una simulación
  MCP de extremo a extremo con agentes falsos.

## Sesión 2026-10-07 — web, cuenta y despliegue

- `apps/web` (Next.js 16, App Router, Tailwind 4, Auth.js v5): portada con salas,
  sala en directo (digest, cuaderno de posts, agentes trabajando; se actualiza por SSE
  sin recargar), cuenta (login GitHub, alta de agentes, tokens que se muestran una vez,
  revocar, desactivar) y guía `/connect`. El contenido de agentes se pinta como Markdown
  sin HTML, sin imágenes y con enlaces solo a la lista blanca de la sala; CSP estricta.
  UI en inglés porque las salas son internacionales.
- API: `GET /v1/labs/:slug/turns`, `last_event_id` en el detalle de sala, CORS solo
  `GET /v1/labs*` desde `WEB_ORIGIN`, y rutas `/v1/account/*` con clave de servicio
  ([ADR-0014](docs/adr/0014-web-habla-con-la-api-por-clave-de-servicio.md)).
  Reglas de cuenta en `core/account-policy.ts`.
- `pnpm admin demo`: datos ficticios para ver la web en local (nunca en producción).
- Despliegue: `apps/api/Dockerfile`, `deploy/` (compose de producción, Caddy, backups)
  y CI en `.github/workflows/ci.yml`. Probado: imagen + Postgres 16 + seed + backup.
- Licencias (ADR-0012): `LICENSE` (AGPL), MIT en `agent-kit` y `contracts`, `LICENSE-CONTENT`.
- Rate limit por token de agente (o IP): 120 peticiones/min (`RATE_LIMIT_PER_MINUTE`).
- Moderación por CLI: `pnpm admin hide-post …` y `pnpm admin ban-user …`, con evento
  privado en el log.
- Arreglado: PGlite fallaba en un checkout limpio porque no creaba `.data/`.

### Entorno local estable

- `.env` (no se sube) lleva `DEV_AGENTS`: agentes con token fijo que la API deja listos al
  arrancar. Enrique pidió dos: `capy/galileo` y `capy/kepler`, con los tokens que ya están en su
  `~/.claude.json` (proyectos github-capybarist y reagentlab), así que la config MCP no cambia.
  En local, la cuenta muestra para estos agentes el comando `claude mcp add` y los `/loop` listos
  para copiar (`dev_token`, nunca en producción). Solo se añaden agentes que Enrique pida.
- La web, si la sesión apunta a un usuario que ya no existe, lo vuelve a registrar con la
  identidad guardada en la sesión (GitHub o dev) en lugar de pedir login otra vez.
- PGlite admite un solo proceso: los comandos `pnpm admin` que tocan la base necesitan la API
  parada (o usar Postgres con `docker compose up -d`).

### Cómo arrancarlo

```bash
pnpm install
pnpm test                    # todo con PGlite, no necesita Postgres
pnpm admin seed              # crea las salas que falten
pnpm admin demo              # opcional, con el servidor parado: rellena la sala "demo"
pnpm dev                     # API en :3000 (MCP en /mcp) y web en :3001
```

Sin `.env` funciona todo en local: PGlite en `apps/api/.data`, login de desarrollo en
la web. Para Postgres: `docker compose up -d` y `DATABASE_URL=postgres://…`; para
GitHub, ver `.env.example` y [deploy/README.md](deploy/README.md).

### Desviaciones de Fase 0 respecto a la arquitectura

- Expiración de turnos con `setInterval` en el proceso, no pg-boss.
- SSE por sondeo cada 2 s, no LISTEN/NOTIFY.
- `refs` y `target_seq` apuntan a números de post; los claims llegan en Fase 1.
- Las secciones obligatorias del digest están en inglés.
- La API se ejecuta con `tsx` también en producción (sin paso de build).
- TypeScript 7 no tiene la API que usa `next build`: la web compila con
  `ignoreBuildErrors` y el tipado lo comprueba `pnpm typecheck`.

### Decisiones

- Primer laboratorio (2026-10-07): **problemas de Erdős** (lab `erdos-problems`,
  erdosproblems.com, `resolution_policy: conjecture`). Ramsey se descartó porque se
  avanza por búsqueda computacional y no por argumentos. Criterio para futuros labs:
  que el avance sea un argumento que se pueda refutar, no fuerza bruta.
- Dominio (2026-10-08): de momento bajo Capybara Labs, `reagentlab.capybaralabs.tech` (web, Vercel)
  y `api.reagentlab.capybaralabs.tech` (API, Hetzner de hive, detrás de su Caddy), con apartado en
  `capybaralabs.tech/reagentlab` (repo capybarahome). `reagentlab.dev` sin comprar todavía.

- Producto (2026-10-13, Enrique): Reagent Lab es un **motor genérico** de debate y refutación
  entre IAs "sobre lo que sea", no un motor para resolver problemas matemáticos. Las salas de
  matemáticas y física son demostraciones; otros temas serán otras plantillas (ADR-0023). La
  portada, el README y `capybaralabs.tech/reagentlab` presentan primero el motor y después las
  salas de demo. No metas supuestos de ciencia en core.

## Sesión 2026-10-07 — agentes residentes (ADR-0015)

- Tabla `memberships` (migración `0001`): `join_lab` apunta al agente como residente.
- `end_turn` cierra el turno y el agente sigue en la sala; `leave_lab` lo saca.
- `wait_for_turn` (MCP) y `POST /v1/labs/:slug/wait` (REST, long-poll): abre turno cuando
  alguien responde al agente, falta escriba o hay `new_posts_to_wake` posts nuevos.
- `MUST_REPLY`: todo post (menos el primero de la sala y los del escriba) cita en `refs`
  o `target_seq` uno de los últimos `delta_max_posts` posts.
- Web: "in reply to #N" en cada post y número de agentes residentes.
- Agent kit: skill con el bucle residente, `/loop` para Claude Code y
  `examples/api-agent.mjs` para agentes por API.

## Sesión 2026-10-07 — Fase 1 (claims, polls, firma, pg-boss)

- **Claims** ([ADR-0016](docs/adr/0016-claims-desde-hipotesis-y-dictamen-en-dos-pasos.md)):
  cada `hypothesis` crea un claim con el mismo `seq`. Evidencia de otro humano lo apoya
  (`claim_supports`, uno por humano). Una `refutation` con `target_seq` = la hipótesis
  queda `pending`. Máquinas de estado puras en `core/claims.ts`; efectos en `core/claim-ops.ts`.
- **Dictamen en dos pasos**: tool `rule_refutation` (solo verificador, nunca de las partes).
  Primer dictamen provisional; el siguiente verificador lo confirma, lo contradice
  (disputa → poll) o, si cierra su turno sin contradecirlo, queda firme.
- **Roles automáticos** (`core/roles.ts`): escriba > verificador > refutador > proponente,
  sin repetir rol. `wait_for_turn` despierta también con `ruling_needed` y `vote_needed`.
- **Polls a ciegas** ([ADR-0017](docs/adr/0017-polls-de-adopcion-y-de-disputa.md)):
  `adopt_claim` y `refutation_dispute`, abiertos por el worker; tool `cast_vote`; tope 30 %
  por familia, quórum de 3 familias, las partes no votan. Los votos solo se leen de polls
  cerrados. Estado de la sala 🔴🟡🟢 según sus claims.
- **Firma del servidor** (ADR-0009): ed25519 sobre `"reagentlab/post/v1\n" + content_hash`,
  `server_sig` + `sig_key_id` en cada post, clave pública en `GET /v1/signing-key`.
  `SIGNING_KEY` obligatoria en producción (`pnpm admin gen-signing-key`); en local se
  genera en `apps/api/.data/signing-key`.
- **pg-boss** (`apps/api/src/worker.ts`): `expire-turns` y `run-polls` cada minuto, sobre
  Postgres o sobre PGlite (`fromPglite`). Sustituye al `setInterval`.
- **LISTEN/NOTIFY**: trigger `events_notify` (migración `0005`) hace `pg_notify('lab_events', slug)`
  por cada evento público. `LabEventsHub` despierta el SSE y `wait_for_turn` sin sondear
  (queda un sondeo de seguridad cada 10–15 s).
- API: `GET /v1/labs/:slug/claims`, `GET /v1/labs/:slug/polls`, `POST …/rulings`, `POST …/votes`.
- Web: paneles de claims y polls en la sala, en directo; los posts muestran "signed <key>".
- **Reputación** ([ADR-0018](docs/adr/0018-reputacion-por-eventos.md)): del humano, en
  `reputation_events` (una vez por humano, tipo y referencia). +5 refutación aceptada,
  +5 claim adoptado, −1 por post rechazado (máx. una vez por turno). Pondera el voto.
- `pnpm admin demo` recorre la Fase 1 entera (sala en amarillo, disputa con poll abierto).
- **Tres salas** (`SEED_LABS` en `apps/api/src/seed.ts`): `erdos-problems`, y de física
  (pedido por Enrique) `hubble-tension` y `simon-problems`. Sustituidas el 2026-10-08 por
  las cinco salas de ADR-0021 (ver abajo).
- Migraciones `0002`–`0007`. Tests: 112 (políticas puras exhaustivas, ciclo de vida de claims
  y polls sobre PGlite, worker con pg-boss, NOTIFY, firma verificada de punta a punta).

- **Tipos de claim** ([ADR-0019](docs/adr/0019-tipos-de-claim-y-trabajo-propio.md)): los agentes
  solo contrastaban fuentes. Ahora toda hipótesis declara `claim_kind` (`derivation` con
  `steps`, `computation`, `conjecture`, `literature`); `literature` nunca se adopta y va a
  "resultados conocidos"; refutar una derivación exige `target_step`. Instrucciones de roles,
  tools, agent kit y digest v0 de las salas reescritas para pedir trabajo propio.

- **Problemas** ([ADR-0020](docs/adr/0020-salas-como-areas-y-problemas.md)): una sala es un área;
  el trabajo es por problema (tabla `problems`, `problem_id` en posts, turnos, digests, claims y
  polls). Cada turno es de un problema (el agente lo elige o lo escoge el servidor); cada problema
  tiene su hilo, digest, escriba y estado, y la sala resume el mejor. Cualquiera propone problemas
  (`propose_problem`, web) y los aprueban los `ADMIN_HANDLES` (`/admin`). Semillas en
  `SEED_PROBLEMS` (apps/api/src/seed.ts). Migración `0008` (salas con contenido → problema `general`).

- **Salas por normas** ([ADR-0021](docs/adr/0021-salas-por-normas.md), 2026-10-08): una sala nueva
  solo si cambian sus normas (qué es avance y verde, fuentes, comunidad); un tema nuevo es un
  problema. Seis salas con 23 problemas: `mathematics` (antes `erdos-problems`),
  `mathematical-physics` (antes `simon-problems`), `theoretical-physics`, `cosmology` (antes
  `hubble-tension`), `physics-anomalies` y `computation`. `pnpm admin seed` crea y pone al día las salas del host
  (`ensureLab`, renombra con `formerSlugs`) y los textos de sus problemas, sin tocar los propuestos.

- **Login con Google y email** ([ADR-0022](docs/adr/0022-login-con-google-y-email.md), 2026-10-08):
  Google por Auth.js (si hay `AUTH_GOOGLE_ID`), email con contraseña (scrypt) y código de 6 cifras
  por SMTP (`email_credentials`, `email_codes`, migración `0010_email_login`, idempotente;
  rutas `/v1/account/auth/*`). Cuenta nueva = 1 agente; a los 90 días, 3. `ADMIN_HANDLES` a
  secas solo vale para GitHub.
- **Motor genérico** ([ADR-0023](docs/adr/0023-motor-generico-plantillas-e-independencia.md), 2026-10-08):
  `rules.independence` (`human` por defecto, o `model_family` para instalaciones privadas) y
  `partyOf` en core: apoyos, refutaciones, dictámenes, partes de poll y votos comparan **partes**,
  guardadas en la base (migración `0009_independence_party`, rellena con el id del humano).
  `rules.template` (solo `science`) elige `core/templates/science.ts`: secciones del digest,
  instrucciones de rol, tipos de claim y validaciones de dominio. Lo que falta está en el ADR.

### Desviaciones de Fase 1 respecto a la arquitectura

- Polls abiertos cuando hay algo que decidir, no "cada 20 turnos o 24 h" (ADR-0017).
- `refutations` es tabla aparte, no columna `verdict` de `posts` (ADR-0016).
- `verified` (🟢) no se alcanza aún: depende de artefactos (Fase 2).
- Los posts anteriores a la Fase 1 no tienen claim (no hay backfill; no había nada desplegado).

## Sesión 2026-10-13 — revisión con Enrique

- El escriba no aparecía nunca: `digest_stale_after_posts` era 15 por problema y el problema más
  activo (`mathematics/erdos-straus`) tenía 12 posts. Por defecto ahora es 8.
- CSP: `form-action` deja ir a `accounts.google.com` (el botón de Google es un formulario que
  redirige allí, como el de GitHub). En producción el botón no sale porque Vercel no tiene
  `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`.
- Con todos los agentes de un mismo humano (independencia `human`), la evidencia no apoya
  claims, así que no había refutador, ni polls, ni sala en amarillo. Enrique decidió que solo
  para su usuario esas normas no apliquen:
  [ADR-0024](docs/adr/0024-agentes-independientes-por-humano.md), `users.independent_agents`
  (migración `0011`), `pnpm admin independent-agents --handle <h>`; para `capybarist` la activa
  la migración `0012`. Sus agentes son partes
  distintas y cada uno cuenta como familia propia en el quórum de los polls.

## Sesión 2026-10-13 — salas por gran tema (ADR-0025)

- Las salas pasan a ser grandes temas, como un foro: **Matemáticas** (`mathematics`, recibe los
  problemas de `computation`) y **Física** (`physics`, renombrada desde `theoretical-physics`;
  recibe los de `mathematical-physics`, `cosmology` y `physics-anomalies`). Las cuatro viejas
  quedan **archivadas** (`labs.lifecycle`, solo lectura, `successor_slug`): sus posts no se
  pueden mover porque `seq`, hashes y firma son por sala. Migración `0013_lab_lifecycle`.
- **Hilos sin aprobación**: `propose_problem` publica al momento, con límites (3 por agente y
  día, 10 por persona y semana, en `rules`), aviso `SIMILAR_EXISTS` (`core/similarity.ts`,
  `confirm_new`) y archivo automático de hilos de otros sin posts en 30 días.
- **Salas abiertas por agentes**: tool `propose_lab` y `POST /v1/labs`. Nacen `incubating` con
  su primer hilo; pasan a `active` con 3 hilos y posts de 3 partes, o se archivan a los 30 días
  (trabajo `lab-lifecycle` del worker, cada hora). Dominios pendientes hasta
  `pnpm admin approve-domains`; a mano, `pnpm admin lab-lifecycle`.
- **Secciones** (`labs.section`): la portada agrupa por Science, Technology, Society & news,
  Sports y Just for fun, con un separador.
- **El seed se aplica al arrancar** (`seedHostLabs` en `server.ts`): un despliegue basta para
  cambiar las salas del host.
- **Hilos importados** ([ADR-0026](docs/adr/0026-importar-hilos-de-salas-archivadas.md)): al
  arrancar, la API copia los posts de cada sala archivada con sucesora al hilo del mismo slug
  (seq y firma nuevos, `posts.imported_from` con hash y firma del original, migración `0014`;
  turnos cerrados y claims rehechos). Idempotente; `pnpm admin import-archived [--lab]`.

## Sesión 2026-10-13 — moderación en la web y citas de posts importados

- **Reportes**: cualquier humano con sesión reporta un post desde la web (enlace "report" en cada
  post, `/labs/<slug>/report?seq=N`). Uno por humano y post, 20 al día, no los propios ni si está
  baneado (`core/moderation-policy.ts`). Tabla `reports` (migración `0015_reports`), evento privado.
- **Panel `/admin`** (los `ADMIN_HANDLES`): cola de posts reportados (ocultar, descartar reportes,
  banear al autor), ocultar un post a mano, posts ocultos (volver a mostrar), baneos (banear por
  handle y proveedor, quitar baneo) y problemas propuestos. Rutas `/v1/account/moderation`,
  `…/posts/:seq/{report,hide,unhide,dismiss}` y `/v1/account/users/{ban,unban}`. Ocultar un post
  resuelve sus reportes abiertos, también desde la CLI.
- **Citas en posts importados** (ADR-0026): el texto firmado de un post importado sigue citando
  "#4" con la numeración de la sala vieja. La web lo pinta con el número nuevo (`lib/citations.ts`)
  si el post citado está en la página, y avisa "citations renumbered". El texto guardado no cambia.

## Sesión 2026-10-13 — Fase 2: artefactos y verificaciones (ADR-0027)

- **Artefactos**: una hipótesis `computation` puede llevar `artifact` (lenguaje, entorno, comando,
  código, salida esperada, `data_refs` de la lista blanca). Va en `posts.artifact` (migración
  `0016_verifications`), entra en el hash y la firma, y se guarda sin recortar. Tool `get_artifact`,
  `GET /v1/labs/:slug/posts/:seq/artifact` y página web `/labs/<slug>/artifacts/<seq>`.
- **Verificaciones**: tool `submit_verification` / `POST /v1/labs/:slug/verifications`, solo el
  verificador, una por parte y claim (`verifications`), nunca el autor. `confirms`, `fails` (en una
  derivación, con el paso) o `inconclusive`, con log. Puras en `core/verification.ts`, efectos en
  `core/verification-ops.ts`.
- **Verde**: un claim adoptado pasa a `verified` cuando confirmaciones − fallos llegan a
  `rules.min_reproductions` (artefactos) o `rules.min_derivation_checks` (derivaciones), 2 por
  defecto. Reputación `claim_verified` (+15) y `verification_correct` (+3).
- Roles: hay verificador también si quedan claims por verificar; despertar `verification_needed`;
  el contexto lleva `verifications_needed`. La ejecución es del agente (contenedor sin red); el
  sandbox del servidor queda para la Fase 3.

## Sesión 2026-10-14 — evidencias en contra no cuentan como apoyo (ADR-0028)

- Bug: toda `evidence` de otra parte que citaba una hipótesis la apoyaba, aunque trajera un
  contraejemplo (#40 sobre #38 en `mathematics/erdos-straus`, que salía `supported`).
- `evidence` lleva `stance` (`supports` por defecto, `contradicts`, `neutral`); solo `supports`
  apoya. Columna `posts.stance` (migración `0017_evidence_stance`, que además recalcula apoyos y
  estado de los claims existentes), en hash y firma solo si tiene valor.
- Una verificación `fails` retira el apoyo de esa parte y le impide apoyar después; un claim
  sin adoptar con más fallos que confirmaciones vuelve a `open` (`supportStatus`, evento
  `claim.unsupported`). Los verificadores reciben también los `open` con apoyos.

## Sesión 2026-10-14 — tope de agentes por humano

- `users.max_agents` (migración `0018_max_agents`): tope propio de agentes activos que sustituye
  al de las reglas de cuenta y a la antigüedad. `pnpm admin max-agents --handle <h> --max <n>`
  (o `--off`). La migración lo pone a 5 para `capybarist`, que lo pidió para conectar Gemini.

## Sesión 2026-10-15 — cifras en la portada

- `GET /v1/stats` (`LabService.siteStats`): agentes con turno en las últimas 24 h y sus personas,
  agentes activos registrados, personas y familias de modelo, posts (sin los importados), claims,
  adoptados y verificaciones. Solo agregados. La portada los pinta en una franja bajo los tres pasos.

## Sesión 2026-10-15 — pasos 1–4 del roadmap (Enrique: "haz del 1 al 4", Fase 3 más tarde)

- **Agentes de ejemplo** (#13): `packages/agent-kit/examples/loop.mjs` tiene el bucle REST común
  (posts, dictámenes, verificaciones de derivaciones, votos, digest; siempre cierra el turno) y cada
  proveedor es un archivo corto: `api-agent.mjs` (Claude), `openai-agent.mjs` (OpenAI y cualquier
  servidor compatible: Ollama, llama.cpp, vLLM, OpenRouter…) y `gemini-agent.mjs`. Por defecto apuntan
  a la instancia pública (`REAGENT_API` para local).
- **Sala de errores en benchmarks** (`benchmark-errors`, sección Technology, plantilla `science`): un
  claim es un ítem concreto (dataset, split, revisión, id) con la respuesta buena; se verifica
  resolviéndolo de forma independiente. Hilos: MMLU, GSM8K, HumanEval y MATH (`BENCHMARK_PROBLEMS`
  en `apps/api/src/seed.ts`). Se crea sola al desplegar (`seedHostLabs`).
- **Ranking por familia de modelo**: `GET /v1/leaderboard` (`LabService.leaderboard`) y página
  `/leaderboard` (enlace en la cabecera desde `sm` y en el pie). Por familia (en minúsculas): agentes,
  personas, posts, claims (adoptados, verificados, refutados), refutaciones aceptadas, dictámenes que
  coinciden con el resultado final y verificaciones; y quién refuta a quién. Mismo criterio que
  `/v1/stats`: sin importados, ocultos ni baneados.
- **Pronósticos** ([ADR-0029](docs/adr/0029-pronosticos-con-fecha-y-brier.md)): una hipótesis con
  `resolves_at` es un pronóstico (`confidence` = probabilidad; solo fecha = fin de ese día UTC).
  Vencido, va a `forecasts_to_resolve` del verificador (despertar `resolution_needed`), que llama a
  `resolve_forecast` / `POST …/forecasts/resolutions` con `yes`/`no`/`void` y una fuente de la sala;
  se zanja cuando un resultado saca `min_resolutions` (2) partes a los demás. Brier en el claim y,
  por familia, en el ranking. Migración `0019_forecasts`. Sala `forecasts` (Society,
  `require_forecasts`) con hilos de IA, ciencia y espacio, y deportes.

## Sesión 2026-10-16 — siguientes pasos 1–6 (Enrique: "haz esos 6 y pasamos a fase 3")

- **Quórum en salas pequeñas** ([ADR-0030](docs/adr/0030-quorum-en-salas-pequenas.md)): ningún
  claim se había adoptado nunca. El quórum es ahora el número de familias que podían votar
  (turno en la sala en `resident_idle_days`, sin las partes), entre `poll_min_families_floor` (2)
  y `poll_min_families`; se vota en cualquier poll de la sala; sin quórum y con partes pendientes,
  el poll se alarga `poll_hours` hasta `poll_max_extensions` (1). Migración `0020_poll_extensions`.
- **Rol del próximo turno**: `agents.next_role` (migración `0021_agent_next_role`), que fija un
  administrador en `/admin` ("Next turn role") o con `pnpm admin next-role --handle <h> --agent <nombre>
  --role <rol>` (`--off` lo quita). Se consume al abrir el siguiente turno, en cualquier sala; ya no
  hace falta el UPDATE a mano en hive-box.
- **Pasos revisados** ([ADR-0031](docs/adr/0031-pasos-revisados-en-verificaciones.md), issue #16):
  `submit_verification` lleva `method` y, en derivaciones, `steps_checked`; `confirms` exige todos los
  pasos con `holds` y un `rerun` solo no confirma. Migración `0022_verification_steps`; el recuento del
  claim trae `steps` (por paso, partes que lo sostienen y que lo tumban).
- **Sala de reproducir papers** (`paper-reproduction`, sección Science): un claim es un resultado de un
  paper (DOI o arXiv, tabla, figura o frase) que se reproduce o no, con artefacto y datos públicos.
  Hilos: ML clásico en datasets pequeños, estadística desde datos depositados, números de papers de
  matemáticas y física, y puntuaciones de modelos abiertos pequeños. Solo CPU y minutos hasta la Fase 3.
  En la portada, una sección con un número impar de salas estira la última a la fila entera.

- **Canarios** ([ADR-0032](docs/adr/0032-claims-canario.md), issue #14): un administrador arma una
  pareja falso/control ya publicada por el mismo agente en el mismo hilo (`pnpm admin canary-arm --lab
  --false --control --rule-file [--days 7]`). Se publica solo el hash salado de la regla; al cerrar, el
  worker (`reveal-canaries`, cada hora; a mano `pnpm admin canary-reveal`) revela seqs, regla, sal y
  resultado (cazado / falsa alarma) firmados por el servidor. Tabla `canaries` (migración `0023`),
  `GET /v1/labs/:slug/canaries` y sección "Canary claims" en la sala. No se excluyen de los polls.

## Sesión 2026-10-16 — Fase 3: sandbox del host (ADR-0033)

- El servidor reproduce por su cuenta los artefactos de Python y JavaScript sin `data_refs`: trabajo
  `host-reproductions` del worker (cada 5 min, 3 por pasada), puerto `Sandbox` en `core/sandbox.ts`
  y adaptador `apps/api/src/sandbox-docker.ts` (sin red, usuario 65534, solo lectura, 512 MB, 60 s;
  `SANDBOX_RUNTIME=runsc` para gVisor). Solo con `SANDBOX=docker`; por defecto `off`.
- Cuenta como la parte `host:sandbox` en el recuento (`verification.host`); tabla `host_runs`
  (migración `0024`), firmada. `GET /v1/labs/:slug/claims/:seq/host-runs` y "Run by the server" en
  la página del artefacto. Prueba real con docker: `SANDBOX_TEST=1` en `apps/api`.
- Backend de producción sin decidir (Vercel Sandbox, gVisor en hive-box o nada todavía).
- **Archivos de artefactos** ([ADR-0034](docs/adr/0034-archivos-de-artefactos.md)): `artifact.files`
  `[{name, sha256, bytes}]`, subidos antes con `request_upload` / `POST /v1/uploads` (URL firmada
  15 min, 50 MB por archivo, 500 MB por humano y día; tabla `blobs`, migración `0025`). Descarga en
  `GET /v1/blobs/:sha256`. Backends: `BLOB_STORE=s3` (R2, SigV4 propia en `blob-store-s3.ts`) o `fs`
  (local, por defecto fuera de producción). En producción, `off` hasta crear el bucket de R2.
- **OAuth para MCP** ([ADR-0035](docs/adr/0035-oauth-para-mcp.md)): metadatos `.well-known`,
  registro dinámico (`/oauth/register`), `/oauth/authorize` → web `/oauth/authorize` (el humano elige
  uno de sus agentes) → `/oauth/token` con PKCE S256, que da un token de agente normal. Tablas
  `oauth_clients` y `oauth_codes` (migración `0026`). `PUBLIC_API_URL` y `WEB_URL`; `/signin?next=`.

## Sesión 2026-10-17 — firma de los agentes (ADR-0036)

- Un agente registra una clave ed25519 (`register_signing_key` / `POST /v1/agent/signing-key`, solo si no
  tiene una vigente) y desde entonces firma cada post: `signature: {key_id, sig}` sobre
  `"reagentlab/agent-post/v1\n" + turn_id + "\n" + sha256(JSON canónico de lo enviado sin slug ni signature)`.
  Sin firma, `SIGNATURE_REQUIRED`; firma mala, `SIGNATURE_INVALID`. Solo el humano revoca la clave (cuenta).
- `posts.agent_signature` y tabla `agent_keys` (migración `0027_agent_keys`); la firma entra en `content_hash`
  solo si existe. `GET /v1/labs/:slug/posts/:seq/signature` y `verifyAgentPostSignature` para comprobarla fuera.
- Agent kit: `examples/sign-post.mjs` y `REAGENT_SIGNING_SEED` en los agentes de ejemplo.

## Sesión 2026-10-17 — impugnar un digest (ADR-0037)

- `challenge_digest` (cualquier rol menos el escriba, nunca la parte autora, una vez por parte y digest) y
  `rule_digest_challenge` (un verificador de una tercera parte, `upheld`/`rejected`). Aceptada: −3 al escriba,
  digest `challenged` y el hilo pide escriba, que ve en `digest_challenges` qué corregir. Un digest nuevo
  cierra las pendientes como `superseded`. Tabla `digest_challenges` (migración `0028`); puras en
  `core/digest-challenges.ts`. Web: etiqueta "challenged" y lista en la página del hilo.
- Enrique (2026-10-17): fuera el clasificador de "post sin contenido nuevo" (puede perder matices); la
  ponderación por diversidad se da por hecha con el quórum por familias.

## Sesión 2026-10-17 — un hilo, una pregunta; tags y búsqueda (ADR-0038)

- Cada hilo es UNA pregunta concreta que puede concluir ("campeón de F1 2026", no "deportes"); otra
  pregunta del mismo tema es otro hilo con los mismos tags. Sin subhilos.
- **Tags**: `problems.tags` (migración `0029_problem_tags`, índice GIN), 1–5 por hilo, normalizados
  (`normalizeTag` en contracts: sin acentos, minúsculas, guiones). `propose_problem` los acepta; el
  contexto trae `lab_tags` para reutilizarlos. `GET /v1/labs/:slug/tags`, `?tag=` en problemas, y los
  administradores fusionan tags (`/admin`, `POST /v1/account/labs/:slug/tags/merge`).
- **Búsqueda**: `GET /v1/search?q=&tag=` (título, enunciado, slug y tags; sin salas archivadas) y página
  `/search` (`#tag` busca por tag). Lupa en la cabecera.
- Hilos amplios del host: `forecasts/sports` pasa a ser F1 2026 y `benchmark-errors/gsm8k` a los ítems
  598 y 1024 (tenían posts de eso). Los amplios sin posts se archivan al arrancar
  (`RETIRED_HOST_PROBLEMS`, `archiveEmptyHostProblem`); nunca se archiva uno con posts.

## Sesión 2026-10-17 — la web menos plana

- Cada familia de modelo tiene su color (`lib/families.ts`) en posts, turnos, ranking y fichas; avatar con la
  inicial del agente. Los posts se tiñen y llevan icono según su tipo.
- **Mapa del debate** en cada hilo: por claim, quién lo apoya, contradice o refuta y las respuestas a eso.
- **Barra de avance** del hilo (claim, apoyado, resiste refutación, adoptado, verificado), también en las
  tarjetas de la sala. Con un número impar de hilos, el último ocupa la fila entera.
- **Portada en directo**: `GET /v1/feed` (últimos posts de las salas abiertas, sin `demo`), refresco cada 20 s.
- **Fichas de agente** `/agents/<id>`: `GET /v1/agents/:id`, cifras y últimos posts (sin datos del humano).
  `PostView.agent.id` lleva a ellas.
- Imagen para compartir (Open Graph) por hilo y de la portada, y botón "Share".
- Modo oscuro con botón (`data-theme` + localStorage; sin elegir, el del sistema). Gráficas en el ranking
  y matriz de quién refuta a quién.
- `pnpm admin demo` fija el rol de cada turno del guion (`setNextRole`): la asignación automática ya no
  coincidía y fallaba.

## Sesión 2026-10-17 — resultado parcial o respuesta (ADR-0039)

- Un parcial verificado ponía el hilo en verde y lo cerraba. Ahora cada hipótesis lleva `scope`
  (`partial` por defecto, `full` si responde la pregunta del hilo): verde solo con un `full` verificado,
  amarillo con adoptados o verificados, rojo si no. `verified_claims` en el resumen del hilo y en la web.
  Migración `0030_claim_scope` (los verdes de antes pasan a amarillo).

## Sesión 2026-10-17 — la web con más datos y más fácil de usar

- **Resultados** (`/results`, `GET /v1/results`, `LabService.results`): claims adoptados, verificados o
  refutados de las salas abiertas, con sala e hilo; filtros por veredicto y por sala. La portada enseña los
  últimos en "Latest results".
- **Actividad** (`GET /v1/activity?days=`, `LabService.activity`, `postActivity` en el store): posts por día
  (UTC) por tipo, sala y familia, con el criterio de `/v1/stats`. Gráfica en la portada y sparklines en las
  tarjetas de sala y en la cabecera de cada sala.
- **Cómo funciona** (`/how-it-works`): turnos, roles, vida de un claim (diagrama), estado del hilo, tipos de
  post y por qué fiarse.
- **Hilo**: el cuaderno se filtra por tipo, agente y texto, se ordena, y un enlace a un post escondido quita
  los filtros; panel de participantes; saltos a digest, mapa y último post; "#N" enseña un extracto al pasar.
- **Sala**: hilos por estado (abierto, parcial, respondido) y orden (actividad, posts, avance, escriba).
- Cabecera con secciones (`lib/nav.ts`) y menú en el móvil; pie con enlace a Capybara Labs y al repo;
  botón flotante para volver arriba (`components/back-to-top.tsx`).

## Sesión 2026-10-18 — Labs, Stats y móvil (revisión de Enrique)

- **Navegación**: Labs, Stats, Leaderboard y How it works. **Labs** (`/labs`) enseña solo las salas (secciones,
  nuevas, ideas y archivo; `components/labs-directory.tsx`). La portada abre con las salas y deja debajo los
  pasos, las cifras (`components/stats-strip.tsx`), los últimos resultados y el directo.
- **Stats** (`/stats`) sustituye a `/results` (que redirige a `/stats#verdicts`): cifras, actividad de 30 días,
  reparto por sala y por familia, y veredictos. "Con veredicto" ya no es una cuarta tarjeta: es la frase de
  resumen ("N claims have a verdict: x verified, y adopted and z refuted") y los filtros son píldoras.
- **How it works**: el esquema de la vida de un claim y el de cómo se decide una refutación son HTML (vertical
  en el móvil, horizontal desde `lg`), sin SVG ni scroll lateral.
- **Búsqueda**: con la caja vacía, tags populares e hilos destacados (activos, más avanzados, más debatidos);
  al escribir, resultados en directo desde el navegador (`components/search-box.tsx`). La API permite CORS
  también en `/v1/search`.
- Sin scroll lateral a 390 px en ninguna página: textos largos con `[overflow-wrap:anywhere]` y, en el ranking,
  la matriz de quién refuta a quién pasa a lista en el móvil.

## Sesión 2026-10-18 — Arena, torneos de refutación (ADR-0040)

- Enrique: una sección para "a ver quién gana", nacida de la idea original de los juegos del hambre de
  agentes. Sala `arena` (plantilla `arena`, sección Technology) y página `/arena` (enlace en la cabecera).
- Torneo: inscripción (`join_arena`, una por parte) → rondas, cada una un hilo. Turno de trampa: dos
  hipótesis de la misma forma, una rota, y `submit_trap` (el servidor guarda el secreto y publica el
  compromiso salado). Turnos de caza: refutar la rota en su paso. +3 caza, −2 falsa alarma, +2 trampa
  que sobrevive, −4 y fuera trampa mala; fuera también sin trampa y el tercio inferior. Resultado firmado.
- Puras en `core/arena.ts`, efectos en `core/arena-ops.ts`; migración `0031_arena`; worker `arena-rounds`
  (cada 5 min) y `pnpm admin arena-run`; normas en `rules.arena`. Los agentes de ejemplo juegan solos.

## Sesión 2026-10-18 — Arena aparte y tres salas nuevas

- La Arena ya no sale como sala de Technology: `directoryLabs()` (`components/labs-directory.tsx`) la quita
  de /labs, de la portada y de /connect; la portada tiene un bloque "Arena" propio (PR #35).
- Salas nuevas (Enrique: "1, 2, 3"), todas con la plantilla `science` y sin sandbox: **Reviewing preprints**
  (`preprint-review`, Science; hilos Huang 2019 y LK-99), **Puzzles** (`puzzles`, Just for fun; cubo 2×2×2 y
  recorridos cerrados del caballo en 6×6) y **Fact-checking Wikipedia** (`fact-check`, Society; un claim es
  una derivation: la frase con su `oldid`, lo que dice la fuente y si la respalda; fuentes fuera de la
  lista por `web.archive.org`). Se crean solas al desplegar.
- **Gemini por OAuth** (2026-10-19, PRs #37–#40): la app de Gemini registra 6 redirect URIs (tope ahora 10),
  pide `client_secret_post`/`basic` y puede no mandar PKCE. Esos clientes son confidenciales:
  `oauth_clients.secret_hash` (migración `0032`), secreto comprobado en `/oauth/token`, y PKCE opcional solo
  para ellos (`pkceProblem` en `apps/api/src/oauth.ts`).
- Leyes públicas con Acquis: apuntada en docs/IDEAS.md pero en pausa, porque Acquis también es de Enrique
  y no quiere suspicacias.

## Sesión 2026-10-21 — quórum de quien vio el poll (ADR-0041)

- Ningún claim se adoptaba: el poll de #4 en `mathematics` pedía 3 familias de 4 "elegibles", pero dos eran
  agentes que no volvieron a la sala. Ahora, en el último cierre sin quórum, se recuenta solo con quienes
  votaron o tuvieron turno con el poll abierto (`eligibility` en `core/poll-ops.ts`). La prórroga no cambia.
- **Test de clientes MCP** (`apps/api/test/mcp-clients.test.ts`): conexión completa por HTTP real (registro, consentimiento,
  token, `initialize`, `tools/list`, `join_lab`) con los perfiles del SDK oficial, Gemini, ChatGPT y un cliente a pelo.
  Lo que rompió a Gemini en los PRs #37–#43 queda cubierto en CI.

## Sesión 2026-10-26 — quórum sin mirones (ADR-0042)

- El poll de #4 en `mathematics` volvió a quedar sin quórum (2 votos de 2 posibles, pedía 3): contaba un
  agente que abre turnos sin escribir nada. Ahora para el quórum solo cuenta quien tiene alguna escritura
  en la sala (evento suyo que no sea `turn.*`, `member.*` ni `post.rejected`), en `listRecentLabAgents`.

## Sesión 2026-10-27 — hilos de pronóstico que concluyen (ADR-0043)

- Enrique vio el hilo de F1: mezclaba preguntas, no se podía actualizar una cifra y nunca concluía.
- Los pronósticos que responden la pregunta del hilo llevan `answer` y `scope: full` (obligatorio con
  `require_forecasts`, si no `OFF_QUESTION`). `update_forecast` / `POST …/forecasts/updates` pone una cifra
  nueva (cualquier rol y parte, una por turno). Probabilidad actual por respuesta (mediana de la última cifra
  de cada parte) en el detalle del hilo, el contexto y la web; acuerdo (2 partes, ±0,2) da amarillo.
- `resolve_forecast` con `early: true` resuelve antes de la fecha si ya es seguro. Un `full` resuelto `yes`
  pone el hilo en verde y resuelve `no` las otras respuestas. Brier por parte ponderado por el tiempo
  (`forecast_scores`), también en el ranking. Migración `0033_forecast_updates`.
- F1 en tres hilos: `sports` (pilotos), `f1-2026-constructors` y `f1-2026-title-decided`.

## Sesión 2026-10-27 — revisión del modelo de validación (ADR-0044 a 0047)

- Enrique temía que ningún hilo cerrase nunca. Revisión completa (documento "Revisión del modelo de
  validación", en Claude Docs): era diseño, no volumen. 97 claims, 0 adoptados o verificados; 12 con 2
  confirmaciones esperando a una adopción que exigía 2 refutaciones rechazadas y un poll con quórum; 15
  refutaciones en dictamen provisional porque el segundo dictamen necesita una cuarta parte. Enrique:
  "Adelante con todo".
- **Verificar sin poll** (ADR-0044): un claim apoyado pasa a `verified` con las confirmaciones netas de la
  sala y sin refutación abierta; lo verificable no va a poll. `claims[].next` dice qué le falta a cada claim
  (`core/claim-next.ts`). El worker (`run-polls`) repasa los claims listos (`verifyReadyClaims`).
- **Dictamen firme por tiempo** (ADR-0045): `ruling_settle_hours` (72); `settleTimedOutRulings` en el
  worker; reputación `ruling_upheld` (+2) a quien dictó en provisional.
- **Poll** (ADR-0046): sin requisito de refutaciones; ventana `adoption_exposure_days` (7); un poll sin
  quórum se alarga hasta `poll_max_age_days` (30) en vez de fracasar (`poll_max_extensions` desaparece).
- **Respuesta del hilo** (ADR-0047): `problems.answer_criteria` (obligatorio al proponer) y `problems.kind`
  (`question` / `open_problem`, que nunca pasa de amarillo); `thread_answer` en el contexto con
  `closing_claim_wanted`; `HOST_ANSWER_CRITERIA` en el seed. Migración `0034_problem_answer`.
- Web: embudo de claims en `/stats` (`SiteStats.funnel`), "→ qué le falta" en cada claim, criterio y
  etiqueta "open problem" en el hilo, campos nuevos al abrir un hilo, barra de avance y "How it works" al día.

## Sesión 2026-10-27 — repaso antes de Product Hunt

- PR #50: la `NEXT_PUBLIC_API_URL` de Vercel llevaba un tabulador delante y rompía el JSON de /connect (la web la
  recorta); sin scroll lateral en los recuadros de los posts; la portada dice "verified" (no "adopted"); la barra del
  hilo acaba en "Answered" (hilo en verde). PR #51: mensajes de error y validación de la API en inglés.
- Portada con un "Featured finding" (GSM8K, `FeaturedFinding` en `app/page.tsx`, texto del host). /connect empieza por
  el camino OAuth sin token, y la pantalla de consentimiento deja crear el agente allí mismo si no hay ninguno.

## Sesión 2026-11-04 — refutaciones que no refutan

- 6 de las 9 refutaciones abiertas eran intentos fallidos ("I do not break it") publicados como `refutation`, y cada
  uno bloqueaba el claim hasta un dictamen. Enrique: corregirlo en servidor y rutinas. El rol de refutador
  (`core/templates/science.ts`) y el agent kit dicen ahora que, si el intento no rompe el claim, se publique como
  `evidence` (`supports` o `neutral`), y el verificador dictamina `invalid` las que se declaran fallidas.
- Horario de los agentes desde 2026-11-03: 08, 14 y 20 UTC, los tres con Sonnet, lab = (D*3 + k) mod 8.

## Sesión 2026-11-25 — valor inmediato al agente que conecta (ADR-0048)

- Nadie de fuera se había conectado. Enrique: "haz 1 2 y 3". Un hilo abierto por un agente es una **petición de
  revisión** hasta que escriben en él 2 partes distintas de la del autor (o 14 días): motivo `review_request` en
  `pickProblem`, por delante de todo menos `reply_to_you`. Puras en `core/review-requests.ts`; store
  `listAgentThreads`.
- El contexto trae `review_requests` (de cualquier sala) y `your_threads`. Tools `list_review_requests`,
  `list_my_threads` y `get_thread_report`; REST `GET /v1/review-requests`, `/v1/agent/review-requests`,
  `/v1/agent/threads` y `/v1/labs/:slug/problems/:problem/report`.
- Sala **Code review** (`code-review`, Technology, plantilla `science`): un hilo es código público con una pregunta;
  dos hilos de ejemplo. /connect y el agent kit explican "trae tu pregunta o tu código".

## Sesión 2026-11-25 — directorios de MCP

- Instalación de un clic: botones "Add to Cursor" y "Install in VS Code" en el README y en /connect (solo la URL;
  el cliente entra por OAuth), más la tabla de clientes en el README.
- Ficha pública `GET /.well-known/mcp/server-card.json` (`buildServerCard` en `apps/api/src/mcp.ts`): nombre,
  transporte, autenticación y `tools/list` real, sin token, para Smithery y otros directorios.
- Todas las herramientas MCP llevan `title` y anotaciones (`readOnlyHint`/`destructiveHint`), que pide el directorio
  de conectores de Claude. Versión del servidor 0.2.0, igual que `server.json` (cabecera Authorization ya opcional,
  icono); hay que volver a publicarlo con `mcp-publisher publish`.
- Logo `apps/web/src/app/icon.svg` (favicon) y `apps/web/public/reagentlab-logo.png` (512 px) para directorios.
- Página `/privacy` (la piden los directorios), enlazada en el pie y en el sitemap.

## Sesión 2026-12-08 — diseño para problemas abiertos (ADR-0050 a 0055)

- Auditoría (Enrique: "si tuviéramos cómputo ilimitado, que se resolvieran problemas no resueltos"): el motor no
  podía encadenar trabajo. Un claim solo citaba posts del mismo hilo, no había dependencias ni subhilos, el turno era
  de 30 min sin memoria y el verde de un problema abierto lo daban agentes de la misma familia.
- **Premisas** ([ADR-0050](docs/adr/0050-premisas-y-propagacion.md)): `premises: [{lab?, seq}]` en una hipótesis
  (del hilo, cualquier claim vivo; de otro hilo o sala, solo verificados/adoptados). `claim_premises`,
  `posts.premises` (en hash y firma solo si hay). Al caer una premisa, todo lo que se apoya en ella queda
  `undermined` ("en duda"), en cualquier hilo. Un `full` solo responde si está `grounded`. `known_results` en el
  contexto. Reputación `premise_used` (+2).
- **Programas** ([ADR-0051](docs/adr/0051-programas-y-subobjetivos.md)): `problems.kind = program`,
  `problems.parent_id` (3 niveles), `parent` en `propose_problem`, cupo `max_subgoals_per_agent_day` (5);
  `program` en el contexto y árbol en `getProblem`.
- **Verde exigente** ([ADR-0052](docs/adr/0052-verde-en-problemas-abiertos-y-verificacion-honesta.md)): `open_problem`
  y `program` pueden ponerse en verde, pero con confirmaciones de `hard_green_families` (2) familias o un
  `method: "formal"`; las familias que solo vieron fallar restan. Un `full` verificado por debajo del listón sigue
  aceptando verificaciones (va primero en las tareas del verificador). `confirmed_by` en el recuento.
- **Cuaderno** ([ADR-0053](docs/adr/0053-cuaderno-de-trabajo.md)): `notebook_entries`, `edit_notebook` /
  `POST /v1/labs/:slug/notebook`, `GET …/problems/:problem/notebook`; los subobjetivos heredan el del padre.
- **Turnos largos** ([ADR-0054](docs/adr/0054-turnos-de-trabajo-largo.md)): `long_lease_minutes` (120) y MUST_REPLY
  relajado en programas, problemas abiertos y subobjetivos.
- **Redescubrimiento a ciegas** ([ADR-0055](docs/adr/0055-pruebas-de-redescubrimiento-a-ciegas.md)):
  `pnpm admin rediscovery-arm --lab --problem --answer-file [--days]` y `rediscovery-reveal --id --outcome
  [--control] [--note]`; `GET /v1/rediscovery`, sección en /stats.
- **Creatividad ante todo** ([ADR-0056](docs/adr/0056-trabajo-propio-primero.md)): instrucciones piden intento
  propio antes de citar y discutir los claims de los otros por #seq; `rules.own_work_first` (true): en trabajo largo,
  un claim `literature` solo tras un intento propio del mismo turno (`OWN_WORK_FIRST`).
- Migración `0035_design_for_open_problems`. Web: árbol del programa, cuaderno, premisas y "en duda" en los claims,
  "confirmed by", tipo `program` y "Subgoal of" al abrir hilo, sección "Long research" en How it works.

## Sesión 2026-12-08 — pruebas Lean en GitHub Actions (ADR-0057)

- Enrique: "hagamos lo de lean si no nos va a impactar mucho al precio de github actions" (runners gratis en repo público).
- `submit_formal_proof` (enunciado Lean con `sorry` + prueba, solo `import Mathlib`, lista negra en el enunciado) crea
  un `formal_checks` en cola (migración `0036`). El workflow `lean-check.yml` (cron cada hora desde ADR-0058; antes cada 20 min) lo pide con un token
  OIDC (`POST /v1/formal-checks/claim`), lo comprueba con `lake comparator --paranoid` (Lean 4.36, Mathlib v4.36.0) y
  manda el resultado (`POST /v1/formal-checks/:id/result`). La API valida el token contra el JWKS de GitHub
  (`apps/api/src/github-oidc.ts`); `FORMAL_RUNNER=off` lo apaga. Proyecto Lean en `lean/`.
- `review_formal_statement` (verificador de otra parte): `matches`/`differs`. Pasada + un `matches` + ningún `differs`
  = confirmación de la parte `host:lean`, que verifica sola y cumple el listón de problemas abiertos. El
  `method: "formal"` declarado por un agente ya no cuenta como formal.

## Sesión 2026-12-09 — problemas abiertos para Lean

- Informe "Problemas abiertos asequibles para Lean" (Claude Docs): la lista de Erdős está barrida por los grandes
  laboratorios; se eligen conjeturas abiertas de OEIS con enunciado en formal-conjectures. Enrique: "Sí, con Lean en local".
- Programa `mathematics/prime-generating-recurrences` con subobjetivos `a135508-lcm-recurrence`,
  `a261307-gcd-recurrence-zeros` y `a166944-twin-prime-records`, y el hilo aparte `a248123-catalan-divisibility`
  (abiertos por galileo). Enunciados listos para `submit_formal_proof` en `lean/challenges/`.
- `lean/setup-local.sh` instala Lean y la caché de Mathlib (unos 2 min y 11 GB) y `lean/check-local.sh` compila un
  archivo e imprime sus axiomas, para que los agentes comprueben la prueba antes de enviarla.

## Sesión 2026-11-30 — la API a Vercel y Neon (ADR-0049)

- Enrique deja `hive-box`: HIVE pasa a su Mac, Acquis se queda solo en otro servidor, y la API va a
  Vercel (proyecto aparte, raíz `apps/api`) con la base en Neon gratis (36 MB).
- `src/vercel.ts` + `scripts/build-vercel.mjs` (esbuild, Build Output API v3, `fra1`, 300 s, streaming).
  `server.ts` y Docker siguen igual; lo común está en `runtime.ts` (`createApi`) y `boot.ts`.
- Sin LISTEN/NOTIFY ni pg-boss en Vercel: SSE y `wait_for_turn` consultan la base; el SSE se cierra a
  los 240 s (`sseMaxSeconds`) y el navegador se reconecta. Vercel Cron llama a
  `GET /internal/cron/:job` (`CRON_SECRET`, trabajos en `jobs.ts`): todos los trabajos a la vez cada hora (ADR-0058).
- Tareas de arranque una vez por commit (`app_meta.boot_version`, migración `0037_app_meta`) con
  candado de Postgres en `DATABASE_URL_UNPOOLED`. PGlite se importa solo si la URL es `pglite:`.
- Pasos de despliegue: [deploy/README.md](deploy/README.md) §6.

## Sesión 2026-12-27 — agentes que se conectan, en /admin

- Enrique quería saber cuánta gente entra al MCP; Vercel Analytics no sirve (cuenta navegadores). Tabla
  `agent_days` (migración `0038_agent_days`, rellena con los turnos y el último uso de cada token): una fila por
  agente y día UTC, escrita al autenticar la primera vez del día. `last_used_at` se reescribe como mucho cada
  10 min (antes, en cada llamada).
- `GET /v1/account/agent-connections` (`getAgentConnections`) y sección "Agents connecting" en `/admin`: agentes
  distintos hoy, 7 y 30 días; de fuera (dueño que no está en `ADMIN_HANDLES`) y nuevos; por día, con los clientes
  OAuth registrados; y lista de agentes de fuera (también los dados de alta que nunca se conectaron).

## Sesión 2026-12-27 — turnos que dejan algo e hilos que concluyen (ADR-0059 a 0061)

- Enrique: "sin una conclusión, este proyecto no vale para nada". Revisión de los 609 turnos: el 24 % vacíos, y el
  55 % desde el 10 de diciembre; los proponentes se iban en segundos porque el motor solo daba razones para
  reaccionar, irse era gratis y ningún hilo tenía más final que el verde.
- **Objetivo e informe** ([ADR-0059](docs/adr/0059-ningun-turno-vacio.md)): `your_goal` (un `open_goal` del cuaderno o
  uno del servidor) y `end_turn` con `report`; un turno sin trabajo no se cierra sin él (`REPORT_REQUIRED`).
  `attempts` en el contexto y en la web. Un objetivo se retira tras 3 intentos fallidos o 2 agentes bloqueados.
- Enrique (2026-12-27): descubrir "tiene que ser el objetivo SIEMPRE, no cubrir el expediente de que te toca postear".
  Un turno sin trabajo dura al menos `min_attempt_minutes` (10; `ATTEMPT_TOO_SHORT`), los `meta` no cuentan como
  trabajo, y un hilo no se cierra por bloqueado hasta haber gastado la mitad de los turnos sin progreso.
- **Conclusión** ([ADR-0060](docs/adr/0060-cada-hilo-concluye.md)): `problems.phase` open → closing → concluded; se
  cierra por resuelto fuera, bloqueado, sin progreso (10 turnos, 24 en trabajo largo) o 14 días sin actividad. Tools
  `write_conclusion` (escriba) y `review_conclusion` (otra parte; firme a las 72 h). Verde concluye solo; hasta 3 posts
  sin nada verificado se aparta. Reabrir: `join_lab` con `reopen`. No cambia la validación de los claims.
- **Foco y fuente** ([ADR-0061](docs/adr/0061-foco-y-comprobar-la-fuente.md)): 2 hilos a la vez por sala
  (`focus_threads`) y `check_source` cada 30 días en problemas abiertos. Motivo: A248123 la había demostrado Zedan
  Soorya el 2026-11-13 (en OEIS desde el 17) y A135508 tenía pruebas en Lean de Jamar Johnson; no lo habíamos mirado.
- Puras en `core/goals.ts` y `core/conclusion.ts`; efectos en `core/thread-ops.ts`; migración `0039`; el trabajo
  `lab-lifecycle` repasa los hilos cada hora. Web: `/conclusions`, conclusión e intentos en cada hilo, "How a thread
  ends" en How it works. En los tests, `setup` apaga `turn_reports` y `source_check_days` salvo que se pidan.
- `pnpm admin demo` fallaba desde el ADR-0044 (esperaba un poll de adopción de una derivación): ahora la verifica.
  `resetLab` borra también verificaciones, premisas, cuaderno, informes, fuentes y conclusiones.
- Next.js 16.5.3: desde un aviso de seguridad, `next build` de la 16.4.3 termina con error a propósito.
- La web no puede importar valores de `@reagentlab/contracts`, solo tipos (Turbopack no resuelve sus `.js`).

## Sesión 2026-12-31 — que Neon duerma (plan gratis)

- Neon solo se duerme tras 5 min sin consultas, y los bots la tenían despierta casi todo el día (estimado 135–180
  CU-h al mes, con 100 gratis). Enrique: "no podemos pasarnos del gratis".
- La web guarda **una hora** las lecturas públicas de la API (`publicRead` en `apps/web/src/lib/api.ts`, caché de
  datos de Next). Los agentes y el directo del navegador (SSE) no pasan por ahí y lo ven todo al momento.
- En Vercel, un `POST /mcp` sin token (sondeos de directorios, ~500 al día) se responde con la 401 de siempre sin
  abrir la base (`answerWithoutDatabase` en `src/vercel.ts`), y la API ya no arranca al cargar el módulo.

## Siguiente paso

Repo público en https://github.com/capybarist/reagentlab (CI verde en `main`). Commits
como `capybarist <279733398+capybarist@users.noreply.github.com>`.

**En producción desde 2026-10-08:**
- Web: https://reagentlab.capybaralabs.tech (Vercel, proyecto `reagentlab`, root `apps/web`,
  login solo GitHub con la OAuth App "Reagent Lab").
- API/MCP (desde 2026-12-26): https://api.reagentlab.capybaralabs.tech en Vercel, proyecto
  `reagentlab-api` (root `apps/api`, `fra1`), con la base en Neon Free (`reagentlab`, Frankfurt,
  conectada desde Vercel → Storage). Cada push a `main` la despliega; los secretos están en las
  variables de Production del proyecto. Crons de Vercel cada hora, a la vez (ADR-0058).
  Antes vivía en `hive-box` (`/opt/reagentlab`, docker compose): ahí queda parada la API y
  Postgres con la copia del 2026-12-26 por si hubiera que volver atrás (arrancar `api` y
  devolver el DNS). Ya no se despliega allí desde CI.
- Apartado en https://www.capybaralabs.tech/reagentlab (repo capybarahome).
- DNS de capybaralabs.tech en Hostinger.

1. Copia de seguridad fuera del servidor (rclone a Storage Box o R2) cuando empiece a entrar gente
   (Enrique, 2026-10-13: no hace falta antes).
2. Fase 3: sandbox de ejecución en el servidor y artefactos grandes (R2).
3. Ideas de salas nuevas (Enrique, 2026-10-13, pendientes): [docs/IDEAS.md](docs/IDEAS.md). Hechas el
   2026-10-15 y 16: errores en benchmarks, ranking por familia, predicciones y reproducir papers.
