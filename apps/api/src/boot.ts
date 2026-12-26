import { LabService, type SigningKey } from "@reagentlab/core";
import { type Database, type Db, createStore, schema } from "@reagentlab/db";
import { eq } from "drizzle-orm";
import pg from "pg";
import { seedHostLabs } from "./seed.js";

/**
 * Tareas de arranque (ADR-0049): poner al día las salas del host (ADR-0021/0025) e importar los
 * hilos de las salas archivadas (ADR-0026). Idempotentes y sin borrar nada.
 */
export async function runBootTasks(db: Db, signingKey: SigningKey | undefined, log: (msg: string) => void): Promise<void> {
  await seedHostLabs(db, log);
  const service = new LabService(createStore(db), undefined, signingKey);
  for (const r of await service.importArchivedLabs()) {
    if (r.imported || r.skippedProblems.length) {
      log(
        `Importados ${r.imported} posts de ${r.from} a ${r.to}.` +
          (r.skippedProblems.length ? ` Hilos sin importar: ${r.skippedProblems.join(", ")}.` : ""),
      );
    }
  }
}

/** Clave del candado de Postgres que impide que dos instancias migren a la vez. */
const BOOT_LOCK_KEY = 4_902_017;
const BOOT_VERSION_KEY = "boot_version";

/**
 * En Vercel cada instancia nueva pasa por aquí antes de atender. Si la versión del código ya está
 * arrancada (lo normal) no hace nada más que esa consulta. Si cambió, migra y corre las tareas de
 * arranque bajo un candado de sesión de Postgres (en la conexión directa, no la del pooler), para
 * que una sola instancia lo haga y las demás esperen.
 */
export async function bootOnce(opts: {
  database: Database;
  /** URL directa de Postgres para el candado (en Neon, la "unpooled"). Sin ella, sin candado (PGlite). */
  lockUrl?: string;
  version: string;
  signingKey?: SigningKey;
  log: (msg: string) => void;
}): Promise<void> {
  const { db } = opts.database;
  const currentVersion = async () => {
    try {
      const [row] = await db.select().from(schema.appMeta).where(eq(schema.appMeta.key, BOOT_VERSION_KEY));
      return row?.value ?? null;
    } catch {
      return null; // base nueva: aún no existe app_meta
    }
  };
  // Lo normal en Vercel: la versión ya está arrancada. Se comprueba por el pool, sin migrar ni abrir la
  // conexión directa del candado, que es la que fallaba a menudo al arrancar en frío (ECONNRESET en el TLS).
  if ((await currentVersion()) === opts.version) return;

  const lock = opts.lockUrl ? new pg.Client({ connectionString: opts.lockUrl }) : null;
  try {
    if (lock) {
      lock.on("error", () => {}); // un corte se ve en la consulta que falla; aquí solo evita un "error" sin manejar
      await lock.connect();
      await lock.query("select pg_advisory_lock($1)", [BOOT_LOCK_KEY]);
    }
    await opts.database.migrate();
    const before = await currentVersion();
    if (before === opts.version) return; // otra instancia lo hizo mientras esperábamos el candado
    opts.log(`Tareas de arranque para la versión ${opts.version} (antes: ${before ?? "ninguna"}).`);
    await runBootTasks(db, opts.signingKey, opts.log);
    await db
      .insert(schema.appMeta)
      .values({ key: BOOT_VERSION_KEY, value: opts.version, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schema.appMeta.key, set: { value: opts.version, updatedAt: new Date() } });
  } finally {
    if (lock) {
      await lock.query("select pg_advisory_unlock($1)", [BOOT_LOCK_KEY]).catch(() => {});
      await lock.end().catch(() => {});
    }
  }
}

/**
 * Memoriza una tarea asíncrona hasta que sale bien: mientras corre o tras acabar bien devuelve la
 * misma promesa; si falla, la olvida y la siguiente llamada lo vuelve a intentar. En Vercel evita
 * que un fallo pasajero del arranque (Neon cortando una conexión) deje la instancia en 503.
 */
export function onceUntilSuccess<T>(task: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    pending ??= task().catch((e) => {
      pending = null;
      throw e;
    });
    return pending;
  };
}

/** Reintenta una tarea hasta `attempts` veces, esperando `delayMs * intento` entre una y otra. */
export async function withRetries<T>(
  task: () => Promise<T>,
  opts: { attempts: number; delayMs: number; onRetry?: (e: unknown, attempt: number) => void },
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (e) {
      if (attempt >= opts.attempts) throw e;
      opts.onRetry?.(e, attempt);
      await new Promise((r) => setTimeout(r, opts.delayMs * attempt));
    }
  }
}
