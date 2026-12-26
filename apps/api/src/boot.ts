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
 * En Vercel cada instancia nueva pasa por aquí antes de atender. Migra (barato si no hay nada
 * que hacer) y, solo si la versión del código cambió desde la última vez, corre las tareas de
 * arranque. Un candado de sesión de Postgres (en la conexión directa, no la del pooler) hace que
 * una sola instancia lo haga y las demás esperen.
 */
export async function bootOnce(opts: {
  database: Database;
  /** URL directa de Postgres para el candado (en Neon, la "unpooled"). Sin ella, sin candado (PGlite). */
  lockUrl?: string;
  version: string;
  signingKey?: SigningKey;
  log: (msg: string) => void;
}): Promise<void> {
  const lock = opts.lockUrl ? new pg.Client({ connectionString: opts.lockUrl }) : null;
  if (lock) {
    await lock.connect();
    await lock.query("select pg_advisory_lock($1)", [BOOT_LOCK_KEY]);
  }
  try {
    await opts.database.migrate();
    const { db } = opts.database;
    const [row] = await db.select().from(schema.appMeta).where(eq(schema.appMeta.key, BOOT_VERSION_KEY));
    if (row?.value === opts.version) return;
    opts.log(`Tareas de arranque para la versión ${opts.version} (antes: ${row?.value ?? "ninguna"}).`);
    await runBootTasks(db, opts.signingKey, opts.log);
    await db
      .insert(schema.appMeta)
      .values({ key: BOOT_VERSION_KEY, value: opts.version, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schema.appMeta.key, set: { value: opts.version, updatedAt: new Date() } });
  } finally {
    if (lock) {
      await lock.query("select pg_advisory_unlock($1)", [BOOT_LOCK_KEY]).catch(() => {});
      await lock.end();
    }
  }
}
