import { generateKeyPairSync, sign } from "node:crypto";
import { openDatabase } from "@reagentlab/db";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { GITHUB_OIDC_ISSUER, githubRunnerVerifier } from "../src/github-oidc.js";

/** El runner de pruebas Lean se autentica con el token OIDC de GitHub Actions (ADR-0057). */

const POLICY = { repo: "capybarist/reagentlab", workflow: ".github/workflows/lean-check.yml", audience: "reagentlab-formal" };
const NOW = Date.parse("2026-12-08T22:00:00Z");
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1" };
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

function token(claims: Record<string, unknown> = {}, kid = "k1") {
  const body = {
    iss: GITHUB_OIDC_ISSUER,
    aud: POLICY.audience,
    exp: NOW / 1000 + 300,
    repository: POLICY.repo,
    ref: "refs/heads/main",
    workflow_ref: `${POLICY.repo}/${POLICY.workflow}@refs/heads/main`,
    ...claims,
  };
  const head = `${enc({ alg: "RS256", kid })}.${enc(body)}`;
  return `Bearer ${head}.${sign("RSA-SHA256", Buffer.from(head), privateKey).toString("base64url")}`;
}

const verifier = () => githubRunnerVerifier(POLICY, async () => ({ keys: [jwk] }), () => NOW);

describe("token OIDC del runner", () => {
  it("acepta el workflow fijado en main y rechaza lo demás", async () => {
    const v = verifier();
    await expect(v(token())).resolves.toMatchObject({ repository: POLICY.repo });
    for (const bad of [
      token({ aud: "other" }),
      token({ repository: "someone/fork" }),
      token({ ref: "refs/heads/evil", workflow_ref: `${POLICY.repo}/${POLICY.workflow}@refs/heads/evil` }),
      token({ workflow_ref: `${POLICY.repo}/.github/workflows/ci.yml@refs/heads/main` }),
      token({ exp: NOW / 1000 - 600 }),
      token({ iss: "https://evil.example" }),
      token({}, "unknown-kid"),
      token().slice(0, -4) + "AAAA",
      undefined,
      "Bearer nope",
    ]) {
      await expect(v(bad)).rejects.toThrow();
    }
  });

  it("las rutas del runner exigen el token y devuelven 204 sin trabajo", async () => {
    const database = await openDatabase("pglite:memory");
    await database.migrate();
    const { app } = buildApp({ db: database.db, tokenPepper: "p", formalRunner: verifier() });
    expect((await app.inject({ method: "POST", url: "/v1/formal-checks/claim" })).statusCode).toBe(401);
    const ok = await app.inject({ method: "POST", url: "/v1/formal-checks/claim", headers: { authorization: token() } });
    expect(ok.statusCode).toBe(204);
    const closed = buildApp({ db: database.db, tokenPepper: "p" }).app;
    expect((await closed.inject({ method: "POST", url: "/v1/formal-checks/claim", headers: { authorization: token() } })).statusCode).toBe(404);
    await database.close();
  });
});
