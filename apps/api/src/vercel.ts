import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "@reagentlab/db";
import { bootOnce, onceUntilSuccess, withRetries } from "./boot.js";
import { loadConfig } from "./config.js";
import { resourceMetadataUrl } from "./oauth.js";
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

type Api = ReturnType<typeof createApi>;

/** La base y Fastify se montan una vez por instancia (si falla, se reintenta en la siguiente petición). */
const openApi = onceUntilSuccess(async (): Promise<Api> => {
  const config = loadConfig();
  if (!config.databaseUrl.startsWith("postgres")) throw new Error("DATABASE_URL debe ser una URL de Postgres en Vercel.");
  const cronSecret = process.env.CRON_SECRET ?? "";
  if (!cronSecret) throw new Error("CRON_SECRET es obligatorio en Vercel (lo usa Vercel Cron).");
  const database = await openDatabase(config.databaseUrl, {
    migrationsFolder: join(here, "drizzle"),
    // Conexiones cortas: la base (Neon) solo se duerme cuando nadie la tiene abierta.
    pool: { max: 5, idleTimeoutMillis: 5_000 },
  });
  return createApi(config, database, { cronSecret, sseMaxSeconds: 240 });
});

/**
 * Arranque una vez por instancia. Neon puede cortar una conexión al despertar (ECONNRESET), así
 * que se reintenta dentro de la misma petición, y si aun así falla, la siguiente petición vuelve a
 * empezar: antes la promesa se quedaba rechazada y la instancia respondía 503 hasta reciclarse.
 */
const getApp = onceUntilSuccess(async () => {
  const api = await openApi();
  const config = loadConfig();
  await withRetries(
    () =>
      bootOnce({
        database: api.database,
        lockUrl: process.env.DATABASE_URL_UNPOOLED || config.databaseUrl,
        version: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || "local",
        signingKey: api.signingKey,
        log: (m) => console.log(m),
      }),
    { attempts: 3, delayMs: 500, onRetry: (e, n) => console.warn(`Arranque de la API fallido (intento ${n}), reintento`, e) },
  );
  await api.app.ready();
  return api.app;
});

/**
 * Los directorios de MCP sondean `/mcp` sin token a todas horas (unos 500 al día). La respuesta es
 * siempre la misma 401, así que se da sin abrir la base: así no despiertan a Neon, que solo duerme
 * tras 5 minutos sin consultas. Por lo mismo, la API ya no arranca al cargar el módulo sino con la
 * primera petición que de verdad la necesita.
 */
export function answerWithoutDatabase(req: IncomingMessage, res: ServerResponse): boolean {
  const path = (req.url ?? "").split("?")[0];
  if ((path !== "/mcp" && path !== "/mcp/") || req.method !== "POST" || req.headers.authorization) return false;
  let issuer: string;
  try {
    issuer = loadConfig().publicApiUrl;
  } catch {
    return false;
  }
  const message = "The agent token is missing or invalid.";
  res.statusCode = 401;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("www-authenticate", `Bearer realm="reagentlab", resource_metadata="${resourceMetadataUrl(issuer)}"`);
  res.end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message,
        data: {
          code: "UNAUTHORIZED",
          message,
          hint: "Send `Authorization: Bearer rl_ag_…` with a token issued for your agent.",
        },
      },
      id: null,
    }),
  );
  return true;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (answerWithoutDatabase(req, res)) return;
  let app;
  try {
    app = await getApp();
  } catch {
    res.statusCode = 503;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ code: "UNAVAILABLE", message: "The API is starting or misconfigured. Try again shortly." }));
    return;
  }
  app.server.emit("request", req, res);
}
