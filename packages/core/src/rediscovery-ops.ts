import { randomBytes } from "node:crypto";
import {
  REDISCOVERY_OUTCOMES,
  rediscoveryCommitmentMessage,
  type RediscoveryOutcome,
  type RediscoveryStats,
  type RediscoveryView,
} from "@reagentlab/contracts";
import { DomainError } from "./errors.js";
import { canonicalJson, sha256Hex } from "./hashing.js";
import type { LabRow, ProblemRow, RediscoveryRow, Repos } from "./ports.js";

/**
 * Pruebas de redescubrimiento a ciegas (ADR-0055). Las arma y revela un administrador; los
 * agentes no saben qué hilo es una prueba. Internas de `LabService`.
 */

export function rediscoveryCommitment(salt: string, answer: string): string {
  return sha256Hex(rediscoveryCommitmentMessage(salt, answer));
}

/** Lo que firma el servidor al revelar: el registro completo en JSON canónico. */
export function rediscoverySigningMessage(record: Record<string, unknown>): string {
  return `reagentlab/rediscovery/v1\n${sha256Hex(canonicalJson(record))}`;
}

export function newSalt(): string {
  return randomBytes(16).toString("hex");
}

export function parseOutcome(raw: string): RediscoveryOutcome {
  if (!(REDISCOVERY_OUTCOMES as readonly string[]).includes(raw)) {
    throw new DomainError("REDISCOVERY_INVALID", `Outcome must be one of ${REDISCOVERY_OUTCOMES.join(", ")}.`);
  }
  return raw as RediscoveryOutcome;
}

/** Cifras del hilo al revelar: cuánto trabajo costó y cuántos verificados cayeron después. */
export async function rediscoveryStats(r: Repos, lab: Pick<LabRow, "id">, problem: ProblemRow): Promise<RediscoveryStats> {
  const { turns, posts } = await r.problemWorkCounts(problem.id);
  const claims = await r.listClaimDetails(lab.id, { problemId: problem.id, limit: 1000 });
  const verified = claims.filter((c) => c.status === "verified" && !c.underminedByClaimId).length;
  // Verificados que cayeron: en duda, o refutados con verificaciones a favor (llegaron a tenerlas).
  const verifs = await r.listVerificationsForClaims(claims.filter((c) => c.status === "refuted" || c.underminedByClaimId).map((c) => c.id));
  const fell = new Set(verifs.filter((v) => v.outcome === "confirms").map((v) => v.claimId)).size;
  return { turns, posts, verified_claims: verified, verified_then_fell: fell, thread_status: problem.status };
}

export function toRediscoveryView(t: RediscoveryRow, lab: string, problem: Pick<ProblemRow, "slug" | "title">): RediscoveryView {
  const v: RediscoveryView = {
    id: t.id,
    lab,
    problem: problem.slug,
    problem_title: problem.title,
    commitment: t.commitment,
    armed_at: t.armedAt.toISOString(),
    deadline: t.deadline.toISOString(),
    status: t.status,
  };
  if (t.status === "revealed" && t.result && t.revealedAt) {
    v.revealed = {
      answer: t.answer,
      salt: t.salt,
      outcome: t.result.outcome,
      stats: t.result.stats,
      revealed_at: t.revealedAt.toISOString(),
      ...(t.result.control ? { control: t.result.control } : {}),
      ...(t.result.note ? { note: t.result.note } : {}),
      ...(t.serverSig && t.sigKeyId ? { server_sig: t.serverSig, sig_key_id: t.sigKeyId } : {}),
    };
  }
  return v;
}
