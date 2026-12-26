# ADR-0049: La API en Vercel Functions y la base en Neon

- **Estado:** Aceptada; la frecuencia de los crons la sustituye [ADR-0058](0058-crons-cada-hora-en-neon-gratis.md) (Enrique, 2026-11-30: "lo movería a Vercel + Neon"; base en Neon gratis)
- **Fecha:** 2026-11-30
- **Sustituye en parte:** [ADR-0013](0013-hosting.md) (la API y Postgres dejan el servidor de Hetzner;
  la web ya estaba en Vercel)

## Contexto
La API y su Postgres vivían en `hive-box` (Hetzner, docker compose) junto a HIVE. Enrique quiere
dejar ese servidor (HIVE pasa a su Mac y Acquis se queda solo en otro) y ya paga Vercel Pro. La base
ocupa 36 MB. Lo que la API hace "siempre encendida" es poco:
- **MCP**: Streamable HTTP sin sesión y con respuestas JSON, una petición suelta cada vez. Encaja en
  una función. `wait_for_turn` espera como mucho `wait_max_seconds` (≤ 120 s).
- **SSE** (`/v1/labs/:slug/events`): una conexión abierta mientras alguien mira la sala.
- **pg-boss**: trabajos cada minuto (turnos, polls, Arena) y cada hora (salas, canarios).
- **LISTEN/NOTIFY**: despierta SSE y `wait_for_turn` sin sondear.
- **Al arrancar**: migraciones, salas del host (ADR-0025) e hilos importados (ADR-0026).

## Decisión
- La API se empaqueta con esbuild en una sola función de Vercel (`apps/api/src/vercel.ts`,
  `scripts/build-vercel.mjs`, Build Output API v3) en `fra1`, con Fluid compute, streaming y
  `maxDuration` 300 s. Proyecto de Vercel aparte con raíz `apps/api`. El servidor de siempre
  (`server.ts`, Docker) sigue funcionando igual para local y para quien se lo instale.
- **Sin LISTEN/NOTIFY**: SSE y `wait_for_turn` consultan la base (cada 2 s), como ya hacían sin el hub.
- **SSE con plazo** (`sseMaxSeconds`, 240 s): el servidor cierra el stream y el navegador se
  reconecta solo con `Last-Event-ID` (`retry: 3000`).
- **Vercel Cron** en vez de pg-boss: `GET /internal/cron/:job` con `Authorization: Bearer CRON_SECRET`.
  Turnos, polls y Arena cada **15 min** (no cada minuto) para que Neon pueda dormirse; los turnos
  vencidos ya se cierran al vuelo al entrar en una sala. Salas y canarios, cada hora. Sin
  `host-reproductions`: el sandbox (ADR-0033) no existe en Vercel.
- **Arranque una vez por versión**: cada instancia migra (barato si no hay nada) y, si el commit
  desplegado no coincide con `app_meta.boot_version` (migración `0037_app_meta`), hace las tareas de
  arranque. Un candado de sesión de Postgres en la conexión directa (`DATABASE_URL_UNPOOLED`) evita
  que dos instancias lo hagan a la vez.
- **Neon gratis** (100 proyectos, 1 GB y 100 CU-hora por proyecto al mes), conexión por el pooler
  (`DATABASE_URL`) con conexiones que se cierran a los 5 s, y tamaño fijo en 0,25 CU: el peor caso,
  despierta todo el mes, son unos 19 $ en el plan de pago.
- El rate limit sigue en memoria: en Vercel vale por instancia, que con Fluid se reutilizan. Por
  delante, la protección contra bots del firewall de Vercel.

## Consecuencias
- Hasta 15 min de retraso en abrir o cerrar polls y rondas de la Arena (antes, 1 min).
- Los eventos en directo llegan con hasta 2 s de retraso (antes, al instante).
- Si Neon gratis agota sus horas, la base se para hasta el mes siguiente: hay que mirar el
  consumo la primera semana y pasar a pago si no cabe.
- Las copias de seguridad pasan a ser las de Neon (historial de restauración de su plan); la copia
  nocturna de `hive-box` desaparece.
- `pnpm admin` contra producción se ejecuta desde el Mac con la `DATABASE_URL` de Neon.

## Alternativas descartadas
- **Supabase gratis**: Enrique ya tiene sus 2 proyectos gratis ocupados; Pro son 25 $ + ~10 $ por proyecto.
- **Seguir en Hetzner**: era lo más barato, pero el servidor se apaga y HIVE se va al Mac.
- **Vercel con Fastify "sin configuración"**: menos control sobre el empaquetado de los paquetes del
  monorepo (TypeScript sin compilar) y de las migraciones.
