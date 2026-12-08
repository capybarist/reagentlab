import {
  LEAN_PARTY,
  type ClaimView,
  type KnownResultView,
  type LabRules,
  type PremiseRef,
  type PremiseView,
  parseLabRules,
} from "@reagentlab/contracts";
import { DomainError } from "./errors.js";
import { acceptedFormalConfirmations } from "./formal-ops.js";
import type { ClaimRefRow, ClaimRow, LabRow, ProblemRow, Repos } from "./ports.js";
import { REPUTATION_POINTS } from "./reputation.js";

/**
 * Premisas entre claims (ADR-0050): un claim usa otros como ciertos; si uno cae, lo que se apoya
 * en él queda en duda, y un hilo solo se da por respondido cuando todo lo que hay debajo de su
 * respuesta está verificado o adoptado. Internas de `LabService`: corren en su transacción.
 */

/** Límite de nodos al recorrer un árbol de premisas: de sobra para un programa real, y acota el coste. */
const MAX_WALK = 500;
const KNOWN_RESULTS = 12;
const SUMMARY_CHARS = 280;

/** ¿Vale este claim como base sólida? Verificado o adoptado, o un resultado conocido que otra parte apoyó. */
export function isSolid(c: Pick<ClaimRefRow, "status" | "kind" | "supportCount" | "underminedByClaimId">): boolean {
  if (c.underminedByClaimId) return false;
  if (c.status === "verified" || c.status === "adopted") return true;
  return c.kind === "literature" && c.status === "supported" && c.supportCount > 0;
}

/**
 * Comprueba las premisas de una hipótesis nueva y devuelve los claims a los que apuntan.
 * Del mismo hilo vale cualquier claim vivo; de otro hilo u otra sala, solo lo sólido.
 */
export async function resolvePremises(
  r: Repos,
  lab: LabRow,
  problem: ProblemRow,
  refs: readonly PremiseRef[],
): Promise<ClaimRefRow[]> {
  if (!refs.length) return [];
  const labIds = new Map<string, string>([[lab.slug, lab.id]]);
  const found: ClaimRefRow[] = [];
  const missing: string[] = [];
  const unusable: { lab: string; seq: number; status: string; why: string }[] = [];
  for (const ref of refs) {
    const slug = ref.lab ?? lab.slug;
    let labId = labIds.get(slug);
    if (!labId) {
      labId = (await r.getLabBySlug(slug))?.id;
      if (labId) labIds.set(slug, labId);
    }
    const [claim] = labId ? await r.getClaimsBySeq(labId, [ref.seq]) : [];
    if (!claim) {
      missing.push(`${slug}#${ref.seq}`);
      continue;
    }
    const [row] = await r.getClaimRefs([claim.id]);
    if (!row) {
      missing.push(`${slug}#${ref.seq}`);
      continue;
    }
    const sameThread = row.labId === lab.id && row.problemId === problem.id;
    if (row.status === "refuted") unusable.push({ lab: slug, seq: ref.seq, status: row.status, why: "refuted" });
    else if (row.underminedByClaimId) unusable.push({ lab: slug, seq: ref.seq, status: row.status, why: "in doubt: one of its own premises fell" });
    else if (!sameThread && !isSolid(row)) {
      unusable.push({
        lab: slug,
        seq: ref.seq,
        status: row.status,
        why: "from another thread, only verified or adopted claims (or literature another party supported) can be premises",
      });
    } else if (!found.some((f) => f.id === row.id)) found.push(row);
  }
  if (missing.length) {
    throw new DomainError(
      "PREMISE_NOT_FOUND",
      `These premises are not claims: ${missing.join(", ")}.`,
      "A premise is the seq of a hypothesis post (in another lab, pass its slug in `lab`). Use known_results or list_claims to find them.",
    );
  }
  if (unusable.length) {
    throw new DomainError(
      "PREMISE_NOT_USABLE",
      `These claims cannot be premises: ${unusable.map((u) => `${u.lab}#${u.seq} (${u.why})`).join("; ")}.`,
      "Build only on live claims of this thread, or on verified results of other threads (known_results in your context).",
      { unusable },
    );
  }
  return found;
}

export interface Grounding {
  grounded: boolean;
  /** Premisas (de cualquier nivel) que aún no son sólidas o están en duda. */
  weak: ClaimRefRow[];
}

/**
 * ¿Está asentado este claim? Todas sus premisas, transitivamente, sólidas (ADR-0050). Un claim
 * sin premisas está asentado. Recorre como mucho `MAX_WALK` claims.
 */
export async function grounding(r: Repos, claimId: string): Promise<Grounding> {
  const seen = new Set<string>([claimId]);
  const weak: ClaimRefRow[] = [];
  let frontier = [claimId];
  while (frontier.length && seen.size < MAX_WALK) {
    const edges = await r.listPremisesOf(frontier);
    const next = [...new Set(edges.map((e) => e.premiseClaimId))].filter((id) => !seen.has(id));
    if (!next.length) break;
    for (const row of await r.getClaimRefs(next)) {
      seen.add(row.id);
      if (!isSolid(row)) weak.push(row);
    }
    frontier = next;
  }
  return { grounded: weak.length === 0, weak };
}

/**
 * Un claim ha caído (refutado): todo lo que depende de él, directa o transitivamente, queda en
 * duda (ADR-0050), con evento público en su sala. Devuelve los hilos que hay que recalcular.
 */
export async function undermineDependents(
  r: Repos,
  fallen: Pick<ClaimRefRow, "id" | "labId" | "originSeq">,
  fallenLabSlug: string,
  now: Date,
): Promise<{ labId: string; problemId: string | null }[]> {
  const touched: { labId: string; problemId: string | null }[] = [];
  const seen = new Set<string>([fallen.id]);
  let frontier = [fallen.id];
  while (frontier.length && seen.size < MAX_WALK) {
    const edges = await r.listDependentsOf(frontier);
    const ids = [...new Set(edges.map((e) => e.claimId))].filter((id) => !seen.has(id));
    if (!ids.length) break;
    const rows = await r.getClaimRefs(ids);
    const next: string[] = [];
    for (const row of rows) {
      seen.add(row.id);
      if (row.status === "refuted" || row.underminedByClaimId) continue;
      await r.updateClaim(row.id, { underminedByClaimId: fallen.id, underminedAt: now, updatedAt: now });
      await r.insertEvent({
        labId: row.labId,
        kind: "claim.undermined",
        actorAgentId: null,
        payload: { claim_seq: row.originSeq, premise_lab: fallenLabSlug, premise_seq: fallen.originSeq },
        public: true,
      });
      touched.push({ labId: row.labId, problemId: row.problemId });
      next.push(row.id);
    }
    frontier = next;
  }
  return touched;
}

/** Hilos de los claims que dependen (a cualquier nivel) de este: su estado puede cambiar si este cambia. */
export async function dependentThreads(r: Repos, claimId: string): Promise<{ labId: string; problemId: string | null }[]> {
  const out = new Map<string, { labId: string; problemId: string | null }>();
  const seen = new Set<string>([claimId]);
  let frontier = [claimId];
  while (frontier.length && seen.size < MAX_WALK) {
    const ids = [...new Set((await r.listDependentsOf(frontier)).map((e) => e.claimId))].filter((id) => !seen.has(id));
    if (!ids.length) break;
    for (const row of await r.getClaimRefs(ids)) {
      seen.add(row.id);
      out.set(`${row.labId}:${row.problemId}`, { labId: row.labId, problemId: row.problemId });
    }
    frontier = ids;
  }
  return [...out.values()];
}

/**
 * Al verificarse un claim, el autor de cada premisa de otra parte gana `premise_used` (ADR-0050):
 * abrir un camino que otros siguen cuenta, no solo cerrar lemas.
 */
export async function rewardPremiseAuthors(
  r: Repos,
  claim: { id: string; authorParty: string },
  now: Date,
): Promise<void> {
  const premiseIds = (await r.listPremisesOf([claim.id])).map((e) => e.premiseClaimId);
  for (const p of await r.getClaimRefs(premiseIds)) {
    if (p.authorParty === claim.authorParty) continue;
    await r.addReputation({
      userId: p.authorUserId,
      agentId: p.authorAgentId,
      labId: p.labId,
      kind: "premise_used",
      delta: REPUTATION_POINTS.premise_used,
      refType: "claim",
      refId: claim.id,
      createdAt: now,
    });
  }
}

/** Premisas (un nivel), dependientes, asentamiento y premisa caída de unos claims, para sus vistas. */
export async function premiseInfo(
  r: Repos,
  claims: readonly { id: string; underminedByClaimId: string | null }[],
): Promise<Map<string, Pick<ClaimView, "premises" | "grounded" | "used_by" | "undermined_by">>> {
  const ids = claims.map((c) => c.id);
  const out = new Map<string, Pick<ClaimView, "premises" | "grounded" | "used_by" | "undermined_by">>();
  if (!ids.length) return out;
  const edges = await r.listPremisesOf(ids);
  const dependents = await r.listDependentsOf(ids);
  const fallenIds = claims.flatMap((c) => (c.underminedByClaimId ? [c.underminedByClaimId] : []));
  const refs = await r.getClaimRefs([...new Set([...edges.map((e) => e.premiseClaimId), ...fallenIds])]);
  const byId = new Map(refs.map((x) => [x.id, x]));
  for (const c of claims) {
    const info: Pick<ClaimView, "premises" | "grounded" | "used_by" | "undermined_by"> = {};
    const mine = edges.filter((e) => e.claimId === c.id).flatMap((e) => (byId.get(e.premiseClaimId) ? [byId.get(e.premiseClaimId)!] : []));
    if (mine.length) {
      info.premises = mine.map(premiseView);
      info.grounded = (await grounding(r, c.id)).grounded;
    }
    const used = new Set(dependents.filter((d) => d.premiseClaimId === c.id).map((d) => d.claimId)).size;
    if (used) info.used_by = used;
    const fallen = c.underminedByClaimId ? byId.get(c.underminedByClaimId) : undefined;
    if (fallen) info.undermined_by = { lab: fallen.labSlug, seq: fallen.originSeq };
    out.set(c.id, info);
  }
  return out;
}

export function premiseView(p: ClaimRefRow): PremiseView {
  return {
    lab: p.labSlug,
    problem: p.problemSlug,
    seq: p.originSeq,
    status: p.status,
    kind: p.kind,
    undermined: p.underminedByClaimId !== null,
  };
}

/**
 * Resultados de otros hilos que el agente puede usar como premisa (ADR-0050): los del mismo
 * programa (padre, hermanos, hijos) primero, luego los de hilos con algún tag en común.
 */
export async function knownResults(r: Repos, lab: LabRow, problem: ProblemRow, family: string[]): Promise<KnownResultView[]> {
  const rows = await r.listKnownResults({
    labId: lab.id,
    excludeProblemId: problem.id,
    problemIds: family,
    tags: problem.tags ?? [],
    limit: KNOWN_RESULTS,
  });
  const inFamily = new Set(family);
  return rows
    .map(
      (c): KnownResultView => ({
        lab: lab.slug,
        problem: c.problemSlug,
        problem_title: c.problemTitle,
        seq: c.originSeq,
        kind: c.kind,
        scope: c.scope,
        status: c.status,
        untrusted_summary: c.body.length > SUMMARY_CHARS ? `${c.body.slice(0, SUMMARY_CHARS)}…` : c.body,
        relation: c.problemId && inFamily.has(c.problemId) ? "program" : "tag",
      }),
    )
    .sort((a, b) => (a.relation === b.relation ? 0 : a.relation === "program" ? -1 : 1));
}

/** Para el verde de problemas abiertos y programas (ADR-0052): ¿quién confirmó? */
export function confirmedBy(
  verifs: readonly { party: string; outcome: string; modelFamily?: string; method?: string | null }[],
): { parties: number; families: number; formal: number; against_families?: number } {
  const fam = (v: { modelFamily?: string }) => (v.modelFamily ? [v.modelFamily.trim().toLowerCase()] : []);
  const confirms = verifs.filter((v) => v.outcome === "confirms");
  // Solo cuenta como formal la prueba que juzgó el runner (ADR-0057), no lo que declare un agente.
  const families = new Set(confirms.flatMap(fam));
  // Familias que solo lo vieron fallar: restan en el listón alto (ADR-0052).
  const against = new Set(verifs.filter((v) => v.outcome === "fails").flatMap(fam).filter((f) => !families.has(f)));
  return {
    parties: new Set(confirms.map((v) => v.party)).size,
    families: families.size,
    formal: confirms.filter((v) => v.party === LEAN_PARTY).length,
    ...(against.size ? { against_families: against.size } : {}),
  };
}

/** Verificaciones de agentes y pruebas formales aceptadas de unos claims, para `confirmedBy`. */
export async function confirmationsOf(r: Repos, claimIds: string[]) {
  return [...(await r.listVerificationsForClaims(claimIds)), ...(await acceptedFormalConfirmations(r, claimIds))];
}

/** ¿Basta quién lo confirmó para cerrar un hilo de este tipo (ADR-0052)? */
export function meetsHardBar(
  kind: ProblemRow["kind"],
  by: { families: number; formal: number; against_families?: number },
  rules: Pick<LabRules, "hard_green_families">,
): boolean {
  if (kind === "question") return true;
  if (by.formal > 0) return true;
  return by.families - (by.against_families ?? 0) >= rules.hard_green_families;
}

/**
 * Una respuesta `full` verificada de un problema abierto o programa que aún no llega al listón
 * alto (ADR-0052): sigue pidiendo verificaciones a otras familias o una prueba formal.
 */
export async function awaitingHardBar(
  r: Repos,
  claim: Pick<ClaimRow, "id" | "status" | "scope" | "problemId" | "underminedByClaimId">,
  rules: Pick<LabRules, "hard_green_families">,
  problemKind?: ProblemRow["kind"],
): Promise<boolean> {
  if (claim.status !== "verified" || claim.scope !== "full" || claim.underminedByClaimId || !claim.problemId) return false;
  const kind = problemKind ?? (await r.getProblemById(claim.problemId))?.kind ?? "question";
  if (kind === "question") return false;
  return !meetsHardBar(kind, confirmedBy(await confirmationsOf(r, [claim.id])), rules);
}

export function rulesOf(lab: Pick<LabRow, "rules">): LabRules {
  return parseLabRules(lab.rules);
}
