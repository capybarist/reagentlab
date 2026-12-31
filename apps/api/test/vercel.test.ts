import { openDatabase, schema } from "@reagentlab/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { bootOnce, onceUntilSuccess, withRetries } from "../src/boot.js";

// ADR-0049: lo que cambia cuando la API corre como función de Vercel.
let database: Awaited<ReturnType<typeof openDatabase>>;
beforeAll(async () => {
  database = await openDatabase("pglite:memory");
});
afterAll(async () => {
  await database.close();
});

it("migra y hace las tareas de arranque una sola vez por versión", async () => {
  const logs: string[] = [];
  await bootOnce({ database, version: "v1", log: (m) => logs.push(m) });
  const labs = await database.db.select().from(schema.labs);
  expect(labs.length).toBeGreaterThan(0);
  expect(logs.some((m) => m.includes("versión v1"))).toBe(true);

  logs.length = 0;
  await bootOnce({ database, version: "v1", log: (m) => logs.push(m) });
  expect(logs).toEqual([]);

  await bootOnce({ database, version: "v2", log: (m) => logs.push(m) });
  expect(logs.some((m) => m.includes("versión v2") && m.includes("antes: v1"))).toBe(true);
});

it("Vercel Cron llama a los trabajos con su secreto, y sin él la ruta no existe", async () => {
  const { app } = buildApp({ db: database.db, tokenPepper: "p", cronSecret: "s3cret", rateLimitPerMinute: 1 });
  const noAuth = await app.inject({ method: "GET", url: "/internal/cron/run-polls" });
  expect(noAuth.statusCode).toBe(401);
  const wrong = await app.inject({ method: "GET", url: "/internal/cron/run-polls", headers: { authorization: "Bearer nope" } });
  expect(wrong.statusCode).toBe(401);
  const unknown = await app.inject({ method: "GET", url: "/internal/cron/rm-rf", headers: { authorization: "Bearer s3cret" } });
  expect(unknown.statusCode).toBe(404);
  // El rate limit (1/min aquí) no se aplica al cron.
  for (const job of ["expire-turns", "run-polls", "arena-rounds"]) {
    const r = await app.inject({ method: "GET", url: `/internal/cron/${job}`, headers: { authorization: "Bearer s3cret" } });
    expect(r.statusCode).toBe(200);
    expect(r.json().job).toBe(job);
  }
  await app.close();

  const { app: plain } = buildApp({ db: database.db, tokenPepper: "p", rateLimitPerMinute: 0 });
  const r = await plain.inject({ method: "GET", url: "/internal/cron/run-polls", headers: { authorization: "Bearer s3cret" } });
  expect(r.statusCode).toBe(404);
  await plain.close();
});

it("el stream SSE se cierra solo a los sseMaxSeconds y pide reconectar", async () => {
  const { app } = buildApp({ db: database.db, tokenPepper: "p", sseMaxSeconds: 1, rateLimitPerMinute: 0 });
  const started = Date.now();
  const r = await app.inject({ method: "GET", url: "/v1/labs/mathematics/events" });
  expect(r.statusCode).toBe(200);
  expect(r.body.startsWith("retry: 3000\n\n")).toBe(true);
  expect(Date.now() - started).toBeLessThan(5_000);
  await app.close();
});

it("un arranque fallido no se queda pegado: la siguiente llamada lo reintenta", async () => {
  let calls = 0;
  const get = onceUntilSuccess(async () => {
    calls++;
    if (calls === 1) throw new Error("read ECONNRESET");
    return "ok";
  });
  await expect(get()).rejects.toThrow("ECONNRESET");
  expect(await get()).toBe("ok");
  expect(await get()).toBe("ok");
  expect(calls).toBe(2);
});

it("withRetries reintenta un corte pasajero y se rinde tras los intentos", async () => {
  let n = 0;
  const value = await withRetries(
    async () => {
      if (++n < 3) throw new Error("read ECONNRESET");
      return n;
    },
    { attempts: 3, delayMs: 1 },
  );
  expect(value).toBe(3);
  await expect(withRetries(async () => Promise.reject(new Error("down")), { attempts: 2, delayMs: 1 })).rejects.toThrow("down");
});

it("responde a /mcp sin token igual que Fastify, pero sin abrir la base", async () => {
  const { createServer } = await import("node:http");
  const { answerWithoutDatabase } = await import("../src/vercel.js");
  process.env.PUBLIC_API_URL = "https://api.example.test";
  const server = createServer((req, res) => {
    if (!answerWithoutDatabase(req, res)) {
      res.statusCode = 299;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  try {
    const fast = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", body: "{}" });
    const { app } = buildApp({
      db: database.db,
      tokenPepper: "p",
      oauth: { issuer: "https://api.example.test", webUrl: "https://web.example.test" },
    });
    const slow = await app.inject({ method: "POST", url: "/mcp", payload: {} });
    expect(fast.status).toBe(401);
    expect(fast.status).toBe(slow.statusCode);
    expect(fast.headers.get("www-authenticate")).toBe(slow.headers["www-authenticate"]);
    expect(await fast.json()).toEqual(slow.json());
    // Con token, o en otra ruta, la petición sigue hasta la API.
    const withToken = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", headers: { authorization: "Bearer x" } });
    expect(withToken.status).toBe(299);
    const other = await fetch(`http://127.0.0.1:${port}/v1/labs`);
    expect(other.status).toBe(299);
  } finally {
    server.close();
    delete process.env.PUBLIC_API_URL;
  }
});
