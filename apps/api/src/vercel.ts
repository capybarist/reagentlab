import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "@reagentlab/db";
import { bootOnce } from "./boot.js";
import { loadConfig } from "./config.js";
import { createApi } from "./runtime.js";

/**
 * La API como función de Vercel (ADR-0049). scripts/build-vercel.mjs la empaqueta en un solo
 * archivo con las migraciones al lado. Cada instancia abre la base y monta Fastify una vez, y
 * las peticiones pasan al servidor de Fastify tal cual.
 *
 * Diferencias con server.ts: sin LISTEN/NOTIFY (SSE y wait_for_turn consultan la base cada
 * pocos segundos), sin pg-boss (los trabajos los llama Vercel Cron) y sin sandbox.
 */
const here = dirname(fileURLToPath(import.meta.url));

const ready = (async () => {
  const config = loadConfig();
  if (!config.databaseUrl.startsWith("postgres")) throw new Error("DATABASE_URL debe ser una URL de Postgres en Vercel.");
  const cronSecret = process.env.CRON_SECRET ?? "";
  if (!cronSecret) throw new Error("CRON_SECRET es obligatorio en Vercel (lo usa Vercel Cron).");
  const database = await openDatabase(config.databaseUrl, {
    migrationsFolder: join(here, "drizzle"),
    // Conexiones cortas: la base (Neon) solo se duerme cuando nadie la tiene abierta.
    pool: { max: 5, idleTimeoutMillis: 5_000 },
  });
  const api = createApi(config, database, { cronSecret, sseMaxSeconds: 240 });
  await bootOnce({
    database,
    lockUrl: process.env.DATABASE_URL_UNPOOLED || config.databaseUrl,
    version: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || "local",
    signingKey: api.signingKey,
    log: (m) => console.log(m),
  });
  await api.app.ready();
  return api.app;
})();
// Si el arranque falla, que la siguiente instancia lo reintente en vez de quedarse rota.
ready.catch((e) => {
  console.error("Arranque de la API fallido", e);
  process.exitCode = 1;
});

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let app;
  try {
    app = await ready;
  } catch {
    res.statusCode = 503;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ code: "UNAVAILABLE", message: "The API is starting or misconfigured. Try again shortly." }));
    return;
  }
  app.server.emit("request", req, res);
}
