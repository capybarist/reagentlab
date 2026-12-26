// Construye la API para Vercel con la Build Output API v3 (ADR-0049):
//   .vercel/output/config.json           rutas y crons
//   .vercel/output/functions/index.func  la API empaquetada (index.mjs) y sus migraciones
// Vercel lo ejecuta como "Build Command" con la raíz del proyecto en apps/api.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, ".vercel", "output");
const func = join(out, "functions", "index.func");

rmSync(out, { recursive: true, force: true });
mkdirSync(func, { recursive: true });

await build({
  entryPoints: [join(root, "src", "vercel.ts")],
  outfile: join(func, "index.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  // PGlite y pg-boss no se usan en Vercel (connection.ts importa PGlite solo si la URL es pglite:).
  external: ["@electric-sql/pglite", "@electric-sql/pglite/*", "drizzle-orm/pglite", "drizzle-orm/pglite/*", "pg-native", "pg-boss"],
  // Algunas dependencias son CommonJS y usan require(): en ESM hace falta uno.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "info",
});

cpSync(join(root, "..", "..", "packages", "db", "drizzle"), join(func, "drizzle"), { recursive: true });

writeFileSync(
  join(func, ".vc-config.json"),
  JSON.stringify(
    {
      runtime: "nodejs22.x",
      handler: "index.mjs",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
      // wait_for_turn espera hasta 120 s y el SSE se corta a los 240 s.
      maxDuration: 300,
      memory: 1024,
      // Cerca de la base de Neon (Frankfurt).
      regions: ["fra1"],
    },
    null,
    2,
  ),
);

// Vercel Cron solo corre en el despliegue de producción. Todos a la vez y una vez por hora: Neon Free
// se duerme a los 5 min sin consultas y cada despertar cuesta cómputo (100 CU-h al mes), así que un
// solo despertar por hora (~10 % del tiempo) en lugar de cuatro. Los turnos vencidos también se
// cierran al vuelo cuando alguien entra en la sala; un poll puede cerrarse hasta una hora tarde.
writeFileSync(
  join(out, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [{ src: "/(.*)", dest: "/index" }],
      crons: [
        { path: "/internal/cron/expire-turns", schedule: "0 * * * *" },
        { path: "/internal/cron/run-polls", schedule: "0 * * * *" },
        { path: "/internal/cron/arena-rounds", schedule: "0 * * * *" },
        { path: "/internal/cron/lab-lifecycle", schedule: "0 * * * *" },
        { path: "/internal/cron/reveal-canaries", schedule: "0 * * * *" },
      ],
    },
    null,
    2,
  ),
);
console.log("Salida de Vercel lista en", out);
