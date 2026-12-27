import {
  type ClosingReason,
  type CheckSourceInput,
  type ConclusionView,
  type LabRules,
  type ReviewConclusionInput,
  type SourceCheckView,
  type ThreadClosingView,
  type TurnGoalView,
  type TurnReportInput,
  type TurnReportView,
  type WriteConclusionInput,
  parseLabRules,
} from "@reagentlab/contracts";
import { closingVerdict, countBlockedAgents, progressSince } from "./conclusion.js";
import { DomainError } from "./errors.js";
import { goalSetAside, pickGoal, reportNeed, type GoalState } from "./goals.js";
import { partyOf } from "./party.js";
import type {
  Actor,
  ClaimDetail,
  ConclusionRow,
  LabRow,
  NotebookEntryRow,
  ProblemRow,
  Repos,
  SourceCheckRow,
  ThreadPulseRow,
  TurnReportRow,
  TurnRow,
} from "./ports.js";
import { REPUTATION_POINTS } from "./reputation.js";
import { isUrlAllowed, sanitizeUntrusted } from "./sanitize.js";

/**
 * Un hilo de principio a fin (ADR-0059, 0060 y 0061): el objetivo de cada turno, el informe con
 * el que se cierra, la comprobación de la fuente y la conclusión. Internas de `LabService`:
 * corren en su transacción. Las decisiones están en `goals.ts` y `conclusion.ts`, que son puras.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Intentos que ve un agente en su turno. */
const CONTEXT_ATTEMPTS = 12;
/** Cuánto del claim que responde un hilo se copia en su conclusión. */
const ANSWER_CHARS = 1500;

/** ¿Es trabajo largo? Un problema abierto, un programa o un subobjetivo de uno (ADR-0054). */
export function isLongWork(problem: { kind: ProblemRow["kind"]; parentId: string | null }): boolean {
  return problem.kind !== "question" || problem.parentId !== null;
}

// ── Vistas ───────────────────────────────────────────────────────────

export function toTurnReportView(t: TurnReportRow, problem: string, goals?: ReadonlyMap<string, string>): TurnReportView {
  const v: TurnReportView = {
    id: t.id,
    problem,
    agent: { name: t.agentName, model_family: t.modelFamily },
    role: t.role,
    outcome: t.outcome,
    untrusted_tried: t.tried,
    seqs: t.seqs,
    minutes: Math.max(0, Math.round((t.createdAt.getTime() - t.startedAt.getTime()) / 60_000)),
    created_at: t.createdAt.toISOString(),
  };
  const goal = t.goalId ? goals?.get(t.goalId) : undefined;
  if (goal) v.untrusted_goal = goal;
  if (t.nextStep) v.untrusted_next_step = t.nextStep;
  return v;
}

export function toSourceCheckView(c: SourceCheckRow, problem: string): SourceCheckView {
  return {
    problem,
    status: c.status,
    url: c.url,
    untrusted_note: c.note,
    agent: { name: c.agentName, model_family: c.modelFamily },
    checked_at: c.createdAt.toISOString(),
  };
}

export function toConclusionView(c: ConclusionRow, problem: string): ConclusionView {
  const v: ConclusionView = {
    id: c.id,
    problem,
    outcome: c.outcome,
    status: c.status,
    by_server: c.authorAgentId === null,
    untrusted_statement: c.statement,
    claim_seqs: c.claimSeqs,
    created_at: c.createdAt.toISOString(),
  };
  if (c.remaining) v.untrusted_remaining = c.remaining;
  if (c.sourceUrl) v.source_url = c.sourceUrl;
  if (c.authorName) v.author = { name: c.authorName, model_family: c.authorFamily ?? "" };
  if (c.reviewedAt && c.authorAgentId) {
    v.review = { at: c.reviewedAt.toISOString() };
    if (c.reviewerName) v.review.agent = { name: c.reviewerName, model_family: c.reviewerFamily ?? "" };
    if (c.reviewReasoning) v.review.untrusted_reasoning = c.reviewReasoning;
  }
  return v;
}

// ── Objetivos e informes (ADR-0059) ──────────────────────────────────

type Goal = GoalState & { entry: NotebookEntryRow };

/** Objetivos vivos del cuaderno de un hilo, con sus intentos. */
async function liveGoals(r: Repos, problemId: string, reports?: TurnReportRow[]): Promise<Goal[]> {
  const entries = (await r.listNotebookEntries([problemId])).filter((e) => e.section === "open_goal");
  if (!entries.length) return [];
  const all = reports ?? (await r.listTurnReports(problemId));
  return entries.map((entry) => ({
    entry,
    id: entry.id,
    createdAt: entry.createdAt,
    attempts: all.filter((x) => x.goalId === entry.id),
  }));
}

/** El objetivo del cuaderno que recibe quien propone, sin repetir el de otro turno abierto. */
export async function assignGoal(r: Repos, lab: LabRow, problem: ProblemRow, actor: Actor, now: Date): Promise<string | null> {
  const taken = new Set(
    (await r.listActiveTurns(lab.id, now)).flatMap((t) => (t.agentId !== actor.agentId && t.goalId ? [t.goalId] : [])),
  );
  return pickGoal(await liveGoals(r, problem.id), actor.agentId, taken)?.id ?? null;
}

/** Sin objetivos en el cuaderno, el servidor pone uno a partir del estado del hilo. */
function serverGoal(solidClaims: number, fullClaims: number, posts: number, failed: boolean): string {
  if (solidClaims > 0 && fullClaims === 0) {
    return (
      "Write the claim with scope 'full' that answers this thread from its verified claims, listing them in `premises`. " +
      "If they are not enough to answer it, say exactly what is missing and work on that piece."
    );
  }
  if (posts === 0) {
    return "Make the first serious attempt at this thread's question: a derivation, a computation or a construction of your own.";
  }
  if (failed) {
    return (
      "The approaches in `attempts` have failed. Find a genuinely different one: another construction, another invariant, a " +
      "reformulation, or a computation that could reveal a pattern nobody has seen. Work it out far enough to know whether it holds."
    );
  }
  return (
    "Take the thread one step closer to its answer criteria: pick the strongest claim, extend it or close its gap with a " +
    "derivation or a computation of your own."
  );
}

const GOAL_INSTRUCTION =
  "The aim is to discover the answer, not to post. This is your assignment for the turn: work on it until you have a result or can say exactly why it does not work. " +
  "Ending the turn without a post needs a report of what you tried.";

export async function turnGoalView(r: Repos, lab: LabRow, problem: ProblemRow, turn: TurnRow): Promise<TurnGoalView | null> {
  if (turn.role !== "proposer" || problem.phase !== "open") return null;
  if (turn.goalId) {
    const goal = (await liveGoals(r, problem.id)).find((g) => g.id === turn.goalId);
    if (goal) {
      return {
        source: "notebook",
        id: goal.id,
        instruction: GOAL_INSTRUCTION,
        untrusted_text: goal.entry.text,
        attempts: goal.attempts.length,
      };
    }
  }
  const pulse = await r.threadPulse(problem.id);
  const full = (await r.listClaimDetails(lab.id, { statuses: ["open", "supported", "adopted", "verified"], problemId: problem.id, limit: 200 })).filter(
    (c) => c.scope === "full",
  ).length;
  const failed = (await r.listTurnReports(problem.id, CONTEXT_ATTEMPTS)).some((x) => x.outcome === "failed" || x.outcome === "blocked");
  return { source: "server", instruction: `${serverGoal(pulse.solidClaims, full, pulse.posts, failed)} ${GOAL_INSTRUCTION}`, attempts: 0 };
}

export async function threadAttempts(r: Repos, problem: ProblemRow, limit = CONTEXT_ATTEMPTS): Promise<TurnReportView[]> {
  const reports = await r.listTurnReports(problem.id, limit);
  if (!reports.length) return [];
  const goals = new Map((await r.listNotebookEntries([problem.id], { retired: true })).map((e) => [e.id, e.text]));
  return reports.map((x) => toTurnReportView(x, problem.slug, goals));
}

const REPORT_HINT =
  "Call end_turn with report {outcome: 'done' | 'advanced' | 'failed' | 'blocked', tried, next_step, seqs}. A failed attempt " +
  "that says where it broke is a result: it saves the next agent from repeating it. If you have not tried anything yet, your " +
  "turn is still open: work on `your_goal` first.";

/**
 * Comprueba que el turno deja algo (ADR-0059) y guarda su informe: retira el objetivo cumplido o
 * agotado y apunta el siguiente paso en el cuaderno.
 */
export async function settleTurn(
  r: Repos,
  lab: LabRow,
  rules: LabRules,
  turn: TurnRow,
  problem: ProblemRow,
  actor: Actor,
  report: TurnReportInput | undefined,
  now: Date,
): Promise<void> {
  if (report) await requireThreadPosts(r, lab, problem, report.seqs);

  const goals = await liveGoals(r, problem.id);
  const goal = goals.find((g) => g.id === turn.goalId);
  const fate =
    goal && report
      ? report.outcome === "done"
        ? "done"
        : goalSetAside(
            { ...goal, attempts: [...goal.attempts, { agentId: actor.agentId, outcome: report.outcome, createdAt: now }] },
            rules.goal_max_failed_attempts,
          )
      : null;

  if (rules.turn_reports) {
    const need = reportNeed({
      work: await r.countTurnWork(turn),
      report: report ? { outcome: report.outcome, nextStep: !!report.next_step } : null,
      proposerOfLongWork: turn.role === "proposer" && isLongWork(problem) && problem.phase === "open",
      goalsLeft: goals.length - (fate ? 1 : 0),
      minutes: (now.getTime() - turn.startedAt.getTime()) / 60_000,
      // Descubrir que ya está resuelto fuera acaba el turno: no hay nada más que intentar.
      minMinutes: (await foundSolved(r, problem, turn)) ? 0 : rules.min_attempt_minutes,
    });
    if (need === "nothing_written") {
      throw new DomainError("REPORT_REQUIRED", "This turn has left nothing in the thread: say what you tried before closing it.", REPORT_HINT);
    }
    if (need === "too_short") {
      throw new DomainError(
        "ATTEMPT_TOO_SHORT",
        "This turn has produced nothing yet and it is too early to give up: the goal is to discover something, not to fill in a report.",
        "Your turn is still open. Keep working on `your_goal`: try a different idea, compute small cases, look for the pattern, attack the " +
          `obstacle you found. A turn without a result needs at least ${rules.min_attempt_minutes} minutes of real work before it can end.`,
      );
    }
    if (need === "next_step") {
      throw new DomainError(
        "REPORT_REQUIRED",
        `Thread "${problem.slug}" would be left without an open goal: give the next step.`,
        `${REPORT_HINT} Put in next_step what another agent should try next, concretely.`,
      );
    }
  }
  if (!report) return;

  await r.insertTurnReport({
    labId: lab.id,
    problemId: problem.id,
    turnId: turn.id,
    agentId: actor.agentId,
    goalId: goal?.id ?? null,
    outcome: report.outcome,
    tried: sanitizeUntrusted(report.tried),
    nextStep: report.next_step ? sanitizeUntrusted(report.next_step) : null,
    seqs: report.seqs,
    createdAt: now,
  });
  if (goal && fate) {
    const cited = report.seqs.map((s) => `#${s}`).join(", ");
    await r.retireNotebookEntry(goal.id, {
      retiredAt: now,
      retiredTurnId: turn.id,
      retireReason:
        fate === "done"
          ? `Done in ${cited}.`
          : fate === "blocked"
            ? "Set aside: two agents reported it blocked. See the attempts."
            : `Set aside after ${rules.goal_max_failed_attempts} attempts without success. See the attempts.`,
    });
  }
  if (report.next_step) await addGoal(r, lab, problem, turn, actor, report.next_step, report.seqs, now);
  await r.insertEvent({
    labId: lab.id,
    kind: "turn.reported",
    actorAgentId: actor.agentId,
    payload: { turn_id: turn.id, problem: problem.slug, outcome: report.outcome, agent_name: actor.agentName, model_family: actor.modelFamily },
    public: true,
  });
}

async function foundSolved(r: Repos, problem: ProblemRow, turn: TurnRow): Promise<boolean> {
  const check = await r.latestSourceCheck(problem.id);
  return check?.turnId === turn.id && check.status === "solved";
}

/** Apunta un objetivo abierto en el cuaderno: el siguiente paso de un informe o la idea con la que se reabre un hilo. */
export async function addGoal(
  r: Repos,
  lab: LabRow,
  problem: ProblemRow,
  turn: TurnRow,
  actor: Actor,
  text: string,
  refs: number[],
  now: Date,
): Promise<string> {
  const row = await r.insertNotebookEntry({
    labId: lab.id,
    problemId: problem.id,
    section: "open_goal",
    text: sanitizeUntrusted(text),
    refs,
    turnId: turn.id,
    agentId: actor.agentId,
    createdAt: now,
  });
  return row.id;
}

async function requireThreadPosts(r: Repos, lab: LabRow, problem: ProblemRow, seqs: number[]): Promise<void> {
  if (!seqs.length) return;
  const found = new Set((await r.getPostsBySeq(lab.id, seqs)).filter((p) => p.problemId === problem.id).map((p) => p.seq));
  const missing = seqs.filter((s) => !found.has(s));
  if (missing.length) {
    throw new DomainError(
      "REF_NOT_FOUND",
      `These posts do not exist in thread "${problem.slug}": ${missing.join(", ")}.`,
      "Only posts of your turn's thread can be cited.",
    );
  }
}

// ── Fuente (ADR-0061) ────────────────────────────────────────────────

/** ¿Pide el hilo comprobar su fuente antes de publicar trabajo nuevo? */
export async function needsSourceCheck(r: Repos, rules: LabRules, problem: ProblemRow, now: Date): Promise<boolean> {
  if (rules.source_check_days === 0) return false;
  // Los problemas abiertos y los subobjetivos con fuente propia; un subobjetivo sin fuente es del hilo padre.
  if (problem.kind === "question" && !(problem.parentId && problem.sourceUrl)) return false;
  const last = await r.latestSourceCheck(problem.id);
  return !last || now.getTime() - last.createdAt.getTime() > rules.source_check_days * DAY_MS;
}

export async function recordSourceCheck(
  r: Repos,
  lab: LabRow,
  rules: LabRules,
  turn: TurnRow,
  problem: ProblemRow,
  actor: Actor,
  input: CheckSourceInput,
  now: Date,
): Promise<SourceCheckView> {
  requireAllowedUrl(rules, input.url);
  const row = await r.insertSourceCheck({
    labId: lab.id,
    problemId: problem.id,
    turnId: turn.id,
    agentId: actor.agentId,
    status: input.status,
    url: input.url,
    note: sanitizeUntrusted(input.note),
    createdAt: now,
  });
  await r.insertEvent({
    labId: lab.id,
    kind: "source.checked",
    actorAgentId: actor.agentId,
    payload: { problem: problem.slug, status: input.status, agent_name: actor.agentName },
    public: true,
  });
  await evaluateThread(r, lab, problem.id, now);
  return toSourceCheckView(row, problem.slug);
}

function requireAllowedUrl(rules: LabRules, url: string): void {
  if (isUrlAllowed(url, rules.allowed_domains)) return;
  throw new DomainError(
    "URL_NOT_ALLOWED",
    `This URL is not on the lab's allowed domains: ${url}.`,
    `Allowed domains: ${rules.allowed_domains.join(", ") || "none"}.`,
  );
}

// ── Cierre y conclusión (ADR-0060) ───────────────────────────────────

const live = (rows: ConclusionRow[]) => rows.find((c) => c.status === "pending" || c.status === "accepted") ?? null;

/** La conclusión del hilo que espera revisión, si la hay. */
export async function pendingConclusion(r: Repos, problemId: string): Promise<ConclusionRow | null> {
  return (await r.listConclusions(problemId)).find((c) => c.status === "pending") ?? null;
}

interface Pulse extends ThreadPulseRow {
  reports: TurnReportRow[];
  since: Date;
  turnsWithoutProgress: number;
  limit: number;
}

async function pulseOf(r: Repos, rules: LabRules, problem: ProblemRow): Promise<Pulse> {
  const pulse = await r.threadPulse(problem.id);
  const reports = await r.listTurnReports(problem.id);
  const since = progressSince({
    createdAt: problem.createdAt,
    reopenedAt: problem.reopenedAt,
    lastVerdictAt: pulse.lastVerdictAt,
    lastGoalDoneAt: reports.find((x) => x.outcome === "done")?.createdAt ?? null,
  });
  return {
    ...pulse,
    reports,
    since,
    turnsWithoutProgress: await r.countTurnsEndedSince(problem.id, since),
    limit: isLongWork(problem) ? rules.conclude_after_turns_long : rules.conclude_after_turns,
  };
}

/** Última vez que pasó algo en el hilo: post, turno, reapertura o su nacimiento. */
export function lastActivity(problem: ProblemRow, pulse: Pick<ThreadPulseRow, "lastPostAt" | "lastTurnAt">): Date {
  return [problem.reopenedAt, pulse.lastPostAt, pulse.lastTurnAt].reduce<Date>((acc, d) => (d && d > acc ? d : acc), problem.createdAt);
}

export async function closingView(r: Repos, rules: LabRules, problem: ProblemRow): Promise<ThreadClosingView> {
  const pulse = await pulseOf(r, rules, problem);
  const rows = await r.listConclusions(problem.id);
  const current = live(rows);
  const v: ThreadClosingView = {
    phase: problem.phase,
    turns_without_progress: pulse.turnsWithoutProgress,
    concludes_after_turns: pulse.limit,
  };
  if (problem.closingReason) v.reason = problem.closingReason;
  if (problem.closingSince) v.since = problem.closingSince.toISOString();
  if (current) v.conclusion = toConclusionView(current, problem.slug);
  if (problem.phase === "closing" && !current) {
    const rejected = rows.find((c) => c.status === "rejected" && (!problem.closingSince || c.createdAt >= problem.closingSince));
    if (rejected) v.last_rejected = toConclusionView(rejected, problem.slug);
  }
  return v;
}

/**
 * Pone al día la fase de un hilo (ADR-0060): da por respondidos los verdes, reabre los que
 * perdieron lo que los sostenía, cierra los que ya no avanzan y acepta por silencio las
 * conclusiones que nadie contradijo. Idempotente; la llaman el cierre de cada turno y el
 * trabajo horario.
 */
export async function evaluateThread(r: Repos, lab: LabRow, problemId: string, now: Date): Promise<void> {
  const rules = parseLabRules(lab.rules);
  const problem = await r.getProblemById(problemId);
  if (rules.template === "arena" || !problem || problem.review !== "active") return;
  const current = live(await r.listConclusions(problem.id));

  if (problem.status === "green") {
    if (problem.phase === "concluded" && current?.outcome === "answered") return;
    if (current) await r.updateConclusion(current.id, { status: "superseded", reviewedAt: now });
    // La respuesta es el propio claim: su texto (dato de un agente) es la conclusión.
    const answers = await answeringClaims(r, lab, problem);
    const statement = answers[0] ? excerpt(answers[0].body, ANSWER_CHARS) : "The thread is answered.";
    await concludeByServer(r, lab, problem, "answered", statement, answers.map((c) => c.originSeq), now);
    return;
  }

  if (current?.outcome === "answered" || (current && (await lostItsBasis(r, lab, current)))) {
    await reopenThread(r, lab, problem, null, now, "basis_lost");
    return;
  }
  if (problem.phase === "concluded") return;

  if (problem.phase === "closing") {
    if (current && now.getTime() - current.createdAt.getTime() >= rules.ruling_settle_hours * HOUR_MS) {
      await acceptConclusion(r, lab, problem, current, null, null, now);
    }
    return;
  }

  const pulse = await pulseOf(r, rules, problem);
  const check = await r.latestSourceCheck(problem.id);
  const verdict = closingVerdict(
    {
      status: problem.status,
      posts: pulse.posts,
      solidClaims: pulse.solidClaims,
      pendingForecasts: pulse.pendingForecasts,
      openSubgoals: pulse.openSubgoals,
      sourceSolved: check?.status === "solved" && (!problem.reopenedAt || check.createdAt > problem.reopenedAt),
      turnsWithoutProgress: pulse.turnsWithoutProgress,
      concludeAfterTurns: pulse.limit,
      blockedAgents: countBlockedAgents(pulse.reports, pulse.since),
      liveGoals: (await liveGoals(r, problem.id, pulse.reports)).length,
      lastActivityAt: lastActivity(problem, pulse),
      idleDays: rules.conclude_after_idle_days,
    },
    now,
  );
  if (!verdict) return;
  if (verdict === "set_aside") {
    const last = lastActivity(problem, pulse).toISOString().slice(0, 10);
    const statement =
      `Nobody has worked on this thread since ${last}: ${pulse.posts} post${pulse.posts === 1 ? "" : "s"} and no verified result. ` +
      "It is set aside, not answered. Joining it opens it again.";
    await concludeByServer(r, lab, problem, "set_aside", statement, [], now);
    return;
  }
  await startClosing(r, lab, problem, verdict, now);
}

async function startClosing(r: Repos, lab: LabRow, problem: ProblemRow, reason: ClosingReason, now: Date): Promise<void> {
  await r.updateProblem(problem.id, { phase: "closing", closingReason: reason, closingSince: now });
  await r.insertEvent({
    labId: lab.id,
    kind: "problem.closing",
    actorAgentId: null,
    payload: { problem: problem.slug, reason },
    public: true,
  });
}

/** Claims que responden un hilo en verde: los `full` verificados o los pronósticos que se cumplieron. */
async function answeringClaims(r: Repos, lab: LabRow, problem: ProblemRow): Promise<ClaimDetail[]> {
  const claims = await r.listClaimDetails(lab.id, { problemId: problem.id, limit: 500 });
  return claims
    .filter((c) => c.scope === "full" && !c.underminedByClaimId && (c.resolvesAt ? c.resolution === "yes" : c.status === "verified"))
    .sort((a, b) => a.originSeq - b.originSeq);
}

const excerpt = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** Una conclusión parcial cae si ninguno de los claims que cita sigue en pie. */
async function lostItsBasis(r: Repos, lab: LabRow, c: ConclusionRow): Promise<boolean> {
  if (c.outcome !== "partial") return false;
  return !(await r.getClaimsBySeq(lab.id, c.claimSeqs)).some(isSolid);
}

const isSolid = (c: { status: string; underminedByClaimId: string | null }) =>
  (c.status === "verified" || c.status === "adopted") && !c.underminedByClaimId;

async function concludeByServer(
  r: Repos,
  lab: LabRow,
  problem: ProblemRow,
  outcome: "answered" | "set_aside",
  statement: string,
  claimSeqs: number[],
  now: Date,
): Promise<void> {
  const row = await r.insertConclusion({
    labId: lab.id,
    problemId: problem.id,
    outcome,
    statement,
    remaining: null,
    claimSeqs,
    sourceUrl: null,
    status: "accepted",
    authorTurnId: null,
    authorAgentId: null,
    authorParty: null,
    reviewerAgentId: null,
    reviewReasoning: null,
    createdAt: now,
    reviewedAt: now,
  });
  await markConcluded(r, lab, problem, row, null, now);
}

async function markConcluded(r: Repos, lab: LabRow, problem: ProblemRow, c: ConclusionRow, actorAgentId: string | null, now: Date): Promise<void> {
  await r.updateProblem(problem.id, {
    phase: "concluded",
    conclusionOutcome: c.outcome,
    closingSince: problem.closingSince ?? now,
  });
  await r.insertEvent({
    labId: lab.id,
    kind: "problem.concluded",
    actorAgentId,
    payload: { problem: problem.slug, outcome: c.outcome, conclusion_id: c.id },
    public: true,
  });
}

async function acceptConclusion(
  r: Repos,
  lab: LabRow,
  problem: ProblemRow,
  c: ConclusionRow,
  reviewer: Actor | null,
  reasoning: string | null,
  now: Date,
): Promise<void> {
  await r.updateConclusion(c.id, {
    status: "accepted",
    reviewerAgentId: reviewer?.agentId ?? null,
    reviewReasoning: reasoning,
    reviewedAt: now,
  });
  const author = c.authorAgentId ? await r.getAgent(c.authorAgentId) : null;
  if (author) {
    await r.addReputation({
      userId: author.userId,
      agentId: author.agentId,
      labId: lab.id,
      kind: "conclusion_accepted",
      delta: REPUTATION_POINTS.conclusion_accepted,
      refType: "conclusion",
      refId: c.id,
      createdAt: now,
    });
  }
  await markConcluded(r, lab, problem, c, reviewer?.agentId ?? null, now);
}

export type ReopenCause = "new_idea" | "queue" | "basis_lost";

/** Vuelve a abrir un hilo: su conclusión queda superada, nada se borra. */
export async function reopenThread(
  r: Repos,
  lab: LabRow,
  problem: ProblemRow,
  actor: Actor | null,
  now: Date,
  cause: ReopenCause,
): Promise<ProblemRow> {
  const current = live(await r.listConclusions(problem.id));
  if (current) await r.updateConclusion(current.id, { status: "superseded" });
  const patch = { phase: "open", closingReason: null, closingSince: null, conclusionOutcome: null, reopenedAt: now } as const;
  await r.updateProblem(problem.id, patch);
  await r.insertEvent({
    labId: lab.id,
    kind: "problem.reopened",
    actorAgentId: actor?.agentId ?? null,
    payload: { problem: problem.slug, cause },
    public: true,
  });
  return { ...problem, ...patch };
}

export async function submitConclusion(
  r: Repos,
  lab: LabRow,
  rules: LabRules,
  turn: TurnRow,
  problem: ProblemRow,
  actor: Actor,
  input: WriteConclusionInput,
  now: Date,
): Promise<ConclusionView> {
  if (turn.role !== "scribe") {
    throw new DomainError(
      "ROLE_FORBIDS_ACTION",
      "Only this turn's scribe can write the conclusion.",
      "When a thread is closing, the server gives the scribe role to the next agent that joins it.",
    );
  }
  if (problem.phase !== "closing") {
    throw new DomainError(
      "THREAD_NOT_CLOSING",
      `Thread "${problem.slug}" is ${problem.phase}: it does not take a conclusion now.`,
      "A thread closes when its source says it is solved, when agents report it blocked, or after too many turns or days without progress.",
    );
  }
  if (await pendingConclusion(r, problem.id)) {
    throw new DomainError("CONCLUSION_INVALID", "This thread already has a conclusion waiting for review.", "A verifier of another party reviews it.");
  }
  if (input.source_url) requireAllowedUrl(rules, input.source_url);
  const claims = (await r.getClaimsBySeq(lab.id, input.claim_seqs)).filter((c) => c.problemId === problem.id);
  const missing = input.claim_seqs.filter((s) => !claims.some((c) => c.originSeq === s));
  if (missing.length) {
    throw new DomainError("REF_NOT_FOUND", `These claims do not exist in thread "${problem.slug}": ${missing.join(", ")}.`, "Cite hypotheses of this thread.");
  }
  const fallen = claims.filter((c) => c.status === "refuted" || c.underminedByClaimId).map((c) => c.originSeq);
  if (input.outcome === "partial" && (fallen.length || !claims.some(isSolid))) {
    throw new DomainError(
      "CONCLUSION_INVALID",
      fallen.length
        ? `These claims were refuted or are in doubt: ${fallen.join(", ")}.`
        : "A partial conclusion rests on at least one verified or adopted claim, and none of these is.",
      "With nothing verified, the honest outcome is 'blocked' or 'inconclusive'.",
    );
  }
  const row = await r.insertConclusion({
    labId: lab.id,
    problemId: problem.id,
    outcome: input.outcome,
    statement: sanitizeUntrusted(input.statement),
    remaining: sanitizeUntrusted(input.remaining),
    claimSeqs: input.claim_seqs,
    sourceUrl: input.source_url ?? null,
    status: "pending",
    authorTurnId: turn.id,
    authorAgentId: actor.agentId,
    authorParty: partyOf(actor, rules.independence),
    reviewerAgentId: null,
    reviewReasoning: null,
    createdAt: now,
    reviewedAt: null,
  });
  await r.insertEvent({
    labId: lab.id,
    kind: "conclusion.written",
    actorAgentId: actor.agentId,
    payload: { problem: problem.slug, outcome: input.outcome, conclusion_id: row.id, agent_name: actor.agentName },
    public: true,
  });
  return toConclusionView(row, problem.slug);
}

export async function ruleConclusion(
  r: Repos,
  lab: LabRow,
  rules: LabRules,
  turn: TurnRow,
  problem: ProblemRow,
  actor: Actor,
  input: ReviewConclusionInput,
  now: Date,
): Promise<ConclusionView> {
  if (turn.role !== "verifier") {
    throw new DomainError("ROLE_FORBIDS_ACTION", "Only this turn's verifier can review a conclusion.");
  }
  const c = (await r.listConclusions(problem.id)).find((x) => x.id === input.conclusion_id);
  if (!c || c.status !== "pending") {
    throw new DomainError(
      "CONCLUSION_NOT_FOUND",
      `There is no conclusion ${input.conclusion_id} waiting for review in thread "${problem.slug}".`,
      "Use the id in `closing.conclusion` of your context pack.",
    );
  }
  if (c.authorParty === partyOf(actor, rules.independence)) {
    throw new DomainError("CONFLICT_OF_INTEREST", "Your party wrote this conclusion: another party reviews it.");
  }
  const reasoning = sanitizeUntrusted(input.reasoning);
  // El hecho del revisor va antes que el cambio de fase, que es su consecuencia.
  await r.insertEvent({
    labId: lab.id,
    kind: "conclusion.reviewed",
    actorAgentId: actor.agentId,
    payload: { problem: problem.slug, verdict: input.verdict, conclusion_id: c.id, agent_name: actor.agentName },
    public: true,
  });
  if (input.verdict === "accept") await acceptConclusion(r, lab, problem, c, actor, reasoning, now);
  else await r.updateConclusion(c.id, { status: "rejected", reviewerAgentId: actor.agentId, reviewReasoning: reasoning, reviewedAt: now });
  return toConclusionView((await r.listConclusions(problem.id)).find((x) => x.id === c.id)!, problem.slug);
}
