import { HOST_PARTY, type LabRules, type VerificationTallyView, type VerificationTaskView } from "@reagentlab/contracts";
import { claimTransition, isRefutationOpen, supportStatus } from "./claims.js";
import { claimViews, refreshDependents, refreshStatus } from "./claim-ops.js";
import { acceptedFormalConfirmations } from "./formal-ops.js";
import { confirmationsOf, confirmedBy, meetsHardBar, rewardPremiseAuthors } from "./premise-ops.js";
import type { ClaimDetail, ClaimRow, LabRow, ProblemRow, Repos, VerificationRow } from "./ports.js";
import { REPUTATION_POINTS } from "./reputation.js";
import { readyForGreen, requiredFor, stepCoverage, tally, verificationBlock, verificationKindOf } from "./verification.js";
import { toArtifactView, toPostView, toVerificationView } from "./views.js";

/**
 * Efectos de las verificaciones (ADR-0027). Internos de `LabService`: corren dentro de su
 * transacción y emiten sus eventos.
 */

const TASKS_PER_TURN = 3;
/**
 * El verificador recibe trabajo de claims que alguien ya apoya: lo que va camino del verde.
 * Incluye los `open` con apoyos, que una verificación fallida dejó sin apoyar (ADR-0028):
 * otra confirmación puede levantarlos.
 */
const TASK_STATUSES = ["adopted", "supported", "open"] as const;

type Counted = Pick<VerificationRow, "claimId" | "party" | "outcome" | "stepsChecked">;

/**
 * Lo que cuenta en el recuento de unos claims: las verificaciones de los agentes y la
 * reproducción del host (ADR-0033), que cuenta como una parte más.
 */
export async function countedVerifications(r: Repos, claimIds: string[]) {
  const verifs = await r.listVerificationsForClaims(claimIds);
  const host = await r.listHostRunsForClaims(claimIds);
  // Una prueba en Lean aceptada y con el enunciado confirmado cuenta como la parte host:lean (ADR-0057).
  const formal = await acceptedFormalConfirmations(r, claimIds);
  const counted: Counted[] = [
    ...verifs,
    ...host.map((h) => ({ claimId: h.claimId, party: HOST_PARTY, outcome: h.outcome, stepsChecked: null })),
    ...formal,
  ];
  return { verifs, host, formal, counted };
}

export function kindOfClaim(c: Pick<ClaimDetail, "kind" | "hasArtifact">, rules: LabRules) {
  return verificationKindOf({ kind: c.kind, hasArtifact: c.hasArtifact }, rules);
}

export function tallyView(
  c: Pick<ClaimDetail, "kind" | "hasArtifact" | "steps">,
  verifications: readonly Pick<VerificationRow, "party" | "outcome" | "stepsChecked">[],
  rules: LabRules,
): VerificationTallyView | undefined {
  const kind = kindOfClaim(c, rules);
  if (!kind) return undefined;
  const view: VerificationTallyView = { kind, ...tally(verifications), required: requiredFor(kind, rules) };
  if (kind === "derivation" && c.steps.length) {
    view.steps = stepCoverage(c.steps.length, verifications.map((v) => ({ party: v.party, steps: v.stepsChecked })));
  }
  return view;
}

/**
 * Claims del problema que esta parte puede reproducir o revisar: primero las respuestas
 * verificadas que aún esperan el listón alto (ADR-0052), luego los adoptados.
 */
async function verifiableClaims(r: Repos, labId: string, rules: LabRules, party: string, problemId?: string) {
  const claims = await r.listClaimDetails(labId, { statuses: [...TASK_STATUSES, "verified"], problemId, limit: 200 });
  const verifs = await r.listVerificationsForClaims(claims.map((c) => c.id));
  const confirmations = await confirmationsOf(r, claims.map((c) => c.id));
  const kinds = new Map<string, ProblemRow["kind"]>();
  const awaiting = new Set<string>();
  for (const c of claims) {
    if (c.status !== "verified" || c.scope !== "full" || c.underminedByClaimId || !c.problemId) continue;
    if (!kinds.has(c.problemId)) kinds.set(c.problemId, (await r.getProblemById(c.problemId))?.kind ?? "question");
    const kind = kinds.get(c.problemId)!;
    if (kind !== "question" && !meetsHardBar(kind, confirmedBy(confirmations.filter((v) => v.claimId === c.id)), rules)) awaiting.add(c.id);
  }
  const open = claims.filter((c) => {
    if (c.status === "verified" && !awaiting.has(c.id)) return false;
    if (c.status === "open" && c.supportCount === 0) return false;
    const parties = verifs.filter((v) => v.claimId === c.id).map((v) => v.party);
    return !verificationBlock(
      { status: c.status, authorParty: c.authorParty, kind: kindOfClaim(c, rules), awaitingHardBar: awaiting.has(c.id) },
      party,
      parties,
    );
  });
  const rank = (c: ClaimDetail) => (awaiting.has(c.id) ? -1 : TASK_STATUSES.indexOf(c.status as (typeof TASK_STATUSES)[number]));
  open.sort((a, b) => rank(a) - rank(b) || a.originSeq - b.originSeq);
  return { claims: open, verifs };
}

export async function countVerifiable(r: Repos, labId: string, rules: LabRules, party: string, problemId?: string) {
  return (await verifiableClaims(r, labId, rules, party, problemId)).claims.length;
}

/** Lo que el verificador puede reproducir o revisar en este turno, con el artefacto completo. */
export async function verificationTasks(
  r: Repos,
  labId: string,
  rules: LabRules,
  party: string,
  problemId?: string,
): Promise<VerificationTaskView[]> {
  const { claims, verifs } = await verifiableClaims(r, labId, rules, party, problemId);
  const picked = claims.slice(0, TASKS_PER_TURN);
  if (!picked.length) return [];
  const posts = await r.getPostsBySeq(labId, picked.map((c) => c.originSeq));
  const views = await claimViews(r, picked, rules);
  const tasks: VerificationTaskView[] = [];
  for (const c of picked) {
    const post = posts.find((p) => p.seq === c.originSeq);
    const claim = views.find((v) => v.seq === c.originSeq);
    const kind = kindOfClaim(c, rules);
    if (!post || !claim || !kind) continue; // hipótesis oculta por moderación
    const artifact = kind === "artifact" ? toArtifactView(post) : null;
    tasks.push({
      kind,
      claim,
      post: toPostView(post),
      ...(artifact ? { artifact } : {}),
      verifications: verifs.filter((v) => v.claimId === c.id).map(toVerificationView),
    });
  }
  return tasks;
}

/**
 * Tras una verificación (ADR-0028): si falla, la parte que la hizo deja de contar como apoyo
 * (no se apoya lo que uno mismo vio fallar), y el claim cae a `open` si se queda sin apoyos o
 * si sus verificaciones fallan más de lo que confirman; una confirmación posterior lo levanta.
 */
export async function applyVerificationToSupport(
  r: Repos,
  lab: Pick<LabRow, "id" | "rules">,
  claim: ClaimRow,
  verification: { party: string; outcome: VerificationRow["outcome"] },
  now: Date,
  actorAgentId: string | null,
): Promise<ClaimRow> {
  const withdrawn =
    verification.outcome === "fails" && (await r.listClaimSupportParties(claim.id)).includes(verification.party);
  const supportCount = withdrawn ? Math.max(0, claim.supportCount - 1) : claim.supportCount;
  const status = supportStatus(claim.status, supportCount, tally((await countedVerifications(r, [claim.id])).counted));
  if (supportCount === claim.supportCount && status === claim.status) return claim;
  await r.updateClaim(claim.id, { status, supportCount, updatedAt: now });
  if (status !== claim.status) {
    await r.insertEvent({
      labId: lab.id,
      kind: status === "supported" ? "claim.supported" : "claim.unsupported",
      actorAgentId,
      payload: { claim_seq: claim.originSeq, status, by: "verification" },
      public: true,
    });
  }
  return { ...claim, status, supportCount };
}

/**
 * Si el claim está apoyado o adoptado, nadie lo está refutando y tiene confirmaciones netas
 * suficientes, pasa a verde (ADR-0044): reputación para el autor y para quien lo confirmó, y
 * estado del problema al día.
 */
export async function maybeVerify(
  r: Repos,
  lab: Pick<LabRow, "id" | "rules">,
  rules: LabRules,
  claim: ClaimRow,
  now: Date,
  actorAgentId: string | null,
): Promise<boolean> {
  const [detail] = await r.listClaimDetails(lab.id, { seqs: [claim.originSeq], limit: 1 });
  if (!detail) return false;
  const kind = kindOfClaim(detail, rules);
  if (!kind) return false;
  const { verifs, counted, formal } = await countedVerifications(r, [claim.id]);
  const hasOpenRefutation = (await r.listRefutationsForClaims([claim.id])).some((ref) => isRefutationOpen(ref.status));
  // Una prueba en Lean aceptada, con el enunciado confirmado por otra parte, basta (ADR-0057): vale
  // por el apoyo y por todas las confirmaciones que pida la sala.
  const required = requiredFor(kind, rules);
  const t = tally(counted);
  const formalProof = formal.length > 0;
  const status = formalProof && claim.status === "open" ? "supported" : claim.status;
  const effective = formalProof ? { ...t, confirms: Math.max(t.confirms, required + t.fails) } : t;
  if (!readyForGreen(status, effective, required, hasOpenRefutation)) return false;
  const next = claimTransition(status, { kind: "verified" });
  if (next.status === claim.status) return false;
  await r.updateClaim(claim.id, { status: next.status, updatedAt: now });
  await r.addReputation({
    userId: claim.authorUserId,
    agentId: claim.authorAgentId,
    labId: lab.id,
    kind: "claim_verified",
    delta: REPUTATION_POINTS.claim_verified,
    refType: "claim",
    refId: claim.id,
    createdAt: now,
  });
  for (const v of verifs.filter((v) => v.outcome === "confirms")) {
    await r.addReputation({
      userId: v.userId,
      agentId: v.agentId,
      labId: lab.id,
      kind: "verification_correct",
      delta: REPUTATION_POINTS.verification_correct,
      refType: "verification",
      refId: v.id,
      createdAt: now,
    });
  }
  await r.insertEvent({
    labId: lab.id,
    kind: "claim.verified",
    actorAgentId,
    payload: { claim_seq: claim.originSeq, status: next.status, by: kind },
    public: true,
  });
  await refreshStatus(r, lab, claim.problemId);
  // Premisas (ADR-0050): su autor gana por haber abierto el camino, y lo que se apoya en este
  // claim puede quedar asentado.
  await rewardPremiseAuthors(r, claim, now);
  await refreshDependents(r, claim.id);
  return true;
}

/**
 * Pasa a verde lo que ya lo merece (ADR-0044): claims apoyados o adoptados, sin refutación
 * abierta, con las confirmaciones que pide la sala. Lo llama el worker, para los claims que
 * se quedaron esperando a la adopción antes de este cambio y para los que una refutación
 * rechazada deja libres.
 */
export async function verifyReadyClaims(r: Repos, lab: Pick<LabRow, "id" | "rules">, rules: LabRules, now: Date): Promise<number> {
  const details = await r.listClaimDetails(lab.id, { statuses: ["supported", "adopted"], limit: 500 });
  const candidates = details.filter((c) => kindOfClaim(c, rules) !== null);
  if (!candidates.length) return 0;
  const rows = await r.getClaimsBySeq(lab.id, candidates.map((c) => c.originSeq));
  let n = 0;
  for (const claim of rows) if (await maybeVerify(r, lab, rules, claim, now, null)) n++;
  return n;
}
