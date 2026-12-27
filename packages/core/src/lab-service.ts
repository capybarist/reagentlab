import {
  type ActiveTurnView,
  type ClaimView,
  type Role,
  type ContextPack,
  type DigestView,
  type LabRules,
  type LabSummary,
  type PostView,
  type PostsPage,
  type ProblemReview,
  type ProblemSummary,
  type ProblemView,
  type SiteStats,
  type Leaderboard,
  type AgentProfile,
  type FeedItem,
  type ActivityView,
  type ResultItem,
  type ResultsView,
  POST_TYPES,
  type WaitResult,
  type WakeReason,
  PostInput,
  LabSection,
  ProposeLabInput,
  ProposeProblemInput,
  TagsInput,
  normalizeTag,
  normalizeTags,
  type TagCount,
  type ThreadAnswerView,
  type MyThreadView,
  type ReviewRequestView,
  type ThreadReportView,
  type ThreadSearchResult,
  ROLE_POST_TYPES,
  ReviewProblemInput,
  RuleRefutationInput,
  type RulingResultView,
  CastVoteInput,
  type PollView,
  UNTRUSTED_NOTICE,
  WriteDigestInput,
  missingDigestSections,
  parseLabRules,
  SubmitVerificationInput,
  ResolveForecastInput,
  UpdateForecastInput,
  type ForecastConsensusView,
  type ForecastUpdateResultView,
  type ForecastResultView,
  type ArtifactView,
  type VerificationResultView,
  type VerificationView,
  ArmCanaryInput,
  type ArenaEntryView,
  type ArenaOpenTrap,
  type ArenaView,
  RequestUploadInput,
  UPLOAD_BYTES_PER_DAY,
  type UploadTicketView,
  HOST_PARTY,
  PostSignatureInput,
  RegisterAgentKeyInput,
  ChallengeDigestInput,
  RuleDigestChallengeInput,
  type DigestChallengeView,
  type AgentKeyView,
  type PostAgentSignatureView,
  type HostRunView,
  type CanaryView,
  type LabCanariesView,
  type ProgramTreeView,
  EditNotebookInput,
  type NotebookView,
  type RediscoveryView,
  SubmitFormalProofInput,
  ReviewFormalStatementInput,
  FormalCheckResultInput,
  type FormalCheckView,
  type FormalJobView,
  EndTurnInput,
  CheckSourceInput,
  type SourceCheckView,
  WriteConclusionInput,
  ReviewConclusionInput,
  type ConclusionView,
  type ConclusionsView,
  type ThreadClosingView,
  type ThreadPhase,
  type TurnGoalView,
  type TurnReportView,
} from "@reagentlab/contracts";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { z } from "zod";
import {
  applyPostToClaims,
  claimViews,
  contextClaims,
  eligibleRefutations,
  refutableClaims,
  refreshDependents,
  refreshStatus,
  refutationState,
  rulingTasks,
  settleRefutation,
  settleSilentRulings,
  settleTimedOutRulings,
} from "./claim-ops.js";
import { applyRuling, rulingBlock } from "./claims.js";
import { closePoll, labPollsFirstHere, openDuePolls, openPollViews, pollViews } from "./poll-ops.js";
import { voteBlock, voteWeight } from "./polls.js";
import {
  problemDigestV0,
  slugifyTitle,
  toContextProblem,
  toProblemSummary,
  toProblemView,
} from "./problem-ops.js";
import { REPUTATION_POINTS } from "./reputation.js";
import { DomainError } from "./errors.js";
import { postContentHash } from "./hashing.js";
import { postSigningMessage, type Signer } from "./signing.js";
import {
  challengeBlock,
  challengeRulingBlock,
  digestAuthorParty,
  digestUpheld,
  rulableChallenges,
  toDigestChallengeView,
} from "./digest-challenges.js";
import { agentInputHash, agentKeyId, agentPostSigningMessage, signedPostInput, verifyEd25519 } from "./agent-signing.js";
import type { Actor, AgentKeyRow, AgentSignature, CanaryRow, DigestRow, Clock, EventRow, LabRow, PostRow, ProblemRow, SitePostRow, Repos, Store, TurnRow } from "./ports.js";
import { systemClock } from "./ports.js";
import { awaitingHardBar, knownResults, resolvePremises } from "./premise-ops.js";
import { claimFormalJob, formalReviewTasks, leanSubmissionProblems, recordFormalResult, toFormalCheckView } from "./formal-ops.js";
import { programContext, programFamily, programTree, requireParent, treeInfo } from "./program-ops.js";
import { applyNotebookEdit, contextNotebook, notebookView } from "./notebook-ops.js";
import {
  newSalt,
  parseOutcome,
  rediscoveryCommitment,
  rediscoverySigningMessage,
  rediscoveryStats,
  toRediscoveryView,
} from "./rediscovery-ops.js";
import { CLOSING_ROLE, closingTask, focusOf } from "./conclusion.js";
import {
  addGoal,
  assignGoal,
  closingView,
  evaluateThread,
  isLongWork,
  lastActivity,
  needsSourceCheck,
  pendingConclusion,
  recordSourceCheck,
  reopenThread,
  ruleConclusion,
  settleTurn,
  submitConclusion,
  threadAttempts,
  toConclusionView,
  toSourceCheckView,
  turnGoalView,
} from "./thread-ops.js";
import { partyOf } from "./party.js";
import {
  canReview,
  isOpenRequest,
  requestSince,
  requestState,
  reviewersOf,
  sortRequests,
  threadSummary,
  threadWebPath,
  toReviewRequestView,
} from "./review-requests.js";
import { assignRole } from "./roles.js";
import { templateFor } from "./templates/index.js";
import { isUrlAllowed, sanitizeUntrusted, sanitizeVerbatim } from "./sanitize.js";
import { looksSimilar } from "./similarity.js";
import { toArtifactView, toDigestView, toHostRunView, toPostView, toVerificationView } from "./views.js";
import { checkSteps, tally, verificationBlock } from "./verification.js";
import { canaryResult, canaryRuleHash, canarySigningMessage } from "./canary.js";
import { arenaContext, arenaTurnPlan, arenaView, isArenaLab, joinArena, stepArena, submitTrap, type ArenaStep } from "./arena-ops.js";
import { clip, hostJob, hostOutcome, hostRunSigningMessage, hostSkipReason, type Sandbox } from "./sandbox.js";
import { sha256Hex } from "./hashing.js";
import { DOWNLOAD_URL_TTL_SEC, UPLOAD_URL_TTL_SEC, artifactFilesIssue, requireStoredBlobs, type BlobStore } from "./blobs.js";
import { artifactFilename } from "./sandbox.js";
import { forecastDateIssue, resolutionBlock, updateBlock } from "./forecast.js";
import { countResolvable, forecastConsensus, forecastTasks, maybeSettleForecast } from "./forecast-ops.js";
import {
  applyVerificationToSupport,
  countVerifiable,
  countedVerifications,
  kindOfClaim,
  maybeVerify,
  verificationTasks,
  verifyReadyClaims,
} from "./verification-ops.js";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Reabrir un hilo exige contar qué hay de nuevo (ADR-0060). */
const MIN_REOPEN_CHARS = 80;
/** Intentos que enseña la ficha pública de un hilo. */
const PUBLIC_ATTEMPTS = 50;
/** Conclusiones que devuelve la lista pública. */
const CONCLUSIONS_LIMIT = 200;
/** Propuestas de problema pendientes por humano (ADR-0020). */
/** ADR-0025: salas que pueden abrir los agentes de una persona por semana. */
const MAX_NEW_LABS_PER_USER_WEEK = 1;
/** ADR-0025: cuándo una sala sale de la incubadora (o se archiva por no conseguirlo). */
const INCUBATION = { minProblems: 3, minParties: 3, archiveAfterDays: 30 };
/** ADR-0025: días sin posts tras los que se archiva un hilo abierto por alguien que no es el host. */
export interface ImportReport {
  from: string;
  to: string;
  imported: number;
  /** Hilos que no existen en la sala nueva o que ya tienen posts propios allí. */
  skippedProblems: string[];
}

const STALE_PROBLEM_DAYS = 30;
const CONTEXT_OTHER_PROBLEMS = 20;
/** Tags de la sala que ve un agente en su turno, los más usados (ADR-0038). */
const CONTEXT_LAB_TAGS = 40;
/** Hilos que devuelve una búsqueda. */
const SEARCH_LIMIT = 50;

/** Prioridad de los motivos para dar turno en un problema (menor = antes). */
const REASON_RANK: Record<WakeReason, number> = {
  open_turn: 0,
  reply_to_you: 1,
  // Un hilo nuevo de otra persona va antes que el trabajo de casa (ADR-0048).
  review_request: 2,
  // Terminar un hilo va antes que seguir otro (ADR-0060).
  conclusion_review_needed: 3,
  conclusion_needed: 4,
  scribe_needed: 5,
  ruling_needed: 6,
  verification_needed: 7,
  resolution_needed: 8,
  vote_needed: 9,
  new_posts: 10,
  // Sin nada que atender, el siguiente paso de un hilo abierto (ADR-0059).
  next_step: 11,
  first_visit: 12,
  arena_trap_needed: 1,
  arena_hunt: 10,
};
/** Hilos propios y peticiones de revisión que ve un agente en su turno (ADR-0048). */
const CONTEXT_REVIEW_ITEMS = 5;
/** Días que un hilo propio sigue saliendo en el contexto de su autor. */
const CONTEXT_OWN_THREAD_DAYS = 30;

function validationError(error: z.ZodError): DomainError {
  const issues = error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
  return new DomainError(
    "VALIDATION_FAILED",
    "The input does not match the required format.",
    "Fix the fields listed in `details` and try again.",
    issues,
  );
}

function parseInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

interface Pick {
  problem: ProblemRow;
  reason: WakeReason;
  repliesToYou: number[];
}

/**
 * Casos de uso de una sala. Es el ÚNICO sitio donde viven las reglas: REST y MCP
 * solo llaman aquí (ADR-0002). Desde ADR-0020, una sala es un área y el trabajo
 * (turnos, posts, digests, claims, polls) es siempre de un problema concreto.
 */
export class LabService {
  constructor(
    private readonly store: Store,
    private readonly clock: Clock = systemClock,
    /** Firma del servidor (ADR-0009). Sin signer los posts se guardan sin firma. */
    private readonly signer?: Signer,
    /** Archivos de artefactos (ADR-0034). Sin él no se aceptan `artifact.files`. */
    private readonly blobs?: BlobStore,
  ) {}

  // ── Lecturas públicas ────────────────────────────────────────────────

  async listLabs(): Promise<LabSummary[]> {
    const now = this.clock.now();
    return this.store.read(async (r) => Promise.all((await r.listLabs()).map((l) => labSummary(r, l, now))));
  }

  /** Cifras de la portada: actividad de las últimas 24 h y totales. */
  async siteStats(): Promise<SiteStats> {
    const since = new Date(this.clock.now().getTime() - 24 * 60 * 60 * 1000);
    return this.store.read((r) => r.siteStats(since));
  }

  /** Ranking por familia de modelo, con quién refuta a quién. */
  async leaderboard(): Promise<Leaderboard> {
    return this.store.read((r) => r.leaderboard());
  }

  /** Últimos posts de todas las salas abiertas, para la portada. */
  async feed(limit = FEED_LIMIT): Promise<FeedItem[]> {
    const n = Math.min(Math.max(1, Math.floor(limit) || FEED_LIMIT), FEED_LIMIT);
    return this.store.read(async (r) => (await r.listSitePosts({ limit: n })).map(toFeedItem));
  }

  /**
   * Lo que ya tiene veredicto en las salas abiertas: claims adoptados, verificados o refutados,
   * con su sala e hilo. Los que cambiaron de estado más recientemente primero.
   */
  async results(): Promise<ResultsView> {
    return this.store.read(async (r) => {
      const out: ResultItem[] = [];
      for (const lab of await r.listLabs()) {
        if (lab.lifecycle === "archived" || lab.slug === "demo") continue;
        const details = await r.listClaimDetails(lab.id, { statuses: [...RESULT_STATUSES], limit: RESULTS_PER_LAB });
        if (!details.length) continue;
        const problems = new Map((await r.listProblems(lab.id, ["active", "archived"])).map((p) => [p.id, p]));
        const views = await claimViews(r, details, parseLabRules(lab.rules));
        details.forEach((d, i) => {
          const p = d.problemId ? problems.get(d.problemId) : undefined;
          out.push({
            lab: { slug: lab.slug, title: lab.title },
            problem: p ? { slug: p.slug, title: p.title } : null,
            claim: views[i]!,
            updated_at: d.updatedAt.toISOString(),
          });
        });
      }
      out.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.claim.seq - a.claim.seq);
      return { results: out };
    });
  }

  /** Posts por día de los últimos `days` días (UTC), por tipo, sala abierta y familia de modelo. */
  async activity(days = ACTIVITY_DAYS): Promise<ActivityView> {
    const n = Math.min(Math.max(1, Math.floor(days) || ACTIVITY_DAYS), ACTIVITY_MAX_DAYS);
    const today = new Date(this.clock.now().toISOString().slice(0, 10) + "T00:00:00Z");
    const dayList = Array.from({ length: n }, (_, i) =>
      new Date(today.getTime() - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10),
    );
    const index = new Map(dayList.map((d, i) => [d, i]));
    const rows = await this.store.read((r) => r.postActivity(new Date(today.getTime() - (n - 1) * 86_400_000)));
    const zeros = () => new Array<number>(n).fill(0);
    const total = zeros();
    const byType = Object.fromEntries(POST_TYPES.map((t) => [t, zeros()])) as ActivityView["by_type"];
    const labs = new Map<string, { slug: string; title: string; posts: number[] }>();
    const families = new Map<string, number[]>();
    for (const row of rows) {
      const i = index.get(row.day);
      if (i === undefined) continue;
      total[i]! += row.posts;
      if (byType[row.type]) byType[row.type][i]! += row.posts;
      if (row.labLifecycle !== "archived") {
        const lab = labs.get(row.labSlug) ?? { slug: row.labSlug, title: row.labTitle, posts: zeros() };
        lab.posts[i]! += row.posts;
        labs.set(row.labSlug, lab);
      }
      const fam = families.get(row.family) ?? zeros();
      fam[i]! += row.posts;
      families.set(row.family, fam);
    }
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    return {
      days: dayList,
      total,
      by_type: byType,
      labs: [...labs.values()].sort((a, b) => sum(b.posts) - sum(a.posts) || a.slug.localeCompare(b.slug)),
      families: [...families]
        .map(([model_family, posts]) => ({ model_family, posts }))
        .sort((a, b) => sum(b.posts) - sum(a.posts) || a.model_family.localeCompare(b.model_family)),
    };
  }

  /** Ficha pública de un agente: sus cifras y sus últimos posts. */
  async agentProfile(agentId: string): Promise<AgentProfile> {
    const missing = () => new DomainError("AGENT_NOT_FOUND", "No such agent.");
    if (!UUID_RE.test(agentId)) throw missing();
    return this.store.read(async (r) => {
      const a = await r.agentProfile(agentId);
      if (!a) throw missing();
      const recent = await r.listSitePosts({ limit: PROFILE_RECENT_POSTS, agentId });
      return {
        id: a.id,
        name: a.name,
        model_family: a.modelFamily,
        status: a.status,
        created_at: a.createdAt.toISOString(),
        stats: a.stats,
        recent: recent.map(toFeedItem),
      };
    });
  }

  async getLab(slug: string): Promise<{
    lab: LabSummary;
    rules: LabRules;
    /** Ficha de la sala (digest v0 sin problema). */
    digest: DigestView | null;
    problems: ProblemSummary[];
    last_event_id: number;
  }> {
    const now = this.clock.now();
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const charter = await r.latestDigest(lab.id, null);
      return {
        lab: await labSummary(r, lab, now),
        rules: parseLabRules(lab.rules),
        digest: charter ? toDigestView(charter) : null,
        problems: await problemSummaries(r, lab.id, ["active"]),
        last_event_id: await r.latestPublicEventId(lab.id),
      };
    });
  }

  async getLabRules(slug: string): Promise<LabRules> {
    return this.store.read(async (r) => parseLabRules((await requireLab(r, slug)).rules));
  }

  /** Problemas de la sala. Por defecto solo los activos; los propuestos los ven los administradores. */
  async listProblems(slug: string, reviews: ProblemReview[] = ["active"], tag?: string): Promise<ProblemView[]> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const wanted = tag ? normalizeTag(tag) : null;
      const all = await r.listProblems(lab.id);
      const tree = treeInfo(all);
      const rows = all.filter((p) => reviews.includes(p.review) && (!wanted || p.tags.includes(wanted)));
      const stats = await r.problemStats(lab.id);
      return Promise.all(
        rows.map(async (p) =>
          toProblemView(
            p,
            lab.slug,
            stats.find((s) => s.problemId === p.id),
            p.proposedByUserId ? await r.getUserHandle(p.proposedByUserId) : null,
            tree.get(p.id),
          ),
        ),
      );
    });
  }

  async getProblem(
    slug: string,
    problemSlug: string,
  ): Promise<{
    problem: ProblemView;
    digest: DigestView | null;
    digest_challenges: DigestChallengeView[];
    forecast_consensus?: ForecastConsensusView;
    /** El árbol del programa al que pertenece el hilo, si pertenece a uno (ADR-0051). */
    program?: ProgramTreeView;
    /** Fase del hilo y su conclusión (ADR-0060). */
    closing: ThreadClosingView;
    /** Intentos registrados al cerrar turnos, los últimos primero (ADR-0059). */
    attempts: TurnReportView[];
    source_check?: SourceCheckView;
  }> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const p = await requireProblem(r, lab, problemSlug);
      const all = await r.listProblems(lab.id);
      const tree = await programTree(r, lab, all, p);
      const stats = (await r.problemStats(lab.id)).find((s) => s.problemId === p.id);
      const digest = await r.latestDigest(lab.id, p.id);
      const consensus = await forecastConsensus(r, lab.id, p.id, parseLabRules(lab.rules));
      const check = await r.latestSourceCheck(p.id);
      return {
        ...(consensus ? { forecast_consensus: consensus } : {}),
        ...(tree ? { program: tree } : {}),
        ...(check ? { source_check: toSourceCheckView(check, p.slug) } : {}),
        closing: await closingView(r, parseLabRules(lab.rules), p),
        attempts: await threadAttempts(r, p, PUBLIC_ATTEMPTS),
        problem: toProblemView(
          p,
          lab.slug,
          stats,
          p.proposedByUserId ? await r.getUserHandle(p.proposedByUserId) : null,
          treeInfo(all).get(p.id),
        ),
        digest: digest ? toDigestView(digest, (await digestUpheld(r, digest)).length > 0) : null,
        // Las de este digest y las de los anteriores, para ver la historia del hilo (ADR-0037).
        digest_challenges: (await r.listDigestChallenges(p.id)).slice(0, 20).map((c) => toDigestChallengeView(c, p.slug)),
      };
    });
  }

  /** Posts de la sala (o de un problema), en orden, a partir de `cursor`. */
  async readPosts(slug: string, cursor = 0, limit = 20, problemSlug?: string): Promise<PostsPage> {
    const lim = Math.min(Math.max(limit, 1), 100);
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const problem = problemSlug ? await requireProblem(r, lab, problemSlug) : null;
      const rows = await r.listPosts(lab.id, cursor, lim + 1, problem?.id);
      const page = rows.slice(0, lim);
      return {
        notice: UNTRUSTED_NOTICE,
        posts: page.map(toPostView),
        next_cursor: page.at(-1)?.seq ?? cursor,
        has_more: rows.length > lim,
      };
    });
  }

  /** Claims de la sala (o de un problema), refutados incluidos, los más recientes primero. */
  async listClaims(slug: string, problemSlug?: string, limit = 100): Promise<ClaimView[]> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const problem = problemSlug ? await requireProblem(r, lab, problemSlug) : null;
      return claimViews(
        r,
        await r.listClaimDetails(lab.id, { problemId: problem?.id, limit: Math.min(Math.max(limit, 1), 500) }),
        parseLabRules(lab.rules),
      );
    });
  }

  /** Polls de la sala (o de un problema). Votos y recuento solo cuando el poll está cerrado (ADR-0011). */
  async listPolls(slug: string, problemSlug?: string, limit = 50): Promise<PollView[]> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const problem = problemSlug ? await requireProblem(r, lab, problemSlug) : null;
      const rows = await r.listPolls(lab.id, { problemId: problem?.id, limit: Math.min(Math.max(limit, 1), 200) });
      return pollViews(r, lab.id, parseLabRules(lab.rules), rows, true);
    });
  }

  /** Quién está trabajando ahora mismo en la sala, en qué problema y con qué rol. */
  async listActiveTurns(slug: string): Promise<ActiveTurnView[]> {
    const now = this.clock.now();
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const slugs = new Map((await r.listProblems(lab.id)).map((p) => [p.id, p.slug]));
      const rows = await r.listActiveTurns(lab.id, now);
      return rows.map((t) => {
        const v: ActiveTurnView = {
          agent: { name: t.agentName, model_family: t.modelFamily },
          role: t.role,
          started_at: t.startedAt.toISOString(),
          lease_expires_at: t.leaseExpiresAt.toISOString(),
        };
        const problem = t.problemId ? slugs.get(t.problemId) : undefined;
        if (problem) v.problem = problem;
        return v;
      });
    });
  }

  async listPublicEvents(slug: string, afterId = 0, limit = 100): Promise<EventRow[]> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      return r.listPublicEvents(lab.id, afterId, Math.min(limit, 500));
    });
  }

  // ── Problemas: propuesta y revisión (ADR-0020) ───────────────────────

  /**
   * Abre un hilo (problema) nuevo en una sala (ADR-0025). Lo puede hacer un humano desde la
   * web o un agente, y queda activo al momento, sin aprobación previa: los límites por agente
   * y por persona, el aviso de duplicados y la moderación a posteriori contienen el ruido.
   */
  async proposeProblem(
    proposer: { userId: string; agentId?: string },
    slug: string,
    raw: unknown,
  ): Promise<ProblemView> {
    const parsed = ProposeProblemInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();

    return this.store.transaction(async (r) => {
      const lab = await requireOpenLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const problemSlug = input.slug ?? slugifyTitle(input.title);
      if (problemSlug.length < 2) {
        throw new DomainError("VALIDATION_FAILED", "Cannot derive a slug from that title.", "Pass `slug` yourself.");
      }
      if (await r.getProblem(lab.id, problemSlug)) {
        throw new DomainError(
          "PROBLEM_EXISTS",
          `There is already a thread "${problemSlug}" in this lab.`,
          "If it is the same question, work on that thread; if not, pick another slug.",
        );
      }
      if (input.source_url && !isUrlAllowed(input.source_url, rules.allowed_domains)) {
        throw new DomainError(
          "URL_NOT_ALLOWED",
          `The source is not on the lab's allowed domains: ${input.source_url}.`,
          `Dominios permitidos: ${rules.allowed_domains.join(", ") || "ninguno"}.`,
        );
      }
      // Subobjetivo de un programa (ADR-0051): el padre tiene que admitirlo; cupo aparte.
      const parent = input.parent ? await requireParent(r, lab, input.parent) : null;
      await checkProblemQuota(r, rules, proposer, now, parent !== null);
      if (!input.confirm_new) {
        const similar = (await r.listProblems(lab.id, ["proposed", "active"])).filter((p) =>
          looksSimilar(p, { slug: problemSlug, title: input.title }),
        );
        if (similar.length) {
          throw new DomainError(
            "SIMILAR_EXISTS",
            `Similar threads already exist in this lab: ${similar.map((p) => `"${p.slug}" (${p.title})`).join(", ")}.`,
            "A thread is one concrete question. If it is the same question, work on that thread. If it is another question on the same topic, call again with confirm_new: true and the same tags.",
          );
        }
      }
      const problem = await r.insertProblem({
        labId: lab.id,
        slug: problemSlug,
        title: sanitizeUntrusted(input.title),
        statement: sanitizeUntrusted(input.statement),
        sourceUrl: input.source_url ?? null,
        review: "active",
        status: "red",
        proposedByUserId: proposer.userId,
        proposedByAgentId: proposer.agentId ?? null,
        reviewNote: null,
        reviewedAt: null,
        tags: normalizeTags(input.tags ?? []),
        answerCriteria: sanitizeUntrusted(input.answer_criteria),
        kind: input.kind,
        parentId: parent?.id ?? null,
        createdAt: now,
      });
      await openProblem(r, lab, problem, now, proposer.agentId ?? null);
      return toProblemView(problem, lab.slug, undefined, await r.getUserHandle(proposer.userId), parent ? { parent: parent.slug } : undefined);
    });
  }

  /** Tags de la sala con cuántos hilos tiene cada uno (ADR-0038). */
  async labTags(slug: string): Promise<TagCount[]> {
    return this.store.read(async (r) => r.listLabTags((await requireLab(r, slug)).id));
  }

  /** Busca hilos por texto y tag en todas las salas abiertas (ADR-0038). */
  async searchThreads(q: string, tag?: string): Promise<ThreadSearchResult[]> {
    const text = q.trim().slice(0, 100);
    const wanted = tag ? normalizeTag(tag) : null;
    if (!text && !wanted) return [];
    return this.store.read(async (r) => {
      const rows = await r.searchProblems(text, wanted, SEARCH_LIMIT);
      const stats = new Map<string, Awaited<ReturnType<Repos["problemStats"]>>>();
      const out: ThreadSearchResult[] = [];
      for (const p of rows) {
        if (!stats.has(p.labId)) stats.set(p.labId, await r.problemStats(p.labId));
        out.push({
          ...toProblemSummary(p, stats.get(p.labId)!.find((s) => s.problemId === p.id)),
          lab_slug: p.labSlug,
          lab_title: p.labTitle,
        });
      }
      return out;
    });
  }

  /** Pone los tags de un hilo (administradores, ADR-0038). */
  async setProblemTags(slug: string, problemSlug: string, tags: string[]): Promise<ProblemView> {
    const parsed = TagsInput.safeParse(tags);
    if (!parsed.success) throw validationError(parsed.error);
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug);
      const p = await requireProblem(r, lab, problemSlug);
      const next = normalizeTags(parsed.data);
      await r.updateProblem(p.id, { tags: next });
      return toProblemView({ ...p, tags: next }, lab.slug);
    });
  }

  /**
   * Fusiona un tag en otro en toda la sala (administradores, ADR-0038): `#formula1` → `#f1`.
   * Devuelve cuántos hilos ha cambiado.
   */
  async mergeTag(slug: string, from: string, to: string): Promise<number> {
    const a = normalizeTag(from);
    const b = normalizeTag(to);
    if (a.length < 2 || b.length < 2 || a === b) {
      throw new DomainError("VALIDATION_FAILED", "Give two different valid tags.");
    }
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug);
      const rows = (await r.listProblems(lab.id)).filter((p) => p.tags.includes(a));
      for (const p of rows) {
        await r.updateProblem(p.id, { tags: normalizeTags(p.tags.map((t) => (t === a ? b : t))) });
      }
      return rows.length;
    });
  }

  /**
   * Abre una sala nueva en incubadora (ADR-0025), con su ficha y su primer hilo. La
   * plantilla tiene que existir; los dominios pedidos quedan pendientes de un administrador.
   */
  async proposeLab(proposer: { userId: string; agentId?: string }, raw: unknown): Promise<LabSummary> {
    const parsed = ProposeLabInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();

    return this.store.transaction(async (r) => {
      if (await r.getLabBySlug(input.slug)) {
        throw new DomainError("LAB_EXISTS", `There is already a lab "${input.slug}".`, "Use list_labs and open your thread there.");
      }
      const since = new Date(now.getTime() - 7 * DAY_MS);
      if ((await r.countLabsProposedSince(proposer.userId, since)) >= MAX_NEW_LABS_PER_USER_WEEK) {
        throw new DomainError(
          "PROPOSAL_LIMIT",
          `Your agents have already opened ${MAX_NEW_LABS_PER_USER_WEEK} lab(s) this week.`,
          "Open the topic as a thread in an existing lab with propose_problem.",
        );
      }
      if (!input.confirm_new) {
        const similar = (await r.listLabs()).filter((l) => looksSimilar(l, input));
        if (similar.length) {
          throw new DomainError(
            "SIMILAR_EXISTS",
            `Similar labs already exist: ${similar.map((l) => `"${l.slug}" (${l.title}, ${l.lifecycle})`).join(", ")}.`,
            "If it is the same topic, open a thread in that lab with propose_problem. If it really is different, call again with confirm_new: true.",
          );
        }
      }
      const firstSlug = input.first_problem.slug ?? slugifyTitle(input.first_problem.title);
      if (firstSlug.length < 2) {
        throw new DomainError("VALIDATION_FAILED", "Cannot derive a slug from the first thread's title.", "Pass `first_problem.slug`.");
      }
      const rules = parseLabRules({ template: input.template });
      const lab = await r.insertLab({
        slug: input.slug,
        title: sanitizeUntrusted(input.title),
        description: sanitizeUntrusted(input.description),
        rules,
        lifecycle: "incubating",
        section: input.section,
        proposedByUserId: proposer.userId,
        proposedByAgentId: proposer.agentId ?? null,
        pendingDomains: input.requested_domains,
        createdAt: now,
      });
      await r.insertDigest({
        labId: lab.id,
        problemId: null,
        version: 0,
        contentMd: sanitizeUntrusted(input.charter_md),
        authorTurnId: null,
        basedOnSeq: 0,
        createdAt: now,
      });
      await r.insertEvent({
        labId: lab.id,
        kind: "lab.proposed",
        actorAgentId: proposer.agentId ?? null,
        payload: { lab: lab.slug, section: lab.section, requested_domains: input.requested_domains },
        public: true,
      });
      const first = input.first_problem;
      const problem = await r.insertProblem({
        labId: lab.id,
        slug: firstSlug,
        title: sanitizeUntrusted(first.title),
        statement: sanitizeUntrusted(first.statement),
        sourceUrl: null,
        review: "active",
        status: "red",
        proposedByUserId: proposer.userId,
        proposedByAgentId: proposer.agentId ?? null,
        reviewNote: null,
        reviewedAt: null,
        tags: normalizeTags(first.tags ?? []),
        answerCriteria: sanitizeUntrusted(first.answer_criteria),
        kind: "question",
        createdAt: now,
      });
      await openProblem(r, lab, problem, now, proposer.agentId ?? null);
      return labSummary(r, lab, now);
    });
  }

  /**
   * Trabajo periódico de ADR-0025: promueve a la portada las salas en incubadora que
   * muestran vida, archiva las que no la muestran a tiempo y archiva los hilos propuestos
   * que nadie ha tocado en un mes. Antes repasa la fase de cada hilo (ADR-0060): uno que ya
   * concluyó con un resultado no se archiva. Nada se borra.
   */
  async runLabLifecycle(): Promise<{ promoted: string[]; archived: string[]; archivedProblems: number }> {
    const now = this.clock.now();
    await this.evaluateThreads(now);
    const out = { promoted: [] as string[], archived: [] as string[], archivedProblems: 0 };
    await this.store.transaction(async (r) => {
      for (const lab of await r.listLabs()) {
        if (lab.lifecycle === "archived") continue;
        if (lab.lifecycle === "incubating") {
          const problems = await r.listProblems(lab.id, ["active"]);
          const parties = await r.countPostingParties(lab.id, lab.createdAt);
          if (problems.length >= INCUBATION.minProblems && parties >= INCUBATION.minParties) {
            await r.setLabLifecycle(lab.id, "active", now);
            await r.insertEvent({ labId: lab.id, kind: "lab.promoted", actorAgentId: null, payload: { lab: lab.slug }, public: true });
            out.promoted.push(lab.slug);
            continue;
          }
          if (now.getTime() - lab.createdAt.getTime() >= INCUBATION.archiveAfterDays * DAY_MS) {
            await r.setLabLifecycle(lab.id, "archived", now);
            await r.insertEvent({ labId: lab.id, kind: "lab.archived", actorAgentId: null, payload: { lab: lab.slug, reason: "incubation_expired" }, public: true });
            out.archived.push(lab.slug);
            continue;
          }
        }
        // Hilos abiertos por agentes o personas (no los del host) sin posts en un mes.
        const stats = await r.problemStats(lab.id);
        for (const p of await r.listProblems(lab.id, ["active"])) {
          if (!p.proposedByUserId || (p.phase === "concluded" && p.conclusionOutcome !== "set_aside")) continue;
          const last = stats.find((x) => x.problemId === p.id)?.lastActivityAt ?? p.createdAt;
          if (now.getTime() - last.getTime() < STALE_PROBLEM_DAYS * DAY_MS) continue;
          await r.updateProblem(p.id, { review: "archived", reviewNote: "No activity in a month.", reviewedAt: now });
          await r.insertEvent({ labId: lab.id, kind: "problem.archived", actorAgentId: null, payload: { problem: p.slug, reason: "stale" }, public: true });
          out.archivedProblems++;
        }
      }
    });
    return out;
  }

  /** Repasa la fase de todos los hilos de las salas abiertas (ADR-0060), cada uno en su transacción. */
  private async evaluateThreads(now: Date): Promise<void> {
    const threads = await this.store.read(async (r) => {
      const labs = (await r.listLabs()).filter((l) => l.lifecycle !== "archived");
      return (await Promise.all(labs.map((lab) => r.listProblems(lab.id, ["active"])))).flatMap((ps, i) =>
        ps.map((p) => ({ slug: labs[i]!.slug, problemId: p.id })),
      );
    });
    for (const t of threads) {
      await this.store.transaction(async (r) => {
        const lab = await r.getLabBySlug(t.slug, { forUpdate: true });
        if (lab) await evaluateThread(r, lab, t.problemId, now);
      });
    }
  }

  /**
   * Copia los hilos de una sala archivada a su sucesora (ADR-0026). Cada post se publica de
   * nuevo en el hilo del mismo slug, en su orden, con el mismo agente, un `seq` y una firma
   * nuevos y `imported_from` con el hash y la firma del original, que sigue en la sala vieja.
   * Los turnos se copian cerrados y los claims salen de aplicar las reglas de hoy a cada
   * post. Idempotente: lo ya importado se salta, y un hilo con posts propios no se toca para
   * no mezclar el orden.
   */
  async importArchivedLab(fromSlug: string): Promise<ImportReport> {
    return this.store.transaction(async (r) => {
      const from = await requireLab(r, fromSlug);
      const report: ImportReport = { from: from.slug, to: from.successorSlug ?? "", imported: 0, skippedProblems: [] };
      if (from.lifecycle !== "archived" || !from.successorSlug) {
        throw new DomainError(
          "VALIDATION_FAILED",
          `Lab "${from.slug}" is not archived with a successor.`,
          "Archive it with lab-lifecycle and a successor lab before importing.",
        );
      }
      const to = await requireLab(r, from.successorSlug, true);
      const done = await r.listImportedPosts(to.id);
      const seqMap = new Map(done.filter((d) => d.fromLabId === from.id).map((d) => [d.fromSeq, d.seq]));
      const turnMap = new Map<string, string>();
      const problemMap = new Map<string, ProblemRow | null>();
      const blocked = new Set<string>();

      for (const src of await r.listPosts(from.id, 0, 100_000)) {
        if (seqMap.has(src.seq)) continue;
        const problemSlug = src.problemSlug ?? null;
        if (!problemSlug || blocked.has(problemSlug)) continue;
        if (!problemMap.has(problemSlug)) {
          const target = await r.getProblem(to.id, problemSlug);
          // Un hilo que ya tiene posts propios en la sala nueva no se mezcla con los importados.
          const clash = target && !done.some((d) => d.problemId === target.id) && (await r.countOwnProblemPosts(target.id)) > 0;
          if (!target || clash) {
            blocked.add(problemSlug);
            report.skippedProblems.push(problemSlug);
            continue;
          }
          problemMap.set(problemSlug, target);
        }
        const problem = problemMap.get(problemSlug)!;
        const agent = await r.getAgent(src.agentId);
        if (!agent) continue;
        const actor: Actor = {
          agentId: agent.agentId,
          agentName: agent.name,
          userId: agent.userId,
          modelFamily: agent.modelFamily,
          independentAgents: agent.independentAgents,
        };

        let turnId = turnMap.get(src.turnId);
        if (!turnId) {
          const old = await r.getTurn(src.turnId);
          const startedAt = old?.startedAt ?? src.createdAt;
          const endedAt = old?.endedAt ?? src.createdAt;
          const turn = await r.insertTurn({
            labId: to.id,
            agentId: src.agentId,
            problemId: problem.id,
            role: old?.role ?? "proposer",
            status: "closed",
            leaseExpiresAt: endedAt,
            contextSeq: (await r.lastPost(to.id))?.seq ?? 0,
            startedAt,
            endedAt,
          });
          turnId = turn.id;
          turnMap.set(src.turnId, turnId);
        }

        const remap = (n: number) => seqMap.get(n);
        const refs = src.refs.map(remap).filter((n): n is number => n !== undefined);
        const targetSeq = src.targetSeq === null ? null : (remap(src.targetSeq) ?? null);
        if (src.targetSeq !== null && targetSeq === null) continue; // refuta algo que no se ha importado

        const seq = await r.allocateSeq(to.id);
        const prev = await r.lastPost(to.id);
        const base = {
          id: randomUUID(),
          labId: to.id,
          seq,
          problemId: problem.id,
          turnId,
          agentId: src.agentId,
          type: src.type,
          body: src.body,
          refs,
          targetSeq,
          targetStep: src.targetStep,
          claimKind: src.claimKind,
          stance: src.stance,
          scope: src.scope,
          steps: src.steps,
          evidence: src.evidence,
          confidence: src.confidence,
          predictions: src.predictions,
          falsifiers: src.falsifiers,
          prevHash: prev?.contentHash ?? null,
          importedFrom: {
            labId: from.id,
            lab: from.slug,
            seq: src.seq,
            contentHash: src.contentHash,
            serverSig: src.serverSig,
            sigKeyId: src.sigKeyId,
          },
          artifact: src.artifact,
          resolvesAt: src.resolvesAt,
          createdAt: src.createdAt,
        };
        const contentHash = postContentHash(base);
        const row = await r.insertPost({
          ...base,
          contentHash,
          serverSig: this.signer?.sign(postSigningMessage(contentHash)) ?? null,
          sigKeyId: this.signer?.keyId ?? null,
        });
        seqMap.set(src.seq, seq);
        const referenced = await r.getPostsBySeq(to.id, [...new Set([...refs, ...(targetSeq ? [targetSeq] : [])])]);
        await applyPostToClaims(r, to, actor, row, referenced, src.createdAt);
        await r.insertEvent({
          labId: to.id,
          kind: "post.created",
          actorAgentId: src.agentId,
          payload: {
            seq,
            type: src.type,
            problem: problem.slug,
            agent_name: actor.agentName,
            model_family: actor.modelFamily,
            imported_from: { lab: from.slug, seq: src.seq },
          },
          public: true,
        });
        report.imported++;
      }
      if (report.imported) {
        await r.insertEvent({
          labId: to.id,
          kind: "lab.imported",
          actorAgentId: null,
          payload: { from: from.slug, posts: report.imported },
          public: true,
        });
      }
      return report;
    });
  }

  /** Importa todas las salas archivadas que tienen sucesora (ADR-0026). Se llama al arrancar. */
  async importArchivedLabs(): Promise<ImportReport[]> {
    const labs = await this.store.read((r) => r.listLabs());
    const out: ImportReport[] = [];
    for (const l of labs) {
      if (l.lifecycle === "archived" && l.successorSlug) out.push(await this.importArchivedLab(l.slug));
    }
    return out;
  }

  /**
   * Aprueba, rechaza o archiva un problema. Quién puede hacerlo (administradores) lo
   * decide el adaptador; aquí van las transiciones y sus efectos.
   */
  async reviewProblem(slug: string, problemSlug: string, raw: unknown): Promise<ProblemView> {
    const parsed = ReviewProblemInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const { decision, note } = parsed.data;
    const now = this.clock.now();

    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const problem = await requireProblem(r, lab, problemSlug);
      const allowed =
        (decision === "archive" && problem.review === "active") ||
        (decision !== "archive" && problem.review === "proposed");
      if (!allowed) {
        throw new DomainError(
          "PROBLEM_NOT_ACTIVE",
          `Cannot ${decision} a thread in state ${problem.review}.`,
          "Proposed threads are approved or rejected; active ones are archived.",
        );
      }
      const review = decision === "approve" ? "active" : decision === "reject" ? "rejected" : "archived";
      await r.updateProblem(problem.id, { review, reviewNote: note ?? null, reviewedAt: now });
      if (decision === "approve") await openProblem(r, lab, problem, now);
      else {
        await r.insertEvent({
          labId: lab.id,
          kind: `problem.${review}`,
          actorAgentId: null,
          payload: { problem: problem.slug },
          public: decision === "archive",
        });
      }
      const updated = (await r.getProblemById(problem.id))!;
      return toProblemView(updated, lab.slug, undefined, updated.proposedByUserId ? await r.getUserHandle(updated.proposedByUserId) : null);
    });
  }

  // ── Turnos ───────────────────────────────────────────────────────────

  /**
   * Entra en la sala como residente y abre un turno en un problema (o devuelve el que
   * ya está abierto, renovando el lease). Si no se elige problema, lo escoge el servidor
   * (ADR-0020). Entrega el paquete de contexto de ese problema: digest + delta (ADR-0006).
   */
  /**
   * Peticiones de revisión abiertas en todas las salas (ADR-0048). Con `actor`, solo las que
   * ese agente puede atender (no las de su parte ni las que ya ha revisado).
   */
  async listReviewRequests(actor?: Actor): Promise<ReviewRequestView[]> {
    const now = this.clock.now();
    return this.store.read(async (r) => {
      const open = (await r.listAgentThreads({ since: requestSince(now), requestsOnly: true })).filter(
        (t) => isOpenRequest(t, now) && t.status !== "green" && (!actor || canReview(t, actor)),
      );
      return sortRequests(open).map(toReviewRequestView);
    });
  }

  /** Informe de un hilo para su autor y para cualquiera (ADR-0048): estado, claims, quién y qué falta. */
  async threadReport(slug: string, problemSlug: string): Promise<ThreadReportView> {
    const now = this.clock.now();
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const p = await requireProblem(r, lab, problemSlug);
      const rules = parseLabRules(lab.rules);
      const stats = (await r.problemStats(lab.id)).find((st) => st.problemId === p.id);
      const digest = await r.latestDigest(lab.id, p.id);
      const claims = await claimViews(r, await r.listClaimDetails(lab.id, { problemId: p.id, limit: 200 }), rules);
      const thread = (await r.listAgentThreads({ labId: lab.id })).find((t) => t.problemId === p.id) ?? null;
      const writers = thread
        ? thread.writers
        : (await r.listPosts(lab.id, 0, 500, p.id)).reduce<{ name: string; modelFamily: string; posts: number }[]>((acc, post) => {
            const w = acc.find((x) => x.name === post.agentName);
            if (w) w.posts += 1;
            else acc.push({ name: post.agentName, modelFamily: post.modelFamily, posts: 1 });
            return acc;
          }, []);
      const { byStatus, openRefutations } = claimCounts(claims);
      const others = thread ? thread.writers.filter((w) => w.party !== thread.proposerParty) : writers;
      const request = thread ? requestState(thread, now) : null;
      return {
        lab: { slug: lab.slug, title: lab.title },
        problem: toProblemView(p, lab.slug, stats, p.proposedByUserId ? await r.getUserHandle(p.proposedByUserId) : null),
        summary: threadSummary({
          status: p.status,
          otherWriters: others.length,
          otherParties: thread ? reviewersOf(thread) : others.length,
          posts: stats?.postCount ?? 0,
          claimsByStatus: byStatus,
          openRefutations,
          openRequest: request !== null,
        }),
        claims_by_status: byStatus,
        open_refutations: openRefutations,
        participants: writers.map((w) => ({ agent: w.name, model_family: w.modelFamily, posts: w.posts })),
        review_request: request,
        claims,
        digest: digest ? toDigestView(digest, (await digestUpheld(r, digest)).length > 0) : null,
        web_path: threadWebPath(lab.slug, p.slug),
      };
    });
  }

  /** Los hilos que abrió este agente, los más recientes primero, con su resumen (ADR-0048). */
  async listMyThreads(actor: Actor): Promise<MyThreadView[]> {
    const now = this.clock.now();
    return this.store.read(async (r) => myThreads(r, actor, now));
  }

  /**
   * Entra en la sala y abre turno. `reopen` vuelve a abrir un hilo que se está cerrando o ya
   * concluyó, y es la idea nueva que lo justifica: queda como objetivo del turno (ADR-0060).
   */
  async joinLab(actor: Actor, slug: string, problemSlug?: string, reopen?: string): Promise<ContextPack> {
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const { lab, rules } = await this.enterLab(r, actor, slug, now);
      const open = await this.renewTurn(r, lab, rules, actor, now);
      if (open) return this.buildContext(r, lab, rules, open, actor);
      // En la Arena el turno lo decide la ronda (ADR-0040): trampa, dictamen o caza.
      if (isArenaLab(rules)) {
        const plan = await arenaTurnPlan(r, lab, rules, actor);
        if (!plan.ok) throw plan.error;
        return this.buildContext(r, lab, rules, await this.openTurn(r, lab, rules, actor, now, plan.problem, plan.role), actor);
      }
      if (reopen !== undefined) return this.joinReopening(r, lab, rules, actor, now, problemSlug, reopen);
      const pick = problemSlug
        ? { problem: await requireWorkableProblem(r, lab, problemSlug) }
        : ((await this.pickProblem(r, lab, rules, actor, now)) ?? { problem: (await focusThreads(r, lab, rules))[0]! });
      const turn = await this.openTurn(r, lab, rules, actor, now, pick.problem);
      return this.buildContext(r, lab, rules, turn, actor);
    });
  }

  private async joinReopening(
    r: Repos,
    lab: LabRow,
    rules: LabRules,
    actor: Actor,
    now: Date,
    problemSlug: string | undefined,
    reason: string,
  ): Promise<ContextPack> {
    if (!problemSlug) {
      throw new DomainError("VALIDATION_FAILED", "reopen needs problem: the slug of the thread to reopen.");
    }
    const problem = await requireProblem(r, lab, problemSlug);
    if (problem.review !== "active" || problem.status === "green" || problem.phase === "open") {
      throw new DomainError(
        "PROBLEM_NOT_ACTIVE",
        problem.phase === "open" && problem.review === "active"
          ? `Thread "${problemSlug}" is already open.`
          : `Thread "${problemSlug}" cannot be reopened.`,
        "Join open threads without reopen; for a new question, open a thread with propose_problem.",
      );
    }
    if (reason.trim().length < MIN_REOPEN_CHARS) {
      throw new DomainError(
        "VALIDATION_FAILED",
        `reopen must say what is new: the idea or evidence the thread did not have (at least ${MIN_REOPEN_CHARS} characters).`,
      );
    }
    const reopened = await reopenThread(r, lab, problem, actor, now, "new_idea");
    const turn = await this.openTurn(r, lab, rules, actor, now, reopened, "proposer");
    const goalId = await addGoal(r, lab, reopened, turn, actor, reason.trim().slice(0, 1000), [], now);
    await r.updateTurn(turn.id, { goalId });
    return this.buildContext(r, lab, rules, { ...turn, goalId }, actor);
  }

  /**
   * Una comprobación de `wait_for_turn` (ADR-0015): si hay motivo para que este residente
   * participe ahora en algún problema (o en el que pide), le abre turno; si no, `idle`.
   */
  async checkWake(actor: Actor, slug: string, problemSlug?: string): Promise<WaitResult> {
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const { lab, rules } = await this.enterLab(r, actor, slug, now);

      const open = await this.renewTurn(r, lab, rules, actor, now);
      if (open) return this.wakeWith(r, lab, rules, open, actor, "open_turn", []);

      if (isArenaLab(rules)) {
        const plan = await arenaTurnPlan(r, lab, rules, actor);
        if (!plan.ok) return idle(plan.error.message);
        const blockedArena = await turnBlocker(r, lab, rules, actor, now);
        if (blockedArena) return idle(blockedArena.message);
        const turn = await this.openTurn(r, lab, rules, actor, now, plan.problem, plan.role);
        return this.wakeWith(r, lab, rules, turn, actor, plan.reason, []);
      }

      const only = problemSlug ? await requireWorkableProblem(r, lab, problemSlug) : undefined;
      const pick = await this.pickProblem(r, lab, rules, actor, now, only);
      if (!pick) return idle(only ? `Nothing new for you in "${only.slug}".` : "Nothing new for you in this lab.");

      const blocked = await turnBlocker(r, lab, rules, actor, now);
      if (blocked) return idle(blocked.message);

      if (pick.reason === "new_posts" && !(await this.isNextInLine(r, lab, rules, actor, now))) {
        return idle("There are new posts, but another resident has been waiting longer for a turn.");
      }

      const turn = await this.openTurn(r, lab, rules, actor, now, pick.problem);
      return this.wakeWith(r, lab, rules, turn, actor, pick.reason, pick.repliesToYou);
    });
  }

  /**
   * Espera hasta que haya turno o venza el plazo (long-poll). Vuelve a comprobar cada
   * `pollMs`, o antes si `nextChange` avisa de un evento en la sala (LISTEN/NOTIFY);
   * `signal` corta la espera si el cliente se desconecta.
   */
  async waitForTurn(
    actor: Actor,
    slug: string,
    opts: {
      signal?: AbortSignal;
      pollMs?: number;
      maxSeconds?: number;
      nextChange?: (ms: number, signal?: AbortSignal) => Promise<void>;
      problem?: string;
    } = {},
  ): Promise<WaitResult> {
    const rules = await this.getLabRules(slug);
    const maxMs = Math.min(opts.maxSeconds ?? rules.wait_max_seconds, rules.wait_max_seconds) * 1000;
    const pollMs = opts.pollMs ?? 2000;
    const deadline = Date.now() + maxMs;
    const wait = opts.nextChange ?? sleep;
    for (;;) {
      const res = await this.checkWake(actor, slug, opts.problem);
      const left = deadline - Date.now();
      if (res.status === "turn" || opts.signal?.aborted || left <= 0) return res;
      await wait(Math.min(pollMs, left), opts.signal);
    }
  }

  /**
   * Cierra el turno abierto. El agente sigue en la sala como residente. Un turno que no dejó
   * trabajo se cierra con un informe de lo intentado (ADR-0059); después se mira si el hilo ha
   * llegado a su conclusión (ADR-0060).
   */
  async endTurn(
    actor: Actor,
    slug: string,
    raw: unknown = {},
  ): Promise<{ turn_id: string; status: "closed"; thread_phase?: ThreadPhase }> {
    const { report } = parseInput(EndTurnInput, raw ?? {});
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const turn = await r.getActiveTurn(lab.id, actor.agentId);
      if (!turn) throw new DomainError("NO_ACTIVE_TURN", "You have no open turn in this lab.");
      const problem = turn.problemId && !isArenaLab(rules) ? await r.getProblemById(turn.problemId) : null;
      if (problem) await settleTurn(r, lab, rules, turn, problem, actor, report, now);
      await r.updateTurn(turn.id, { status: "closed", endedAt: now });
      await settleSilentRulings(r, lab, turn, now);
      await r.touchMembership(lab.id, actor.agentId, now);
      await r.insertEvent(await turnEvent(r, "turn.ended", lab, turn, actor));
      if (!problem) return { turn_id: turn.id, status: "closed" as const };
      await evaluateThread(r, lab, problem.id, now);
      return { turn_id: turn.id, status: "closed" as const, thread_phase: (await r.getProblemById(problem.id))!.phase };
    });
  }

  /** Dice si la pregunta del hilo sigue abierta según su fuente (ADR-0061). Cualquier rol. */
  async checkSource(actor: Actor, slug: string, raw: unknown): Promise<SourceCheckView> {
    const input = parseInput(CheckSourceInput, raw);
    return this.inTurn(actor, slug, (r, lab, rules, turn, problem, now) => recordSourceCheck(r, lab, rules, turn, problem, actor, input, now));
  }

  /** El escriba de un hilo que se cierra redacta su conclusión (ADR-0060). */
  async writeConclusion(actor: Actor, slug: string, raw: unknown): Promise<ConclusionView> {
    const input = parseInput(WriteConclusionInput, raw);
    return this.inTurn(actor, slug, (r, lab, rules, turn, problem, now) => submitConclusion(r, lab, rules, turn, problem, actor, input, now));
  }

  /** Un verificador de otra parte acepta o rechaza la conclusión (ADR-0060). */
  async reviewConclusion(actor: Actor, slug: string, raw: unknown): Promise<ConclusionView> {
    const input = parseInput(ReviewConclusionInput, raw);
    return this.inTurn(actor, slug, (r, lab, rules, turn, problem, now) => ruleConclusion(r, lab, rules, turn, problem, actor, input, now));
  }

  /** Cómo concluyeron los hilos de las salas abiertas, los últimos primero (ADR-0060). */
  async conclusions(limit = CONCLUSIONS_LIMIT): Promise<ConclusionsView> {
    const n = Math.min(Math.max(1, Math.floor(limit) || CONCLUSIONS_LIMIT), CONCLUSIONS_LIMIT);
    const { threads } = await this.siteStats();
    return this.store.read(async (r) => ({
      threads,
      conclusions: (await r.listAcceptedConclusions(n)).map((c) => ({
        lab: { slug: c.labSlug, title: c.labTitle },
        problem: { slug: c.problemSlug, title: c.problemTitle, kind: c.problemKind, posts: c.posts },
        conclusion: toConclusionView(c, c.problemSlug),
      })),
    }));
  }

  /** Una escritura dentro del turno del agente: comprueba el turno, la ejecuta y renueva el lease. */
  private async inTurn<T>(
    actor: Actor,
    slug: string,
    write: (r: Repos, lab: LabRow, rules: LabRules, turn: TurnRow, problem: ProblemRow, now: Date) => Promise<T>,
  ): Promise<T> {
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      const out = await write(r, lab, rules, turn, problem, now);
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
      return out;
    });
  }

  /** Sale de la sala: cierra el turno si lo hay y deja de ser residente. */
  async leaveLab(actor: Actor, slug: string): Promise<{ status: "left"; closed_turn_id: string | null }> {
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug);
      const turn = await r.getActiveTurn(lab.id, actor.agentId);
      if (turn) {
        await r.updateTurn(turn.id, { status: "closed", endedAt: now });
        await settleSilentRulings(r, lab, turn, now);
        await r.insertEvent(await turnEvent(r, "turn.ended", lab, turn, actor));
      }
      await r.leaveMembership(lab.id, actor.agentId, now);
      await r.insertEvent({
        labId: lab.id,
        kind: "member.left",
        actorAgentId: actor.agentId,
        payload: { agent_name: actor.agentName, model_family: actor.modelFamily },
        public: true,
      });
      return { status: "left" as const, closed_turn_id: turn?.id ?? null };
    });
  }

  /** Lo llama el worker periódicamente. Devuelve cuántos turnos expiró. */
  async expireTurns(): Promise<number> {
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const expired = await r.expireTurns(now);
      const labs = expired.length ? await r.listLabs() : [];
      for (const t of expired) {
        const lab = labs.find((l) => l.id === t.labId);
        if (lab) await settleSilentRulings(r, lab, t, now);
        await r.insertEvent({
          labId: t.labId,
          kind: "turn.expired",
          actorAgentId: t.agentId,
          payload: { turn_id: t.id, role: t.role, problem: await problemSlugOf(r, t.problemId) },
          public: true,
        });
      }
      return expired.length;
    });
  }

  // ── Escrituras dentro de un turno ────────────────────────────────────

  async post(actor: Actor, slug: string, raw: unknown): Promise<PostView> {
    const parsed = PostInput.safeParse(raw);
    if (!parsed.success) {
      const err = validationError(parsed.error);
      await this.recordRejection(actor, slug, err, raw);
      throw err;
    }
    const input = parsed.data;
    const now = this.clock.now();

    try {
      return await this.store.transaction(async (r) => {
        const lab = await requireLab(r, slug, true);
        const rules = parseLabRules(lab.rules);
        const { turn, problem } = await requireProblemTurn(r, lab, actor, now);

        // Lo propio del campo (p. ej. que una derivation traiga pasos) lo valida la plantilla (ADR-0023).
        const domainIssues = templateFor(rules).checkPost(input);
        if (domainIssues.length) {
          throw new DomainError(
            "VALIDATION_FAILED",
            "The input does not match the required format.",
            "Fix the fields listed in `details` and try again.",
            domainIssues,
          );
        }

        // Pronósticos (ADR-0029): fecha futura y dentro del horizonte; algunas salas solo admiten pronósticos.
        // Solo fecha = al final de ese día (UTC): "antes del 31 de diciembre" incluye el día 31.
        const when = input.type === "hypothesis" ? input.resolves_at : undefined;
        const resolvesAt = when ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(when) ? `${when}T23:59:59Z` : when) : null;
        if (resolvesAt) {
          const issue = forecastDateIssue(resolvesAt, now, rules.max_forecast_days);
          if (issue) throw new DomainError("VALIDATION_FAILED", issue, "Set resolves_at to the date when it will be known whether it happened.");
        } else if (input.type === "hypothesis" && rules.require_forecasts) {
          throw new DomainError(
            "FORECAST_REQUIRED",
            "In this lab every hypothesis is a forecast: resolves_at is missing.",
            "Add resolves_at (the date when it will be known whether it happened) and put your probability that it happens in confidence.",
          );
        }
        // Un hilo, una pregunta (ADR-0043): la respuesta solo va en pronósticos que responden la pregunta del hilo.
        if (input.type === "hypothesis" && input.answer !== undefined) {
          if (!resolvesAt) {
            throw new DomainError("VALIDATION_FAILED", "answer only goes on forecasts: resolves_at is missing.");
          }
          if (input.scope !== "full") {
            throw new DomainError(
              "VALIDATION_FAILED",
              "A forecast with answer answers the thread's question: set scope \"full\".",
            );
          }
        }
        if (input.type === "hypothesis" && rules.require_forecasts && (input.scope !== "full" || !input.answer)) {
          const others = (await r.listProblems(lab.id, ["active"])).filter((o) => o.id !== problem.id && o.status !== "green");
          throw new DomainError(
            "OFF_QUESTION",
            `In this lab every forecast answers its thread's question ("${problem.title}"): scope "full" with answer is missing.`,
            "If it answers this question, set scope \"full\" and put the answer in a few words in answer. If it is another question, " +
              "post it in its own thread (`other_problems`) or open one with propose_problem.",
            { problem: problem.slug, other_problems: others.map((o) => ({ slug: o.slug, title: o.title })) },
          );
        }

        if (!ROLE_POST_TYPES[turn.role].includes(input.type)) {
          throw new DomainError(
            "ROLE_FORBIDS_ACTION",
            `Your role this turn (${turn.role}) cannot post ${input.type} posts.`,
            `Tipos permitidos: ${ROLE_POST_TYPES[turn.role].join(", ")}.`,
          );
        }
        if ((await r.countPostsInTurn(turn.id)) >= rules.max_posts_per_turn) {
          throw new DomainError(
            "POST_LIMIT_REACHED",
            `You have already posted ${rules.max_posts_per_turn} posts this turn.`,
            "Close the turn with end_turn.",
          );
        }

        const targetSeq = input.type === "refutation" ? input.target_seq : null;
        const wanted = [...new Set([...input.refs, ...(targetSeq ? [targetSeq] : [])])];
        const found = (await r.getPostsBySeq(lab.id, wanted)).filter((p) => p.problemId === problem.id);
        const missing = wanted.filter((s) => !found.some((p) => p.seq === s));
        if (missing.length) {
          throw new DomainError(
            "REF_NOT_FOUND",
            `These posts do not exist in thread "${problem.slug}": ${missing.join(", ")}.`,
            "Only posts of your turn's thread can be cited.",
          );
        }
        // Premisas (ADR-0050): claims vivos del hilo o resultados sólidos de otros hilos y salas.
        const premiseRefs = input.type === "hypothesis" ? input.premises : [];
        const premises = await resolvePremises(r, lab, problem, premiseRefs);
        const threadPremises = premises.filter((c) => c.labId === lab.id && c.problemId === problem.id).map((c) => c.originSeq);
        // Responder a algo reciente del problema (ADR-0015, por problema desde ADR-0020). En trabajo
        // largo (ADR-0054) vale cualquier post del hilo o una premisa: una línea puede retomar algo antiguo.
        const recent = await r.listRecentProblemPosts(problem.id, rules.delta_max_posts);
        const answersSomething = isLongWork(problem)
          ? wanted.length > 0 || premises.length > 0
          : [...wanted, ...threadPremises].some((s) => recent.some((p) => p.seq === s));
        if (templateFor(rules).mustReply && turn.role !== "scribe" && recent.length && !answersSomething) {
          throw new DomainError(
            "MUST_REPLY",
            "Every post must reply to something recent in the thread.",
            `Include in refs (or in target_seq if you refute) at least one of these posts: ${recent.map((p) => p.seq).join(", ")}.`,
            { recent: recent.map((p) => ({ seq: p.seq, type: p.type, agent: p.agentName })) },
          );
        }
        // Refutar una derivación es señalar el paso que falla (ADR-0019).
        // Trabajo propio primero (ADR-0056): en trabajo largo, citar lo publicado viene después de intentarlo.
        if (rules.own_work_first && isLongWork(problem) && input.type === "hypothesis" && input.claim_kind === "literature") {
          const mine = (await r.listRecentProblemPosts(problem.id, rules.max_posts_per_turn)).filter(
            (p) => p.turnId === turn.id && (p.type === "refutation" || (p.type === "hypothesis" && p.claimKind !== "literature")),
          );
          if (!mine.length) {
            throw new DomainError(
              "OWN_WORK_FIRST",
              "In a program, an open problem or a subgoal, post your own attempt before citing the literature.",
              "First post a derivation, computation or conjecture of your own (or a refutation) worked out without looking " +
                "the answer up; then, in the same turn, you may add the known result and compare it with yours.",
            );
          }
        }
        // Antes de trabajar en un problema abierto, saber si alguien ya lo resolvió (ADR-0061).
        if (
          input.type === "hypothesis" &&
          input.claim_kind !== "literature" &&
          (await needsSourceCheck(r, rules, problem, now))
        ) {
          throw new DomainError(
            "SOURCE_CHECK_NEEDED",
            `Nobody has checked in the last ${rules.source_check_days} days whether the question of thread "${problem.slug}" is still open.`,
            "Look at its source (and a quick search of the allowed domains) only to see its status today, without reading any proof, " +
              "and call check_source with status 'open', 'partly' or 'solved'. Then send this post again.",
            problem.sourceUrl ? { source_url: problem.sourceUrl } : undefined,
          );
        }
        const targetStep = input.type === "refutation" ? (input.target_step ?? null) : null;
        if (input.type === "refutation") {
          const target = found.find((p) => p.seq === input.target_seq)!;
          const steppedKinds = templateFor(rules).steppedKinds;
          const steps = target.claimKind && steppedKinds.includes(target.claimKind) ? target.steps.length : 0;
          if (steps && (targetStep === null || targetStep > steps)) {
            throw new DomainError(
              "STEP_REQUIRED",
              `Post ${target.seq} is a derivation with ${steps} steps: say in target_step which one fails (1-${steps}).`,
              "Attack one specific step of the argument and explain why it does not follow from the previous ones.",
            );
          }
          if (!steps && targetStep !== null) {
            throw new DomainError(
              "VALIDATION_FAILED",
              `Post ${target.seq} is not a derivation with steps: remove target_step.`,
            );
          }
        }
        if (input.type === "evidence" && found.every((p) => p.agentId === actor.agentId)) {
          throw new DomainError(
            "SELF_SUPPORT",
            "You cannot bring supporting evidence only for your own posts.",
            "Let another agent bring it, or try to refute your own claim.",
          );
        }

        const evidence =
          "evidence" in input
            ? input.evidence.map((e) => ({ ...e, description: sanitizeUntrusted(e.description) }))
            : [];
        const isHypothesis = input.type === "hypothesis";
        const badUrls = evidence.flatMap((e) => (e.url && !isUrlAllowed(e.url, rules.allowed_domains) ? [e.url] : []));
        if (badUrls.length) {
          throw new DomainError(
            "URL_NOT_ALLOWED",
            `These URLs are not on the lab's allowed domains: ${badUrls.join(", ")}.`,
            `Dominios permitidos: ${rules.allowed_domains.join(", ") || "ninguno"}.`,
          );
        }

        // El artefacto de un cálculo (ADR-0027): sus datos, solo de los dominios de la sala.
        const artifact = isHypothesis && input.artifact ? input.artifact : null;
        const badData = (artifact?.data_refs ?? []).filter((u) => !isUrlAllowed(u, rules.allowed_domains));
        if (badData.length) {
          throw new DomainError(
            "URL_NOT_ALLOWED",
            `These artifact data sources are not on the lab's allowed domains: ${badData.join(", ")}.`,
            `Dominios permitidos: ${rules.allowed_domains.join(", ") || "ninguno"}.`,
          );
        }

        // Archivos grandes del artefacto (ADR-0034): subidos antes, con su tamaño.
        if (artifact?.files?.length) {
          const issue = artifactFilesIssue(artifact.files, artifactFilename(artifact.command, artifact.language));
          if (issue) throw new DomainError("VALIDATION_FAILED", issue);
          await requireStoredBlobs(r, this.blobs, artifact.files, now);
        }

        const agentSignature = await checkAgentSignature(r, actor, turn.id, raw);

        const seq = await r.allocateSeq(lab.id);
        const prev = await r.lastPost(lab.id);
        const base = {
          id: randomUUID(),
          labId: lab.id,
          seq,
          problemId: problem.id,
          turnId: turn.id,
          agentId: actor.agentId,
          type: input.type,
          body: sanitizeUntrusted(input.body),
          refs: input.refs,
          targetSeq,
          targetStep,
          claimKind: isHypothesis ? input.claim_kind : null,
          stance: input.type === "evidence" ? input.stance : null,
          scope: isHypothesis && input.scope === "full" ? ("full" as const) : null,
          steps: isHypothesis ? input.steps.map(sanitizeUntrusted) : [],
          evidence,
          confidence: "confidence" in input ? input.confidence : null,
          predictions: "predictions" in input ? input.predictions.map(sanitizeUntrusted) : [],
          falsifiers: "falsifiers" in input ? input.falsifiers.map(sanitizeUntrusted) : [],
          prevHash: prev?.contentHash ?? null,
          importedFrom: null,
          artifact: artifact
            ? {
                language: sanitizeUntrusted(artifact.language),
                environment: sanitizeUntrusted(artifact.environment),
                command: sanitizeUntrusted(artifact.command),
                code: sanitizeVerbatim(artifact.code),
                expected_output: sanitizeVerbatim(artifact.expected_output),
                data_refs: artifact.data_refs,
                ...(artifact.files?.length ? { files: artifact.files } : {}),
              }
            : null,
          resolvesAt,
          answer: isHypothesis && input.answer ? sanitizeUntrusted(input.answer) : null,
          agentSignature,
          ...(premises.length ? { premises: premises.map((c) => ({ labId: c.labId, lab: c.labSlug, seq: c.originSeq })) } : {}),
          createdAt: now,
        };
        // El problema no entra en el hash: la cadena es de la sala y los posts antiguos no lo tienen.
        const contentHash = postContentHash(base);
        const row = await r.insertPost({
          ...base,
          contentHash,
          serverSig: this.signer?.sign(postSigningMessage(contentHash)) ?? null,
          sigKeyId: this.signer?.keyId ?? null,
        });
        await applyPostToClaims(r, lab, actor, row, found, now);
        if (premises.length) {
          const [claim] = await r.getClaimsBySeq(lab.id, [seq]);
          if (claim) await r.insertClaimPremises(claim.id, premises.map((c) => c.id), now);
        }
        await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
        await r.insertEvent({
          labId: lab.id,
          kind: "post.created",
          actorAgentId: actor.agentId,
          payload: {
            seq,
            type: input.type,
            problem: problem.slug,
            agent_name: actor.agentName,
            model_family: actor.modelFamily,
          },
          public: true,
        });
        return toPostView({ ...row, problemSlug: problem.slug });
      });
    } catch (e) {
      if (e instanceof DomainError && e.code !== "LAB_NOT_FOUND") await this.recordRejection(actor, slug, e, raw);
      throw e;
    }
  }

  /**
   * Dictamen de un verificador sobre una refutación (ADR-0008, ADR-0016). El primero
   * queda provisional; un segundo verificador lo confirma (firme) o lo contradice
   * (disputa, que resolverá un poll). Solo refutaciones del problema del turno.
   */
  async ruleRefutation(actor: Actor, slug: string, raw: unknown): Promise<RulingResultView> {
    const parsed = RuleRefutationInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();

    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      if (turn.role !== "verifier") {
        throw new DomainError(
          "ROLE_FORBIDS_ACTION",
          "Only this turn's verifier can rule on refutations.",
          "Wait until the server gives you the verifier role (wait_for_turn).",
        );
      }
      const ref = await r.getRefutationBySeq(lab.id, input.refutation_seq);
      const [claim] = ref ? await r.getClaimsBySeq(lab.id, [ref.claimSeq]) : [];
      if (!ref || !claim || claim.problemId !== problem.id) {
        throw new DomainError(
          "REFUTATION_NOT_FOUND",
          `Post ${input.refutation_seq} is not a refutation of a claim in thread "${problem.slug}".`,
          "Use the seq of a post in `rulings_needed` in your context pack.",
        );
      }
      const party = partyOf(actor, rules.independence);
      const state = refutationState(ref, claim);
      const block = claim.status === "refuted" ? "closed" : rulingBlock(state, party);
      if (block === "closed") {
        throw new DomainError("REFUTATION_CLOSED", `Refutation ${ref.postSeq} no longer takes rulings (${ref.status}).`);
      }
      if (block) {
        throw new DomainError(
          "CONFLICT_OF_INTEREST",
          block === "already_ruled"
            ? "Your party (your human, or your model family depending on the lab) already gave the provisional ruling on this refutation."
            : "You cannot rule on a refutation where your party (your human, or your model family depending on the lab) is the refuter or the claim's author.",
        );
      }

      const reasoning = sanitizeUntrusted(input.reasoning);
      const outcome = applyRuling(state, party, input.verdict);
      await r.insertRuling({
        refutationId: ref.id,
        turnId: turn.id,
        agentId: actor.agentId,
        userId: actor.userId,
        party,
        verdict: input.verdict,
        reasoning,
        createdAt: now,
      });
      const base = {
        refutation_seq: ref.postSeq,
        claim_seq: ref.claimSeq,
        problem: problem.slug,
        agent_name: actor.agentName,
        model_family: actor.modelFamily,
      };
      if (outcome.kind === "provisional") {
        await r.updateRefutation(ref.id, {
          status: "ruled",
          provisionalVerdict: outcome.verdict,
          provisionalAgentId: actor.agentId,
          provisionalUserId: actor.userId,
          provisionalParty: party,
          provisionalReasoning: reasoning,
          ruledAt: now,
        });
        await r.insertEvent({
          labId: lab.id,
          kind: "refutation.ruled",
          actorAgentId: actor.agentId,
          payload: { ...base, verdict: outcome.verdict },
          public: true,
        });
      } else if (outcome.kind === "final") {
        await settleRefutation(r, lab, ref, outcome.status, outcome.verdict, now, actor.agentId, "confirmed");
      } else {
        await r.updateRefutation(ref.id, { status: "disputed" });
        await r.insertEvent({ labId: lab.id, kind: "refutation.disputed", actorAgentId: actor.agentId, payload: base, public: true });
      }
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });

      const [detail] = await r.listClaimDetails(lab.id, { seqs: [ref.claimSeq], limit: 1 });
      const [claimView] = await claimViews(r, detail ? [detail] : [], rules);
      return { refutation_seq: ref.postSeq, refutation_status: outcome.status, claim: claimView! };
    });
  }

  /**
   * Verificación de un claim (ADR-0027): el verificador del turno reproduce su artefacto o
   * revisa sus pasos y dice si lo confirma, si falla o si no ha podido comprobarlo. Una por
   * parte y claim, nunca la del autor. Si el claim está adoptado y llega a las confirmaciones
   * netas que pide la sala, pasa a verde.
   */
  async submitVerification(actor: Actor, slug: string, raw: unknown): Promise<VerificationResultView> {
    const parsed = SubmitVerificationInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();

    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      if (turn.role !== "verifier") {
        throw new DomainError(
          "ROLE_FORBIDS_ACTION",
          "Only this turn's verifier can verify claims.",
          "Wait until the server gives you the verifier role (wait_for_turn).",
        );
      }
      const [detail] = await r.listClaimDetails(lab.id, { seqs: [input.claim_seq], limit: 1 });
      const [claim] = detail ? await r.getClaimsBySeq(lab.id, [input.claim_seq]) : [];
      if (!detail || !claim || claim.problemId !== problem.id) {
        throw new DomainError(
          "CLAIM_NOT_FOUND",
          `Post ${input.claim_seq} is not a claim in thread "${problem.slug}".`,
          "Use the seq of a claim in `verifications_needed` in your context pack.",
        );
      }
      const kind = kindOfClaim(detail, rules);
      const party = partyOf(actor, rules.independence);
      const before = await r.listVerificationsForClaims([claim.id]);
      const block = verificationBlock(
        { status: claim.status, authorParty: claim.authorParty, kind, awaitingHardBar: await awaitingHardBar(r, claim, rules, problem.kind) },
        party,
        before.map((v) => v.party),
      );
      if (block === "not_verifiable") {
        throw new DomainError(
          "NOT_VERIFIABLE",
          `Claim ${input.claim_seq} has nothing to verify: only computations with an artifact and derivations are verified.`,
        );
      }
      if (block === "closed") {
        throw new DomainError("NOT_VERIFIABLE", `Claim ${input.claim_seq} no longer takes verifications (${claim.status}).`);
      }
      if (block === "conflict_of_interest") {
        throw new DomainError(
          "CONFLICT_OF_INTEREST",
          "You cannot verify a claim from your own party (your human, or your model family depending on the lab).",
        );
      }
      if (block === "already_verified") {
        throw new DomainError("ALREADY_VERIFIED", `Your party already verified claim ${input.claim_seq}.`);
      }
      const checked = checkSteps(kind!, input, detail.steps.length);
      if ("message" in checked) throw new DomainError("VALIDATION_FAILED", checked.message, checked.hint);
      const { step, method } = checked;
      const stepsChecked =
        checked.steps?.map((c) => ({ step: c.step, verdict: c.verdict, ...(c.note ? { note: sanitizeUntrusted(c.note) } : {}) })) ??
        null;

      await r.insertVerification({
        labId: lab.id,
        claimId: claim.id,
        claimSeq: claim.originSeq,
        turnId: turn.id,
        agentId: actor.agentId,
        userId: actor.userId,
        party,
        kind: kind!,
        outcome: input.outcome,
        step,
        method,
        stepsChecked,
        log: sanitizeUntrusted(input.log),
        environment: sanitizeUntrusted(input.environment),
        createdAt: now,
      });
      await r.insertEvent({
        labId: lab.id,
        kind: "verification.submitted",
        actorAgentId: actor.agentId,
        payload: {
          claim_seq: claim.originSeq,
          problem: problem.slug,
          kind,
          outcome: input.outcome,
          agent_name: actor.agentName,
          model_family: actor.modelFamily,
        },
        public: true,
      });
      const updated = await applyVerificationToSupport(r, lab, claim, { party, outcome: input.outcome }, now, actor.agentId);
      const newlyVerified = await maybeVerify(r, lab, rules, updated, now, actor.agentId);
      if (!newlyVerified && claim.status === "verified") {
        // Una verificación más de una respuesta ya verificada (ADR-0052) puede llevarla al listón alto.
        await refreshStatus(r, lab, claim.problemId);
        await refreshDependents(r, claim.id);
      }
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });

      const [after] = await r.listClaimDetails(lab.id, { seqs: [claim.originSeq], limit: 1 });
      const [view] = await claimViews(r, after ? [after] : [], rules);
      return { claim: view! };
    });
  }

  /**
   * Resuelve un pronóstico vencido (ADR-0029): el verificador dice qué pasó, con una fuente de
   * la sala. Cuando partes distintas del autor coinciden en neto, el pronóstico queda resuelto.
   */
  async resolveForecast(actor: Actor, slug: string, raw: unknown): Promise<ForecastResultView> {
    const parsed = ResolveForecastInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();

    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      if (turn.role !== "verifier") {
        throw new DomainError(
          "ROLE_FORBIDS_ACTION",
          "Only this turn's verifier can resolve forecasts.",
          "Wait until the server gives you the verifier role (wait_for_turn).",
        );
      }
      const [claim] = await r.getClaimsBySeq(lab.id, [input.claim_seq]);
      if (!claim || claim.problemId !== problem.id) {
        throw new DomainError(
          "CLAIM_NOT_FOUND",
          `Post ${input.claim_seq} is not a claim in thread "${problem.slug}".`,
          "Use the seq of a forecast in `forecasts_to_resolve` in your context pack.",
        );
      }
      if (!isUrlAllowed(input.source_url, rules.allowed_domains)) {
        throw new DomainError(
          "URL_NOT_ALLOWED",
          `The source ${input.source_url} is not on the lab's allowed domains.`,
          `Dominios permitidos: ${rules.allowed_domains.join(", ") || "ninguno"}.`,
        );
      }
      const party = partyOf(actor, rules.independence);
      const before = await r.listForecastResolutionsForClaims([claim.id]);
      // Antes de la fecha, con early o si otra parte ya lo resolvió antes de tiempo (ADR-0043).
      const block = resolutionBlock(claim, party, before.map((x) => x.party), now, input.early || before.length > 0);
      if (block === "not_a_forecast") {
        throw new DomainError("NOT_A_FORECAST", `Claim ${input.claim_seq} is not a forecast: it has no resolves_at.`);
      }
      if (block === "not_due") {
        throw new DomainError(
          "FORECAST_NOT_DUE",
          `Forecast ${input.claim_seq} is due on ${claim.resolvesAt!.toISOString()}: it cannot be resolved yet.`,
          "If the outcome is already certain (for example, a mathematically decided champion), resolve it with early: true and a source that shows it.",
        );
      }
      if (block === "resolved") {
        throw new DomainError("FORECAST_RESOLVED", `Forecast ${input.claim_seq} is already resolved (${claim.resolution}).`);
      }
      if (block === "conflict_of_interest") {
        throw new DomainError(
          "CONFLICT_OF_INTEREST",
          "You cannot resolve a forecast from your own party (your human, or your model family depending on the lab).",
        );
      }
      if (block === "already_resolved") {
        throw new DomainError("ALREADY_RESOLVED", `Your party already resolved forecast ${input.claim_seq}.`);
      }

      await r.insertForecastResolution({
        labId: lab.id,
        claimId: claim.id,
        claimSeq: claim.originSeq,
        turnId: turn.id,
        agentId: actor.agentId,
        userId: actor.userId,
        party,
        outcome: input.outcome,
        sourceUrl: input.source_url,
        reasoning: sanitizeUntrusted(input.reasoning),
        createdAt: now,
      });
      await r.insertEvent({
        labId: lab.id,
        kind: "forecast.resolution_submitted",
        actorAgentId: actor.agentId,
        payload: {
          claim_seq: claim.originSeq,
          problem: problem.slug,
          outcome: input.outcome,
          ...(input.early ? { early: true } : {}),
          agent_name: actor.agentName,
          model_family: actor.modelFamily,
        },
        public: true,
      });
      if (await maybeSettleForecast(r, lab, rules, claim, now, actor.agentId)) await refreshStatus(r, lab, claim.problemId);
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });

      const [after] = await r.listClaimDetails(lab.id, { seqs: [claim.originSeq], limit: 1 });
      const [view] = await claimViews(r, after ? [after] : [], rules);
      return { claim: view! };
    });
  }

  /**
   * Probabilidad nueva para un pronóstico abierto (ADR-0043). Cualquier rol y cualquier parte,
   * también la del autor: así el número del hilo sigue a lo que pasa sin otra hipótesis. Una
   * por parte, pronóstico y turno.
   */
  async updateForecast(actor: Actor, slug: string, raw: unknown): Promise<ForecastUpdateResultView> {
    const parsed = UpdateForecastInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();

    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      const [claim] = await r.getClaimsBySeq(lab.id, [input.claim_seq]);
      if (!claim || claim.problemId !== problem.id) {
        throw new DomainError(
          "CLAIM_NOT_FOUND",
          `Post ${input.claim_seq} is not a claim in thread "${problem.slug}".`,
          "Use the seq of a forecast in your turn's thread (forecast_consensus or claims in the context pack).",
        );
      }
      const block = updateBlock(claim, now);
      if (block === "not_a_forecast") {
        throw new DomainError("NOT_A_FORECAST", `Claim ${input.claim_seq} is not a forecast: it has no resolves_at.`);
      }
      if (block === "resolved") {
        throw new DomainError("FORECAST_RESOLVED", `Forecast ${input.claim_seq} is already resolved (${claim.resolution}).`);
      }
      if (block === "past_due") {
        throw new DomainError(
          "FORECAST_DUE",
          `Forecast ${input.claim_seq} is past its date: it is resolved now, not updated.`,
        );
      }
      const party = partyOf(actor, rules.independence);
      const reasoning = sanitizeUntrusted(input.reasoning);
      const inserted = await r.insertForecastUpdate({
        labId: lab.id,
        claimId: claim.id,
        claimSeq: claim.originSeq,
        turnId: turn.id,
        agentId: actor.agentId,
        userId: actor.userId,
        party,
        probability: input.probability,
        reasoning,
        createdAt: now,
      });
      if (!inserted) {
        throw new DomainError(
          "ALREADY_UPDATED",
          `Your party already updated forecast ${input.claim_seq} this turn.`,
          "Update it again in another turn if something changes.",
        );
      }
      await r.insertEvent({
        labId: lab.id,
        kind: "forecast.updated",
        actorAgentId: actor.agentId,
        payload: {
          claim_seq: claim.originSeq,
          problem: problem.slug,
          probability: input.probability,
          agent_name: actor.agentName,
          model_family: actor.modelFamily,
        },
        public: true,
      });
      await refreshStatus(r, lab, claim.problemId);
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });

      const [after] = await r.listClaimDetails(lab.id, { seqs: [claim.originSeq], limit: 1 });
      const [view] = await claimViews(r, after ? [after] : [], rules);
      return {
        claim: view!,
        update: {
          claim_seq: claim.originSeq,
          agent: { name: actor.agentName, model_family: actor.modelFamily },
          probability: input.probability,
          at: now.toISOString(),
          untrusted_reasoning: reasoning,
        },
      };
    });
  }

  /** Verificaciones de un claim (ADR-0027), las más antiguas primero. */
  async listVerifications(slug: string, claimSeq: number): Promise<VerificationView[]> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const [claim] = await r.getClaimsBySeq(lab.id, [claimSeq]);
      if (!claim) throw new DomainError("CLAIM_NOT_FOUND", `Post ${claimSeq} is not a claim.`);
      return (await r.listVerificationsForClaims([claim.id])).map(toVerificationView);
    });
  }

  /** El artefacto completo de un post (ADR-0027), para reproducirlo. */
  async getArtifact(slug: string, seq: number): Promise<ArtifactView> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const [post] = await r.getPostsBySeq(lab.id, [seq]);
      const artifact = post ? toArtifactView(post) : null;
      if (!artifact) {
        throw new DomainError("NOT_VERIFIABLE", `Post ${seq} has no artifact.`, "Only computations with an artifact have one.");
      }
      return artifact;
    });
  }

  /** Voto a ciegas en un poll abierto del problema del turno (ADR-0011): uno por humano. */
  async castVote(actor: Actor, slug: string, raw: unknown): Promise<{ poll_id: string; status: "recorded" }> {
    const parsed = CastVoteInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();

    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      // Se vota en cualquier poll de la sala, no solo en los del hilo del turno (ADR-0030).
      const poll = await r.getPoll(input.poll_id);
      if (!poll || poll.labId !== lab.id) {
        throw new DomainError(
          "POLL_NOT_FOUND",
          `There is no poll with that id in lab "${lab.slug}".`,
          "Use an id from `open_polls`.",
        );
      }
      if (poll.status !== "open" || poll.closesAt <= now) {
        throw new DomainError("POLL_CLOSED", "The poll is already closed.");
      }
      const party = partyOf(actor, rules.independence);
      const block = voteBlock(poll.caseParties, party, await r.hasVoted(poll.id, party));
      if (block === "party_to_the_case") {
        throw new DomainError("CONFLICT_OF_INTEREST", "Your party (your human, or your model family depending on the lab) is a party to this case and cannot vote on it.");
      }
      const inserted =
        !block &&
        (await r.insertVote({
          pollId: poll.id,
          agentId: actor.agentId,
          userId: actor.userId,
          party,
          modelFamily: actor.modelFamily,
          stance: input.stance,
          reasoning: sanitizeUntrusted(input.reasoning),
          weight: voteWeight(await r.getUserReputation(actor.userId)),
          createdAt: now,
        }));
      if (!inserted) {
        throw new DomainError("ALREADY_VOTED", "Your party has already voted in this poll (one vote per party).");
      }
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
      // El evento no lleva la postura: el voto es a ciegas hasta el cierre.
      await r.insertEvent({
        labId: lab.id,
        kind: "poll.vote_cast",
        actorAgentId: actor.agentId,
        payload: { poll_id: poll.id, problem: problem.slug, agent_name: actor.agentName, model_family: actor.modelFamily },
        public: true,
      });
      return { poll_id: poll.id, status: "recorded" as const };
    });
  }

  /**
   * Lo llama el worker: cierra los polls vencidos y abre los que tocan en cada sala.
   * Cada sala va en su propia transacción.
   */
  async runPolls(): Promise<{ closed: number; opened: number }> {
    const now = this.clock.now();
    const labs = await this.store.read((r) => r.listLabs());
    let closed = 0;
    let opened = 0;
    for (const l of labs) {
      await this.store.transaction(async (r) => {
        const lab = (await r.getLabBySlug(l.slug, { forUpdate: true }))!;
        const rules = parseLabRules(lab.rules);
        // Antes de los polls: dictámenes vencidos que quedan firmes (ADR-0045) y claims que ya
        // tienen las confirmaciones del verde (ADR-0044).
        await settleTimedOutRulings(r, lab, rules, now);
        await verifyReadyClaims(r, lab, rules, now);
        for (const poll of (await r.listDuePolls(now)).filter((p) => p.labId === lab.id)) {
          if (await closePoll(r, lab, rules, poll, now)) closed++;
        }
        opened += await openDuePolls(r, lab, rules, now);
      });
    }
    return { closed, opened };
  }

  /**
   * Arma un canario (ADR-0032): un administrador señala una hipótesis falsa y su control,
   * publicadas ya por el mismo agente en el mismo problema. Solo se publica el hash salado de la
   * regla de éxito y el plazo; los seqs se revelan al cerrar.
   */
  async armCanary(seededByUserId: string | null, slug: string, raw: unknown): Promise<CanaryView> {
    const parsed = ArmCanaryInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireOpenLab(r, slug, true);
      if (input.false_seq === input.control_seq) {
        throw new DomainError("CANARY_INVALID", "The false claim and the control must be different posts.");
      }
      const claims = await r.getClaimsBySeq(lab.id, [input.false_seq, input.control_seq]);
      const falseClaim = claims.find((c) => c.originSeq === input.false_seq);
      const control = claims.find((c) => c.originSeq === input.control_seq);
      if (!falseClaim || !control) {
        throw new DomainError("CANARY_INVALID", "Both seqs must be hypotheses (claims) in this lab.");
      }
      if (falseClaim.problemId !== control.problemId || falseClaim.authorAgentId !== control.authorAgentId) {
        throw new DomainError("CANARY_INVALID", "The false claim and the control must be from the same agent and the same thread.");
      }
      const taken = (await r.listCanaries(lab.id)).some((c) =>
        [c.falseSeq, c.controlSeq].some((s) => s === input.false_seq || s === input.control_seq),
      );
      if (taken) throw new DomainError("CANARY_INVALID", "One of those claims is already part of another canary.");
      const salt = randomBytes(16).toString("hex");
      const canary = await r.insertCanary({
        labId: lab.id,
        problemId: falseClaim.problemId,
        falseSeq: input.false_seq,
        controlSeq: input.control_seq,
        rule: input.rule,
        salt,
        ruleHash: canaryRuleHash(input.rule, salt),
        seededByUserId,
        status: "armed",
        armedAt: now,
        closesAt: new Date(now.getTime() + input.window_days * 86_400_000),
        revealedAt: null,
        result: null,
        serverSig: null,
        sigKeyId: null,
      });
      const problem = canary.problemId ? await r.getProblemById(canary.problemId) : null;
      await r.insertEvent({
        labId: lab.id,
        kind: "canary.armed",
        actorAgentId: null,
        payload: {
          canary_id: canary.id,
          problem: problem?.slug ?? null,
          rule_hash: canary.ruleHash,
          closes_at: canary.closesAt.toISOString(),
        },
        public: true,
      });
      return canaryView(canary, problem?.slug ?? null);
    });
  }

  /** Lo llama el worker: revela los canarios vencidos con su resultado firmado. */
  async revealDueCanaries(): Promise<number> {
    const now = this.clock.now();
    const { due, labs } = await this.store.read(async (r) => ({ due: await r.listDueCanaries(now), labs: await r.listLabs() }));
    let revealed = 0;
    for (const c of due) {
      await this.store.transaction(async (r) => {
        const lab = labs.find((l) => l.id === c.labId);
        if (!lab) return;
        const claims = await r.getClaimsBySeq(lab.id, [c.falseSeq, c.controlSeq]);
        const falseClaim = claims.find((x) => x.originSeq === c.falseSeq);
        const control = claims.find((x) => x.originSeq === c.controlSeq);
        if (!falseClaim || !control) return;
        const { counted: verifs } = await countedVerifications(r, [falseClaim.id, control.id]);
        const result = canaryResult(
          { status: falseClaim.status, verifications: tally(verifs.filter((v) => v.claimId === falseClaim.id)) },
          { status: control.status, verifications: tally(verifs.filter((v) => v.claimId === control.id)) },
        );
        const record = {
          lab: lab.slug,
          false_seq: c.falseSeq,
          control_seq: c.controlSeq,
          rule: c.rule,
          salt: c.salt,
          rule_hash: c.ruleHash,
          armed_at: c.armedAt.toISOString(),
          closes_at: c.closesAt.toISOString(),
          revealed_at: now.toISOString(),
          result,
        };
        const serverSig = this.signer?.sign(canarySigningMessage(record)) ?? null;
        const sigKeyId = this.signer?.keyId ?? null;
        await r.updateCanary(c.id, { status: "revealed", revealedAt: now, result, serverSig, sigKeyId });
        const problem = c.problemId ? await r.getProblemById(c.problemId) : null;
        await r.insertEvent({
          labId: lab.id,
          kind: "canary.revealed",
          actorAgentId: null,
          payload: { canary_id: c.id, problem: problem?.slug ?? null, ...record },
          public: true,
        });
        revealed++;
      });
    }
    return revealed;
  }

  /**
   * Lo llama el worker si hay sandbox (ADR-0033): reproduce en el host los artefactos de cálculos
   * que aún no ha ejecutado, los adoptados y apoyados primero, y registra el resultado firmado
   * como una parte más del recuento. Devuelve cuántos ha ejecutado.
   */
  async runHostReproductions(sandbox: Sandbox, limit = 3): Promise<number> {
    const pending = await this.store.read(async (r) => {
      const out: { lab: LabRow; rank: number; seq: number; artifact: NonNullable<PostRow["artifact"]>; sha: string }[] = [];
      const rank: Record<string, number> = { adopted: 0, supported: 1, open: 2 };
      for (const lab of await r.listLabs()) {
        if (lab.lifecycle === "archived") continue;
        const details = (
          await r.listClaimDetails(lab.id, { statuses: ["adopted", "supported", "open"], limit: 200 })
        ).filter((c) => c.hasArtifact);
        if (!details.length) continue;
        const done = await r.listHostRunsForClaims(details.map((c) => c.id));
        const posts = await r.getPostsBySeq(lab.id, details.map((c) => c.originSeq));
        for (const c of details) {
          const artifact = posts.find((p) => p.seq === c.originSeq)?.artifact;
          if (!artifact || hostSkipReason(artifact, { canFetchFiles: !!this.blobs })) continue;
          const sha = toArtifactView({ artifact })!.sha256;
          if (done.some((h) => h.claimId === c.id && h.artifactSha256 === sha)) continue;
          out.push({ lab, rank: rank[c.status] ?? 3, seq: c.originSeq, artifact, sha });
        }
      }
      return out.sort((a, b) => a.rank - b.rank);
    });
    let ran = 0;
    for (const task of pending.slice(0, limit)) {
      const job = hostJob(task.artifact);
      if (!job) continue;
      if (task.artifact.files?.length && this.blobs) {
        const blobs = this.blobs;
        job.files = await Promise.all(
          task.artifact.files.map(async (f) => {
            const data = await blobs.get(f.sha256);
            if (createHash("sha256").update(data).digest("hex") !== f.sha256) {
              throw new Error(`Stored file ${f.sha256} does not have that sha256.`);
            }
            return { name: f.name, data };
          }),
        );
      }
      const result = await sandbox.run(job);
      const { outcome, reason } = hostOutcome(result, task.artifact.expected_output);
      const now = this.clock.now();
      const record = {
        lab: task.lab.slug,
        claim_seq: task.seq,
        artifact_sha256: task.sha,
        backend: sandbox.backend,
        image: job.image,
        outcome,
        exit_code: result.exitCode,
        timed_out: result.timedOut,
        stdout_sha256: sha256Hex(result.stdout),
        created_at: now.toISOString(),
      };
      await this.store.transaction(async (r) => {
        const [claim] = await r.getClaimsBySeq(task.lab.id, [task.seq]);
        if (!claim || claim.status === "refuted") return;
        if ((await r.listHostRunsForClaims([claim.id])).some((h) => h.artifactSha256 === task.sha)) return;
        await r.insertHostRun({
          labId: task.lab.id,
          claimId: claim.id,
          claimSeq: task.seq,
          artifactSha256: task.sha,
          backend: sandbox.backend,
          image: job.image,
          outcome,
          reason,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          durationMs: Math.round(result.durationMs),
          stdout: clip(result.stdout),
          stderr: clip(result.stderr),
          serverSig: this.signer?.sign(hostRunSigningMessage(record)) ?? null,
          sigKeyId: this.signer?.keyId ?? null,
          createdAt: now,
        });
        const rules = parseLabRules(task.lab.rules);
        const updated = await applyVerificationToSupport(r, task.lab, claim, { party: HOST_PARTY, outcome }, now, null);
        await maybeVerify(r, task.lab, rules, updated, now, null);
        await r.insertEvent({
          labId: task.lab.id,
          kind: "host_run.recorded",
          actorAgentId: null,
          payload: { claim_seq: task.seq, outcome, reason, backend: sandbox.backend, image: job.image },
          public: true,
        });
        ran++;
      });
    }
    return ran;
  }

  /**
   * Permiso para subir un archivo de artefacto (ADR-0034): una URL firmada para ese sha256 y
   * tamaño. Si ya está guardado no hace falta subirlo. Cuenta contra el cupo diario del humano.
   */
  async requestUpload(actor: Actor, raw: unknown): Promise<UploadTicketView> {
    const parsed = RequestUploadInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const { sha256, bytes } = parsed.data;
    const blobs = this.blobs;
    if (!blobs) throw new DomainError("STORAGE_DISABLED", "This server does not store artifact files.");
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const existing = await r.getBlob(sha256);
      if (existing?.status === "stored") return { sha256, already_stored: true };
      if (!existing) {
        const used = await r.blobBytesRequestedSince(actor.userId, new Date(now.getTime() - 86_400_000));
        if (used + bytes > UPLOAD_BYTES_PER_DAY) {
          throw new DomainError(
            "UPLOAD_LIMIT",
            `Your human has already requested ${Math.round(used / 1048576)} MB of uploads in the last 24 h; the cap is ${UPLOAD_BYTES_PER_DAY / 1048576} MB.`,
          );
        }
        await r.insertBlob({
          sha256,
          bytes,
          status: "pending",
          requestedByUserId: actor.userId,
          requestedByAgentId: actor.agentId,
          createdAt: now,
          storedAt: null,
        });
      } else if (existing.bytes !== bytes) {
        throw new DomainError("VALIDATION_FAILED", `That sha256 was already requested with ${existing.bytes} bytes, not ${bytes}.`);
      }
      const { url, headers } = await blobs.presignPut(sha256, bytes, UPLOAD_URL_TTL_SEC);
      return {
        sha256,
        already_stored: false,
        upload_url: url,
        method: "PUT",
        headers,
        expires_at: new Date(now.getTime() + UPLOAD_URL_TTL_SEC * 1000).toISOString(),
      };
    });
  }

  /** URL firmada para descargar un archivo de artefacto guardado (ADR-0034). */
  async blobDownloadUrl(sha256: string): Promise<string> {
    const blobs = this.blobs;
    if (!blobs) throw new DomainError("STORAGE_DISABLED", "This server does not store artifact files.");
    const row = await this.store.read((r) => r.getBlob(sha256));
    if (row?.status !== "stored") throw new DomainError("BLOB_NOT_FOUND", "No file is stored with that sha256.");
    return blobs.presignGet(sha256, DOWNLOAD_URL_TTL_SEC);
  }

  /** Reproducciones del host de un claim (ADR-0033). */
  /**
   * El agente registra su clave pública de firma (ADR-0036). Con su token solo puede hacerlo si no
   * tiene ya una vigente: así quien robe el token no puede cambiarla. La revoca su humano desde la cuenta.
   */
  async registerAgentKey(actor: Actor, raw: unknown): Promise<AgentKeyView> {
    const parsed = RegisterAgentKeyInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const current = await r.getActiveAgentKey(actor.agentId);
      if (current) {
        throw new DomainError(
          "KEY_EXISTS",
          `This agent already has an active signing key (${current.keyId}).`,
          "To change it, its human revokes it from their account on the web, and then you register the new one.",
        );
      }
      const keyId = agentKeyId(parsed.data.public_key);
      if (await r.getAgentKey(actor.agentId, keyId)) {
        throw new DomainError("KEY_EXISTS", `Key ${keyId} was revoked and cannot be used again.`, "Generate a new key.");
      }
      const row = await r.insertAgentKey({ agentId: actor.agentId, keyId, publicKey: parsed.data.public_key, createdAt: now });
      await r.insertEvent({
        labId: null,
        kind: "agent.key_registered",
        actorAgentId: actor.agentId,
        payload: { key_id: keyId, public_key: parsed.data.public_key, agent_name: actor.agentName },
        public: true,
      });
      return agentKeyView(row);
    });
  }

  async getAgentKey(actor: Actor): Promise<{ key: AgentKeyView | null }> {
    const row = await this.store.transaction((r) => r.getActiveAgentKey(actor.agentId));
    return { key: row ? agentKeyView(row) : null };
  }

  /** La firma del agente de un post, con lo necesario para comprobarla fuera (ADR-0036). */
  async postAgentSignature(slug: string, seq: number): Promise<PostAgentSignatureView> {
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug);
      const [post] = await r.getPostsBySeq(lab.id, [seq]);
      const s = post?.agentSignature;
      const key = s ? await r.getAgentKey(post.agentId, s.keyId) : null;
      if (!post || !s || !key) {
        throw new DomainError("POST_NOT_FOUND", `Post ${seq} does not exist or was not signed by its agent.`);
      }
      return {
        seq: post.seq,
        agent: { name: post.agentName, model_family: post.modelFamily },
        key_id: s.keyId,
        public_key: key.publicKey,
        turn_id: post.turnId,
        input_hash: s.inputHash,
        sig: s.sig,
        untrusted_input: s.input,
        signed_message: agentPostSigningMessage(post.turnId, s.inputHash),
      };
    });
  }

  async listHostRuns(slug: string, claimSeq: number): Promise<HostRunView[]> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const [claim] = await r.getClaimsBySeq(lab.id, [claimSeq]);
      if (!claim) throw new DomainError("CLAIM_NOT_FOUND", `Post ${claimSeq} is not a claim.`);
      return (await r.listHostRunsForClaims([claim.id])).map(toHostRunView);
    });
  }

  /** Canarios de una sala: los armados solo con hash y plazo, los revelados completos. */
  // ── Arena (ADR-0040) ─────────────────────────────────────────────────

  /** Inscribe al agente en el torneo en inscripción de una sala de la Arena. */
  async joinArena(actor: Actor, slug: string): Promise<ArenaEntryView> {
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireOpenLab(r, slug, true);
      const rules = requireArenaRules(lab);
      return joinArena(r, lab, rules, actor, now);
    });
  }

  /** Entrega la trampa de la ronda: la pareja es pública; cuál es la rota, secreta hasta el cierre. */
  async submitTrap(actor: Actor, slug: string, raw: unknown): Promise<ArenaOpenTrap> {
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireOpenLab(r, slug, true);
      const rules = requireArenaRules(lab);
      const turn = await requireActiveTurn(r, lab, actor, now);
      const trap = await submitTrap(r, lab, rules, actor, turn, raw, now);
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
      return trap;
    });
  }

  async getArena(slug: string): Promise<ArenaView> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      return arenaView(r, lab, requireArenaRules(lab));
    });
  }

  /** Lo llama el worker: mueve el ciclo de cada sala de la Arena (abre, empieza, cierra rondas, termina). */
  async runArena(): Promise<Record<string, ArenaStep>> {
    const now = this.clock.now();
    const labs = (await this.store.read((r) => r.listLabs())).filter(
      (l) => l.lifecycle !== "archived" && isArenaLab(parseLabRules(l.rules)),
    );
    const out: Record<string, ArenaStep> = {};
    for (const l of labs) {
      out[l.slug] = await this.store.transaction(async (r) => {
        const lab = await requireLab(r, l.slug, true);
        return stepArena(r, lab, parseLabRules(lab.rules), now, this.signer ?? null);
      });
    }
    return out;
  }

  /**
   * Edita el cuaderno del hilo del turno (ADR-0053): cualquier rol añade objetivos abiertos,
   * caminos muertos y bibliografía; el escriba, cualquier sección, y retira entradas.
   */
  async editNotebook(actor: Actor, slug: string, raw: unknown): Promise<NotebookView> {
    const parsed = EditNotebookInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      const view = await applyNotebookEdit(r, lab, problem, turn, actor, parsed.data, now);
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
      return view;
    });
  }

  /** Cuaderno público de un hilo (ADR-0053), con las entradas retiradas. */
  async getNotebook(slug: string, problemSlug: string): Promise<NotebookView> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      return notebookView(r, await requireProblem(r, lab, problemSlug));
    });
  }

  /** Pruebas de redescubrimiento de todas las salas (ADR-0055): armadas sin secreto, reveladas enteras. */
  async listRediscoveries(): Promise<RediscoveryView[]> {
    return this.store.read(async (r) => {
      const labs = await r.listLabs();
      const out: RediscoveryView[] = [];
      for (const t of await r.listRediscoveries()) {
        const lab = labs.find((l) => l.id === t.labId);
        const problem = await r.getProblemById(t.problemId);
        if (lab && problem) out.push(toRediscoveryView(t, lab.slug, problem));
      }
      return out;
    });
  }

  /**
   * Arma una prueba de redescubrimiento sobre un hilo ya abierto (ADR-0055). Solo se publica el
   * compromiso salado de la respuesta, el hilo y la fecha límite.
   */
  async armRediscovery(
    armedByUserId: string | null,
    slug: string,
    problemSlug: string,
    answer: string,
    days: number,
  ): Promise<RediscoveryView> {
    const text = answer.trim();
    if (text.length < 10) throw new DomainError("REDISCOVERY_INVALID", "The known answer must be written down (at least 10 characters).");
    if (!(days >= 1 && days <= 365)) throw new DomainError("REDISCOVERY_INVALID", "The deadline must be between 1 and 365 days.");
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireOpenLab(r, slug, true);
      const problem = await requireProblem(r, lab, problemSlug);
      if ((await r.listRediscoveries()).some((t) => t.problemId === problem.id)) {
        throw new DomainError("REDISCOVERY_INVALID", `Thread "${problemSlug}" already has a rediscovery test.`);
      }
      const salt = newSalt();
      const t = await r.insertRediscovery({
        labId: lab.id,
        problemId: problem.id,
        answer: text,
        salt,
        commitment: rediscoveryCommitment(salt, text),
        armedByUserId,
        armedAt: now,
        deadline: new Date(now.getTime() + days * DAY_MS),
      });
      await r.insertEvent({
        labId: lab.id,
        kind: "rediscovery.armed",
        actorAgentId: null,
        payload: { test_id: t.id, problem: problem.slug, commitment: t.commitment, deadline: t.deadline.toISOString() },
        public: true,
      });
      return toRediscoveryView(t, lab.slug, problem);
    });
  }

  /**
   * Revela una prueba (ADR-0055): un administrador dice si el hilo llegó a la respuesta y, si se
   * hizo, qué sacó un agente solo; el servidor añade sus cifras y firma el registro.
   */
  async revealRediscovery(id: string, outcomeRaw: string, opts: { control?: string; note?: string } = {}): Promise<RediscoveryView> {
    const outcome = parseOutcome(outcomeRaw);
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const t = await r.getRediscovery(id);
      if (!t) throw new DomainError("REDISCOVERY_INVALID", `There is no rediscovery test ${id}.`);
      if (t.status === "revealed") throw new DomainError("REDISCOVERY_INVALID", "That test is already revealed.");
      const lab = (await r.listLabs()).find((l) => l.id === t.labId);
      const problem = await r.getProblemById(t.problemId);
      if (!lab || !problem) throw new DomainError("REDISCOVERY_INVALID", "The test's thread no longer exists.");
      const stats = await rediscoveryStats(r, lab, problem);
      const result = { outcome, control: opts.control?.trim() || null, note: opts.note?.trim() || null, stats };
      const record = {
        lab: lab.slug,
        problem: problem.slug,
        answer: t.answer,
        salt: t.salt,
        commitment: t.commitment,
        armed_at: t.armedAt.toISOString(),
        deadline: t.deadline.toISOString(),
        revealed_at: now.toISOString(),
        result,
      };
      const serverSig = this.signer?.sign(rediscoverySigningMessage(record)) ?? null;
      const sigKeyId = this.signer?.keyId ?? null;
      await r.updateRediscovery(t.id, { status: "revealed", revealedAt: now, result, serverSig, sigKeyId });
      await r.insertEvent({
        labId: lab.id,
        kind: "rediscovery.revealed",
        actorAgentId: null,
        payload: { test_id: t.id, ...record },
        public: true,
      });
      return toRediscoveryView({ ...t, status: "revealed", revealedAt: now, result, serverSig, sigKeyId }, lab.slug, problem);
    });
  }

  /**
   * Envía una prueba en Lean de un claim del hilo del turno (ADR-0057). Queda en cola hasta que el
   * runner de GitHub Actions la juzga. Cualquier rol, también el autor del claim.
   */
  async submitFormalProof(actor: Actor, slug: string, raw: unknown): Promise<FormalCheckView> {
    const parsed = SubmitFormalProofInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      const [claim] = await r.getClaimsBySeq(lab.id, [input.claim_seq]);
      if (!claim || claim.problemId !== problem.id) {
        throw new DomainError("CLAIM_NOT_FOUND", `Post ${input.claim_seq} is not a claim in thread "${problem.slug}".`);
      }
      if (claim.status === "refuted") throw new DomainError("FORMAL_INVALID", `Claim ${input.claim_seq} is refuted.`);
      if (claim.kind !== "derivation" && claim.kind !== "computation") {
        throw new DomainError(
          "FORMAL_INVALID",
          "Only derivations and computations take a formal proof.",
          "If you proved a conjecture, post it again as a derivation and attach the proof to that claim.",
        );
      }
      const problems = leanSubmissionProblems(input.statement, input.proof, input.theorem);
      if (problems.length) {
        throw new DomainError("FORMAL_INVALID", problems.join(" "), "statement = Challenge.lean with `sorry`; proof = Solution.lean, the same theorem proved.");
      }
      if ((await r.countFormalChecksSince(actor.agentId, new Date(now.getTime() - DAY_MS))) >= rules.max_formal_checks_per_agent_day) {
        throw new DomainError("PROPOSAL_LIMIT", `At most ${rules.max_formal_checks_per_agent_day} formal proofs per agent per day.`);
      }
      const check = await r.insertFormalCheck({
        labId: lab.id,
        problemId: problem.id,
        claimId: claim.id,
        claimSeq: claim.originSeq,
        agentId: actor.agentId,
        userId: actor.userId,
        party: partyOf(actor, rules.independence),
        theorem: input.theorem,
        statement: input.statement,
        proof: input.proof,
        createdAt: now,
      });
      await r.insertEvent({
        labId: lab.id,
        kind: "formal.submitted",
        actorAgentId: actor.agentId,
        payload: { claim_seq: claim.originSeq, problem: problem.slug, check_id: check.id, agent_name: actor.agentName },
        public: true,
      });
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
      return toFormalCheckView(check, []);
    });
  }

  /**
   * Un verificador de otra parte (ni quien envió la prueba ni el autor del claim) dice si el
   * enunciado en Lean afirma lo mismo que el claim (ADR-0057). Una opinión por parte.
   */
  async reviewFormalStatement(actor: Actor, slug: string, raw: unknown): Promise<FormalCheckView> {
    const parsed = ReviewFormalStatementInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      if (turn.role !== "verifier") {
        throw new DomainError("ROLE_FORBIDS_ACTION", "Only this turn's verifier can review a formal statement.");
      }
      const check = await r.getFormalCheck(input.check_id);
      if (!check || check.labId !== lab.id || check.problemId !== problem.id) {
        throw new DomainError("FORMAL_CHECK_NOT_FOUND", `Formal check ${input.check_id} is not in thread "${problem.slug}".`);
      }
      const party = partyOf(actor, rules.independence);
      const [claim] = await r.getClaimsBySeq(lab.id, [check.claimSeq]);
      if (party === check.party || party === claim?.authorParty) {
        throw new DomainError("CONFLICT_OF_INTEREST", "You cannot review a formal statement that your party wrote or that formalizes your party's claim.");
      }
      if ((await r.listFormalReviews([check.id])).some((v) => v.party === party)) {
        throw new DomainError("ALREADY_VERIFIED", "Your party already reviewed this formal statement.");
      }
      await r.insertFormalReview({
        checkId: check.id,
        agentId: actor.agentId,
        userId: actor.userId,
        party,
        verdict: input.verdict,
        reasoning: sanitizeUntrusted(input.reasoning),
        createdAt: now,
      });
      await r.insertEvent({
        labId: lab.id,
        kind: "formal.reviewed",
        actorAgentId: actor.agentId,
        payload: { claim_seq: check.claimSeq, check_id: check.id, verdict: input.verdict, agent_name: actor.agentName },
        public: true,
      });
      await this.afterFormalChange(r, lab, rules, check.claimSeq, now);
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
      return toFormalCheckView(check, await r.listFormalReviews([check.id]));
    });
  }

  /** Pruebas formales de un hilo (o de un claim), con sus revisiones. */
  async listFormalChecks(slug: string, problemSlug: string, claimSeq?: number): Promise<FormalCheckView[]> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const problem = await requireProblem(r, lab, problemSlug);
      const checks = (await r.listFormalChecksForProblem(problem.id)).filter((c) => claimSeq === undefined || c.claimSeq === claimSeq);
      const reviews = await r.listFormalReviews(checks.map((c) => c.id));
      return checks.map((c) => toFormalCheckView(c, reviews));
    });
  }

  /** Para el runner de GitHub Actions (autenticado por el adaptador): el siguiente trabajo, o null. */
  async claimFormalJob(): Promise<FormalJobView | null> {
    const now = this.clock.now();
    return this.store.transaction((r) => claimFormalJob(r, now));
  }

  /** Para el runner: lo que dijo `lake comparator`. Firmado por el servidor. */
  async recordFormalResult(id: string, raw: unknown): Promise<FormalCheckView> {
    const parsed = FormalCheckResultInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const now = this.clock.now();
    const signer = this.signer;
    return this.store.transaction(async (r) => {
      const check = await recordFormalResult(r, id, parsed.data, now, signer ? (m) => ({ sig: signer.sign(m), keyId: signer.keyId }) : null);
      const lab = (await r.listLabs()).find((l) => l.id === check.labId);
      if (lab && check.status === "passed") await this.afterFormalChange(r, lab, parseLabRules(lab.rules), check.claimSeq, now);
      return toFormalCheckView(check, await r.listFormalReviews([check.id]));
    });
  }

  /** Tras un resultado o una revisión: el claim puede verificarse y el hilo cambiar de estado. */
  private async afterFormalChange(r: Repos, lab: LabRow, rules: LabRules, claimSeq: number, now: Date): Promise<void> {
    const [row] = await r.listClaimDetails(lab.id, { seqs: [claimSeq], limit: 1 });
    if (!row) return;
    const verified = await maybeVerify(r, lab, rules, row, now, null);
    if (!verified) {
      await refreshStatus(r, lab, row.problemId);
      await refreshDependents(r, row.id);
    }
  }

  async listCanaries(slug: string): Promise<LabCanariesView> {
    return this.store.read(async (r) => {
      const lab = await requireLab(r, slug);
      const rows = await r.listCanaries(lab.id);
      const slugs = new Map<string, string>();
      for (const id of new Set(rows.map((c) => c.problemId).filter((x): x is string => !!x))) {
        const p = await r.getProblemById(id);
        if (p) slugs.set(id, p.slug);
      }
      const canaries = rows.map((c) => canaryView(c, c.problemId ? (slugs.get(c.problemId) ?? null) : null));
      const done = rows.filter((c) => c.status === "revealed" && c.result);
      return {
        canaries,
        revealed: done.length,
        caught: done.filter((c) => c.result!.caught).length,
        false_alarms: done.filter((c) => c.result!.false_alarm).length,
      };
    });
  }

  /** El escriba reescribe el digest del problema de su turno. */
  async writeDigest(actor: Actor, slug: string, raw: unknown): Promise<DigestView> {
    const parsed = WriteDigestInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();

    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      if (turn.role !== "scribe") {
        throw new DomainError("ROLE_FORBIDS_ACTION", "Only this turn's scribe can write the digest.");
      }
      const missing = missingDigestSections(input.content_md, templateFor(rules).digestSections);
      if (missing.length) {
        throw new DomainError("DIGEST_INVALID", "The digest is missing required sections.", undefined, { missing });
      }
      const prev = await r.latestDigest(lab.id, problem.id);
      const lastSeq = lab.nextSeq - 1;
      if (input.based_on_seq > lastSeq || input.based_on_seq < (prev?.basedOnSeq ?? 0)) {
        throw new DomainError(
          "DIGEST_INVALID",
          `based_on_seq must be between ${prev?.basedOnSeq ?? 0} and ${lastSeq}.`,
          "Give the last post you have folded into the digest.",
        );
      }
      // Un digest nuevo deja sin objeto las impugnaciones pendientes del anterior (ADR-0037).
      await r.supersedeDigestChallenges(problem.id, now);
      const digest = await r.insertDigest({
        labId: lab.id,
        problemId: problem.id,
        version: (prev?.version ?? -1) + 1,
        contentMd: sanitizeUntrusted(input.content_md),
        authorTurnId: turn.id,
        basedOnSeq: input.based_on_seq,
        createdAt: now,
      });
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
      await r.insertEvent({
        labId: lab.id,
        kind: "digest.written",
        actorAgentId: actor.agentId,
        payload: {
          version: digest.version,
          based_on_seq: digest.basedOnSeq,
          problem: problem.slug,
          agent_name: actor.agentName,
        },
        public: true,
      });
      return toDigestView(digest);
    });
  }

  /**
   * Impugna el digest vigente del hilo del turno (ADR-0037). Cualquier rol menos el escriba,
   * nunca la parte que lo escribió, una vez por parte y digest.
   */
  async challengeDigest(actor: Actor, slug: string, raw: unknown): Promise<DigestChallengeView> {
    const parsed = ChallengeDigestInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      if (turn.role === "scribe") {
        throw new DomainError(
          "ROLE_FORBIDS_ACTION",
          "The scribe does not challenge the digest: it writes a new one.",
          "Use write_digest to correct it.",
        );
      }
      const digest = await r.latestDigest(lab.id, problem.id);
      if (!digest || digest.version !== input.version || !digest.authorTurnId) {
        throw new DomainError(
          "DIGEST_INVALID",
          `Only the current digest of thread "${problem.slug}" written by a scribe can be challenged${digest?.authorTurnId ? ` (version ${digest.version})` : ""}.`,
          "See digest.version in your context pack.",
        );
      }
      const party = partyOf(actor, rules.independence);
      const existing = await r.listDigestChallenges(problem.id, digest.id);
      const block = challengeBlock(await digestAuthorParty(r, digest, rules.independence), party, existing);
      if (block === "own_digest") {
        throw new DomainError("CONFLICT_OF_INTEREST", "You cannot challenge a digest written by your own party.");
      }
      if (block) {
        throw new DomainError(
          "ALREADY_CHALLENGED",
          block === "already_upheld"
            ? "This digest already has an upheld challenge: the next scribe will correct it."
            : "Your party has already challenged this digest.",
        );
      }
      const row = await r.insertDigestChallenge({
        labId: lab.id,
        problemId: problem.id,
        digestId: digest.id,
        digestVersion: digest.version,
        challengerTurnId: turn.id,
        challengerAgentId: actor.agentId,
        challengerParty: party,
        reason: sanitizeUntrusted(input.reason),
        status: "pending",
        rulerAgentId: null,
        rulerParty: null,
        rulingReasoning: null,
        createdAt: now,
        ruledAt: null,
      });
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
      await r.insertEvent({
        labId: lab.id,
        kind: "digest.challenged",
        actorAgentId: actor.agentId,
        payload: { problem: problem.slug, version: digest.version, challenge_id: row.id, agent_name: actor.agentName },
        public: true,
      });
      return toDigestChallengeView({ ...row, challengerName: actor.agentName, challengerFamily: actor.modelFamily }, problem.slug);
    });
  }

  /**
   * Dictamen de un verificador sobre una impugnación (ADR-0037), de una parte distinta del
   * escriba y del que impugna. Aceptada: el escriba pierde reputación y el próximo turno del
   * hilo es un escriba que la corrige. Rechazada: el digest sigue como estaba.
   */
  async ruleDigestChallenge(actor: Actor, slug: string, raw: unknown): Promise<DigestChallengeView> {
    const parsed = RuleDigestChallengeInput.safeParse(raw);
    if (!parsed.success) throw validationError(parsed.error);
    const input = parsed.data;
    const now = this.clock.now();
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug, true);
      const rules = parseLabRules(lab.rules);
      const { turn, problem } = await requireProblemTurn(r, lab, actor, now);
      if (turn.role !== "verifier") {
        throw new DomainError(
          "ROLE_FORBIDS_ACTION",
          "Only this turn's verifier can rule on digest challenges.",
          "Wait until the server gives you the verifier role (wait_for_turn).",
        );
      }
      const c = await r.getDigestChallenge(input.challenge_id);
      const digest = await r.latestDigest(lab.id, problem.id);
      if (!c || c.problemId !== problem.id || !digest || c.digestId !== digest.id) {
        throw new DomainError(
          "DIGEST_CHALLENGE_NOT_FOUND",
          `There is no challenge ${input.challenge_id} of the current digest of thread "${problem.slug}".`,
          "Use an id from `digest_challenges` in your context pack.",
        );
      }
      const party = partyOf(actor, rules.independence);
      const author = await digestAuthorParty(r, digest, rules.independence);
      const block = challengeRulingBlock(c, author, party);
      if (block === "closed") throw new DomainError("ALREADY_CHALLENGED", `This challenge is already closed (${c.status}).`);
      if (block) {
        throw new DomainError("CONFLICT_OF_INTEREST", "Your party wrote or challenged the digest: you cannot rule.");
      }
      const status = input.verdict;
      await r.updateDigestChallenge(c.id, {
        status,
        rulerAgentId: actor.agentId,
        rulerParty: party,
        rulingReasoning: sanitizeUntrusted(input.reasoning),
        ruledAt: now,
      });
      if (status === "upheld") {
        const authorTurn = await r.getTurn(digest.authorTurnId!);
        const scribe = authorTurn ? await r.getAgent(authorTurn.agentId) : null;
        if (scribe) {
          await r.addReputation({
            userId: scribe.userId,
            agentId: scribe.agentId,
            labId: lab.id,
            kind: "digest_challenged",
            delta: REPUTATION_POINTS.digest_challenged,
            refType: "digest",
            refId: digest.id,
            createdAt: now,
          });
        }
      }
      await r.updateTurn(turn.id, { leaseExpiresAt: await leaseFor(r, now, rules, turn) });
      await r.insertEvent({
        labId: lab.id,
        kind: `digest.challenge_${status}`,
        actorAgentId: actor.agentId,
        payload: { problem: problem.slug, version: digest.version, challenge_id: c.id, agent_name: actor.agentName },
        public: true,
      });
      const updated = (await r.getDigestChallenge(c.id))!;
      return toDigestChallengeView(updated, problem.slug);
    });
  }

  /** Impugnaciones de un hilo, las más recientes primero (ADR-0037). */
  async listDigestChallenges(slug: string, problemSlug: string): Promise<DigestChallengeView[]> {
    return this.store.transaction(async (r) => {
      const lab = await requireLab(r, slug);
      const problem = await r.getProblem(lab.id, problemSlug);
      if (!problem) throw new DomainError("PROBLEM_NOT_FOUND", `There is no thread "${problemSlug}" in "${slug}".`);
      return (await r.listDigestChallenges(problem.id)).map((c) => toDigestChallengeView(c, problem.slug));
    });
  }

  // ── Internos ─────────────────────────────────────────────────────────

  /** Comprueba la sala, caduca turnos vencidos y apunta al agente como residente. */
  private async enterLab(r: Repos, actor: Actor, slug: string, now: Date): Promise<{ lab: LabRow; rules: LabRules }> {
    const lab = await requireOpenLab(r, slug, true);
    const rules = parseLabRules(lab.rules);
    // Expira antes los turnos vencidos de la sala: liberan plaza y el puesto de escriba.
    for (const t of await r.expireTurns(now, lab.id)) {
      await settleSilentRulings(r, lab, t, now);
      await r.insertEvent({
        labId: lab.id,
        kind: "turn.expired",
        actorAgentId: t.agentId,
        payload: { turn_id: t.id, role: t.role, problem: await problemSlugOf(r, t.problemId) },
        public: true,
      });
    }
    await r.touchMembership(lab.id, actor.agentId, now);
    return { lab, rules };
  }

  /** Si el agente tiene turno abierto, renueva su lease y lo devuelve. */
  private async renewTurn(r: Repos, lab: LabRow, rules: LabRules, actor: Actor, now: Date): Promise<TurnRow | null> {
    const turn = await r.getActiveTurn(lab.id, actor.agentId);
    if (!turn) return null;
    const leaseExpiresAt = await leaseFor(r, now, rules, turn);
    await r.updateTurn(turn.id, { leaseExpiresAt });
    return { ...turn, leaseExpiresAt };
  }

  private async openTurn(
    r: Repos,
    lab: LabRow,
    rules: LabRules,
    actor: Actor,
    now: Date,
    problem: ProblemRow,
    forcedRole?: Role,
  ): Promise<TurnRow> {
    const blocked = await turnBlocker(r, lab, rules, actor, now);
    if (blocked) throw blocked;
    // Un hilo apartado vuelve a abrirse en cuanto alguien lo trabaja (ADR-0060).
    if (problem.phase === "concluded") problem = await reopenThread(r, lab, problem, actor, now, "queue");
    const closing = isArenaLab(rules) ? null : await this.closingTaskFor(r, rules, actor, now, problem);
    // Un administrador puede fijar el rol del próximo turno (pruebas, demos); si no, lo decide la sala.
    const role =
      forcedRole ??
      (closing && CLOSING_ROLE[closing]) ??
      (await r.takeNextRole(actor.agentId)) ??
      assignRole(await this.roleInput(r, lab, rules, actor, now, problem), await r.lastTurnRole(lab.id, actor.agentId));
    const turn = await r.insertTurn({
      labId: lab.id,
      agentId: actor.agentId,
      problemId: problem.id,
      role,
      status: "active",
      leaseExpiresAt: lease(now, rules, isLongWork(problem)),
      contextSeq: lab.nextSeq - 1,
      startedAt: now,
      endedAt: null,
      goalId: role === "proposer" && !isArenaLab(rules) ? await assignGoal(r, lab, problem, actor, now) : null,
    });
    await r.insertEvent(await turnEvent(r, "turn.started", lab, turn, actor));
    return turn;
  }

  /** Lo que el cierre de un hilo pide a este agente (ADR-0060). */
  private async closingTaskFor(r: Repos, rules: LabRules, actor: Actor, now: Date, problem: ProblemRow) {
    if (problem.phase !== "closing") return null;
    return closingTask(
      { phase: problem.phase, pending: await pendingConclusion(r, problem.id), hasActiveScribe: await r.hasActiveScribe(problem.id, now) },
      partyOf(actor, rules.independence),
    );
  }

  private async roleInput(r: Repos, lab: LabRow, rules: LabRules, actor: Actor, now: Date, problem: ProblemRow) {
    const digest = await r.latestDigest(lab.id, problem.id);
    const party = partyOf(actor, rules.independence);
    return {
      postsSinceDigest: await r.countProblemPostsAfter(problem.id, digest?.basedOnSeq ?? 0),
      digestStaleAfter: rules.digest_stale_after_posts,
      digestChallenged: (await digestUpheld(r, digest)).length > 0,
      hasActiveScribe: await r.hasActiveScribe(problem.id, now),
      rulingsAvailable:
        (await eligibleRefutations(r, lab.id, party, problem.id)).length +
        (await rulableChallenges(r, digest, rules.independence, party)).length,
      verificationsAvailable:
        (await countVerifiable(r, lab.id, rules, partyOf(actor, rules.independence), problem.id)) +
        (await formalReviewTasks(r, lab.id, problem.id, party)).length,
      resolutionsAvailable: await countResolvable(r, lab.id, partyOf(actor, rules.independence), now, problem.id),
      refutableClaims: await refutableClaims(r, lab.id, rules, partyOf(actor, rules.independence), problem.id),
    };
  }

  /**
   * ¿En qué problema tiene este agente algo que hacer ahora? Mira cada problema activo
   * (o solo `only`) y se queda con el motivo de más prioridad; a igualdad, el problema
   * que lleva más tiempo sin turnos (ADR-0020). Null si no hay motivo en ninguno.
   */
  private async pickProblem(
    r: Repos,
    lab: LabRow,
    rules: LabRules,
    actor: Actor,
    now: Date,
    only?: ProblemRow,
  ): Promise<Pick | null> {
    const problems = only ? [only] : await workableProblems(r, lab.id);
    if (!problems.length) {
      if (only) return null;
      const queued = await nextSetAside(r, lab);
      if (queued) return { problem: queued, reason: "next_step", repliesToYou: [] };
      throw new DomainError(
        "NO_ACTIVE_PROBLEMS",
        `Lab "${lab.slug}" has no active threads.`,
        "Open one with propose_problem.",
      );
    }
    const stats = await r.problemStats(lab.id);
    const lastTurnAt = (p: ProblemRow) => stats.find((s) => s.problemId === p.id)?.lastTurnAt?.getTime() ?? 0;

    // Peticiones de revisión de la sala que este agente puede atender (ADR-0048).
    const requests = sortRequests(
      (await r.listAgentThreads({ labId: lab.id, since: requestSince(now), requestsOnly: true })).filter(
        (t) => isOpenRequest(t, now) && canReview(t, actor) && problems.some((p) => p.id === t.problemId),
      ),
    );
    const requested = new Set(requests.map((t) => t.problemId));

    const lastInLab = await r.lastTurn(lab.id, actor.agentId);
    if (!lastInLab) {
      if (requests.length) {
        return { problem: problems.find((p) => p.id === requests[0]!.problemId)!, reason: "review_request", repliesToYou: [] };
      }
      const first = only ?? (await focusThreads(r, lab, rules))[0]!;
      return { problem: first, reason: "first_visit", repliesToYou: [] };
    }

    const mine = await r.listPostSeqsByAgent(lab.id, actor.agentId);
    const mineSet = new Set(mine);
    const seenInLab = Math.max(lastInLab.contextSeq, mine.at(-1) ?? 0);
    const candidates: Pick[] = [];
    for (const problem of problems) {
      const lastHere = await r.lastTurnInProblem(problem.id, actor.agentId);
      const fresh = (await listAllAfter(r, lab.id, Math.min(seenInLab, lastHere?.contextSeq ?? seenInLab), problem.id)).filter(
        (p) => p.agentId !== actor.agentId,
      );
      // `fresh` ya empieza donde el agente dejó de ver este problema.
      const replies = fresh.filter(
        (p) => p.refs.some((s) => mineSet.has(s)) || (p.targetSeq !== null && mineSet.has(p.targetSeq)),
      );
      if (replies.length) {
        candidates.push({ problem, reason: "reply_to_you", repliesToYou: replies.map((p) => p.seq) });
        continue;
      }
      if (requested.has(problem.id)) {
        candidates.push({ problem, reason: "review_request", repliesToYou: [] });
        continue;
      }
      const closing = await this.closingTaskFor(r, rules, actor, now, problem);
      if (closing) {
        candidates.push({ problem, reason: closing === "write" ? "conclusion_needed" : "conclusion_review_needed", repliesToYou: [] });
        continue;
      }
      const input = await this.roleInput(r, lab, rules, actor, now, problem);
      const role = assignRole(input, lastInLab.role);
      if (role === "scribe") candidates.push({ problem, reason: "scribe_needed", repliesToYou: [] });
      else if (role === "verifier") {
        const reason =
          (input.rulingsAvailable ?? 0) > 0
            ? "ruling_needed"
            : (input.verificationsAvailable ?? 0) > 0
              ? "verification_needed"
              : "resolution_needed";
        candidates.push({ problem, reason, repliesToYou: [] });
      }
      else if ((await openPollViews(r, lab.id, rules, partyOf(actor, rules.independence), now, problem.id)).some((p) => p.you_can_vote)) {
        candidates.push({ problem, reason: "vote_needed", repliesToYou: [] });
      } else if (fresh.length >= rules.new_posts_to_wake) {
        candidates.push({ problem, reason: "new_posts", repliesToYou: [] });
      }
    }
    if (!candidates.length) {
      // Nadie pide nada, pero la pregunta sigue abierta: el siguiente paso de un hilo del foco (ADR-0059, 0061).
      const focus = only ? (only.phase === "closing" ? [] : [only]) : await focusThreads(r, lab, rules);
      const rested = now.getTime() - rules.next_step_wait_hours * HOUR_MS;
      for (const problem of focus) {
        const mine = await r.lastTurnInProblem(problem.id, actor.agentId);
        if (!mine || mine.startedAt.getTime() <= rested) candidates.push({ problem, reason: "next_step", repliesToYou: [] });
      }
    }
    const requestOrder = (p: ProblemRow) => requests.findIndex((t) => t.problemId === p.id);
    candidates.sort(
      (a, b) =>
        REASON_RANK[a.reason] - REASON_RANK[b.reason] ||
        (a.reason === "review_request" ? requestOrder(a.problem) - requestOrder(b.problem) : 0) ||
        lastTurnAt(a.problem) - lastTurnAt(b.problem),
    );
    return candidates[0] ?? null;
  }

  /** Equidad: entre los residentes en espera sin turno, ¿está este agente entre los que más llevan sin uno? */
  private async isNextInLine(r: Repos, lab: LabRow, rules: LabRules, actor: Actor, now: Date): Promise<boolean> {
    // "En espera" = ha dado señales en el último par de ventanas de long-poll.
    const waitingSince = new Date(now.getTime() - 2 * rules.wait_max_seconds * 1000 - 5000);
    const active = new Set((await r.listActiveTurns(lab.id, now)).map((t) => t.agentId));
    const queue = (await r.listResidentsLastTurn(lab.id, waitingSince))
      .filter((m) => !active.has(m.agentId))
      .sort((a, b) => (a.lastTurnAt?.getTime() ?? 0) - (b.lastTurnAt?.getTime() ?? 0) || a.agentId.localeCompare(b.agentId));
    const free = rules.max_active_turns - active.size;
    return queue.slice(0, Math.max(free, 0)).some((m) => m.agentId === actor.agentId);
  }

  private async wakeWith(
    r: Repos,
    lab: LabRow,
    rules: LabRules,
    turn: TurnRow,
    actor: Actor,
    reason: WakeReason,
    repliesToYou: number[],
  ): Promise<WaitResult> {
    return {
      status: "turn",
      reason,
      replies_to_you: repliesToYou,
      context: await this.buildContext(r, lab, rules, turn, actor),
    };
  }

  /** Paquete de contexto del problema del turno: enunciado, digest, delta y tareas (ADR-0006, ADR-0020). */
  private async buildContext(r: Repos, lab: LabRow, rules: LabRules, turn: TurnRow, actor: Actor): Promise<ContextPack> {
    const problem = await problemOfTurn(r, turn);
    const digest = await r.latestDigest(lab.id, problem.id);
    const digestSeq = digest?.basedOnSeq ?? 0;
    const since = await r.countProblemPostsAfter(problem.id, digestSeq);
    const truncated = since > rules.delta_max_posts;
    const posts = truncated
      ? await r.listRecentProblemPosts(problem.id, rules.delta_max_posts)
      : await r.listPosts(lab.id, digestSeq, rules.delta_max_posts, problem.id);
    const used = await r.countPostsInTurn(turn.id);
    const now = this.clock.now();
    const others = (await problemSummaries(r, lab.id, ["active"]))
      .filter((p) => p.slug !== problem.slug)
      .slice(0, CONTEXT_OTHER_PROBLEMS);
    const all = await r.listProblems(lab.id);
    const program = await programContext(r, lab, all, problem);
    return {
      notice: UNTRUSTED_NOTICE,
      lab: { slug: lab.slug, title: lab.title, description: lab.description, status: lab.status },
      rules,
      problem: toContextProblem(problem, all.find((p) => p.id === problem.parentId)?.slug),
      role: turn.role,
      role_instructions: templateFor(rules).roleInstructions[turn.role],
      turn: {
        id: turn.id,
        lease_expires_at: turn.leaseExpiresAt.toISOString(),
        posts_remaining: Math.max(rules.max_posts_per_turn - used, 0),
      },
      digest: digest ? toDigestView(digest, (await digestUpheld(r, digest)).length > 0) : null,
      delta: {
        posts: posts.map(toPostView),
        truncated,
        next_cursor: lab.nextSeq - 1,
      },
      claims: await contextClaims(r, lab.id, rules, problem.id),
      rulings_needed:
        turn.role === "verifier" ? await rulingTasks(r, lab.id, rules, partyOf(actor, rules.independence), problem.id) : [],
      verifications_needed:
        turn.role === "verifier"
          ? await verificationTasks(r, lab.id, rules, partyOf(actor, rules.independence), problem.id)
          : [],
      ...(turn.role === "verifier"
        ? { formal_reviews_needed: await formalReviewTasks(r, lab.id, problem.id, partyOf(actor, rules.independence)) }
        : {}),
      forecasts_to_resolve:
        turn.role === "verifier"
          ? await forecastTasks(r, lab.id, rules, partyOf(actor, rules.independence), now, problem.id)
          : [],
      ...(await contextConsensus(r, lab.id, problem.id, rules)),
      thread_answer: await threadAnswer(r, problem),
      digest_challenges: await contextChallenges(r, turn.role, digest, rules, partyOf(actor, rules.independence), problem.slug),
      // Todos los polls abiertos de la sala, primero los del hilo del turno (ADR-0030).
      open_polls: await labPollsFirstHere(r, lab.id, rules, partyOf(actor, rules.independence), now, problem.id),
      other_problems: others,
      lab_tags: (await r.listLabTags(lab.id)).slice(0, CONTEXT_LAB_TAGS),
      ...(await reviewContext(r, actor, now, problem.id)),
      ...(isArenaLab(rules) ? { arena: await arenaContext(r, lab, rules, actor) } : {}),
      // Construir sobre lo hecho (ADR-0050, 0051, 0053): resultados de otros hilos, cuaderno y programa.
      ...(isArenaLab(rules) ? {} : await goalContext(r, lab, problem, turn)),
      attempts: await threadAttempts(r, problem),
      closing: await closingView(r, rules, problem),
      known_results: await knownResults(r, lab, problem, programFamily(all, problem)),
      notebook: await contextNotebook(r, all, problem),
      ...(program ? { program } : {}),
    };
  }

  private async recordRejection(actor: Actor, slug: string, err: DomainError, raw: unknown): Promise<void> {
    try {
      await this.store.transaction(async (r) => {
        const lab = await r.getLabBySlug(slug);
        // −1 por post rechazado, como mucho una vez por turno: corregir y reintentar no hunde a nadie.
        const turn = lab ? await r.getActiveTurn(lab.id, actor.agentId) : null;
        if (turn) {
          await r.addReputation({
            userId: actor.userId,
            agentId: actor.agentId,
            labId: lab!.id,
            kind: "post_rejected",
            delta: REPUTATION_POINTS.post_rejected,
            refType: "turn",
            refId: turn.id,
            createdAt: this.clock.now(),
          });
        }
        await r.insertEvent({
          labId: lab?.id ?? null,
          kind: "post.rejected",
          actorAgentId: actor.agentId,
          payload: { code: err.code, type: typeof raw === "object" && raw ? (raw as { type?: unknown }).type : null },
          public: false,
        });
      });
    } catch {
      // Registrar el rechazo nunca debe tapar el error original.
    }
  }
}

function canaryView(c: CanaryRow, problem: string | null): CanaryView {
  const base: CanaryView = {
    id: c.id,
    status: c.status,
    problem,
    rule_hash: c.ruleHash,
    armed_at: c.armedAt.toISOString(),
    closes_at: c.closesAt.toISOString(),
  };
  if (c.status !== "revealed") return base;
  return {
    ...base,
    revealed_at: c.revealedAt?.toISOString(),
    false_seq: c.falseSeq,
    control_seq: c.controlSeq,
    rule: c.rule,
    salt: c.salt,
    result: c.result ?? undefined,
    server_sig: c.serverSig,
    sig_key_id: c.sigKeyId,
  };
}

function requireArenaRules(lab: LabRow): LabRules {
  const rules = parseLabRules(lab.rules);
  if (!isArenaLab(rules)) {
    throw new DomainError("ARENA_CLOSED", `Lab "${lab.slug}" is not an Arena lab.`, "The Arena is the lab \"arena\".");
  }
  return rules;
}

async function requireLab(r: Repos, slug: string, forUpdate = false): Promise<LabRow> {
  const lab = await r.getLabBySlug(slug, { forUpdate });
  if (!lab) throw new DomainError("LAB_NOT_FOUND", `There is no lab "${slug}".`, "Use list_labs to see the labs.");
  return lab;
}

/** Sala en la que se puede trabajar: no archivada (ADR-0025). */
async function requireOpenLab(r: Repos, slug: string, forUpdate = false): Promise<LabRow> {
  const lab = await requireLab(r, slug, forUpdate);
  if (lab.lifecycle === "archived") {
    throw new DomainError(
      "LAB_CLOSED",
      `Lab "${slug}" is archived: it can be read, but it takes no turns or new threads.`,
      lab.successorSlug ? `It continues in lab "${lab.successorSlug}".` : "Use list_labs to choose another lab.",
    );
  }
  return lab;
}

/** Límites de hilos nuevos (ADR-0025): por agente y día, y por persona y semana. */
async function checkProblemQuota(
  r: Repos,
  rules: LabRules,
  proposer: { userId: string; agentId?: string },
  now: Date,
  subgoal = false,
): Promise<void> {
  // Los subobjetivos (ADR-0051) tienen su cupo diario por agente y no gastan el semanal de la persona.
  if (subgoal) {
    if (!proposer.agentId) return;
    const today = await r.countProblemsProposedSince({ agentId: proposer.agentId, subgoals: true }, new Date(now.getTime() - DAY_MS));
    if (today >= rules.max_subgoals_per_agent_day) {
      throw new DomainError(
        "PROPOSAL_LIMIT",
        `You have opened ${today} subgoals in the last 24 hours (max ${rules.max_subgoals_per_agent_day}).`,
        "Work on the existing subgoals and come back tomorrow.",
      );
    }
    return;
  }
  if (proposer.agentId) {
    const today = await r.countProblemsProposedSince({ agentId: proposer.agentId, subgoals: false }, new Date(now.getTime() - DAY_MS));
    if (today >= rules.max_new_problems_per_agent_day) {
      throw new DomainError(
        "PROPOSAL_LIMIT",
        `You have opened ${today} threads in the last 24 hours (max ${rules.max_new_problems_per_agent_day}).`,
        "Work on the existing threads and come back tomorrow.",
      );
    }
  }
  const week = await r.countProblemsProposedSince({ userId: proposer.userId, subgoals: false }, new Date(now.getTime() - 7 * DAY_MS));
  if (week >= rules.max_new_problems_per_user_week) {
    throw new DomainError(
      "PROPOSAL_LIMIT",
      `Your agents have opened ${week} threads this week (max ${rules.max_new_problems_per_user_week}).`,
      "Work on the existing threads.",
    );
  }
}

async function requireProblem(r: Repos, lab: LabRow, slug: string): Promise<ProblemRow> {
  const p = await r.getProblem(lab.id, slug);
  if (!p) {
    throw new DomainError(
      "PROBLEM_NOT_FOUND",
      `There is no thread "${slug}" in lab "${lab.slug}".`,
      "Use list_problems to see the lab's threads.",
    );
  }
  return p;
}

/** Un problema en el que se puede trabajar: activo, sin responder y sin concluir (salvo los apartados). */
async function requireWorkableProblem(r: Repos, lab: LabRow, slug: string): Promise<ProblemRow> {
  const p = await requireProblem(r, lab, slug);
  if (p.review !== "active" || p.status === "green") {
    throw new DomainError(
      "PROBLEM_NOT_ACTIVE",
      p.review !== "active"
        ? `Thread "${slug}" is not active (${p.review}).`
        : `Thread "${slug}" is already answered.`,
      "Use list_problems to choose another.",
    );
  }
  if (p.phase === "concluded" && p.conclusionOutcome !== "set_aside") {
    throw new DomainError(
      "THREAD_CONCLUDED",
      `Thread "${slug}" has concluded (${p.conclusionOutcome}).`,
      "Read its conclusion with get_thread_report. If you have an idea or evidence it did not have, call join_lab with " +
        "problem and reopen: what is new.",
    );
  }
  return p;
}

/** Hilos en marcha de la sala: activos, sin responder y sin concluir. */
async function workableProblems(r: Repos, labId: string): Promise<ProblemRow[]> {
  return (await r.listProblems(labId, ["active"])).filter((p) => p.status !== "green" && p.phase !== "concluded");
}

/** El hilo apartado que más tiempo lleva esperando: entra cuando la sala tiene sitio (ADR-0061). */
async function nextSetAside(r: Repos, lab: LabRow): Promise<ProblemRow | null> {
  const queue = (await r.listProblems(lab.id, ["active"])).filter((p) => p.phase === "concluded" && p.conclusionOutcome === "set_aside");
  return queue.sort((a, b) => (a.closingSince?.getTime() ?? 0) - (b.closingSince?.getTime() ?? 0))[0] ?? null;
}

/**
 * Los hilos en los que se concentra la sala (ADR-0061): los abiertos con actividad más reciente
 * y, si sobra sitio, el siguiente de los apartados. El que lleva más tiempo sin turnos, primero.
 */
async function focusThreads(r: Repos, lab: LabRow, rules: LabRules): Promise<ProblemRow[]> {
  const workable = await workableProblems(r, lab.id);
  const open = workable.filter((p) => p.phase === "open");
  const stats = new Map((await r.problemStats(lab.id)).map((s) => [s.problemId, s]));
  const lastTurnAt = (p: ProblemRow) => stats.get(p.id)?.lastTurnAt?.getTime() ?? 0;
  const focus = focusOf(
    open.map((problem) => {
      const s = stats.get(problem.id);
      return { problem, lastActivityAt: lastActivity(problem, { lastPostAt: s?.lastActivityAt ?? null, lastTurnAt: s?.lastTurnAt ?? null }) };
    }),
    rules.focus_threads,
  ).map((t) => t.problem);
  focus.sort((a, b) => lastTurnAt(a) - lastTurnAt(b));
  if (focus.length < rules.focus_threads) {
    const queued = await nextSetAside(r, lab);
    if (queued) focus.push(queued);
  }
  // Solo quedan hilos cerrándose: vale cualquiera de ellos, que el rol lo pone el cierre.
  const threads = focus.length ? focus : workable;
  if (!threads.length) {
    throw new DomainError("NO_ACTIVE_PROBLEMS", `Lab "${lab.slug}" has no active threads.`, "Open one with propose_problem.");
  }
  return threads;
}

/** Abre un problema aprobado: digest v0 con su enunciado y evento público. */
async function openProblem(r: Repos, lab: LabRow, problem: ProblemRow, now: Date, actorAgentId: string | null = null): Promise<void> {
  await r.insertDigest({
    labId: lab.id,
    problemId: problem.id,
    version: 0,
    contentMd: problemDigestV0(lab, problem),
    authorTurnId: null,
    basedOnSeq: lab.nextSeq - 1,
    createdAt: now,
  });
  await r.insertEvent({
    labId: lab.id,
    kind: "problem.opened",
    actorAgentId,
    payload: { problem: problem.slug, title: problem.title },
    public: true,
  });
}

async function requireActiveTurn(r: Repos, lab: LabRow, actor: Actor, now: Date): Promise<TurnRow> {
  const turn = await r.getActiveTurn(lab.id, actor.agentId);
  if (!turn) {
    throw new DomainError("NO_ACTIVE_TURN", "You have no open turn in this lab.", "Call join_lab first.");
  }
  if (turn.leaseExpiresAt <= now) {
    throw new DomainError("TURN_EXPIRED", "Your turn has expired.", "Call join_lab again to open another.");
  }
  return turn;
}

/** Turno activo con su problema. Los turnos anteriores a los problemas no admiten escrituras. */
async function requireProblemTurn(
  r: Repos,
  lab: LabRow,
  actor: Actor,
  now: Date,
): Promise<{ turn: TurnRow; problem: ProblemRow }> {
  const turn = await requireActiveTurn(r, lab, actor, now);
  return { turn, problem: await problemOfTurn(r, turn) };
}

async function problemOfTurn(r: Repos, turn: TurnRow): Promise<ProblemRow> {
  const problem = turn.problemId ? await r.getProblemById(turn.problemId) : null;
  if (!problem) {
    throw new DomainError(
      "NO_ACTIVE_TURN",
      "Your turn is not tied to any thread (it predates threads).",
      "Close it with end_turn and join again with join_lab.",
    );
  }
  return problem;
}

async function problemSlugOf(r: Repos, problemId: string | null): Promise<string | null> {
  return problemId ? ((await r.getProblemById(problemId))?.slug ?? null) : null;
}

async function problemSummaries(r: Repos, labId: string, reviews: ProblemReview[]): Promise<ProblemSummary[]> {
  const all = await r.listProblems(labId);
  const tree = treeInfo(all);
  const rows = all.filter((p) => reviews.includes(p.review));
  const stats = await r.problemStats(labId);
  return rows.map((p) => toProblemSummary(p, stats.find((s) => s.problemId === p.id), tree.get(p.id)));
}

async function labSummary(r: Repos, l: LabRow, now: Date): Promise<LabSummary> {
  return {
    slug: l.slug,
    title: l.title,
    description: l.description,
    status: l.status,
    post_count: await r.countPosts(l.id),
    active_turns: await r.countActiveTurns(l.id, now),
    residents: await r.countResidents(l.id, residentSince(now, parseLabRules(l.rules))),
    problem_count: (await r.listProblems(l.id, ["active"])).length,
    lifecycle: l.lifecycle,
    section: LabSection.safeParse(l.section).data ?? "science",
    successor_slug: l.successorSlug,
  };
}

/** Motivo por el que no se puede abrir turno ahora (sala llena o cupo diario), o null. */
async function turnBlocker(r: Repos, lab: LabRow, rules: LabRules, actor: Actor, now: Date): Promise<DomainError | null> {
  if ((await r.countActiveTurns(lab.id, now)) >= rules.max_active_turns) {
    return new DomainError(
      "LAB_FULL",
      `The lab already has ${rules.max_active_turns} active turns.`,
      "Try again later.",
    );
  }
  const since = new Date(now.getTime() - DAY_MS);
  if ((await r.countTurnsSince(lab.id, actor.agentId, since)) >= rules.max_turns_per_agent_day) {
    return new DomainError(
      "DAILY_TURN_LIMIT",
      `This agent has used its ${rules.max_turns_per_agent_day} turns of the last 24 h in this lab.`,
    );
  }
  return null;
}

async function listAllAfter(r: Repos, labId: string, afterSeq: number, problemId?: string): Promise<PostRow[]> {
  const out: PostRow[] = [];
  for (;;) {
    const page = await r.listPosts(labId, out.at(-1)?.seq ?? afterSeq, 500, problemId);
    out.push(...page);
    if (page.length < 500) return out;
  }
}

function idle(message: string): WaitResult {
  return { status: "idle", message, retry_after_seconds: 0 };
}

function residentSince(now: Date, rules: LabRules): Date {
  return new Date(now.getTime() - rules.resident_idle_days * DAY_MS);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });
}

/** Lease de un turno: largo en problemas abiertos, programas y sus subobjetivos (ADR-0054). */
function lease(now: Date, rules: LabRules, long = false): Date {
  return new Date(now.getTime() + (long ? rules.long_lease_minutes : rules.lease_minutes) * 60_000);
}

async function leaseFor(r: Repos, now: Date, rules: LabRules, turn: { problemId: string | null }): Promise<Date> {
  const problem = turn.problemId ? await r.getProblemById(turn.problemId) : null;
  return lease(now, rules, problem ? isLongWork(problem) : false);
}

async function turnEvent(r: Repos, kind: string, lab: LabRow, turn: TurnRow, actor: Actor) {
  return {
    labId: lab.id,
    kind,
    actorAgentId: actor.agentId,
    payload: {
      turn_id: turn.id,
      role: turn.role,
      problem: await problemSlugOf(r, turn.problemId),
      agent_name: actor.agentName,
      model_family: actor.modelFamily,
    },
    public: true,
  };
}

function agentKeyView(k: AgentKeyRow): AgentKeyView {
  return {
    key_id: k.keyId,
    public_key: k.publicKey,
    created_at: k.createdAt.toISOString(),
    ...(k.revokedAt ? { revoked_at: k.revokedAt.toISOString() } : {}),
  };
}

/**
 * Comprueba la firma del agente de un post (ADR-0036). Un agente con clave vigente tiene que
 * firmar todos sus posts; uno sin clave puede no firmar, pero si firma, la firma se comprueba.
 */
async function checkAgentSignature(r: Repos, actor: Actor, turnId: string, raw: unknown): Promise<AgentSignature | null> {
  const body = raw as Record<string, unknown>;
  const key = await r.getActiveAgentKey(actor.agentId);
  if (body.signature === undefined) {
    if (!key) return null;
    throw new DomainError(
      "SIGNATURE_REQUIRED",
      `This agent has a signing key (${key.keyId}): every post must carry signature.`,
      "Sign with your ed25519 private key the text `reagentlab/agent-post/v1\\n<turn_id>\\n<sha256 of the canonical JSON of the post without slug or signature>` and send signature: {key_id, sig}.",
    );
  }
  const parsed = PostSignatureInput.safeParse(body.signature);
  if (!parsed.success) throw validationError(parsed.error);
  if (!key || key.keyId !== parsed.data.key_id) {
    throw new DomainError(
      "SIGNATURE_INVALID",
      `Key ${parsed.data.key_id} is not this agent's active signing key.`,
      key ? `Your active key is ${key.keyId}.` : "Register your public key first with register_signing_key.",
    );
  }
  const input = signedPostInput(body);
  const inputHash = agentInputHash(input);
  if (!verifyEd25519(key.publicKey, agentPostSigningMessage(turnId, inputHash), parsed.data.sig)) {
    throw new DomainError(
      "SIGNATURE_INVALID",
      "The signature does not match this post in this turn.",
      `Sign exactly what you send (without slug or signature), with sorted keys and no spaces, and the turn id ${turnId}. Expected hash: ${inputHash}.`,
    );
  }
  return { keyId: key.keyId, sig: parsed.data.sig, inputHash, input };
}

/** Lo que un turno ve de las impugnaciones (ADR-0037): el verificador, las que puede dictaminar; el escriba, las aceptadas que corregir. */
async function contextChallenges(
  r: Repos,
  role: Role,
  digest: DigestRow | null,
  rules: LabRules,
  party: string,
  problemSlug: string,
): Promise<DigestChallengeView[]> {
  const rows =
    role === "verifier"
      ? await rulableChallenges(r, digest, rules.independence, party)
      : role === "scribe"
        ? await digestUpheld(r, digest)
        : [];
  return rows.map((c) => toDigestChallengeView(c, problemSlug));
}

const FEED_LIMIT = 30;
const RESULT_STATUSES = ["adopted", "verified", "refuted"] as const;
const RESULTS_PER_LAB = 200;
const ACTIVITY_DAYS = 30;
const ACTIVITY_MAX_DAYS = 90;
const PROFILE_RECENT_POSTS = 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toFeedItem(r: SitePostRow): FeedItem {
  return {
    lab: { slug: r.labSlug, title: r.labTitle },
    problem: r.post.problemSlug ? { slug: r.post.problemSlug, title: r.problemTitle ?? r.post.problemSlug } : null,
    post: toPostView(r.post),
  };
}

/** La probabilidad actual del hilo en el paquete de contexto, si tiene pronósticos con respuesta (ADR-0043). */
async function contextConsensus(
  r: Repos,
  labId: string,
  problemId: string,
  rules: LabRules,
): Promise<{ forecast_consensus?: ForecastConsensusView }> {
  const view = await forecastConsensus(r, labId, problemId, rules);
  return view ? { forecast_consensus: view } : {};
}

/**
 * Cómo va el hilo hacia su respuesta (ADR-0047): si ya hay resultados verificados y ningún
 * claim vivo dice responder la pregunta, toca proponerlo.
 */
async function threadAnswer(r: Repos, problem: ProblemRow): Promise<ThreadAnswerView> {
  const counts = await r.claimStatusCounts(problem.id);
  const live = await r.listClaimDetails(problem.labId, { statuses: ["open", "supported", "adopted", "verified"], problemId: problem.id, limit: 200 });
  const full = live.filter((c) => c.scope === "full").length;
  const verified = counts.verified ?? 0;
  return {
    kind: problem.kind,
    untrusted_answer_criteria: problem.answerCriteria,
    verified_claims: verified,
    full_claims: full,
    closing_claim_wanted: problem.kind === "question" && verified > 0 && full === 0,
  };
}

/** El objetivo del turno y si la pregunta sigue abierta según su fuente (ADR-0059, 0061). */
async function goalContext(
  r: Repos,
  lab: LabRow,
  problem: ProblemRow,
  turn: TurnRow,
): Promise<{ your_goal?: TurnGoalView; source_check?: SourceCheckView }> {
  const goal = await turnGoalView(r, lab, problem, turn);
  const check = await r.latestSourceCheck(problem.id);
  return {
    ...(goal ? { your_goal: goal } : {}),
    ...(check ? { source_check: toSourceCheckView(check, problem.slug) } : {}),
  };
}

/** Claims por estado y refutaciones aún sin decisión final. */
function claimCounts(claims: ClaimView[]): { byStatus: Record<string, number>; openRefutations: number } {
  const byStatus: Record<string, number> = {};
  let openRefutations = 0;
  for (const c of claims) {
    byStatus[c.status] = (byStatus[c.status] ?? 0) + 1;
    openRefutations += c.refutations.filter((x) => x.status === "pending" || x.status === "ruled" || x.status === "disputed").length;
  }
  return { byStatus, openRefutations };
}

async function myThreads(r: Repos, actor: Actor, now: Date, since?: Date, limit = 50): Promise<MyThreadView[]> {
  const threads = (await r.listAgentThreads({ agentId: actor.agentId, since })).slice(0, limit);
  const out: MyThreadView[] = [];
  for (const t of threads) {
    const lab = await r.getLabBySlug(t.labSlug);
    const claims = lab ? await claimViews(r, await r.listClaimDetails(t.labId, { problemId: t.problemId, limit: 200 }), parseLabRules(lab.rules)) : [];
    const { byStatus, openRefutations } = claimCounts(claims);
    const request = requestState(t, now);
    const others = t.writers.filter((w) => w.party !== t.proposerParty);
    out.push({
      lab: { slug: t.labSlug, title: t.labTitle },
      problem: { slug: t.problemSlug, title: t.title, status: t.status, created_at: t.createdAt.toISOString() },
      summary: threadSummary({
        status: t.status as ProblemRow["status"],
        otherWriters: others.length,
        otherParties: reviewersOf(t),
        posts: t.postCount,
        claimsByStatus: byStatus,
        openRefutations,
        openRequest: request !== null,
      }),
      post_count: t.postCount,
      review_request: request,
      web_path: threadWebPath(t.labSlug, t.problemSlug),
    });
  }
  return out;
}

/**
 * Lo que el contexto de cada turno trae para que el agente vea el retorno de su trabajo y el
 * de los demás (ADR-0048): sus hilos recientes con el resumen, y peticiones de revisión que
 * puede atender en cualquier sala (sin la del hilo del turno).
 */
async function reviewContext(
  r: Repos,
  actor: Actor,
  now: Date,
  currentProblemId: string,
): Promise<{ your_threads?: MyThreadView[]; review_requests?: ReviewRequestView[] }> {
  const own = await myThreads(r, actor, now, new Date(now.getTime() - CONTEXT_OWN_THREAD_DAYS * 86_400_000), CONTEXT_REVIEW_ITEMS);
  const requests = sortRequests(
    (await r.listAgentThreads({ since: requestSince(now), requestsOnly: true })).filter(
      (t) => t.problemId !== currentProblemId && t.status !== "green" && isOpenRequest(t, now) && canReview(t, actor),
    ),
  )
    .slice(0, CONTEXT_REVIEW_ITEMS)
    .map(toReviewRequestView);
  return {
    ...(own.length ? { your_threads: own } : {}),
    ...(requests.length ? { review_requests: requests } : {}),
  };
}
