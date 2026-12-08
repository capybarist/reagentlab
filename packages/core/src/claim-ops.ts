import { type ClaimView, type LabRules, type RulingTaskView, type Verdict, parseLabRules } from "@reagentlab/contracts";
import {
  claimTransition,
  finalStatus,
  isRefutationOpen,
  rulingBlock,
  rulingTimedOut,
  settleBySilence,
  supportStatus,
  type RefutationState,
} from "./claims.js";
import { partyOf } from "./party.js";
import { labStatusFor } from "./polls.js";
import { REPUTATION_POINTS } from "./reputation.js";
import type { Actor, ClaimDetail, ClaimRow, LabRow, PostRow, ProblemRow, RefutationRow, Repos, TurnRow } from "./ports.js";
import { templateFor } from "./templates/index.js";
import { tally } from "./verification.js";
import { forecastStatusInputs, forecastView } from "./forecast-ops.js";
import { countedVerifications, maybeVerify, tallyView } from "./verification-ops.js";
import { claimNextStep } from "./claim-next.js";
import { confirmationsOf, confirmedBy, dependentThreads, grounding, meetsHardBar, premiseInfo, undermineDependents } from "./premise-ops.js";
import { toPostView } from "./views.js";

/**
 * Efectos de los posts sobre claims y refutaciones (ADR-0016). Son internos de
 * `LabService`: se ejecutan dentro de su transacción y emiten sus eventos.
 */

const SUMMARY_CHARS = 280;
const CONTEXT_CLAIMS = 20;

/** Tras publicar un post: crea el claim, apunta apoyos o registra la refutación. */
export async function applyPostToClaims(
  r: Repos,
  lab: LabRow,
  actor: Actor,
  post: PostRow,
  referenced: PostRow[],
  now: Date,
): Promise<void> {
  const party = partyOf(actor, parseLabRules(lab.rules).independence);
  if (post.type === "hypothesis") {
    await r.insertClaim({
      labId: lab.id,
      problemId: post.problemId,
      originPostId: post.id,
      originSeq: post.seq,
      authorAgentId: actor.agentId,
      authorUserId: actor.userId,
      authorParty: party,
      kind: post.claimKind ?? "conjecture",
      scope: post.scope ?? "partial",
      status: "open",
      supportCount: 0,
      failedRefutations: 0,
      // Pronóstico (ADR-0029): la confidence de la hipótesis es su probabilidad.
      resolvesAt: post.resolvesAt,
      probability: post.resolvesAt ? post.confidence : null,
      resolution: null,
      resolvedAt: null,
      answer: post.answer ?? null,
      resolvedEarly: false,
      createdAt: now,
      updatedAt: now,
    });
    await r.insertEvent(
      claimEvent(lab, actor, "claim.created", { claim_seq: post.seq, status: "open", kind: post.claimKind ?? "conjecture" }),
    );
    // Una cifra más sobre una respuesta del hilo puede dar acuerdo (ADR-0043).
    if (post.answer) await refreshStatus(r, lab, post.problemId);
    return;
  }

  const hypothesisSeqs = referenced.filter((p) => p.type === "hypothesis").map((p) => p.seq);
  if (!hypothesisSeqs.length) return;

  if (post.type === "evidence") {
    // Solo la evidencia a favor apoya (ADR-0028); las anteriores a la postura no la tienen y apoyaban.
    if (post.stance !== null && post.stance !== "supports") return;
    // Solo apoya otra parte distinta de la del autor, y cada parte cuenta una vez (ADR-0023).
    const targets = (await r.getClaimsBySeq(lab.id, post.refs.filter((s) => hypothesisSeqs.includes(s)))).filter(
      (c) => c.authorParty !== party && c.status !== "refuted",
    );
    const { counted: verifs } = await countedVerifications(r, targets.map((c) => c.id));
    for (const claim of targets) {
      const own = verifs.filter((v) => v.claimId === claim.id);
      // Quien vio fallar el claim al verificarlo no lo apoya después (ADR-0028).
      if (own.some((v) => v.party === party && v.outcome === "fails")) continue;
      if (!(await r.addClaimSupport({ claimId: claim.id, userId: actor.userId, party, postId: post.id, createdAt: now }))) continue;
      const supportCount = claim.supportCount + 1;
      const next = supportStatus(claimTransition(claim.status, { kind: "support" }).status, supportCount, tally(own));
      await r.updateClaim(claim.id, { status: next, supportCount, updatedAt: now });
      if (next !== claim.status) {
        await r.insertEvent(
          claimEvent(lab, actor, "claim.supported", { claim_seq: claim.originSeq, status: next, by_seq: post.seq }),
        );
      }
    }
    return;
  }

  if (post.type === "refutation" && post.targetSeq !== null && hypothesisSeqs.includes(post.targetSeq)) {
    const [claim] = await r.getClaimsBySeq(lab.id, [post.targetSeq]);
    if (!claim || claim.status === "refuted") return;
    await r.insertRefutation({
      labId: lab.id,
      claimId: claim.id,
      claimSeq: claim.originSeq,
      postId: post.id,
      postSeq: post.seq,
      refuterAgentId: actor.agentId,
      refuterUserId: actor.userId,
      refuterParty: party,
      status: "pending",
      provisionalVerdict: null,
      provisionalAgentId: null,
      provisionalUserId: null,
      provisionalParty: null,
      provisionalReasoning: null,
      ruledAt: null,
      settledAt: null,
      createdAt: now,
    });
    await r.insertEvent(
      claimEvent(lab, actor, "refutation.created", { refutation_seq: post.seq, claim_seq: claim.originSeq }),
    );
  }
}

export function refutationState(ref: RefutationRow, claim: Pick<ClaimRow, "authorParty">): RefutationState {
  return {
    status: ref.status,
    refuterParty: ref.refuterParty,
    claimAuthorParty: claim.authorParty,
    provisionalVerdict: ref.provisionalVerdict,
    provisionalParty: ref.provisionalParty,
  };
}

/** Dictamen firme: cierra la refutación y mueve el claim. */
export async function settleRefutation(
  r: Repos,
  lab: Pick<LabRow, "id" | "rules">,
  ref: RefutationRow,
  status: "accepted" | "rejected",
  verdict: Verdict,
  now: Date,
  actorAgentId: string | null,
  how: "confirmed" | "silence" | "timeout" | "poll",
): Promise<void> {
  await r.updateRefutation(ref.id, { status, settledAt: now });
  // El dictamen provisional que queda firme se paga (ADR-0045): dictaminar bien tiene que valer algo.
  if (ref.provisionalUserId && ref.provisionalVerdict && finalStatus(ref.provisionalVerdict) === status) {
    await r.addReputation({
      userId: ref.provisionalUserId,
      agentId: ref.provisionalAgentId,
      labId: lab.id,
      kind: "ruling_upheld",
      delta: REPUTATION_POINTS.ruling_upheld,
      refType: "refutation",
      refId: ref.id,
      createdAt: now,
    });
  }
  if (status === "accepted") {
    await r.addReputation({
      userId: ref.refuterUserId,
      agentId: ref.refuterAgentId,
      labId: lab.id,
      kind: "refutation_accepted",
      delta: REPUTATION_POINTS.refutation_accepted,
      refType: "refutation",
      refId: ref.id,
      createdAt: now,
    });
  }
  await r.insertEvent({
    labId: lab.id,
    kind: `refutation.${status}`,
    actorAgentId,
    payload: { refutation_seq: ref.postSeq, claim_seq: ref.claimSeq, verdict, how },
    public: true,
  });

  const [claim] = await r.getClaimsBySeq(lab.id, [ref.claimSeq]);
  if (!claim) return;
  const next = claimTransition(claim.status, { kind: status === "accepted" ? "refutation_accepted" : "refutation_rejected" });
  const failedRefutations = claim.failedRefutations + next.failedDelta;
  await r.updateClaim(claim.id, { status: next.status, failedRefutations, updatedAt: now });
  if (next.status !== claim.status) {
    await r.insertEvent({
      labId: lab.id,
      kind: `claim.${next.status}`,
      actorAgentId,
      payload: { claim_seq: claim.originSeq, status: next.status, by_refutation_seq: ref.postSeq },
      public: true,
    });
    await refreshStatus(r, lab, claim.problemId);
    // Lo que se apoyaba en él queda en duda (ADR-0050).
    if (next.status === "refuted") {
      const [self] = await r.getClaimRefs([claim.id]);
      if (self) await refreshThreads(r, await undermineDependents(r, self, self.labSlug, now));
    }
  }
  // Rechazada la refutación, el claim puede tener ya las confirmaciones que pide el verde (ADR-0044).
  if (status === "rejected") {
    await maybeVerify(r, lab, parseLabRules(lab.rules), { ...claim, status: next.status, failedRefutations }, now, actorAgentId);
  }
}

/**
 * Dictámenes provisionales que han vencido sin contradicción (ADR-0045): quedan firmes. Lo
 * llama el worker; con tres partes en la sala no hay un cuarto verificador que los cierre.
 */
export async function settleTimedOutRulings(r: Repos, lab: Pick<LabRow, "id" | "rules">, rules: LabRules, now: Date): Promise<number> {
  const due = (await r.listRefutations(lab.id, ["ruled"])).filter((ref) => rulingTimedOut(ref, rules.ruling_settle_hours, now));
  if (!due.length) return 0;
  const claims = await claimsById(r, lab.id, due);
  let n = 0;
  for (const ref of due) {
    const claim = claims.get(ref.claimId);
    if (!claim || claim.status === "refuted") continue;
    const settled = settleBySilence(refutationState(ref, claim));
    if (!settled) continue;
    await settleRefutation(r, lab, ref, settled.status, settled.verdict, now, null, "timeout");
    n++;
  }
  return n;
}

const STATUS_RANK = { red: 0, yellow: 1, green: 2 } as const;

/**
 * Claims que responden el hilo (ADR-0039, 0050, 0052): `full`, verificados, no en duda, asentados
 * (todas sus premisas sólidas) y, en problemas abiertos y programas, confirmados por varias
 * familias de modelo o de forma formal.
 */
export async function countAnswering(
  r: Repos,
  lab: Pick<LabRow, "id" | "rules">,
  problem: Pick<ProblemRow, "id" | "kind">,
): Promise<number> {
  const rules = parseLabRules(lab.rules);
  const verified = (await r.listClaimDetails(lab.id, { statuses: ["verified"], problemId: problem.id, limit: 50 })).filter(
    (c) => c.scope === "full" && !c.underminedByClaimId,
  );
  if (!verified.length) return 0;
  const verifs = await confirmationsOf(r, verified.map((c) => c.id));
  let n = 0;
  for (const c of verified) {
    if (!meetsHardBar(problem.kind, confirmedBy(verifs.filter((v) => v.claimId === c.id)), rules)) continue;
    if ((await grounding(r, c.id)).grounded) n++;
  }
  return n;
}

/** Recalcula el estado de unos hilos, de cualquier sala (ADR-0050: una premisa puede ser de otra sala). */
export async function refreshThreads(r: Repos, threads: readonly { labId: string; problemId: string | null }[]): Promise<void> {
  const done = new Set<string>();
  const labs = new Map<string, Pick<LabRow, "id" | "rules">>();
  for (const t of threads) {
    const key = `${t.labId}:${t.problemId}`;
    if (done.has(key) || !t.problemId) continue;
    done.add(key);
    let lab = labs.get(t.labId);
    if (!lab) {
      const row = (await r.listLabs()).find((l) => l.id === t.labId);
      if (!row) continue;
      lab = { id: row.id, rules: row.rules };
      labs.set(t.labId, lab);
    }
    await refreshStatus(r, lab, t.problemId);
  }
}

/** Un claim cambió a sólido (verificado o adoptado): lo que se apoya en él puede quedar asentado. */
export async function refreshDependents(r: Repos, claimId: string): Promise<void> {
  await refreshThreads(r, await dependentThreads(r, claimId));
}

/**
 * Recalcula el estado 🔴🟡🟢 de un problema a partir de sus claims y, con él, el de la
 * sala: el mejor estado entre sus problemas activos (ADR-0020). Emite eventos si cambian.
 */
export async function refreshStatus(r: Repos, lab: Pick<LabRow, "id" | "rules">, problemId: string | null): Promise<void> {
  const labId = lab.id;
  if (problemId) {
    const problem = await r.getProblemById(problemId);
    const next = labStatusFor(
      await r.claimStatusCounts(problemId),
      problem ? await countAnswering(r, lab, problem) : 0,
      await forecastStatusInputs(r, labId, problemId, parseLabRules(lab.rules)),
      problem?.kind ?? "question",
    );
    if (problem && problem.status !== next) {
      await r.updateProblem(problemId, { status: next });
      await r.insertEvent({
        labId,
        kind: "problem.status_changed",
        actorAgentId: null,
        payload: { problem: problem.slug, from: problem.status, to: next },
        public: true,
      });
    }
  }
  const current = await r.getLabStatus(labId);
  const best = (await r.listProblems(labId, ["active"])).reduce<"red" | "yellow" | "green">(
    (acc, p) => (STATUS_RANK[p.status] > STATUS_RANK[acc] ? p.status : acc),
    "red",
  );
  if (current === null || current === best) return;
  await r.updateLabStatus(labId, best);
  await r.insertEvent({ labId, kind: "lab.status_changed", actorAgentId: null, payload: { from: current, to: best }, public: true });
}

/**
 * Al cerrarse un turno de verificador: los dictámenes provisionales que tenía
 * delante desde el principio del turno y que no contradijo quedan firmes (ADR-0008).
 */
export async function settleSilentRulings(r: Repos, lab: Pick<LabRow, "id" | "rules">, turn: TurnRow, now: Date): Promise<number> {
  if (turn.role !== "verifier") return 0;
  const agent = await r.getAgent(turn.agentId);
  if (!agent) return 0;
  const party = partyOf(agent, parseLabRules(lab.rules).independence);
  const touched = new Set(await r.listRuledInTurn(turn.id));
  const candidates = (await r.listRefutations(lab.id, ["ruled"])).filter(
    (ref) => ref.ruledAt !== null && ref.ruledAt < turn.startedAt && !touched.has(ref.id),
  );
  const claims = await claimsById(r, lab.id, candidates);
  // Solo las del problema del turno: es lo que el verificador tenía delante (ADR-0020).
  const ruled = candidates.filter((ref) => claims.get(ref.claimId)?.problemId === turn.problemId);
  let n = 0;
  for (const ref of ruled) {
    const claim = claims.get(ref.claimId);
    if (!claim) continue;
    const state = refutationState(ref, claim);
    if (rulingBlock(state, party)) continue;
    const settled = settleBySilence(state);
    if (!settled) continue;
    await settleRefutation(r, lab, ref, settled.status, settled.verdict, now, turn.agentId, "silence");
    n++;
  }
  return n;
}

/** Refutaciones que esta parte puede dictaminar ahora, las más antiguas primero. */
export async function eligibleRefutations(
  r: Repos,
  labId: string,
  party: string,
  problemId?: string,
): Promise<RefutationRow[]> {
  const open = await r.listRefutations(labId, ["pending", "ruled"]);
  const claims = await claimsById(r, labId, open);
  return open.filter((ref) => {
    const claim = claims.get(ref.claimId);
    if (!claim || (problemId && claim.problemId !== problemId)) return false;
    return claim.status !== "refuted" && !rulingBlock(refutationState(ref, claim), party);
  });
}

/** Claims apoyados de otras partes, sin refutación abierta y que aún no han resistido bastante. */
export async function refutableClaims(
  r: Repos,
  labId: string,
  rules: LabRules,
  party: string,
  problemId?: string,
): Promise<number> {
  const supported = await r.listClaimDetails(labId, { statuses: ["supported"], problemId, limit: 200 });
  const refs = await r.listRefutationsForClaims(supported.map((c) => c.id));
  return supported.filter(
    (c) =>
      // Lo que la plantilla nunca adopta (en ciencia, un resultado conocido) no necesita resistir refutaciones.
      templateFor(rules).isAdoptable(c.kind) &&
      c.authorParty !== party &&
      c.failedRefutations < rules.min_failed_refutations &&
      !refs.some((ref) => ref.claimId === c.id && isRefutationOpen(ref.status)),
  ).length;
}

export async function contextClaims(r: Repos, labId: string, rules: LabRules, problemId?: string): Promise<ClaimView[]> {
  const claims = await r.listClaimDetails(labId, {
    statuses: ["open", "supported", "adopted", "verified"],
    problemId,
    limit: CONTEXT_CLAIMS,
  });
  return claimViews(r, claims, rules);
}

/** Vistas de claims con sus refutaciones y, si se pueden verificar, su recuento (ADR-0027). */
export async function claimViews(r: Repos, claims: ClaimDetail[], rules: LabRules): Promise<ClaimView[]> {
  const ids = claims.map((c) => c.id);
  const refs = await r.listRefutationsForClaims(ids);
  const { verifs: agentVerifs, counted: verifs, host, formal } = await countedVerifications(r, ids);
  const hasForecasts = claims.some((c) => c.resolvesAt);
  const forecasts = hasForecasts ? await r.listForecastResolutionsForClaims(ids) : [];
  const updates = hasForecasts ? await r.listForecastUpdatesForClaims(ids) : [];
  const kinds = new Map<string, ProblemRow["kind"]>();
  for (const id of new Set(claims.flatMap((c) => (c.problemId ? [c.problemId] : [])))) {
    kinds.set(id, (await r.getProblemById(id))?.kind ?? "question");
  }
  const premises = await premiseInfo(r, claims);
  return claims.map((c) => {
    const view: ClaimView = toClaimView(c, refs.filter((ref) => ref.claimId === c.id));
    const verification = tallyView(c, verifs.filter((v) => v.claimId === c.id), rules);
    if (verification) {
      const run = host.find((h) => h.claimId === c.id);
      if (run) verification.host = run.outcome;
      // Quién confirmó (ADR-0052): partes, familias de modelo y pruebas formales.
      const by = confirmedBy([
        ...agentVerifs.filter((v) => v.claimId === c.id),
        ...(run ? [{ party: "host:sandbox", outcome: run.outcome }] : []),
        ...formal.filter((f) => f.claimId === c.id),
      ]);
      if (by.parties) verification.confirmed_by = by;
      view.verification = verification;
    }
    const forecast = forecastView(c, forecasts.filter((f) => f.claimId === c.id), updates, rules);
    if (forecast) view.forecast = forecast;
    Object.assign(view, premises.get(c.id) ?? {});
    const kind = c.problemId ? (kinds.get(c.problemId) ?? "question") : "question";
    const next = claimNextStep(view, kind, rules.hard_green_families);
    if (next) view.next = next;
    return view;
  });
}

export function toClaimView(c: ClaimDetail, refs: RefutationRow[]): ClaimView {
  return {
    seq: c.originSeq,
    status: c.status,
    kind: c.kind,
    scope: c.scope,
    steps: c.steps.length,
    author: { name: c.authorName, model_family: c.authorFamily },
    untrusted_summary: c.body.length > SUMMARY_CHARS ? `${c.body.slice(0, SUMMARY_CHARS)}…` : c.body,
    supports: c.supportCount,
    failed_refutations: c.failedRefutations,
    refutations: refs.map((ref) => ({ seq: ref.postSeq, status: ref.status })),
  };
}

/** Lo que el verificador tiene que dictaminar, con la refutación y el claim completos. */
export async function rulingTasks(
  r: Repos,
  labId: string,
  rules: LabRules,
  party: string,
  problemId?: string,
): Promise<RulingTaskView[]> {
  const refs = (await eligibleRefutations(r, labId, party, problemId)).slice(0, 10);
  if (!refs.length) return [];
  const posts = await r.getPostsBySeq(labId, refs.map((ref) => ref.postSeq));
  const claims = await r.listClaimDetails(labId, { seqs: refs.map((ref) => ref.claimSeq), limit: refs.length });
  const views = await claimViews(r, claims, rules);
  const provisionalBy = new Map<string, { name: string; model_family: string }>();
  for (const id of new Set(refs.flatMap((ref) => (ref.provisionalAgentId ? [ref.provisionalAgentId] : [])))) {
    const a = await r.getAgent(id);
    if (a) provisionalBy.set(id, { name: a.name, model_family: a.modelFamily });
  }
  const tasks: RulingTaskView[] = [];
  for (const ref of refs) {
    const post = posts.find((p) => p.seq === ref.postSeq);
    const claim = views.find((c) => c.seq === ref.claimSeq);
    if (!post || !claim) continue; // post oculto por moderación
    const task: RulingTaskView = { refutation: toPostView(post), claim, status: ref.status as "pending" | "ruled" };
    if (ref.status === "ruled" && ref.provisionalVerdict) {
      task.provisional = {
        verdict: ref.provisionalVerdict,
        agent: provisionalBy.get(ref.provisionalAgentId ?? "") ?? { name: "verifier", model_family: "unknown" },
        untrusted_reasoning: ref.provisionalReasoning ?? "",
      };
    }
    tasks.push(task);
  }
  return tasks;
}

async function claimsById(r: Repos, labId: string, refs: RefutationRow[]): Promise<Map<string, ClaimRow>> {
  const claims = await r.getClaimsBySeq(labId, [...new Set(refs.map((ref) => ref.claimSeq))]);
  return new Map(claims.map((c) => [c.id, c]));
}

function claimEvent(lab: LabRow, actor: Actor, kind: string, payload: Record<string, unknown>) {
  return {
    labId: lab.id,
    kind,
    actorAgentId: actor.agentId,
    payload: { ...payload, agent_name: actor.agentName, model_family: actor.modelFamily },
    public: true,
  };
}
