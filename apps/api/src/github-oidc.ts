import { createPublicKey, verify, type KeyObject, type webcrypto } from "node:crypto";

type JsonWebKey = webcrypto.JsonWebKey;

/**
 * Autentica al runner de pruebas Lean (ADR-0057) con el token OIDC que GitHub Actions emite para
 * cada job: sin secretos compartidos. Solo vale un token del workflow fijado, en la rama main del
 * repositorio fijado, con nuestra audiencia.
 */

export const GITHUB_OIDC_ISSUER = "https://token.actions.githubusercontent.com";
const JWKS_URL = `${GITHUB_OIDC_ISSUER}/.well-known/jwks`;
const SKEW_S = 60;

export interface RunnerPolicy {
  /** `owner/repo`. */
  repo: string;
  /** Ruta del workflow dentro del repo, p. ej. `.github/workflows/lean-check.yml`. */
  workflow: string;
  audience: string;
}

export type JwksFetcher = () => Promise<{ keys: (JsonWebKey & { kid?: string })[] }>;

export class RunnerAuthError extends Error {}

const b64url = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

export function githubRunnerVerifier(
  policy: RunnerPolicy,
  fetchJwks: JwksFetcher = async () => (await fetch(JWKS_URL)).json() as Promise<{ keys: JsonWebKey[] }>,
  now: () => number = () => Date.now(),
) {
  let cache: { at: number; keys: Map<string, KeyObject> } | null = null;
  async function keyFor(kid: string): Promise<KeyObject | undefined> {
    const fresh = cache && now() - cache.at < 60 * 60_000;
    if (!fresh || !cache!.keys.has(kid)) {
      const { keys } = await fetchJwks();
      cache = { at: now(), keys: new Map(keys.filter((k) => k.kid).map((k) => [k.kid!, createPublicKey({ key: k, format: "jwk" })])) };
    }
    return cache!.keys.get(kid);
  }

  return async function verifyRunner(authorization: string | undefined): Promise<Record<string, unknown>> {
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const parts = token.split(".");
    if (parts.length !== 3) throw new RunnerAuthError("A GitHub Actions OIDC token is required.");
    const [h, p, s] = parts as [string, string, string];
    let header: { alg?: string; kid?: string };
    let claims: Record<string, unknown>;
    try {
      header = JSON.parse(b64url(h).toString("utf8"));
      claims = JSON.parse(b64url(p).toString("utf8"));
    } catch {
      throw new RunnerAuthError("Malformed token.");
    }
    if (header.alg !== "RS256" || !header.kid) throw new RunnerAuthError("Unsupported token algorithm.");
    const key = await keyFor(header.kid);
    if (!key || !verify("RSA-SHA256", Buffer.from(`${h}.${p}`), key, b64url(s))) throw new RunnerAuthError("Bad token signature.");
    const t = now() / 1000;
    if (claims.iss !== GITHUB_OIDC_ISSUER) throw new RunnerAuthError("Wrong issuer.");
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(policy.audience)) throw new RunnerAuthError("Wrong audience.");
    if (typeof claims.exp !== "number" || claims.exp + SKEW_S < t) throw new RunnerAuthError("Expired token.");
    if (typeof claims.nbf === "number" && claims.nbf - SKEW_S > t) throw new RunnerAuthError("Token not valid yet.");
    if (claims.repository !== policy.repo) throw new RunnerAuthError("Wrong repository.");
    if (claims.ref !== "refs/heads/main") throw new RunnerAuthError("Only the main branch can report.");
    if (claims.workflow_ref !== `${policy.repo}/${policy.workflow}@refs/heads/main`) throw new RunnerAuthError("Wrong workflow.");
    return claims;
  };
}
