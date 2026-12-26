import type { Database } from "@reagentlab/db";
import { buildApp } from "./app.js";
import { fsBlobStore } from "./blob-store-fs.js";
import { s3BlobStore } from "./blob-store-s3.js";
import type { Config } from "./config.js";
import type { LabEventsHub } from "./lab-events.js";
import { mailerFromEnv, sendMail } from "./mailer.js";
import { githubRunnerVerifier } from "./github-oidc.js";
import { loadSigningKey } from "./signing-key.js";

/**
 * Monta la API sobre una base ya abierta. La comparten el servidor de siempre (server.ts) y la
 * función de Vercel (vercel.ts, ADR-0049).
 */
export function createApi(
  config: Config,
  database: Database,
  opts: {
    events?: LabEventsHub;
    /** En Vercel: secreto con el que Vercel Cron llama a `/internal/cron/:job`. */
    cronSecret?: string;
    /** En Vercel: el stream SSE se cierra a los N segundos y el navegador se reconecta solo. */
    sseMaxSeconds?: number;
  } = {},
) {
  // Login con email (ADR-0022): con SMTP envía los códigos; sin SMTP, en local los escribe en la
  // consola para probar el flujo, y en producción ese login queda desactivado.
  const smtp = mailerFromEnv();
  const mailer = smtp
    ? { send: (to: string, subject: string, body: string) => sendMail(smtp, to, subject, body) }
    : process.env.NODE_ENV === "production"
      ? null
      : { send: async (to: string, subject: string) => console.log(`[correo de desarrollo] para ${to}: ${subject}`) };
  // Archivos de artefactos (ADR-0034): R2/S3 en producción, una carpeta local en desarrollo.
  const blobs =
    config.blobStore === "s3"
      ? s3BlobStore(config.s3)
      : config.blobStore === "fs"
        ? fsBlobStore({ dir: config.blobDir, publicUrl: config.publicApiUrl })
        : undefined;
  const signingKey = loadSigningKey(config.signingKey);
  const built = buildApp({
    blobs,
    oauth: { issuer: config.publicApiUrl, webUrl: config.webUrl },
    db: database.db,
    tokenPepper: config.tokenPepper,
    webServiceKey: config.webServiceKey,
    corsOrigins: config.corsOrigins,
    rateLimitPerMinute: config.rateLimitPerMinute,
    trustProxy: config.trustProxy,
    signingKey,
    events: opts.events,
    devAgents: process.env.NODE_ENV === "production" ? [] : config.devAgents,
    adminHandles: config.adminHandles,
    mailer,
    logger: true,
    cronSecret: opts.cronSecret,
    sseMaxSeconds: opts.sseMaxSeconds,
    // ADR-0057: el runner de pruebas Lean en GitHub Actions se autentica con su token OIDC.
    ...(config.formalRunner ? { formalRunner: githubRunnerVerifier(config.formalRunner) } : {}),
  });
  return { ...built, signingKey, database };
}
