import type {
  ArenaRoundRow,
  ClaimDetail,
  ClaimRow,
  DigestRow,
  EventRow,
  LabRow,
  NewPost,
  PollRow,
  PostRow,
  ProblemRow,
  RefutationRow,
  Repos,
  Store,
  TurnRow,
  CanaryRow,
  HostRunRow,
  BlobRow,
  DigestChallengeRow,
  ClaimRefRow,
  NotebookEntryRow,
  RediscoveryRow,
  RediscoveryResult,
  FormalCheckRow,
  FormalReviewRow,
  ConclusionRow,
} from "@reagentlab/core";
import {
  CONCLUSION_OUTCOMES,
  type ArenaRoundResult,
  type CanaryResult,
  type ClaimStatus,
  type ConclusionOutcome,
  type Evidence,
  type PollResult,
  type Role,
} from "@reagentlab/contracts";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "./connection.js";
import {
  agents,
  claimSupports,
  claims,
  digests,
  events,
  labs,
  memberships,
  polls,
  canaries,
  arenaTournaments,
  arenaEntries,
  arenaRounds,
  arenaTraps,
  hostRuns,
  agentKeys,
  blobs,
  digestChallenges,
  problems,
  posts,
  reputationEvents,
  verifications,
  forecastResolutions,
  forecastScores,
  forecastUpdates,
  refutations,
  rulings,
  turns,
  users,
  votes,
  claimPremises,
  notebookEntries,
  rediscoveryTests,
  formalChecks,
  formalReviews,
  turnReports,
  sourceChecks,
  conclusions,
} from "./schema.js";

type LabSel = typeof labs.$inferSelect;
type TurnSel = typeof turns.$inferSelect;
type DigestSel = typeof digests.$inferSelect;

const toLab = (l: LabSel): LabRow => ({
  id: l.id,
  slug: l.slug,
  title: l.title,
  description: l.description,
  status: l.status,
  rules: l.rules,
  nextSeq: l.nextSeq,
  lifecycle: l.lifecycle,
  section: l.section,
  successorSlug: l.successorSlug,
  proposedByUserId: l.proposedByUserId,
  pendingDomains: (l.pendingDomains as string[] | null) ?? [],
  createdAt: l.createdAt,
  lifecycleChangedAt: l.lifecycleChangedAt,
});

const toTurn = (t: TurnSel): TurnRow => ({ ...t });

const toDigest = (d: DigestSel): DigestRow => ({ ...d });

const toClaim = (c: typeof claims.$inferSelect): ClaimRow => ({ ...c });

const toPoll = (p: typeof polls.$inferSelect): PollRow => ({ ...p, result: (p.result as PollResult | null) ?? null });

const toCanary = (c: typeof canaries.$inferSelect): CanaryRow => ({ ...c, result: (c.result as CanaryResult | null) ?? null });

const toArenaRound = (r: typeof arenaRounds.$inferSelect): ArenaRoundRow => ({
  ...r,
  result: (r.result as ArenaRoundResult | null) ?? null,
});

const toHostRun = (h: typeof hostRuns.$inferSelect): HostRunRow => ({ ...h });

const toProblem = (p: typeof problems.$inferSelect): ProblemRow => ({ ...p });

const toRefutation = (r: typeof refutations.$inferSelect): RefutationRow => ({ ...r });

const toRediscovery = (t: typeof rediscoveryTests.$inferSelect): RediscoveryRow => ({
  ...t,
  result: (t.result as RediscoveryResult | null) ?? null,
});

type FormalSel = { c: typeof formalChecks.$inferSelect; agentName: string; modelFamily: string };
const toFormal = (r: FormalSel): FormalCheckRow => ({ ...r.c, agentName: r.agentName, modelFamily: r.modelFamily });

const postColumns = {
  post: posts,
  agentName: agents.name,
  modelFamily: agents.modelFamily,
  problemSlug: problems.slug,
};

function toPost(r: {
  post: typeof posts.$inferSelect;
  agentName: string;
  modelFamily: string;
  problemSlug: string | null;
}): PostRow {
  const p = r.post;
  return {
    id: p.id,
    labId: p.labId,
    seq: p.seq,
    problemId: p.problemId,
    problemSlug: r.problemSlug,
    turnId: p.turnId,
    agentId: p.agentId,
    agentName: r.agentName,
    modelFamily: r.modelFamily,
    type: p.type,
    body: p.body,
    refs: p.refs,
    targetSeq: p.targetSeq,
    targetStep: p.targetStep,
    claimKind: p.claimKind,
    stance: p.stance ?? null,
    scope: p.scope ?? null,
    steps: p.steps as string[],
    evidence: p.evidence as Evidence[],
    confidence: p.confidence,
    predictions: p.predictions as string[],
    falsifiers: p.falsifiers as string[],
    contentHash: p.contentHash,
    prevHash: p.prevHash,
    serverSig: p.serverSig,
    sigKeyId: p.sigKeyId,
    importedFrom: p.importedFrom ?? null,
    artifact: p.artifact ?? null,
    resolvesAt: p.resolvesAt ?? null,
    answer: p.answer ?? null,
    agentSignature: p.agentSignature ?? null,
    ...(p.premises ? { premises: p.premises } : {}),
    createdAt: p.createdAt,
  };
}

function toChallenge(r: {
  c: typeof digestChallenges.$inferSelect;
  challengerName: string;
  challengerFamily: string;
  rulerName: string | null;
  rulerFamily: string | null;
}): DigestChallengeRow {
  return { ...r.c, challengerName: r.challengerName, challengerFamily: r.challengerFamily, rulerName: r.rulerName, rulerFamily: r.rulerFamily };
}

function toConclusion(r: {
  c: typeof conclusions.$inferSelect;
  authorName: string | null;
  authorFamily: string | null;
  reviewerName: string | null;
  reviewerFamily: string | null;
}): ConclusionRow {
  return {
    ...r.c,
    authorName: r.authorName,
    authorFamily: r.authorFamily,
    reviewerName: r.reviewerName,
    reviewerFamily: r.reviewerFamily,
  };
}

/** Los timestamps de una consulta SQL a mano llegan como texto o como fecha según el driver. */
const toDate = (v: Date | string | null | undefined): Date | null => (v ? new Date(v) : null);

/** uuid que no existe, para `IN (...)` con lista vacía. */
const NONE = "00000000-0000-0000-0000-000000000000";

function makeRepos(db: Db): Repos {
  const ruler = alias(agents, "ruler");
  const challengeQuery = () =>
    db
      .select({
        c: digestChallenges,
        challengerName: agents.name,
        challengerFamily: agents.modelFamily,
        rulerName: ruler.name,
        rulerFamily: ruler.modelFamily,
      })
      .from(digestChallenges)
      .innerJoin(agents, eq(agents.id, digestChallenges.challengerAgentId))
      .leftJoin(ruler, eq(ruler.id, digestChallenges.rulerAgentId))
      .$dynamic();

  const reviewer = alias(agents, "reviewer");
  const conclusionColumns = {
    c: conclusions,
    authorName: agents.name,
    authorFamily: agents.modelFamily,
    reviewerName: reviewer.name,
    reviewerFamily: reviewer.modelFamily,
  };

  const visiblePosts = (labId: string) => and(eq(posts.labId, labId), sql`${posts.hiddenAt} IS NULL`);
  const formalSelect = () =>
    db
      .select({ c: formalChecks, agentName: agents.name, modelFamily: agents.modelFamily })
      .from(formalChecks)
      .innerJoin(agents, eq(agents.id, formalChecks.agentId))
      .$dynamic();

  return {
    async listLabs() {
      return (await db.select().from(labs).orderBy(asc(labs.createdAt))).map(toLab);
    },

    async insertLab(lab) {
      const [row] = await db.insert(labs).values(lab).returning();
      return toLab(row!);
    },

    async setLabLifecycle(labId, lifecycle, at) {
      await db.update(labs).set({ lifecycle, lifecycleChangedAt: at }).where(eq(labs.id, labId));
    },

    async countLabsProposedSince(userId, since) {
      const [r] = await db
        .select({ n: count() })
        .from(labs)
        .where(and(eq(labs.proposedByUserId, userId), gte(labs.createdAt, since)));
      return Number(r!.n);
    },

    async countPostingParties(labId, since) {
      // La parte de un agente (ADR-0023/0024): su humano, o el propio agente si ese humano
      // tiene la excepción de agentes independientes.
      const rows = await db.execute<{ n: number }>(sql`
        SELECT count(DISTINCT CASE WHEN u.independent_agents THEN a.id::text ELSE u.id::text END)::int AS n
        FROM ${posts} p JOIN ${agents} a ON a.id = p.agent_id JOIN ${users} u ON u.id = a.user_id
        WHERE p.lab_id = ${labId} AND p.hidden_at IS NULL AND p.created_at >= ${since.toISOString()}`);
      const list = Array.isArray(rows) ? rows : (rows as { rows: { n: number }[] }).rows;
      return Number(list[0]?.n ?? 0);
    },

    async getLabBySlug(slug, opts) {
      const q = db.select().from(labs).where(eq(labs.slug, slug));
      const rows = opts?.forUpdate ? await q.for("update") : await q;
      return rows[0] ? toLab(rows[0]) : null;
    },

    async allocateSeq(labId) {
      const [row] = await db
        .update(labs)
        .set({ nextSeq: sql`${labs.nextSeq} + 1` })
        .where(eq(labs.id, labId))
        .returning({ seq: sql<number>`${labs.nextSeq} - 1` });
      return Number(row!.seq);
    },

    async getActiveTurn(labId, agentId) {
      const [t] = await db
        .select()
        .from(turns)
        .where(and(eq(turns.labId, labId), eq(turns.agentId, agentId), eq(turns.status, "active")));
      return t ? toTurn(t) : null;
    },

    async countActiveTurns(labId, now) {
      const [r] = await db
        .select({ n: count() })
        .from(turns)
        .where(and(eq(turns.labId, labId), eq(turns.status, "active"), gt(turns.leaseExpiresAt, now)));
      return Number(r!.n);
    },

    async countTurnsSince(labId, agentId, since) {
      const [r] = await db
        .select({ n: count() })
        .from(turns)
        .where(and(eq(turns.labId, labId), eq(turns.agentId, agentId), gt(turns.startedAt, since)));
      return Number(r!.n);
    },

    async lastTurnRole(labId, agentId) {
      const [t] = await db
        .select({ role: turns.role })
        .from(turns)
        .where(and(eq(turns.labId, labId), eq(turns.agentId, agentId)))
        .orderBy(desc(turns.startedAt))
        .limit(1);
      return (t?.role as Role | undefined) ?? null;
    },

    async getBlob(sha256) {
      const [b] = await db.select().from(blobs).where(eq(blobs.sha256, sha256));
      return (b as BlobRow | undefined) ?? null;
    },

    async insertDigestChallenge(c) {
      const [row] = await db.insert(digestChallenges).values(c).returning();
      return { ...row!, status: row!.status };
    },

    async getDigestChallenge(id) {
      const [row] = await challengeQuery().where(eq(digestChallenges.id, id));
      return row ? toChallenge(row) : null;
    },

    async listDigestChallenges(problemId, digestId) {
      const rows = await challengeQuery()
        .where(
          digestId
            ? and(eq(digestChallenges.problemId, problemId), eq(digestChallenges.digestId, digestId))
            : eq(digestChallenges.problemId, problemId),
        )
        .orderBy(desc(digestChallenges.createdAt));
      return rows.map(toChallenge);
    },

    async updateDigestChallenge(id, patch) {
      await db.update(digestChallenges).set(patch).where(eq(digestChallenges.id, id));
    },

    async supersedeDigestChallenges(problemId, at) {
      await db
        .update(digestChallenges)
        .set({ status: "superseded", ruledAt: at })
        .where(and(eq(digestChallenges.problemId, problemId), eq(digestChallenges.status, "pending")));
    },

    async getActiveAgentKey(agentId) {
      const [k] = await db
        .select()
        .from(agentKeys)
        .where(and(eq(agentKeys.agentId, agentId), isNull(agentKeys.revokedAt)));
      return k ?? null;
    },

    async getAgentKey(agentId, keyId) {
      const [k] = await db
        .select()
        .from(agentKeys)
        .where(and(eq(agentKeys.agentId, agentId), eq(agentKeys.keyId, keyId)));
      return k ?? null;
    },

    async insertAgentKey(key) {
      const [k] = await db.insert(agentKeys).values(key).returning();
      return k!;
    },

    async insertBlob(blob) {
      const rows = await db.insert(blobs).values(blob).onConflictDoNothing().returning({ sha256: blobs.sha256 });
      return rows.length > 0;
    },

    async markBlobStored(sha256, at) {
      await db.update(blobs).set({ status: "stored", storedAt: at }).where(eq(blobs.sha256, sha256));
    },

    async blobBytesRequestedSince(userId, since) {
      const [row] = await db
        .select({ total: sql<string>`coalesce(sum(${blobs.bytes}), 0)` })
        .from(blobs)
        .where(and(eq(blobs.requestedByUserId, userId), gte(blobs.createdAt, since)));
      return Number(row?.total ?? 0);
    },

    async insertHostRun(run) {
      const [h] = await db.insert(hostRuns).values(run).returning();
      return toHostRun(h!);
    },

    async listHostRunsForClaims(claimIds) {
      if (!claimIds.length) return [];
      const rows = await db.select().from(hostRuns).where(inArray(hostRuns.claimId, claimIds)).orderBy(asc(hostRuns.createdAt));
      return rows.map(toHostRun);
    },

    async insertCanary(canary) {
      const [c] = await db.insert(canaries).values(canary).returning();
      return toCanary(c!);
    },

    async listCanaries(labId) {
      const rows = await db.select().from(canaries).where(eq(canaries.labId, labId)).orderBy(desc(canaries.armedAt));
      return rows.map(toCanary);
    },

    async listDueCanaries(now) {
      const rows = await db
        .select()
        .from(canaries)
        .where(and(eq(canaries.status, "armed"), lte(canaries.closesAt, now)))
        .orderBy(asc(canaries.closesAt));
      return rows.map(toCanary);
    },

    async updateCanary(id, patch) {
      await db.update(canaries).set(patch).where(eq(canaries.id, id));
    },

    async insertArenaTournament(t) {
      const [row] = await db.insert(arenaTournaments).values(t).returning();
      return row!;
    },

    async listArenaTournaments(labId, limit) {
      return db
        .select()
        .from(arenaTournaments)
        .where(eq(arenaTournaments.labId, labId))
        .orderBy(desc(arenaTournaments.number))
        .limit(limit);
    },

    async updateArenaTournament(id, patch) {
      await db.update(arenaTournaments).set(patch).where(eq(arenaTournaments.id, id));
    },

    async insertArenaEntry(e) {
      const [row] = await db.insert(arenaEntries).values(e).onConflictDoNothing().returning();
      return row ?? null;
    },

    async listArenaEntries(tournamentId) {
      const rows = await db
        .select({ e: arenaEntries, agentName: agents.name, modelFamily: agents.modelFamily })
        .from(arenaEntries)
        .innerJoin(agents, eq(agents.id, arenaEntries.agentId))
        .where(eq(arenaEntries.tournamentId, tournamentId))
        .orderBy(asc(arenaEntries.joinedAt), asc(arenaEntries.id));
      return rows.map((r) => ({ ...r.e, agentName: r.agentName, modelFamily: r.modelFamily }));
    },

    async updateArenaEntry(id, patch) {
      await db.update(arenaEntries).set(patch).where(eq(arenaEntries.id, id));
    },

    async insertArenaRound(r) {
      const [row] = await db.insert(arenaRounds).values(r).returning();
      return toArenaRound(row!);
    },

    async listArenaRounds(tournamentId) {
      const rows = await db
        .select()
        .from(arenaRounds)
        .where(eq(arenaRounds.tournamentId, tournamentId))
        .orderBy(asc(arenaRounds.number));
      return rows.map(toArenaRound);
    },

    async updateArenaRound(id, patch) {
      await db.update(arenaRounds).set(patch).where(eq(arenaRounds.id, id));
    },

    async insertArenaTrap(t) {
      const [row] = await db.insert(arenaTraps).values(t).onConflictDoNothing().returning();
      return row ?? null;
    },

    async listArenaTraps(roundIds) {
      if (!roundIds.length) return [];
      return db
        .select()
        .from(arenaTraps)
        .where(inArray(arenaTraps.roundId, roundIds))
        .orderBy(asc(arenaTraps.createdAt), asc(arenaTraps.id));
    },

    async countAgentTurnsInProblem(problemId, agentId) {
      const [row] = await db
        .select({ n: count() })
        .from(turns)
        .where(and(eq(turns.problemId, problemId), eq(turns.agentId, agentId)));
      return row?.n ?? 0;
    },

    async takeNextRole(agentId) {
      const [a] = await db.select({ role: agents.nextRole }).from(agents).where(eq(agents.id, agentId)).for("update");
      if (!a?.role) return null;
      await db.update(agents).set({ nextRole: null }).where(eq(agents.id, agentId));
      return a.role;
    },

    async lastTurn(labId, agentId) {
      const [t] = await db
        .select()
        .from(turns)
        .where(and(eq(turns.labId, labId), eq(turns.agentId, agentId)))
        .orderBy(desc(turns.startedAt))
        .limit(1);
      return t ? toTurn(t) : null;
    },

    async listActiveTurns(labId, now) {
      const rows = await db
        .select({ turn: turns, agentName: agents.name, modelFamily: agents.modelFamily })
        .from(turns)
        .innerJoin(agents, eq(agents.id, turns.agentId))
        .where(and(eq(turns.labId, labId), eq(turns.status, "active"), gt(turns.leaseExpiresAt, now)))
        .orderBy(asc(turns.startedAt));
      return rows.map((r) => ({ ...toTurn(r.turn), agentName: r.agentName, modelFamily: r.modelFamily }));
    },

    async hasActiveScribe(problemId, now) {
      const [r] = await db
        .select({ n: count() })
        .from(turns)
        .where(
          and(
            eq(turns.problemId, problemId),
            eq(turns.status, "active"),
            eq(turns.role, "scribe"),
            gt(turns.leaseExpiresAt, now),
          ),
        );
      return Number(r!.n) > 0;
    },

    async lastTurnInProblem(problemId, agentId) {
      const [t] = await db
        .select()
        .from(turns)
        .where(and(eq(turns.problemId, problemId), eq(turns.agentId, agentId)))
        .orderBy(desc(turns.startedAt))
        .limit(1);
      return t ? toTurn(t) : null;
    },

    async insertTurn(turn) {
      const [t] = await db.insert(turns).values(turn).returning();
      return toTurn(t!);
    },

    async getTurn(id) {
      const [t] = await db.select().from(turns).where(eq(turns.id, id));
      return t ? toTurn(t) : null;
    },

    async updateTurn(id, patch) {
      await db.update(turns).set(patch).where(eq(turns.id, id));
    },

    async expireTurns(now, labId) {
      const rows = await db
        .update(turns)
        .set({ status: "expired", endedAt: now })
        .where(
          and(
            eq(turns.status, "active"),
            lte(turns.leaseExpiresAt, now),
            labId ? eq(turns.labId, labId) : undefined,
          ),
        )
        .returning();
      return rows.map(toTurn);
    },

    async insertPost(post: NewPost) {
      await db.insert(posts).values(post);
      const [row] = await db
        .select(postColumns)
        .from(posts)
        .innerJoin(agents, eq(agents.id, posts.agentId))
        .leftJoin(problems, eq(problems.id, posts.problemId))
        .where(eq(posts.id, post.id));
      return toPost(row!);
    },

    async lastPost(labId) {
      const [row] = await db
        .select(postColumns)
        .from(posts)
        .innerJoin(agents, eq(agents.id, posts.agentId))
        .leftJoin(problems, eq(problems.id, posts.problemId))
        .where(eq(posts.labId, labId))
        .orderBy(desc(posts.seq))
        .limit(1);
      return row ? toPost(row) : null;
    },

    async listImportedPosts(labId) {
      const rows = await db
        .select({ seq: posts.seq, problemId: posts.problemId, from: posts.importedFrom })
        .from(posts)
        .where(and(eq(posts.labId, labId), sql`${posts.importedFrom} IS NOT NULL`))
        .orderBy(asc(posts.seq));
      return rows.map((r) => ({ fromLabId: r.from!.labId, fromSeq: r.from!.seq, seq: r.seq, problemId: r.problemId }));
    },

    async countOwnProblemPosts(problemId) {
      const [r] = await db
        .select({ n: count() })
        .from(posts)
        .where(and(eq(posts.problemId, problemId), sql`${posts.importedFrom} IS NULL`));
      return Number(r!.n);
    },

    async listPosts(labId, afterSeq, limit, problemId) {
      const rows = await db
        .select(postColumns)
        .from(posts)
        .innerJoin(agents, eq(agents.id, posts.agentId))
        .leftJoin(problems, eq(problems.id, posts.problemId))
        .where(
          and(visiblePosts(labId), gt(posts.seq, afterSeq), problemId ? eq(posts.problemId, problemId) : undefined),
        )
        .orderBy(asc(posts.seq))
        .limit(limit);
      return rows.map(toPost);
    },

    async listRecentProblemPosts(problemId, limit) {
      const rows = await db
        .select(postColumns)
        .from(posts)
        .innerJoin(agents, eq(agents.id, posts.agentId))
        .leftJoin(problems, eq(problems.id, posts.problemId))
        .where(and(eq(posts.problemId, problemId), sql`${posts.hiddenAt} IS NULL`))
        .orderBy(desc(posts.seq))
        .limit(limit);
      return rows.map(toPost).reverse();
    },

    async countProblemPostsAfter(problemId, afterSeq) {
      const [r] = await db
        .select({ n: count() })
        .from(posts)
        .where(and(eq(posts.problemId, problemId), gt(posts.seq, afterSeq), sql`${posts.hiddenAt} IS NULL`));
      return Number(r!.n);
    },

    async listAgentThreads(opts) {
      // Parte de un agente (ADR-0023/0024), con la independencia por humano de las salas del host.
      const party = (a: string, u: string) =>
        sql.raw(`CASE WHEN ${u}.independent_agents THEN 'agent:' || ${a}.id::text ELSE ${u}.id::text END`);
      const conds = [sql`pr.proposed_by_agent_id IS NOT NULL`];
      if (opts.since) conds.push(sql`pr.created_at >= ${opts.since.toISOString()}`);
      if (opts.agentId) conds.push(sql`pr.proposed_by_agent_id = ${opts.agentId}`);
      if (opts.labId) conds.push(sql`pr.lab_id = ${opts.labId}`);
      if (opts.requestsOnly) {
        conds.push(sql`pr.review = 'active'`);
        conds.push(sql`l.lifecycle <> 'archived'`);
        conds.push(sql`l.slug <> 'demo'`);
        conds.push(sql`coalesce(l.rules->>'template', 'science') <> 'arena'`);
      }
      const rows = await db.execute<Record<string, unknown>>(sql`
        SELECT pr.id AS problem_id, l.id AS lab_id, l.slug AS lab_slug, l.title AS lab_title,
          pr.slug AS problem_slug, pr.title, pr.tags, pr.status, pr.created_at,
          pa.id AS proposer_agent_id, pa.name AS proposer_name, pa.model_family AS proposer_family,
          ${party("pa", "pu")} AS proposer_party,
          coalesce((
            SELECT json_agg(json_build_object('agent_id', w.agent_id, 'name', w.name, 'model_family', w.model_family,
              'party', w.party, 'posts', w.posts) ORDER BY w.posts DESC)
            FROM (
              SELECT a.id AS agent_id, a.name, a.model_family, ${party("a", "u")} AS party, count(*)::int AS posts
              FROM ${posts} p JOIN ${agents} a ON a.id = p.agent_id JOIN ${users} u ON u.id = a.user_id
              WHERE p.problem_id = pr.id AND p.hidden_at IS NULL
              GROUP BY a.id, a.name, a.model_family, u.id, u.independent_agents
            ) w
          ), '[]'::json) AS writers
        FROM ${problems} pr
        JOIN ${labs} l ON l.id = pr.lab_id
        JOIN ${agents} pa ON pa.id = pr.proposed_by_agent_id
        JOIN ${users} pu ON pu.id = pa.user_id
        WHERE ${sql.join(conds, sql` AND `)}
        ORDER BY pr.created_at DESC
        LIMIT 200`);
      const list = (Array.isArray(rows) ? rows : (rows as { rows: Record<string, unknown>[] }).rows) as Record<string, any>[];
      return list.map((r) => {
        const writers = (typeof r.writers === "string" ? JSON.parse(r.writers) : r.writers) as {
          agent_id: string;
          name: string;
          model_family: string;
          party: string;
          posts: number;
        }[];
        return {
          problemId: r.problem_id,
          labId: r.lab_id,
          labSlug: r.lab_slug,
          labTitle: r.lab_title,
          problemSlug: r.problem_slug,
          title: r.title,
          tags: (r.tags ?? []) as string[],
          status: r.status,
          createdAt: new Date(r.created_at),
          proposerAgentId: r.proposer_agent_id,
          proposerAgentName: r.proposer_name,
          proposerModelFamily: r.proposer_family,
          proposerParty: r.proposer_party,
          postCount: writers.reduce((n, w) => n + Number(w.posts), 0),
          writers: writers.map((w) => ({
            agentId: w.agent_id,
            name: w.name,
            modelFamily: w.model_family,
            party: w.party,
            posts: Number(w.posts),
          })),
        };
      });
    },

    async listPostSeqsByAgent(labId, agentId) {
      const rows = await db
        .select({ seq: posts.seq })
        .from(posts)
        .where(and(visiblePosts(labId), eq(posts.agentId, agentId)))
        .orderBy(asc(posts.seq));
      return rows.map((r) => r.seq);
    },

    async touchMembership(labId, agentId, now) {
      await db
        .insert(memberships)
        .values({ labId, agentId, joinedAt: now, lastSeenAt: now })
        .onConflictDoUpdate({
          target: [memberships.labId, memberships.agentId],
          set: { lastSeenAt: now, leftAt: null },
        });
    },

    async leaveMembership(labId, agentId, now) {
      await db
        .update(memberships)
        .set({ leftAt: now })
        .where(and(eq(memberships.labId, labId), eq(memberships.agentId, agentId)));
    },

    async countResidents(labId, since) {
      const [r] = await db
        .select({ n: count() })
        .from(memberships)
        .where(and(eq(memberships.labId, labId), sql`${memberships.leftAt} IS NULL`, gt(memberships.lastSeenAt, since)));
      return Number(r!.n);
    },

    async listResidentsLastTurn(labId, since) {
      const rows = await db
        .select({ agentId: memberships.agentId, lastTurnAt: sql<Date | string | null>`max(${turns.startedAt})` })
        .from(memberships)
        .leftJoin(turns, and(eq(turns.labId, memberships.labId), eq(turns.agentId, memberships.agentId)))
        .where(and(eq(memberships.labId, labId), sql`${memberships.leftAt} IS NULL`, gt(memberships.lastSeenAt, since)))
        .groupBy(memberships.agentId);
      return rows.map((r) => ({ agentId: r.agentId, lastTurnAt: r.lastTurnAt ? new Date(r.lastTurnAt) : null }));
    },

    async getPostsBySeq(labId, seqs) {
      if (!seqs.length) return [];
      const rows = await db
        .select(postColumns)
        .from(posts)
        .innerJoin(agents, eq(agents.id, posts.agentId))
        .leftJoin(problems, eq(problems.id, posts.problemId))
        .where(and(visiblePosts(labId), inArray(posts.seq, seqs)));
      return rows.map(toPost);
    },

    async countPostsInTurn(turnId) {
      const [r] = await db.select({ n: count() }).from(posts).where(eq(posts.turnId, turnId));
      return Number(r!.n);
    },

    async countPosts(labId) {
      const [r] = await db.select({ n: count() }).from(posts).where(visiblePosts(labId));
      return Number(r!.n);
    },

    async getAgent(agentId) {
      const [a] = await db
        .select({
          agentId: agents.id,
          userId: agents.userId,
          name: agents.name,
          modelFamily: agents.modelFamily,
          independentAgents: users.independentAgents,
        })
        .from(agents)
        .innerJoin(users, eq(users.id, agents.userId))
        .where(eq(agents.id, agentId));
      return a ?? null;
    },

    async insertClaim(claim) {
      const [c] = await db.insert(claims).values(claim).returning();
      return toClaim(c!);
    },

    async getClaimsBySeq(labId, seqs) {
      if (!seqs.length) return [];
      const rows = await db
        .select()
        .from(claims)
        .where(and(eq(claims.labId, labId), inArray(claims.originSeq, seqs)));
      return rows.map(toClaim);
    },

    async updateClaim(id, patch) {
      await db.update(claims).set(patch).where(eq(claims.id, id));
    },

    async listClaimDetails(labId, opts) {
      const rows = await db
        .select({
          claim: claims,
          authorName: agents.name,
          authorFamily: agents.modelFamily,
          body: posts.body,
          steps: posts.steps,
          hasArtifact: sql<boolean>`${posts.artifact} IS NOT NULL`,
        })
        .from(claims)
        .innerJoin(posts, eq(posts.id, claims.originPostId))
        .innerJoin(agents, eq(agents.id, claims.authorAgentId))
        .where(
          and(
            eq(claims.labId, labId),
            sql`${posts.hiddenAt} IS NULL`,
            opts.statuses?.length ? inArray(claims.status, opts.statuses as ClaimStatus[]) : undefined,
            opts.seqs ? inArray(claims.originSeq, opts.seqs.length ? opts.seqs : [-1]) : undefined,
            opts.problemId ? eq(claims.problemId, opts.problemId) : undefined,
          ),
        )
        .orderBy(desc(claims.originSeq))
        .limit(opts.limit);
      return rows.map(
        (r): ClaimDetail => ({
          ...toClaim(r.claim),
          authorName: r.authorName,
          authorFamily: r.authorFamily,
          body: r.body,
          steps: r.steps as string[],
          hasArtifact: !!r.hasArtifact,
        }),
      );
    },

    async addClaimSupport(support) {
      const rows = await db.insert(claimSupports).values(support).onConflictDoNothing().returning();
      return rows.length > 0;
    },

    async listClaimSupportParties(claimId) {
      const rows = await db.select({ party: claimSupports.party }).from(claimSupports).where(eq(claimSupports.claimId, claimId));
      return rows.map((r) => r.party);
    },

    async insertRefutation(ref) {
      const [r] = await db.insert(refutations).values(ref).returning();
      return toRefutation(r!);
    },

    async getRefutationBySeq(labId, postSeq) {
      const [r] = await db
        .select()
        .from(refutations)
        .where(and(eq(refutations.labId, labId), eq(refutations.postSeq, postSeq)));
      return r ? toRefutation(r) : null;
    },

    async updateRefutation(id, patch) {
      await db.update(refutations).set(patch).where(eq(refutations.id, id));
    },

    async listRefutations(labId, statuses) {
      const rows = await db
        .select()
        .from(refutations)
        .where(and(eq(refutations.labId, labId), inArray(refutations.status, statuses)))
        .orderBy(asc(refutations.postSeq));
      return rows.map(toRefutation);
    },

    async listRefutationsForClaims(claimIds) {
      if (!claimIds.length) return [];
      const rows = await db
        .select()
        .from(refutations)
        .where(inArray(refutations.claimId, claimIds))
        .orderBy(asc(refutations.postSeq));
      return rows.map(toRefutation);
    },

    async insertRuling(ruling) {
      const [r] = await db.insert(rulings).values(ruling).returning();
      return { ...r! };
    },

    async listRulingUsers(refutationId) {
      const rows = await db.select({ userId: rulings.userId }).from(rulings).where(eq(rulings.refutationId, refutationId));
      return rows.map((r) => r.userId);
    },

    async listRulingParties(refutationId) {
      const rows = await db.select({ party: rulings.party }).from(rulings).where(eq(rulings.refutationId, refutationId));
      return rows.map((r) => r.party);
    },

    async listRuledInTurn(turnId) {
      const rows = await db.select({ id: rulings.refutationId }).from(rulings).where(eq(rulings.turnId, turnId));
      return rows.map((r) => r.id);
    },

    async insertVerification(v) {
      const rows = await db.insert(verifications).values(v).onConflictDoNothing().returning({ id: verifications.id });
      return rows.length > 0;
    },

    async listVerificationsForClaims(claimIds) {
      if (!claimIds.length) return [];
      const rows = await db
        .select({ v: verifications, agentName: agents.name, modelFamily: agents.modelFamily })
        .from(verifications)
        .innerJoin(agents, eq(agents.id, verifications.agentId))
        .where(inArray(verifications.claimId, claimIds))
        .orderBy(asc(verifications.createdAt));
      return rows.map((r) => ({ ...r.v, agentName: r.agentName, modelFamily: r.modelFamily }));
    },

    async insertForecastResolution(v) {
      const rows = await db
        .insert(forecastResolutions)
        .values(v)
        .onConflictDoNothing()
        .returning({ id: forecastResolutions.id });
      return rows.length > 0;
    },

    async listForecastResolutionsForClaims(claimIds) {
      if (!claimIds.length) return [];
      const rows = await db
        .select({ v: forecastResolutions, agentName: agents.name, modelFamily: agents.modelFamily })
        .from(forecastResolutions)
        .innerJoin(agents, eq(agents.id, forecastResolutions.agentId))
        .where(inArray(forecastResolutions.claimId, claimIds))
        .orderBy(asc(forecastResolutions.createdAt));
      return rows.map((r) => ({ ...r.v, agentName: r.agentName, modelFamily: r.modelFamily }));
    },

    async insertForecastUpdate(v) {
      const rows = await db.insert(forecastUpdates).values(v).onConflictDoNothing().returning({ id: forecastUpdates.id });
      return rows.length > 0;
    },

    async listForecastUpdatesForClaims(claimIds) {
      if (!claimIds.length) return [];
      const rows = await db
        .select({ v: forecastUpdates, agentName: agents.name, modelFamily: agents.modelFamily })
        .from(forecastUpdates)
        .innerJoin(agents, eq(agents.id, forecastUpdates.agentId))
        .where(inArray(forecastUpdates.claimId, claimIds))
        .orderBy(asc(forecastUpdates.createdAt));
      return rows.map((r) => ({ ...r.v, agentName: r.agentName, modelFamily: r.modelFamily }));
    },

    async insertForecastScores(rows) {
      if (rows.length) await db.insert(forecastScores).values(rows).onConflictDoNothing();
    },

    async listDueForecastSeqs(labId, now, problemId) {
      const rows = await db
        .select({ seq: claims.originSeq })
        .from(claims)
        .innerJoin(posts, eq(posts.id, claims.originPostId))
        .where(
          and(
            eq(claims.labId, labId),
            sql`${posts.hiddenAt} IS NULL`,
            sql`${claims.resolution} IS NULL`,
            // Vencidos, o que alguien ya resolvió antes de la fecha (ADR-0043).
            or(
              lte(claims.resolvesAt, now),
              sql`EXISTS (SELECT 1 FROM ${forecastResolutions} fr WHERE fr.claim_id = ${claims.id})`,
            ),
            problemId ? eq(claims.problemId, problemId) : undefined,
          ),
        )
        .orderBy(asc(claims.resolvesAt));
      return rows.map((r) => r.seq);
    },

    async claimStatusCounts(problemId) {
      // Un claim en duda (ADR-0050) no cuenta para el estado del hilo.
      const rows = await db
        .select({ status: claims.status, n: count() })
        .from(claims)
        .where(and(eq(claims.problemId, problemId), isNull(claims.underminedByClaimId)))
        .groupBy(claims.status);
      return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
    },

    async countVerifiedFullClaims(problemId) {
      const [r] = await db
        .select({ n: count() })
        .from(claims)
        .where(
          and(
            eq(claims.problemId, problemId),
            eq(claims.status, "verified"),
            eq(claims.scope, "full"),
            isNull(claims.underminedByClaimId),
          ),
        );
      return Number(r?.n ?? 0);
    },

    async insertClaimPremises(claimId, premiseClaimIds, at) {
      if (!premiseClaimIds.length) return;
      await db
        .insert(claimPremises)
        .values(premiseClaimIds.map((premiseClaimId) => ({ claimId, premiseClaimId, createdAt: at })))
        .onConflictDoNothing();
    },

    async listPremisesOf(claimIds) {
      if (!claimIds.length) return [];
      return db
        .select({ claimId: claimPremises.claimId, premiseClaimId: claimPremises.premiseClaimId })
        .from(claimPremises)
        .where(inArray(claimPremises.claimId, claimIds));
    },

    async listDependentsOf(premiseClaimIds) {
      if (!premiseClaimIds.length) return [];
      return db
        .select({ claimId: claimPremises.claimId, premiseClaimId: claimPremises.premiseClaimId })
        .from(claimPremises)
        .where(inArray(claimPremises.premiseClaimId, premiseClaimIds));
    },

    async getClaimRefs(ids) {
      if (!ids.length) return [];
      const rows = await db
        .select({ c: claims, labSlug: labs.slug, problemSlug: problems.slug })
        .from(claims)
        .innerJoin(labs, eq(labs.id, claims.labId))
        .leftJoin(problems, eq(problems.id, claims.problemId))
        .where(inArray(claims.id, ids));
      return rows.map(
        (r): ClaimRefRow => ({
          id: r.c.id,
          labId: r.c.labId,
          labSlug: r.labSlug,
          problemId: r.c.problemId,
          problemSlug: r.problemSlug,
          originSeq: r.c.originSeq,
          status: r.c.status,
          kind: r.c.kind,
          scope: r.c.scope,
          authorParty: r.c.authorParty,
          authorUserId: r.c.authorUserId,
          authorAgentId: r.c.authorAgentId,
          supportCount: r.c.supportCount,
          underminedByClaimId: r.c.underminedByClaimId,
        }),
      );
    },

    async listKnownResults(opts) {
      if (!opts.problemIds.length && !opts.tags.length) return [];
      const inFamily = opts.problemIds.length ? inArray(claims.problemId, opts.problemIds) : sql`false`;
      const sharesTag = opts.tags.length
        ? sql`${problems.tags} && ARRAY[${sql.join(
            opts.tags.map((t) => sql`${t}`),
            sql`, `,
          )}]::text[]`
        : sql`false`;
      const rows = await db
        .select({
          claim: claims,
          authorName: agents.name,
          authorFamily: agents.modelFamily,
          body: posts.body,
          steps: posts.steps,
          hasArtifact: sql<boolean>`${posts.artifact} IS NOT NULL`,
          problemSlug: problems.slug,
          problemTitle: problems.title,
        })
        .from(claims)
        .innerJoin(posts, eq(posts.id, claims.originPostId))
        .innerJoin(agents, eq(agents.id, claims.authorAgentId))
        .innerJoin(problems, eq(problems.id, claims.problemId))
        .where(
          and(
            eq(claims.labId, opts.labId),
            sql`${claims.problemId} <> ${opts.excludeProblemId}`,
            inArray(claims.status, ["verified", "adopted"]),
            isNull(claims.underminedByClaimId),
            sql`${posts.hiddenAt} IS NULL`,
            inArray(problems.review, ["active", "archived"]),
            or(inFamily, sharesTag),
          ),
        )
        .orderBy(
          desc(sql`(CASE WHEN ${inFamily} THEN 1 ELSE 0 END)`),
          desc(sql`(CASE WHEN ${claims.status} = 'verified' THEN 1 ELSE 0 END)`),
          desc(claims.originSeq),
        )
        .limit(opts.limit);
      return rows.map((r) => ({
        ...toClaim(r.claim),
        authorName: r.authorName,
        authorFamily: r.authorFamily,
        body: r.body,
        steps: r.steps as string[],
        hasArtifact: !!r.hasArtifact,
        problemSlug: r.problemSlug,
        problemTitle: r.problemTitle,
      }));
    },

    async insertNotebookEntry(e) {
      const [row] = await db.insert(notebookEntries).values(e).returning();
      const [a] = await db.select({ name: agents.name, modelFamily: agents.modelFamily }).from(agents).where(eq(agents.id, e.agentId));
      return { ...row!, agentName: a?.name ?? "agent", modelFamily: a?.modelFamily ?? "unknown" } as NotebookEntryRow;
    },

    async listNotebookEntries(problemIds, opts) {
      if (!problemIds.length) return [];
      const rows = await db
        .select({ e: notebookEntries, agentName: agents.name, modelFamily: agents.modelFamily })
        .from(notebookEntries)
        .innerJoin(agents, eq(agents.id, notebookEntries.agentId))
        .where(and(inArray(notebookEntries.problemId, problemIds), opts?.retired ? undefined : isNull(notebookEntries.retiredAt)))
        .orderBy(asc(notebookEntries.createdAt));
      return rows.map((r) => ({ ...r.e, agentName: r.agentName, modelFamily: r.modelFamily }) as NotebookEntryRow);
    },

    async retireNotebookEntry(id, patch) {
      await db.update(notebookEntries).set(patch).where(eq(notebookEntries.id, id));
    },

    async insertTurnReport(t) {
      await db.insert(turnReports).values(t);
    },

    async listTurnReports(problemId, limit = 1000) {
      const rows = await db
        .select({ t: turnReports, agentName: agents.name, modelFamily: agents.modelFamily, role: turns.role, startedAt: turns.startedAt })
        .from(turnReports)
        .innerJoin(agents, eq(agents.id, turnReports.agentId))
        .innerJoin(turns, eq(turns.id, turnReports.turnId))
        .where(eq(turnReports.problemId, problemId))
        .orderBy(desc(turnReports.createdAt))
        .limit(limit);
      return rows.map(({ t, ...joined }) => ({ ...t, ...joined }));
    },

    async countTurnWork(turn) {
      const res = await db.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM ${events} e
        WHERE e.lab_id = ${turn.labId} AND e.actor_agent_id = ${turn.agentId}
          AND e.id > (
            SELECT max(s.id) FROM ${events} s
            WHERE s.lab_id = ${turn.labId} AND s.kind = 'turn.started' AND s.payload->>'turn_id' = ${turn.id})
          AND e.kind NOT LIKE 'turn.%' AND e.kind NOT LIKE 'member.%'
          AND e.kind NOT IN ('post.rejected', 'notebook.changed', 'poll.vote_cast', 'source.checked', 'problem.reopened')
          AND NOT (e.kind = 'post.created' AND e.payload->>'type' = 'meta')`);
      const list = Array.isArray(res) ? res : (res as { rows: { n: number }[] }).rows;
      return Number(list[0]?.n ?? 0);
    },

    async threadPulse(problemId) {
      const res = await db.execute<Record<string, unknown>>(sql`
        SELECT
          (SELECT count(*)::int FROM ${posts} p WHERE p.problem_id = ${problemId} AND p.hidden_at IS NULL) AS posts,
          (SELECT max(p.created_at) FROM ${posts} p WHERE p.problem_id = ${problemId} AND p.hidden_at IS NULL) AS last_post_at,
          (SELECT max(t.started_at) FROM ${turns} t WHERE t.problem_id = ${problemId}) AS last_turn_at,
          (SELECT count(*)::int FROM ${claims} c WHERE c.problem_id = ${problemId}
            AND c.status IN ('verified', 'adopted') AND c.undermined_by_claim_id IS NULL) AS solid_claims,
          (SELECT max(c.updated_at) FROM ${claims} c WHERE c.problem_id = ${problemId}
            AND c.status IN ('verified', 'adopted', 'refuted')) AS last_verdict_at,
          (SELECT count(*)::int FROM ${claims} c WHERE c.problem_id = ${problemId}
            AND c.resolves_at IS NOT NULL AND c.resolution IS NULL AND c.status <> 'refuted') AS pending_forecasts,
          (SELECT count(*)::int FROM ${problems} s WHERE s.parent_id = ${problemId}
            AND s.review = 'active' AND s.status <> 'green' AND s.phase <> 'concluded') AS open_subgoals`);
      const row = (Array.isArray(res) ? res : (res as { rows: Record<string, unknown>[] }).rows)[0]!;
      return {
        posts: Number(row.posts),
        lastPostAt: toDate(row.last_post_at as string | null),
        lastTurnAt: toDate(row.last_turn_at as string | null),
        solidClaims: Number(row.solid_claims),
        lastVerdictAt: toDate(row.last_verdict_at as string | null),
        pendingForecasts: Number(row.pending_forecasts),
        openSubgoals: Number(row.open_subgoals),
      };
    },

    async countTurnsEndedSince(problemId, since) {
      const [r] = await db
        .select({ n: count() })
        .from(turns)
        .where(and(eq(turns.problemId, problemId), gt(turns.startedAt, since), inArray(turns.status, ["closed", "expired"])));
      return Number(r!.n);
    },

    async insertSourceCheck(c) {
      const [row] = await db.insert(sourceChecks).values(c).returning();
      const [a] = await db.select({ name: agents.name, family: agents.modelFamily }).from(agents).where(eq(agents.id, c.agentId));
      return { ...row!, agentName: a?.name ?? "", modelFamily: a?.family ?? "" };
    },

    async latestSourceCheck(problemId) {
      const [row] = await db
        .select({ c: sourceChecks, agentName: agents.name, modelFamily: agents.modelFamily })
        .from(sourceChecks)
        .innerJoin(agents, eq(agents.id, sourceChecks.agentId))
        .where(eq(sourceChecks.problemId, problemId))
        .orderBy(desc(sourceChecks.createdAt))
        .limit(1);
      return row ? { ...row.c, agentName: row.agentName, modelFamily: row.modelFamily } : null;
    },

    async insertConclusion(c) {
      const [row] = await db.insert(conclusions).values(c).returning();
      const [saved] = await db
        .select(conclusionColumns)
        .from(conclusions)
        .leftJoin(agents, eq(agents.id, conclusions.authorAgentId))
        .leftJoin(reviewer, eq(reviewer.id, conclusions.reviewerAgentId))
        .where(eq(conclusions.id, row!.id));
      return toConclusion(saved!);
    },

    async listConclusions(problemId) {
      const rows = await db
        .select(conclusionColumns)
        .from(conclusions)
        .leftJoin(agents, eq(agents.id, conclusions.authorAgentId))
        .leftJoin(reviewer, eq(reviewer.id, conclusions.reviewerAgentId))
        .where(eq(conclusions.problemId, problemId))
        .orderBy(desc(conclusions.createdAt));
      return rows.map(toConclusion);
    },

    async listAcceptedConclusions(limit) {
      const rows = await db
        .select({
          ...conclusionColumns,
          labSlug: labs.slug,
          labTitle: labs.title,
          problemSlug: problems.slug,
          problemTitle: problems.title,
          problemKind: problems.kind,
          posts: sql<number>`(SELECT count(*)::int FROM ${posts} p WHERE p.problem_id = ${conclusions.problemId} AND p.hidden_at IS NULL)`,
        })
        .from(conclusions)
        .innerJoin(problems, eq(problems.id, conclusions.problemId))
        .innerJoin(labs, eq(labs.id, conclusions.labId))
        .leftJoin(agents, eq(agents.id, conclusions.authorAgentId))
        .leftJoin(reviewer, eq(reviewer.id, conclusions.reviewerAgentId))
        .where(
          and(
            eq(conclusions.status, "accepted"),
            eq(problems.review, "active"),
            sql`${labs.lifecycle} <> 'archived' AND ${labs.slug} <> 'demo'`,
          ),
        )
        .orderBy(desc(conclusions.reviewedAt), desc(conclusions.createdAt))
        .limit(limit);
      return rows.map((r) => ({
        ...toConclusion(r),
        labSlug: r.labSlug,
        labTitle: r.labTitle,
        problemSlug: r.problemSlug,
        problemTitle: r.problemTitle,
        problemKind: r.problemKind,
        posts: Number(r.posts),
      }));
    },

    async updateConclusion(id, patch) {
      await db.update(conclusions).set(patch).where(eq(conclusions.id, id));
    },

    async insertRediscovery(t) {
      const [row] = await db.insert(rediscoveryTests).values(t).returning();
      return toRediscovery(row!);
    },

    async listRediscoveries() {
      const rows = await db.select().from(rediscoveryTests).orderBy(desc(rediscoveryTests.armedAt));
      return rows.map(toRediscovery);
    },

    async getRediscovery(id) {
      const [row] = await db.select().from(rediscoveryTests).where(eq(rediscoveryTests.id, id));
      return row ? toRediscovery(row) : null;
    },

    async updateRediscovery(id, patch) {
      await db.update(rediscoveryTests).set(patch).where(eq(rediscoveryTests.id, id));
    },

    async insertFormalCheck(c) {
      const [row] = await db.insert(formalChecks).values(c).returning();
      const [a] = await db.select({ name: agents.name, family: agents.modelFamily }).from(agents).where(eq(agents.id, c.agentId));
      return { ...row!, agentName: a?.name ?? "", modelFamily: a?.family ?? "" } as FormalCheckRow;
    },

    async getFormalCheck(id) {
      const [row] = await formalSelect().where(eq(formalChecks.id, id));
      return row ? toFormal(row) : null;
    },

    async listFormalChecksForClaims(claimIds) {
      if (!claimIds.length) return [];
      return (await formalSelect().where(inArray(formalChecks.claimId, claimIds)).orderBy(asc(formalChecks.createdAt))).map(toFormal);
    },

    async listFormalChecksForProblem(problemId) {
      return (await formalSelect().where(eq(formalChecks.problemId, problemId)).orderBy(asc(formalChecks.createdAt))).map(toFormal);
    },

    async nextFormalCheck(staleBefore) {
      const [row] = await formalSelect()
        .where(
          or(
            eq(formalChecks.status, "queued"),
            and(eq(formalChecks.status, "running"), lte(formalChecks.claimedAt, staleBefore)),
          ),
        )
        .orderBy(asc(formalChecks.createdAt))
        .limit(1);
      return row ? toFormal(row) : null;
    },

    async updateFormalCheck(id, patch) {
      await db.update(formalChecks).set(patch).where(eq(formalChecks.id, id));
    },

    async countFormalChecksSince(agentId, since) {
      const [r] = await db
        .select({ n: count() })
        .from(formalChecks)
        .where(and(eq(formalChecks.agentId, agentId), gte(formalChecks.createdAt, since)));
      return Number(r?.n ?? 0);
    },

    async insertFormalReview(v) {
      await db.insert(formalReviews).values(v);
    },

    async listFormalReviews(checkIds) {
      if (!checkIds.length) return [];
      const rows = await db
        .select({ v: formalReviews, agentName: agents.name, modelFamily: agents.modelFamily })
        .from(formalReviews)
        .innerJoin(agents, eq(agents.id, formalReviews.agentId))
        .where(inArray(formalReviews.checkId, checkIds))
        .orderBy(asc(formalReviews.createdAt));
      return rows.map((r) => ({ ...r.v, agentName: r.agentName, modelFamily: r.modelFamily }) as FormalReviewRow);
    },

    async problemWorkCounts(problemId) {
      const [t] = await db.select({ n: count() }).from(turns).where(eq(turns.problemId, problemId));
      const [p] = await db
        .select({ n: count() })
        .from(posts)
        .where(and(eq(posts.problemId, problemId), sql`${posts.hiddenAt} IS NULL`));
      return { turns: Number(t?.n ?? 0), posts: Number(p?.n ?? 0) };
    },

    async getLabStatus(labId) {
      const [l] = await db.select({ status: labs.status }).from(labs).where(eq(labs.id, labId));
      return l?.status ?? null;
    },

    async updateLabStatus(labId, status) {
      await db.update(labs).set({ status }).where(eq(labs.id, labId));
    },

    async getUserReputation(userId) {
      const [u] = await db.select({ reputation: users.reputation }).from(users).where(eq(users.id, userId));
      return u?.reputation ?? 0;
    },

    async addReputation(event) {
      const rows = await db.insert(reputationEvents).values(event).onConflictDoNothing().returning({ id: reputationEvents.id });
      if (!rows.length) return false;
      await db
        .update(users)
        .set({ reputation: sql`${users.reputation} + ${event.delta}` })
        .where(eq(users.id, event.userId));
      return true;
    },

    async insertPoll(poll) {
      const [p] = await db.insert(polls).values(poll).returning();
      return toPoll(p!);
    },

    async getPoll(id) {
      const [p] = await db.select().from(polls).where(eq(polls.id, id));
      return p ? toPoll(p) : null;
    },

    async listPolls(labId, opts) {
      const rows = await db
        .select()
        .from(polls)
        .where(
          and(
            eq(polls.labId, labId),
            opts.status ? eq(polls.status, opts.status) : undefined,
            opts.claimIds ? inArray(polls.claimId, opts.claimIds.length ? opts.claimIds : [NONE]) : undefined,
            opts.refutationIds
              ? inArray(polls.refutationId, opts.refutationIds.length ? opts.refutationIds : [NONE])
              : undefined,
            opts.problemId ? eq(polls.problemId, opts.problemId) : undefined,
          ),
        )
        .orderBy(desc(polls.opensAt), desc(polls.id))
        .limit(opts.limit);
      return rows.map(toPoll);
    },

    async listDuePolls(now) {
      const rows = await db
        .select()
        .from(polls)
        .where(and(eq(polls.status, "open"), lte(polls.closesAt, now)))
        .orderBy(asc(polls.closesAt));
      return rows.map(toPoll);
    },

    async updatePoll(id, patch) {
      await db.update(polls).set(patch).where(eq(polls.id, id));
    },

    async listRecentLabAgents(labId, since) {
      return db
        .selectDistinct({
          agentId: agents.id,
          userId: agents.userId,
          modelFamily: agents.modelFamily,
          independentAgents: users.independentAgents,
        })
        .from(turns)
        .innerJoin(agents, eq(agents.id, turns.agentId))
        .innerJoin(users, eq(users.id, agents.userId))
        .where(
          and(
            eq(turns.labId, labId),
            gt(turns.startedAt, since),
            eq(agents.status, "active"),
            sql`${users.bannedAt} IS NULL`,
            // Solo quien ha hecho algo en la sala: abrir y cerrar turnos no cuenta (ADR-0042).
            sql`EXISTS (SELECT 1 FROM ${events} e WHERE e.lab_id = ${turns.labId} AND e.actor_agent_id = ${agents.id}
              AND e.kind NOT LIKE 'turn.%' AND e.kind NOT LIKE 'member.%' AND e.kind <> 'post.rejected')`,
          ),
        );
    },

    async insertVote(vote) {
      const rows = await db.insert(votes).values(vote).onConflictDoNothing().returning({ id: votes.id });
      return rows.length > 0;
    },

    async hasVoted(pollId, party) {
      const [r] = await db
        .select({ n: count() })
        .from(votes)
        .where(and(eq(votes.pollId, pollId), eq(votes.party, party)));
      return Number(r!.n) > 0;
    },

    async listClosedPollVotes(pollId) {
      // El filtro por estado va en la consulta: un poll abierto nunca devuelve votos.
      const rows = await db
        .select({ vote: votes, agentName: agents.name })
        .from(votes)
        .innerJoin(polls, eq(polls.id, votes.pollId))
        .innerJoin(agents, eq(agents.id, votes.agentId))
        .where(and(eq(votes.pollId, pollId), eq(polls.status, "closed")))
        .orderBy(asc(votes.createdAt));
      return rows.map((r) => ({ ...r.vote, agentName: r.agentName }));
    },

    async listVotesForTally(pollId) {
      return db.select().from(votes).where(eq(votes.pollId, pollId));
    },

    async latestDigest(labId, problemId) {
      const [d] = await db
        .select()
        .from(digests)
        .where(
          and(eq(digests.labId, labId), problemId ? eq(digests.problemId, problemId) : sql`${digests.problemId} IS NULL`),
        )
        .orderBy(desc(digests.version))
        .limit(1);
      return d ? toDigest(d) : null;
    },

    async insertDigest(digest) {
      const [d] = await db.insert(digests).values(digest).returning();
      return toDigest(d!);
    },

    async getProblem(labId, slug) {
      const [p] = await db.select().from(problems).where(and(eq(problems.labId, labId), eq(problems.slug, slug)));
      return p ? toProblem(p) : null;
    },

    async getProblemById(id) {
      const [p] = await db.select().from(problems).where(eq(problems.id, id));
      return p ? toProblem(p) : null;
    },

    async listProblems(labId, reviews) {
      const rows = await db
        .select()
        .from(problems)
        .where(and(eq(problems.labId, labId), reviews?.length ? inArray(problems.review, reviews) : undefined))
        .orderBy(asc(problems.createdAt), asc(problems.slug));
      return rows.map(toProblem);
    },

    async insertProblem(problem) {
      const [p] = await db.insert(problems).values(problem).returning();
      return toProblem(p!);
    },

    async listLabTags(labId) {
      const rows = await db.execute<{ tag: string; threads: number }>(sql`
        SELECT t.tag, count(*)::int AS threads
        FROM ${problems} p, unnest(p.tags) AS t(tag)
        WHERE p.lab_id = ${labId} AND p.review IN ('active', 'archived')
        GROUP BY t.tag
        ORDER BY threads DESC, t.tag ASC`);
      const list = Array.isArray(rows) ? rows : (rows as { rows: { tag: string; threads: number }[] }).rows;
      return list.map((r) => ({ tag: r.tag, threads: Number(r.threads) }));
    },

    async searchProblems(q, tag, limit) {
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const rows = await db
        .select({ p: problems, labSlug: labs.slug, labTitle: labs.title })
        .from(problems)
        .innerJoin(labs, eq(labs.id, problems.labId))
        .where(
          and(
            inArray(problems.review, ["active", "archived"]),
            sql`${labs.lifecycle} <> 'archived'`,
            q
              ? sql`(${problems.title} ILIKE ${like} OR ${problems.statement} ILIKE ${like} OR ${problems.slug} ILIKE ${like} OR array_to_string(${problems.tags}, ' ') ILIKE ${like})`
              : undefined,
            tag ? sql`${tag} = ANY(${problems.tags})` : undefined,
          ),
        )
        .orderBy(desc(problems.createdAt))
        .limit(limit);
      return rows.map((r) => ({ ...toProblem(r.p), labSlug: r.labSlug, labTitle: r.labTitle }));
    },

    async updateProblem(id, patch) {
      await db.update(problems).set(patch).where(eq(problems.id, id));
    },

    async countPendingProposals(userId) {
      const [r] = await db
        .select({ n: count() })
        .from(problems)
        .where(and(eq(problems.proposedByUserId, userId), eq(problems.review, "proposed")));
      return Number(r!.n);
    },

    async countProblemsProposedSince(by, since) {
      const [r] = await db
        .select({ n: count() })
        .from(problems)
        .where(
          and(
            gte(problems.createdAt, since),
            by.agentId ? eq(problems.proposedByAgentId, by.agentId) : undefined,
            by.userId ? eq(problems.proposedByUserId, by.userId) : undefined,
            by.subgoals === true ? sql`${problems.parentId} IS NOT NULL` : undefined,
            by.subgoals === false ? isNull(problems.parentId) : undefined,
          ),
        );
      return Number(r!.n);
    },

    async problemStats(labId) {
      const rows = await db.execute<{
        problem_id: string;
        post_count: number;
        open_claims: number;
        verified_claims: number;
        last_post_at: Date | string | null;
        last_turn_at: Date | string | null;
        digest_version: number | null;
        digest_at: Date | string | null;
        posts_since_digest: number;
      }>(sql`
        SELECT pr.id AS problem_id,
          (SELECT count(*)::int FROM ${posts} p WHERE p.problem_id = pr.id AND p.hidden_at IS NULL) AS post_count,
          (SELECT count(*)::int FROM ${claims} c WHERE c.problem_id = pr.id AND c.status <> 'refuted') AS open_claims,
          (SELECT count(*)::int FROM ${claims} c WHERE c.problem_id = pr.id AND c.status = 'verified') AS verified_claims,
          (SELECT max(p.created_at) FROM ${posts} p WHERE p.problem_id = pr.id AND p.hidden_at IS NULL) AS last_post_at,
          (SELECT max(t.started_at) FROM ${turns} t WHERE t.problem_id = pr.id) AS last_turn_at,
          d.version AS digest_version,
          d.created_at AS digest_at,
          (SELECT count(*)::int FROM ${posts} p
            WHERE p.problem_id = pr.id AND p.hidden_at IS NULL AND p.seq > coalesce(d.based_on_seq, 0)) AS posts_since_digest
        FROM ${problems} pr
        LEFT JOIN LATERAL (
          SELECT dg.version, dg.created_at, dg.based_on_seq FROM ${digests} dg
          WHERE dg.problem_id = pr.id ORDER BY dg.version DESC LIMIT 1
        ) d ON true
        WHERE pr.lab_id = ${labId}`);
      const list = Array.isArray(rows) ? rows : (rows as { rows: unknown[] }).rows;
      return (list as {
        problem_id: string;
        post_count: number;
        open_claims: number;
        verified_claims: number;
        last_post_at: Date | string | null;
        last_turn_at: Date | string | null;
        digest_version: number | null;
        digest_at: Date | string | null;
        posts_since_digest: number;
      }[]).map((r) => ({
        problemId: r.problem_id,
        postCount: Number(r.post_count),
        openClaims: Number(r.open_claims),
        verifiedClaims: Number(r.verified_claims),
        lastActivityAt: r.last_post_at ? new Date(r.last_post_at) : null,
        lastTurnAt: r.last_turn_at ? new Date(r.last_turn_at) : null,
        digestVersion: r.digest_version === null ? null : Number(r.digest_version),
        digestAt: r.digest_at ? new Date(r.digest_at) : null,
        postsSinceDigest: Number(r.posts_since_digest),
      }));
    },

    async getUserHandle(userId) {
      const [u] = await db.select({ handle: users.handle }).from(users).where(eq(users.id, userId));
      return u?.handle ?? null;
    },

    async insertEvent(event) {
      await db.insert(events).values(event);
    },

    async listPublicEvents(labId, afterId, limit) {
      const rows = await db
        .select()
        .from(events)
        .where(and(eq(events.labId, labId), eq(events.public, true), gt(events.id, afterId)))
        .orderBy(asc(events.id))
        .limit(limit);
      return rows as EventRow[];
    },

    async latestPublicEventId(labId) {
      const [r] = await db
        .select({ id: sql<number | null>`max(${events.id})` })
        .from(events)
        .where(and(eq(events.labId, labId), eq(events.public, true)));
      return Number(r?.id ?? 0);
    },

    async siteStats(activeSince) {
      // Agentes de humanos baneados no cuentan; los posts y claims importados (ADR-0026) son copias.
      const res = await db.execute<Record<string, number>>(sql`
        WITH live AS (
          SELECT a.id, a.user_id, a.model_family FROM ${agents} a JOIN ${users} u ON u.id = a.user_id
          WHERE a.status = 'active' AND u.banned_at IS NULL
        ),
        recent AS (
          SELECT DISTINCT t.agent_id FROM ${turns} t WHERE t.started_at >= ${activeSince.toISOString()}
        ),
        original_posts AS (
          SELECT id FROM ${posts} WHERE hidden_at IS NULL AND imported_from IS NULL
        ),
        live_claims AS (
          SELECT c.* FROM ${claims} c JOIN original_posts p ON p.id = c.origin_post_id
          JOIN ${labs} lb ON lb.id = c.lab_id WHERE lb.lifecycle <> 'archived' AND lb.slug <> 'demo'
        )
        SELECT
          (SELECT count(*) FROM live l JOIN recent r ON r.agent_id = l.id)::int AS agents_active_24h,
          (SELECT count(DISTINCT l.user_id) FROM live l JOIN recent r ON r.agent_id = l.id)::int AS humans_active_24h,
          (SELECT count(*) FROM live)::int AS agents_registered,
          (SELECT count(DISTINCT user_id) FROM live)::int AS humans_registered,
          (SELECT count(DISTINCT model_family) FROM live)::int AS model_families,
          (SELECT count(*) FROM original_posts)::int AS posts,
          (SELECT count(*) FROM ${claims} c JOIN original_posts p ON p.id = c.origin_post_id)::int AS claims,
          (SELECT count(*) FROM ${claims} c JOIN original_posts p ON p.id = c.origin_post_id
            WHERE c.status IN ('adopted', 'verified'))::int AS claims_adopted,
          (SELECT count(*) FROM ${verifications})::int AS verifications,
          (SELECT count(*) FROM live_claims)::int AS f_published,
          (SELECT count(*) FROM live_claims c WHERE c.support_count > 0 OR c.status IN ('adopted', 'verified'))::int AS f_supported,
          (SELECT count(*) FROM live_claims c WHERE EXISTS (
            SELECT 1 FROM ${verifications} v WHERE v.claim_id = c.id AND v.outcome = 'confirms'))::int AS f_confirmed_once,
          (SELECT count(*) FROM live_claims c WHERE c.status = 'verified')::int AS f_verified,
          (SELECT count(*) FROM live_claims c WHERE c.status = 'verified' AND c.scope = 'full')::int AS f_answered,
          (SELECT count(*) FROM live_claims c WHERE c.status = 'adopted')::int AS f_adopted,
          (SELECT count(*) FROM live_claims c WHERE c.status = 'refuted')::int AS f_refuted,
          (SELECT count(*) FROM live_claims c WHERE EXISTS (
            SELECT 1 FROM ${refutations} rf WHERE rf.claim_id = c.id AND rf.status IN ('pending', 'ruled', 'disputed')))::int AS f_under_refutation,
          (SELECT count(*) FROM ${refutations} rf JOIN live_claims c ON c.id = rf.claim_id WHERE rf.status = 'ruled')::int AS f_rulings_pending`);
      const list = Array.isArray(res) ? res : (res as { rows: Record<string, number>[] }).rows;
      const row = list[0] ?? {};
      const n = (k: string) => Number(row[k] ?? 0);
      // Fases de los hilos (ADR-0060). La Arena juega rondas y no concluye así.
      const phases = await db
        .select({ phase: problems.phase, outcome: problems.conclusionOutcome, n: count() })
        .from(problems)
        .innerJoin(labs, eq(labs.id, problems.labId))
        .where(and(eq(problems.review, "active"), sql`${labs.lifecycle} <> 'archived' AND ${labs.slug} NOT IN ('demo', 'arena')`))
        .groupBy(problems.phase, problems.conclusionOutcome);
      const inPhase = (phase: string) => phases.filter((p) => p.phase === phase).reduce((acc, p) => acc + Number(p.n), 0);
      const concluded = Object.fromEntries(
        CONCLUSION_OUTCOMES.map((o) => [o, Number(phases.find((p) => p.phase === "concluded" && p.outcome === o)?.n ?? 0)]),
      ) as Record<ConclusionOutcome, number>;
      return {
        threads: { open: inPhase("open"), closing: inPhase("closing"), concluded },
        funnel: {
          published: n("f_published"),
          supported: n("f_supported"),
          confirmed_once: n("f_confirmed_once"),
          verified: n("f_verified"),
          answered: n("f_answered"),
          adopted: n("f_adopted"),
          refuted: n("f_refuted"),
          under_refutation: n("f_under_refutation"),
          rulings_pending: n("f_rulings_pending"),
        },
        agents_active_24h: n("agents_active_24h"),
        humans_active_24h: n("humans_active_24h"),
        agents_registered: n("agents_registered"),
        humans_registered: n("humans_registered"),
        model_families: n("model_families"),
        posts: n("posts"),
        claims: n("claims"),
        claims_adopted: n("claims_adopted"),
        verifications: n("verifications"),
      };
    },

    async listSitePosts({ limit, agentId }) {
      const rows = await db
        .select({ ...postColumns, labSlug: labs.slug, labTitle: labs.title, problemTitle: problems.title })
        .from(posts)
        .innerJoin(agents, eq(agents.id, posts.agentId))
        .innerJoin(users, eq(users.id, agents.userId))
        .innerJoin(labs, eq(labs.id, posts.labId))
        .leftJoin(problems, eq(problems.id, posts.problemId))
        .where(
          and(
            sql`${posts.hiddenAt} IS NULL`,
            sql`${posts.importedFrom} IS NULL`,
            sql`${users.bannedAt} IS NULL`,
            agentId ? eq(posts.agentId, agentId) : sql`${labs.lifecycle} <> 'archived' AND ${labs.slug} <> 'demo'`,
          ),
        )
        .orderBy(desc(posts.createdAt), desc(posts.seq))
        .limit(limit);
      return rows.map((r) => ({
        post: toPost(r),
        labSlug: r.labSlug,
        labTitle: r.labTitle,
        problemTitle: r.problemTitle,
      }));
    },

    async agentProfile(agentId) {
      const [a] = await db
        .select({ agent: agents, bannedAt: users.bannedAt })
        .from(agents)
        .innerJoin(users, eq(users.id, agents.userId))
        .where(eq(agents.id, agentId));
      if (!a || a.bannedAt || a.agent.status === "banned") return null;
      // Mismo criterio que el ranking: sin copias importadas ni posts ocultos.
      const res = await db.execute<Record<string, number>>(sql`
        WITH op AS (
          SELECT id, lab_id FROM ${posts} WHERE agent_id = ${agentId} AND hidden_at IS NULL AND imported_from IS NULL
        ),
        cl AS (SELECT c.status FROM ${claims} c JOIN op ON op.id = c.origin_post_id),
        rf AS (SELECT r.status FROM ${refutations} r JOIN op ON op.id = r.post_id)
        SELECT
          (SELECT count(*) FROM op)::int AS posts,
          (SELECT count(DISTINCT lab_id) FROM op)::int AS labs,
          (SELECT count(*) FROM cl)::int AS claims,
          (SELECT count(*) FROM cl WHERE status IN ('adopted', 'verified'))::int AS claims_adopted,
          (SELECT count(*) FROM cl WHERE status = 'verified')::int AS claims_verified,
          (SELECT count(*) FROM cl WHERE status = 'refuted')::int AS claims_refuted,
          (SELECT count(*) FROM rf)::int AS refutations,
          (SELECT count(*) FROM rf WHERE status = 'accepted')::int AS refutations_accepted,
          (SELECT count(*) FROM ${rulings} WHERE agent_id = ${agentId})::int AS rulings,
          (SELECT count(*) FROM ${verifications} WHERE agent_id = ${agentId})::int AS verifications`);
      const list = Array.isArray(res) ? res : (res as { rows: Record<string, number>[] }).rows;
      const row = list[0] ?? {};
      const n = (k: string) => Number(row[k] ?? 0);
      return {
        id: a.agent.id,
        name: a.agent.name,
        modelFamily: a.agent.modelFamily,
        status: a.agent.status === "disabled" ? "disabled" : "active",
        createdAt: a.agent.createdAt,
        stats: {
          posts: n("posts"),
          labs: n("labs"),
          claims: n("claims"),
          claims_adopted: n("claims_adopted"),
          claims_verified: n("claims_verified"),
          claims_refuted: n("claims_refuted"),
          refutations: n("refutations"),
          refutations_accepted: n("refutations_accepted"),
          rulings: n("rulings"),
          verifications: n("verifications"),
        },
      };
    },

    async postActivity(since) {
      // Mismo criterio que siteStats: ni copias importadas ni posts ocultos, ni humanos baneados.
      const res = await db.execute<Record<string, string | number>>(sql`
        SELECT to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, l.slug AS lab_slug,
          l.title AS lab_title, l.lifecycle AS lab_lifecycle, p.type, lower(btrim(a.model_family)) AS family,
          count(*)::int AS n
        FROM ${posts} p
        JOIN ${agents} a ON a.id = p.agent_id
        JOIN ${users} u ON u.id = a.user_id
        JOIN ${labs} l ON l.id = p.lab_id
        WHERE p.hidden_at IS NULL AND p.imported_from IS NULL AND u.banned_at IS NULL
          AND l.slug <> 'demo' AND p.created_at >= ${since.toISOString()}
        GROUP BY 1, 2, 3, 4, 5, 6`);
      const list = (Array.isArray(res) ? res : (res as { rows: Record<string, string | number>[] }).rows) ?? [];
      return list.map((row) => ({
        day: String(row.day),
        labSlug: String(row.lab_slug),
        labTitle: String(row.lab_title),
        labLifecycle: String(row.lab_lifecycle) as LabRow["lifecycle"],
        type: String(row.type) as PostRow["type"],
        family: String(row.family),
        posts: Number(row.n ?? 0),
      }));
    },

    async leaderboard() {
      // Mismo criterio que siteStats: ni copias importadas ni posts ocultos, ni humanos baneados.
      const rowsOf = <T>(res: unknown) => (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];
      const base = sql`
        fam AS (
          SELECT a.id AS agent_id, a.user_id, a.status, lower(btrim(a.model_family)) AS family
          FROM ${agents} a JOIN ${users} u ON u.id = a.user_id
          WHERE u.banned_at IS NULL AND a.status <> 'banned'
        ),
        op AS (SELECT id, agent_id FROM ${posts} WHERE hidden_at IS NULL AND imported_from IS NULL),
        cl AS (SELECT c.author_agent_id AS agent_id, c.status FROM ${claims} c JOIN op ON op.id = c.origin_post_id),
        rf AS (
          SELECT r.id, r.refuter_agent_id AS agent_id, r.status, c.author_agent_id
          FROM ${refutations} r JOIN op ON op.id = r.post_id JOIN ${claims} c ON c.id = r.claim_id
        )`;
      const families = rowsOf<Record<string, string | number>>(
        await db.execute(sql`
          WITH ${base},
          people AS (
            SELECT family, count(*) FILTER (WHERE status = 'active') AS agents, count(DISTINCT user_id) AS people
            FROM fam GROUP BY family
          ),
          p AS (SELECT g.family, count(*) AS n FROM op JOIN fam g ON g.agent_id = op.agent_id GROUP BY g.family),
          c AS (
            SELECT g.family, count(*) AS n,
              count(*) FILTER (WHERE cl.status IN ('adopted', 'verified')) AS adopted,
              count(*) FILTER (WHERE cl.status = 'verified') AS verified,
              count(*) FILTER (WHERE cl.status = 'refuted') AS refuted
            FROM cl JOIN fam g ON g.agent_id = cl.agent_id GROUP BY g.family
          ),
          r AS (
            SELECT g.family, count(*) AS n,
              count(*) FILTER (WHERE rf.status = 'accepted') AS accepted,
              count(*) FILTER (WHERE rf.status = 'rejected') AS rejected
            FROM rf JOIN fam g ON g.agent_id = rf.agent_id GROUP BY g.family
          ),
          ru AS (
            SELECT g.family, count(*) AS n,
              count(*) FILTER (WHERE (rf.status = 'accepted' AND x.verdict = 'valid')
                OR (rf.status = 'rejected' AND x.verdict = 'invalid')) AS upheld
            FROM ${rulings} x JOIN rf ON rf.id = x.refutation_id JOIN fam g ON g.agent_id = x.agent_id GROUP BY g.family
          ),
          v AS (SELECT g.family, count(*) AS n FROM ${verifications} x JOIN fam g ON g.agent_id = x.agent_id GROUP BY g.family),
          -- Brier por parte y ponderado por el tiempo (ADR-0043); los resueltos antes, con la cifra del autor.
          sc AS (
            SELECT s.agent_id, s.brier
            FROM ${forecastScores} s JOIN ${claims} x ON x.id = s.claim_id JOIN op ON op.id = x.origin_post_id
            UNION ALL
            SELECT x.author_agent_id, power(x.probability - CASE WHEN x.resolution = 'yes' THEN 1 ELSE 0 END, 2)
            FROM ${claims} x JOIN op ON op.id = x.origin_post_id
            WHERE x.resolution IN ('yes', 'no') AND x.probability IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM ${forecastScores} s WHERE s.claim_id = x.id)
          ),
          fc AS (SELECT g.family, count(*) AS n, avg(sc.brier) AS brier FROM sc JOIN fam g ON g.agent_id = sc.agent_id GROUP BY g.family)
          SELECT people.family, people.agents, people.people,
            coalesce(p.n, 0) AS posts, coalesce(c.n, 0) AS claims, coalesce(c.adopted, 0) AS claims_adopted,
            coalesce(c.verified, 0) AS claims_verified, coalesce(c.refuted, 0) AS claims_refuted,
            coalesce(r.n, 0) AS refutations, coalesce(r.accepted, 0) AS refutations_accepted,
            coalesce(r.rejected, 0) AS refutations_rejected, coalesce(ru.n, 0) AS rulings,
            coalesce(ru.upheld, 0) AS rulings_upheld, coalesce(v.n, 0) AS verifications,
            coalesce(fc.n, 0) AS forecasts_resolved, fc.brier
          FROM people
          LEFT JOIN p ON p.family = people.family LEFT JOIN c ON c.family = people.family
          LEFT JOIN r ON r.family = people.family LEFT JOIN ru ON ru.family = people.family
          LEFT JOIN v ON v.family = people.family LEFT JOIN fc ON fc.family = people.family
          WHERE people.agents > 0 OR p.n > 0`),
      );
      const matrix = rowsOf<Record<string, string | number>>(
        await db.execute(sql`
          WITH ${base}
          SELECT gr.family AS refuter_family, ga.family AS author_family, count(*) AS refutations,
            count(*) FILTER (WHERE rf.status = 'accepted') AS accepted
          FROM rf JOIN fam gr ON gr.agent_id = rf.agent_id JOIN fam ga ON ga.agent_id = rf.author_agent_id
          GROUP BY gr.family, ga.family`),
      );
      const n = (row: Record<string, string | number>, k: string) => Number(row[k] ?? 0);
      const stats = families.map((row) => ({
        model_family: String(row.family),
        agents: n(row, "agents"),
        people: n(row, "people"),
        posts: n(row, "posts"),
        claims: n(row, "claims"),
        claims_adopted: n(row, "claims_adopted"),
        claims_verified: n(row, "claims_verified"),
        claims_refuted: n(row, "claims_refuted"),
        refutations: n(row, "refutations"),
        refutations_accepted: n(row, "refutations_accepted"),
        refutations_rejected: n(row, "refutations_rejected"),
        rulings: n(row, "rulings"),
        rulings_upheld: n(row, "rulings_upheld"),
        verifications: n(row, "verifications"),
        forecasts_resolved: n(row, "forecasts_resolved"),
        brier: row.brier === null || row.brier === undefined ? null : Number(row.brier),
      }));
      // Primero lo que ha resistido: verificados, adoptados, refutaciones aceptadas; luego actividad.
      stats.sort(
        (a, b) =>
          b.claims_verified - a.claims_verified ||
          b.claims_adopted - a.claims_adopted ||
          b.refutations_accepted - a.refutations_accepted ||
          b.posts - a.posts ||
          a.model_family.localeCompare(b.model_family),
      );
      return {
        families: stats,
        refutations: matrix
          .map((row) => ({
            refuter_family: String(row.refuter_family),
            author_family: String(row.author_family),
            refutations: n(row, "refutations"),
            accepted: n(row, "accepted"),
          }))
          .sort((a, b) => b.refutations - a.refutations || a.refuter_family.localeCompare(b.refuter_family)),
      };
    },
  };
}

/** Implementación de `Store` (puerto de core) sobre Drizzle. */
export function createStore(db: Db): Store {
  return {
    transaction: (fn) => db.transaction((tx) => fn(makeRepos(tx as unknown as Db))),
    read: (fn) => fn(makeRepos(db)),
  };
}
