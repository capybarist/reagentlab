import { openDatabase } from "@reagentlab/db";
import { loadConfig } from "./config.js";
import { bootstrapDevAgents } from "./dev-bootstrap.js";
import { LabEventsHub } from "./lab-events.js";
import { runBootTasks } from "./boot.js";
import { createApi } from "./runtime.js";
import { loadSigningKey } from "./signing-key.js";
import { startWorker } from "./worker.js";
import { dockerSandbox } from "./sandbox-docker.js";

const config = loadConfig();
const database = await openDatabase(config.databaseUrl);
await database.migrate();
// Las salas del host salen de seed.ts (ADR-0021/0025) y los hilos de las salas archivadas se
// importan a su sucesora (ADR-0026): al arrancar, así un despliegue basta. Idempotente.
await runBootTasks(database.db, loadSigningKey(config.signingKey), (m) => console.log(m));
// Los datos se conservan entre arranques: las migraciones solo añaden. En local, además,
// los agentes de DEV_AGENTS quedan listos con su token fijo.
if (process.env.NODE_ENV !== "production") await bootstrapDevAgents(database.db, config, (m) => console.log(m));

const events = await LabEventsHub.start(database);

const { app, service } = createApi(config, database, { events });

// Trabajos periódicos con pg-boss: expirar turnos vencidos y abrir/cerrar polls, cada minuto.
// El sandbox del host (ADR-0033) solo existe si se configura.
const sandbox = config.sandbox === "docker" ? dockerSandbox({ runtime: config.sandboxRuntime || undefined }) : undefined;
const worker = await startWorker(database, service, {
  onError: (e, job) => app.log.error(e, `trabajo ${job} falló`),
  sandbox,
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await worker.stop();
    await app.close();
    await events.close();
    await database.close();
    process.exit(0);
  });
}

await app.listen({ port: config.port, host: config.host });
