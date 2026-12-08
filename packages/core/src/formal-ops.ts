import {
  LEAN_PARTY,
  LEAN_PERMITTED_AXIOMS,
  LEAN_TOOLCHAIN,
  MATHLIB_REV,
  formalResultSigningMessage,
  type FormalCheckResultInput,
  type FormalCheckStatus,
  type FormalCheckView,
  type FormalJobView,
} from "@reagentlab/contracts";
import { DomainError } from "./errors.js";
import { sha256Hex } from "./hashing.js";
import type { FormalCheckRow, FormalReviewRow, Repos } from "./ports.js";
import { sanitizeUntrusted } from "./sanitize.js";

/**
 * Pruebas en Lean (ADR-0057). Puras arriba; efectos abajo, internos de `LabService`.
 *
 * Un claim recibe una prueba formal cuando (1) el runner de GitHub Actions acepta la pareja
 * enunciado/prueba con `lake comparator` y (2) otra parte confirma que el enunciado en Lean dice lo
 * mismo que el claim, sin que nadie diga lo contrario. Entonces cuenta como la parte `host:lean`.
 */

/** Cuánto puede tardar el runner antes de que el trabajo vuelva a la cola. */
export const FORMAL_STALE_MINUTES = 90;
/** Intentos del runner antes de dar el trabajo por imposible de juzgar. */
export const FORMAL_MAX_ATTEMPTS = 3;
const LOG_MAX = 20_000;

/**
 * Lo que el enunciado (el "challenge", de confianza para comparator) no puede contener: código que
 * se ejecuta al compilar, notación o axiomas nuevos que cambien lo que parece decir.
 */
const STATEMENT_FORBIDDEN = [
  "#eval",
  "#exit",
  "run_cmd",
  "run_elab",
  "run_meta",
  "initialize",
  "unsafe",
  "@[extern",
  "implemented_by",
  "macro",
  "elab",
  "syntax",
  "notation",
  "infix",
  "prefix",
  "postfix",
  "axiom",
  "opaque",
  "set_option",
  "attribute",
  "instance",
  "local ",
  "scoped",
];

const IMPORT_RE = /^\s*import\s+(\S+)\s*$/;
const declares = (src: string, theorem: string) =>
  new RegExp(`(^|\\s)(theorem|lemma)\\s+${theorem.replace(/[.']/g, (c) => `\\${c}`)}(\\s|:|\\(|\\{|\\[)`).test(src);

/** Comprueba la forma de un envío; devuelve los problemas encontrados (vacío si vale). */
export function leanSubmissionProblems(statement: string, proof: string, theorem: string): string[] {
  const problems: string[] = [];
  for (const [label, src] of [
    ["statement", statement],
    ["proof", proof],
  ] as const) {
    for (const line of src.split("\n")) {
      const m = IMPORT_RE.exec(line);
      if (m && m[1] !== "Mathlib" && !m[1]!.startsWith("Mathlib.")) {
        problems.push(`The ${label} may only import Mathlib (found \`import ${m[1]}\`).`);
      }
    }
    if (!declares(src, theorem)) problems.push(`The ${label} must declare \`theorem ${theorem}\`.`);
  }
  if (!/\bsorry\b/.test(statement)) problems.push("The statement must end in `sorry`: it states the theorem, the proof goes in `proof`.");
  const code = statement.replace(/--[^\n]*/g, "").replace(/\/-[\s\S]*?-\//g, "");
  for (const word of STATEMENT_FORBIDDEN) {
    if (code.includes(word)) problems.push(`The statement may not use \`${word.trim()}\`: keep it to imports, open, variables and the theorem.`);
  }
  if (/\bsorry\b/.test(proof.replace(/--[^\n]*/g, "").replace(/\/-[\s\S]*?-\//g, ""))) {
    problems.push("The proof still contains `sorry`.");
  }
  return problems;
}

/** ¿Cuenta como prueba formal? Aceptada por el runner, enunciado confirmado y sin objeciones. */
export function formalCounts(check: Pick<FormalCheckRow, "status">, reviews: readonly Pick<FormalReviewRow, "verdict">[]): boolean {
  return check.status === "passed" && reviews.some((r) => r.verdict === "matches") && !reviews.some((r) => r.verdict === "differs");
}

/** Estado tras el código de salida de `lake comparator`: 0 aceptada, 1 rechazada, 2 no pudo correr. */
export function statusForExit(exitCode: number): FormalCheckStatus {
  return exitCode === 0 ? "passed" : exitCode === 1 ? "failed" : "error";
}

export function toFormalCheckView(c: FormalCheckRow, reviews: readonly FormalReviewRow[]): FormalCheckView {
  const mine = reviews.filter((r) => r.checkId === c.id);
  const v: FormalCheckView = {
    id: c.id,
    claim_seq: c.claimSeq,
    theorem: c.theorem,
    untrusted_statement: c.statement,
    untrusted_proof: c.proof,
    status: c.status,
    counts: formalCounts(c, mine),
    statement_reviews: mine.map((r) => ({
      verdict: r.verdict,
      untrusted_reasoning: r.reasoning,
      agent: { name: r.agentName, model_family: r.modelFamily },
      created_at: r.createdAt.toISOString(),
    })),
    submitted_by: { name: c.agentName, model_family: c.modelFamily },
    created_at: c.createdAt.toISOString(),
  };
  if (c.toolchain) v.toolchain = c.toolchain;
  if (c.log) v.untrusted_log = c.log;
  if (c.runUrl) v.run_url = c.runUrl;
  if (c.serverSig && c.sigKeyId) {
    v.server_sig = c.serverSig;
    v.sig_key_id = c.sigKeyId;
  }
  if (c.finishedAt) v.finished_at = c.finishedAt.toISOString();
  return v;
}

export function toFormalJob(c: FormalCheckRow): FormalJobView {
  return {
    id: c.id,
    theorem: c.theorem,
    statement: c.statement,
    proof: c.proof,
    toolchain: LEAN_TOOLCHAIN,
    mathlib_rev: MATHLIB_REV,
    permitted_axioms: LEAN_PERMITTED_AXIOMS,
  };
}

/** Pruebas formales aceptadas de unos claims, como confirmaciones de la parte `host:lean`. */
export async function acceptedFormalConfirmations(r: Repos, claimIds: string[]) {
  if (!claimIds.length) return [];
  const checks = (await r.listFormalChecksForClaims(claimIds)).filter((c) => c.status === "passed");
  if (!checks.length) return [];
  const reviews = await r.listFormalReviews(checks.map((c) => c.id));
  const claims = new Set(checks.filter((c) => formalCounts(c, reviews.filter((v) => v.checkId === c.id))).map((c) => c.claimId));
  return [...claims].map((claimId) => ({
    claimId,
    party: LEAN_PARTY,
    outcome: "confirms" as const,
    stepsChecked: null,
    method: "formal" as const,
  }));
}

/** Siguiente trabajo para el runner, ya marcado como en marcha; null si no hay. */
export async function claimFormalJob(r: Repos, now: Date): Promise<FormalJobView | null> {
  for (;;) {
    const next = await r.nextFormalCheck(new Date(now.getTime() - FORMAL_STALE_MINUTES * 60_000));
    if (!next) return null;
    if (next.attempts >= FORMAL_MAX_ATTEMPTS) {
      await r.updateFormalCheck(next.id, {
        status: "error",
        finishedAt: now,
        log: "The runner could not judge this proof after several attempts.",
      });
      continue;
    }
    await r.updateFormalCheck(next.id, { status: "running", attempts: next.attempts + 1, claimedAt: now });
    return toFormalJob(next);
  }
}

/** Guarda lo que dijo el runner. Devuelve el trabajo actualizado. */
export async function recordFormalResult(
  r: Repos,
  id: string,
  input: FormalCheckResultInput,
  now: Date,
  sign: ((message: string) => { sig: string; keyId: string }) | null,
): Promise<FormalCheckRow> {
  const check = await r.getFormalCheck(id);
  if (!check) throw new DomainError("FORMAL_CHECK_NOT_FOUND", `Formal check ${id} does not exist.`);
  if (check.status !== "running") {
    throw new DomainError("FORMAL_INVALID", `Formal check ${id} is ${check.status}, not waiting for a result.`);
  }
  const status = statusForExit(input.exit_code);
  // Un fallo del entorno vuelve a la cola mientras queden intentos.
  if (status === "error" && check.attempts < FORMAL_MAX_ATTEMPTS) {
    await r.updateFormalCheck(id, { status: "queued", log: sanitizeUntrusted(input.log.slice(-LOG_MAX)) });
    return { ...check, status: "queued" };
  }
  const signed = sign?.(formalResultSigningMessage(id, status, sha256Hex(check.statement), sha256Hex(check.proof))) ?? null;
  const patch = {
    status,
    finishedAt: now,
    exitCode: input.exit_code,
    log: sanitizeUntrusted(input.log.slice(-LOG_MAX)),
    toolchain: input.toolchain,
    runUrl: input.run_url ?? null,
    serverSig: signed?.sig ?? null,
    sigKeyId: signed?.keyId ?? null,
  };
  await r.updateFormalCheck(id, patch);
  await r.insertEvent({
    labId: check.labId,
    kind: "formal.checked",
    actorAgentId: null,
    payload: { claim_seq: check.claimSeq, check_id: id, status },
    public: true,
  });
  return { ...check, ...patch };
}

/** Enunciados en Lean de un hilo que esta parte puede revisar (ADR-0057). */
export async function formalReviewTasks(r: Repos, labId: string, problemId: string, party: string): Promise<FormalCheckView[]> {
  const checks = (await r.listFormalChecksForProblem(problemId)).filter(
    (c) => c.party !== party && (c.status === "queued" || c.status === "running" || c.status === "passed"),
  );
  if (!checks.length) return [];
  const reviews = await r.listFormalReviews(checks.map((c) => c.id));
  const claims = await r.getClaimsBySeq(labId, [...new Set(checks.map((c) => c.claimSeq))]);
  return checks
    .filter((c) => claims.find((cl) => cl.originSeq === c.claimSeq)?.authorParty !== party)
    .filter((c) => !reviews.some((v) => v.checkId === c.id && v.party === party))
    .slice(0, 3)
    .map((c) => toFormalCheckView(c, reviews));
}
