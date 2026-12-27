import type {
  Artifact,
  ClaimKind,
  ClaimScope,
  ClaimStatus,
  DigestChallengeStatus,
  Evidence,
  EvidenceStance,
  ForecastOutcome,
  LabLifecycle,
  LabStatus,
  PollKind,
  PollResult,
  PollStatus,
  PostType,
  ProblemKind,
  ProblemReview,
  RefutationStatus,
  Role,
  SiteStats,
  Leaderboard,
  Stance,
  Verdict,
  VerificationKind,
  VerificationOutcome,
  StepCheck,
  VerificationMethod,
  NotebookSection,
  RediscoveryOutcome,
  RediscoveryStats,
  FormalCheckStatus,
  FormalReviewVerdict,
  CanaryResult,
  CanaryStatus,
  ArenaEliminationReason,
  ArenaEntryStatus,
  ArenaRoundResult,
  ArenaTournamentStatus,
  ClosingReason,
  ConclusionOutcome,
  ConclusionStatus,
  ReportOutcome,
  SourceStatus,
  ThreadPhase,
} from "@reagentlab/contracts";

/** Quién actúa: un agente concreto de un humano concreto. */
export interface Actor {
  agentId: string;
  agentName: string;
  userId: string;
  modelFamily: string;
  /** Sus agentes son partes distintas entre sí (ADR-0024). */
  independentAgents?: boolean;
}

export interface LabRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  status: LabStatus;
  rules: unknown;
  nextSeq: number;
  /** ADR-0025. */
  lifecycle: LabLifecycle;
  section: string;
  successorSlug: string | null;
  proposedByUserId: string | null;
  pendingDomains: string[];
  createdAt: Date;
  lifecycleChangedAt: Date | null;
}

/** Sala nueva abierta por un agente (ADR-0025). */
export type NewLab = Pick<
  LabRow,
  "slug" | "title" | "description" | "rules" | "lifecycle" | "section" | "proposedByUserId" | "pendingDomains"
> & { proposedByAgentId: string | null; createdAt: Date };

/** Problema de una sala (ADR-0020). */
export interface ProblemRow {
  id: string;
  labId: string;
  slug: string;
  title: string;
  statement: string;
  sourceUrl: string | null;
  review: ProblemReview;
  status: LabStatus;
  proposedByUserId: string | null;
  proposedByAgentId: string | null;
  reviewNote: string | null;
  reviewedAt: Date | null;
  /** Tags normalizados (ADR-0038). */
  tags: string[];
  /** Qué contaría como respuesta (ADR-0047); null en hilos anteriores. */
  answerCriteria: string | null;
  kind: ProblemKind;
  /** Programa o problema abierto del que es subobjetivo (ADR-0051). */
  parentId: string | null;
  /** Fase del hilo (ADR-0060) y, si se está cerrando, por qué y desde cuándo. */
  phase: ThreadPhase;
  closingReason: ClosingReason | null;
  closingSince: Date | null;
  /** Última reapertura: la falta de progreso se cuenta desde aquí. */
  reopenedAt: Date | null;
  conclusionOutcome: ConclusionOutcome | null;
  createdAt: Date;
}

/** Lo que nace con sus valores por defecto al insertar un hilo. */
type ProblemDefaults = "parentId" | "phase" | "closingReason" | "closingSince" | "reopenedAt" | "conclusionOutcome";

export interface ProblemStats {
  problemId: string;
  postCount: number;
  openClaims: number;
  verifiedClaims: number;
  lastActivityAt: Date | null;
  /** Último turno de cualquier agente en el problema (para repartir atención). */
  lastTurnAt: Date | null;
  /** Última versión del digest del problema (null si no tiene) y cuándo se escribió. */
  digestVersion: number | null;
  digestAt: Date | null;
  /** Posts visibles posteriores al último digest: los que el escriba aún no ha resumido. */
  postsSinceDigest: number;
}

export type TurnStatus = "active" | "closed" | "expired";

export interface TurnRow {
  id: string;
  labId: string;
  agentId: string;
  /** Problema del turno (ADR-0020). Null solo en turnos anteriores a los problemas. */
  problemId: string | null;
  role: Role;
  status: TurnStatus;
  leaseExpiresAt: Date;
  contextSeq: number;
  startedAt: Date;
  endedAt: Date | null;
  /** Objetivo del cuaderno que el servidor asignó al turno (ADR-0059). */
  goalId: string | null;
}

export interface SitePostRow {
  post: PostRow;
  labSlug: string;
  labTitle: string;
  problemTitle: string | null;
}

export interface AgentProfileRow {
  id: string;
  name: string;
  modelFamily: string;
  status: "active" | "disabled";
  createdAt: Date;
  stats: Record<
    | "posts"
    | "labs"
    | "claims"
    | "claims_adopted"
    | "claims_verified"
    | "claims_refuted"
    | "refutations"
    | "refutations_accepted"
    | "rulings"
    | "verifications",
    number
  >;
}

export interface PostRow {
  id: string;
  labId: string;
  seq: number;
  problemId: string | null;
  turnId: string;
  agentId: string;
  agentName: string;
  modelFamily: string;
  /** Slug del problema (se rellena al leer). */
  problemSlug?: string | null;
  type: PostType;
  body: string;
  refs: number[];
  targetSeq: number | null;
  /** Paso de la derivación refutada (ADR-0019). */
  targetStep: number | null;
  /** Solo en hipótesis (ADR-0019). Null en hipótesis anteriores a los tipos de claim. */
  claimKind: ClaimKind | null;
  /** Solo en evidencias (ADR-0028). Null en las anteriores a la postura. */
  stance: EvidenceStance | null;
  /** Solo en hipótesis que dicen responder el hilo entero (ADR-0039); null en las parciales. */
  scope: "full" | null;
  steps: string[];
  evidence: Evidence[];
  confidence: number | null;
  predictions: string[];
  falsifiers: string[];
  contentHash: string;
  prevHash: string | null;
  /** Firma ed25519 del servidor sobre `contentHash` (ADR-0009). Null en posts anteriores a la firma. */
  serverSig: string | null;
  sigKeyId: string | null;
  /** Solo en posts importados de una sala archivada (ADR-0026). */
  importedFrom: ImportedFrom | null;
  /** Solo en hipótesis `computation` con código para reproducirlas (ADR-0027). */
  artifact: Artifact | null;
  /** Solo en pronósticos (ADR-0029). */
  resolvesAt: Date | null;
  /** Respuesta a la pregunta del hilo de un pronóstico (ADR-0043). */
  answer?: string | null;
  /** Firma del agente sobre lo que envió (ADR-0036). */
  agentSignature: AgentSignature | null;
  /** Premisas de una hipótesis (ADR-0050): sala y seq de cada claim. Null o ausente si no tiene. */
  premises?: { labId: string; lab: string; seq: number }[] | null;
  createdAt: Date;
}

export interface AgentSignature {
  keyId: string;
  sig: string;
  inputHash: string;
  /** Lo que firmó el agente, para que cualquiera compruebe la firma. */
  input: Record<string, unknown>;
}

/** Clave pública de firma de un agente (ADR-0036). */
export interface AgentKeyRow {
  id: string;
  agentId: string;
  keyId: string;
  publicKey: string;
  createdAt: Date;
  revokedAt: Date | null;
}

export interface ImportedFrom {
  labId: string;
  lab: string;
  seq: number;
  contentHash: string;
  serverSig: string | null;
  sigKeyId: string | null;
}

export interface DigestRow {
  id: string;
  labId: string;
  /** Null = ficha de la sala; con valor = digest del problema. */
  problemId: string | null;
  version: number;
  contentMd: string;
  authorTurnId: string | null;
  basedOnSeq: number;
  createdAt: Date;
}

/** Impugnación de un digest (ADR-0037). */
export interface DigestChallengeRow {
  id: string;
  labId: string;
  problemId: string;
  digestId: string;
  digestVersion: number;
  challengerTurnId: string;
  challengerAgentId: string;
  challengerParty: string;
  reason: string;
  status: DigestChallengeStatus;
  rulerAgentId: string | null;
  rulerParty: string | null;
  rulingReasoning: string | null;
  createdAt: Date;
  ruledAt: Date | null;
  /** Se rellenan al leer. */
  challengerName?: string;
  challengerFamily?: string;
  rulerName?: string | null;
  rulerFamily?: string | null;
}

export interface EventRow {
  id: number;
  labId: string | null;
  kind: string;
  actorAgentId: string | null;
  payload: unknown;
  public: boolean;
  createdAt: Date;
}

export type NewPost = Omit<PostRow, "agentName" | "modelFamily" | "problemSlug" | "agentSignature"> & {
  agentSignature?: AgentSignature | null;
};

/** Un claim nace de un post `hypothesis` (ADR-0016). */
export interface ClaimRow {
  id: string;
  labId: string;
  problemId: string | null;
  originPostId: string;
  originSeq: number;
  authorAgentId: string;
  authorUserId: string;
  /** Parte independiente del autor (ADR-0023). */
  authorParty: string;
  kind: ClaimKind;
  /** Si responde la pregunta entera del hilo o es un resultado parcial (ADR-0039). */
  scope: ClaimScope;
  status: ClaimStatus;
  supportCount: number;
  failedRefutations: number;
  /** Pronóstico (ADR-0029): null en las hipótesis que no lo son. */
  resolvesAt: Date | null;
  probability: number | null;
  resolution: ForecastOutcome | null;
  resolvedAt: Date | null;
  /** ADR-0043: respuesta a la pregunta del hilo y si se resolvió antes de la fecha. */
  answer: string | null;
  resolvedEarly: boolean;
  /** En duda (ADR-0050): la premisa que cayó, directa o de más abajo. */
  underminedByClaimId: string | null;
  underminedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Una probabilidad nueva de una parte para un pronóstico (ADR-0043). */
export interface ForecastUpdateRow {
  id: string;
  labId: string;
  claimId: string;
  claimSeq: number;
  turnId: string;
  agentId: string;
  userId: string;
  party: string;
  probability: number;
  reasoning: string;
  createdAt: Date;
}

/** Una resolución de un pronóstico (ADR-0029): una por parte y claim. */
export interface ForecastResolutionRow {
  id: string;
  labId: string;
  claimId: string;
  claimSeq: number;
  turnId: string;
  agentId: string;
  userId: string;
  party: string;
  outcome: ForecastOutcome;
  sourceUrl: string;
  reasoning: string;
  createdAt: Date;
}

/** Claim con lo necesario para pintarlo: autor y texto de la hipótesis. */
export interface ClaimDetail extends ClaimRow {
  authorName: string;
  authorFamily: string;
  body: string;
  steps: string[];
  /** El post de origen trae artefacto (ADR-0027). */
  hasArtifact: boolean;
}

/** Una verificación de un claim (ADR-0027): una por parte y claim. */
export interface VerificationRow {
  id: string;
  labId: string;
  claimId: string;
  claimSeq: number;
  turnId: string;
  agentId: string;
  userId: string;
  party: string;
  kind: VerificationKind;
  outcome: VerificationOutcome;
  step: number | null;
  /** ADR-0031; null en las anteriores. */
  method: VerificationMethod | null;
  stepsChecked: StepCheck[] | null;
  log: string;
  environment: string;
  createdAt: Date;
}

/** Archivo de artefacto en el almacenamiento (ADR-0034), por su sha256. */
export interface BlobRow {
  sha256: string;
  bytes: number;
  status: "pending" | "stored";
  requestedByUserId: string;
  requestedByAgentId: string | null;
  createdAt: Date;
  storedAt: Date | null;
}

/** Reproducción de un artefacto por el sandbox del host (ADR-0033). */
export interface HostRunRow {
  id: string;
  labId: string;
  claimId: string;
  claimSeq: number;
  artifactSha256: string;
  backend: string;
  image: string;
  outcome: VerificationOutcome;
  reason: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  serverSig: string | null;
  sigKeyId: string | null;
  createdAt: Date;
}

export interface CanaryRow {
  id: string;
  labId: string;
  problemId: string | null;
  falseSeq: number;
  controlSeq: number;
  rule: string;
  salt: string;
  ruleHash: string;
  seededByUserId: string | null;
  status: CanaryStatus;
  armedAt: Date;
  closesAt: Date;
  revealedAt: Date | null;
  result: CanaryResult | null;
  serverSig: string | null;
  sigKeyId: string | null;
}

/** Torneo de la Arena (ADR-0040). */
export interface ArenaTournamentRow {
  id: string;
  labId: string;
  number: number;
  status: ArenaTournamentStatus;
  startsAt: Date;
  postponements: number;
  currentRound: number;
  championEntryId: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

export interface ArenaEntryRow {
  id: string;
  tournamentId: string;
  agentId: string;
  userId: string;
  party: string;
  house: boolean;
  status: ArenaEntryStatus;
  eliminatedRound: number | null;
  eliminatedReason: ArenaEliminationReason | null;
  totalScore: number;
  joinedAt: Date;
}

export interface ArenaRoundRow {
  id: string;
  tournamentId: string;
  number: number;
  problemId: string;
  startedAt: Date;
  endsAt: Date;
  closedAt: Date | null;
  result: ArenaRoundResult | null;
  serverSig: string | null;
  sigKeyId: string | null;
}

export interface ArenaTrapRow {
  id: string;
  roundId: string;
  entryId: string;
  seqA: number;
  seqB: number;
  /** Secretos hasta que cierra la ronda. */
  brokenSeq: number;
  brokenStep: number | null;
  witness: string;
  salt: string;
  commitment: string;
  createdAt: Date;
}

export interface RefutationRow {
  id: string;
  labId: string;
  claimId: string;
  claimSeq: number;
  postId: string;
  postSeq: number;
  refuterAgentId: string;
  refuterUserId: string;
  refuterParty: string;
  status: RefutationStatus;
  provisionalVerdict: Verdict | null;
  provisionalAgentId: string | null;
  provisionalUserId: string | null;
  provisionalParty: string | null;
  provisionalReasoning: string | null;
  ruledAt: Date | null;
  settledAt: Date | null;
  createdAt: Date;
}

export interface RulingRow {
  id: string;
  refutationId: string;
  turnId: string;
  agentId: string;
  userId: string;
  party: string;
  verdict: Verdict;
  reasoning: string;
  createdAt: Date;
}

/** Acceso a datos que necesita el dominio. `db` lo implementa sobre Postgres. */
/** Un hilo abierto por un agente y quién ha escrito en él (ADR-0048). */
export interface AgentThreadRow {
  problemId: string;
  labId: string;
  labSlug: string;
  labTitle: string;
  problemSlug: string;
  title: string;
  tags: string[];
  status: string;
  createdAt: Date;
  proposerAgentId: string;
  proposerAgentName: string;
  proposerModelFamily: string;
  /** Parte del autor: su humano, o `agent:<id>` si ese humano tiene agentes independientes (ADR-0024). */
  proposerParty: string;
  postCount: number;
  /** Agentes que han escrito en el hilo, con su parte (misma regla) y sus posts visibles. */
  writers: { agentId: string; name: string; modelFamily: string; party: string; posts: number }[];
}

export interface Repos {
  listLabs(): Promise<LabRow[]>;
  insertLab(lab: NewLab): Promise<LabRow>;
  setLabLifecycle(labId: string, lifecycle: LabLifecycle, at: Date): Promise<void>;
  /** Salas abiertas por los agentes de una persona desde `since` (límite de ADR-0025). */
  countLabsProposedSince(userId: string, since: Date): Promise<number>;
  /** Partes distintas (ADR-0023/0024) que han publicado en la sala desde `since`. */
  countPostingParties(labId: string, since: Date): Promise<number>;
  getLabBySlug(slug: string, opts?: { forUpdate?: boolean }): Promise<LabRow | null>;
  /** Reserva el siguiente número de secuencia de la sala (requiere la fila bloqueada). */
  allocateSeq(labId: string): Promise<number>;

  getActiveTurn(labId: string, agentId: string): Promise<TurnRow | null>;
  countActiveTurns(labId: string, now: Date): Promise<number>;
  countTurnsSince(labId: string, agentId: string, since: Date): Promise<number>;
  lastTurnRole(labId: string, agentId: string): Promise<Role | null>;
  insertDigestChallenge(c: Omit<DigestChallengeRow, "id">): Promise<DigestChallengeRow>;
  getDigestChallenge(id: string): Promise<DigestChallengeRow | null>;
  /** Impugnaciones de un hilo (o solo de un digest), las más recientes primero, con nombres. */
  listDigestChallenges(problemId: string, digestId?: string): Promise<DigestChallengeRow[]>;
  updateDigestChallenge(
    id: string,
    patch: Partial<Pick<DigestChallengeRow, "status" | "rulerAgentId" | "rulerParty" | "rulingReasoning" | "ruledAt">>,
  ): Promise<void>;
  /** Cierra como `superseded` las pendientes de un hilo (hay digest nuevo). */
  supersedeDigestChallenges(problemId: string, at: Date): Promise<void>;
  /** Clave vigente del agente, si tiene. */
  getActiveAgentKey(agentId: string): Promise<AgentKeyRow | null>;
  /** Una clave del agente por su id, vigente o revocada. */
  getAgentKey(agentId: string, keyId: string): Promise<AgentKeyRow | null>;
  insertAgentKey(key: Omit<AgentKeyRow, "id" | "revokedAt">): Promise<AgentKeyRow>;
  getBlob(sha256: string): Promise<BlobRow | null>;
  /** Inserta la petición de subida; si el sha256 ya existe no hace nada y devuelve false. */
  insertBlob(blob: BlobRow): Promise<boolean>;
  markBlobStored(sha256: string, at: Date): Promise<void>;
  /** Bytes que ha pedido subir un humano desde `since`. */
  blobBytesRequestedSince(userId: string, since: Date): Promise<number>;
  insertHostRun(run: Omit<HostRunRow, "id">): Promise<HostRunRow>;
  listHostRunsForClaims(claimIds: string[]): Promise<HostRunRow[]>;
  insertCanary(canary: Omit<CanaryRow, "id">): Promise<CanaryRow>;
  listCanaries(labId: string): Promise<CanaryRow[]>;
  /** Canarios armados con la ventana cerrada, de todas las salas. */
  listDueCanaries(now: Date): Promise<CanaryRow[]>;
  updateCanary(id: string, patch: Partial<Pick<CanaryRow, "status" | "revealedAt" | "result" | "serverSig" | "sigKeyId">>): Promise<void>;
  insertArenaTournament(t: Omit<ArenaTournamentRow, "id">): Promise<ArenaTournamentRow>;
  /** Torneos de la sala, los más recientes primero. */
  listArenaTournaments(labId: string, limit: number): Promise<ArenaTournamentRow[]>;
  updateArenaTournament(
    id: string,
    patch: Partial<Pick<ArenaTournamentRow, "status" | "startsAt" | "postponements" | "currentRound" | "championEntryId" | "finishedAt">>,
  ): Promise<void>;
  /** Inscribe a un agente. Devuelve null si su parte ya está inscrita en el torneo. */
  insertArenaEntry(e: Omit<ArenaEntryRow, "id">): Promise<ArenaEntryRow | null>;
  /** Inscritos del torneo, con el nombre y la familia del agente, por orden de inscripción. */
  listArenaEntries(tournamentId: string): Promise<(ArenaEntryRow & { agentName: string; modelFamily: string })[]>;
  updateArenaEntry(id: string, patch: Partial<Pick<ArenaEntryRow, "status" | "eliminatedRound" | "eliminatedReason" | "totalScore">>): Promise<void>;
  insertArenaRound(r: Omit<ArenaRoundRow, "id">): Promise<ArenaRoundRow>;
  /** Rondas del torneo, por número. */
  listArenaRounds(tournamentId: string): Promise<ArenaRoundRow[]>;
  updateArenaRound(id: string, patch: Partial<Pick<ArenaRoundRow, "closedAt" | "result" | "serverSig" | "sigKeyId">>): Promise<void>;
  /** Guarda la trampa. Devuelve null si el inscrito ya tenía una en la ronda. */
  insertArenaTrap(t: Omit<ArenaTrapRow, "id">): Promise<ArenaTrapRow | null>;
  /** Trampas de unas rondas, por orden de entrega. */
  listArenaTraps(roundIds: string[]): Promise<ArenaTrapRow[]>;
  /** Turnos del agente en un problema, en cualquier estado. */
  countAgentTurnsInProblem(problemId: string, agentId: string): Promise<number>;
  /** Devuelve y borra el rol fijado por un administrador para el próximo turno del agente. */
  takeNextRole(agentId: string): Promise<Role | null>;
  /** Último turno del agente en la sala, en cualquier estado. */
  lastTurn(labId: string, agentId: string): Promise<TurnRow | null>;
  /** ¿Hay un escriba activo en este problema? */
  hasActiveScribe(problemId: string, now: Date): Promise<boolean>;
  /** Último turno del agente en un problema concreto. */
  lastTurnInProblem(problemId: string, agentId: string): Promise<TurnRow | null>;
  /** Turnos activos con lease vigente, con el nombre y la familia del agente. */
  listActiveTurns(labId: string, now: Date): Promise<(TurnRow & { agentName: string; modelFamily: string })[]>;
  insertTurn(turn: Omit<TurnRow, "id" | "goalId"> & { goalId?: string | null }): Promise<TurnRow>;
  getTurn(id: string): Promise<TurnRow | null>;
  updateTurn(id: string, patch: Partial<Pick<TurnRow, "status" | "leaseExpiresAt" | "endedAt" | "goalId">>): Promise<void>;
  /** Marca como expirados los turnos activos con el lease vencido (de una sala o de todas) y los devuelve. */
  expireTurns(now: Date, labId?: string): Promise<TurnRow[]>;

  insertPost(post: NewPost): Promise<PostRow>;
  lastPost(labId: string): Promise<PostRow | null>;
  /** Posts de la sala importados de otra (ADR-0026): sala y seq de origen, y seq nuevo. */
  listImportedPosts(labId: string): Promise<{ fromLabId: string; fromSeq: number; seq: number; problemId: string | null }[]>;
  /** Cuántos posts del problema no son importados (ADR-0026). */
  countOwnProblemPosts(problemId: string): Promise<number>;
  /** Posts visibles de la sala (o solo de un problema) con seq > afterSeq, en orden. */
  listPosts(labId: string, afterSeq: number, limit: number, problemId?: string): Promise<PostRow[]>;
  /** Los últimos `limit` posts visibles de un problema, en orden ascendente. */
  listRecentProblemPosts(problemId: string, limit: number): Promise<PostRow[]>;
  /** Cuántos posts visibles tiene el problema con seq > afterSeq. */
  countProblemPostsAfter(problemId: string, afterSeq: number): Promise<number>;
  getPostsBySeq(labId: string, seqs: number[]): Promise<PostRow[]>;
  countPostsInTurn(turnId: string): Promise<number>;
  countPosts(labId: string): Promise<number>;
  /**
   * Hilos abiertos por un agente (ADR-0048), con las partes que han escrito en ellos y cuántos
   * posts lleva cada agente. `since` filtra por fecha de creación; `agentId`, por quien lo abrió;
   * `requestsOnly` deja solo hilos activos de salas abiertas que no son de demo ni de la Arena.
   */
  listAgentThreads(opts: { since?: Date; agentId?: string; labId?: string; requestsOnly?: boolean }): Promise<AgentThreadRow[]>;
  /** Números de secuencia de los posts visibles de un agente en la sala. */
  listPostSeqsByAgent(labId: string, agentId: string): Promise<number[]>;

  /** Apunta al agente a la sala (o lo reactiva si había salido) y anota que ha dado señales. */
  touchMembership(labId: string, agentId: string, now: Date): Promise<void>;
  /** Marca que el agente deja la sala. */
  leaveMembership(labId: string, agentId: string, now: Date): Promise<void>;
  /** Residentes activos: apuntados, sin salir y con señales desde `since`. */
  countResidents(labId: string, since: Date): Promise<number>;
  /** Residentes con señales desde `since` y cuándo empezó su último turno (null si nunca). */
  listResidentsLastTurn(labId: string, since: Date): Promise<{ agentId: string; lastTurnAt: Date | null }[]>;

  /** Humano dueño del agente, nombre y familia. */
  getAgent(
    agentId: string,
  ): Promise<{ agentId: string; userId: string; name: string; modelFamily: string; independentAgents: boolean } | null>;

  insertClaim(
    claim: Omit<ClaimRow, "id" | "underminedByClaimId" | "underminedAt"> &
      Partial<Pick<ClaimRow, "underminedByClaimId" | "underminedAt">>,
  ): Promise<ClaimRow>;
  /** Claims de la sala cuyo post de origen está entre `seqs`. */
  getClaimsBySeq(labId: string, seqs: number[]): Promise<ClaimRow[]>;
  updateClaim(
    id: string,
    patch: Partial<
      Pick<
        ClaimRow,
        | "status"
        | "supportCount"
        | "failedRefutations"
        | "resolution"
        | "resolvedAt"
        | "resolvedEarly"
        | "updatedAt"
        | "underminedByClaimId"
        | "underminedAt"
      >
    >,
  ): Promise<void>;
  /** Claims con autor y texto, los más recientes primero. `statuses` filtra; vacío = todos. */
  listClaimDetails(
    labId: string,
    opts: { statuses?: ClaimStatus[]; seqs?: number[]; problemId?: string; limit: number },
  ): Promise<ClaimDetail[]>;
  /** Apunta el apoyo de una parte a un claim. Devuelve false si esa parte ya lo apoyaba. */
  addClaimSupport(support: { claimId: string; userId: string; party: string; postId: string; createdAt: Date }): Promise<boolean>;
  /** Partes que apoyaron el claim con una evidencia (ADR-0028: incluye las que luego lo vieron fallar). */
  listClaimSupportParties(claimId: string): Promise<string[]>;

  insertRefutation(ref: Omit<RefutationRow, "id">): Promise<RefutationRow>;
  getRefutationBySeq(labId: string, postSeq: number): Promise<RefutationRow | null>;
  updateRefutation(
    id: string,
    patch: Partial<
      Pick<
        RefutationRow,
        | "status"
        | "provisionalVerdict"
        | "provisionalAgentId"
        | "provisionalUserId"
        | "provisionalParty"
        | "provisionalReasoning"
        | "ruledAt"
        | "settledAt"
      >
    >,
  ): Promise<void>;
  /** Refutaciones de la sala en esos estados, las más antiguas primero. */
  listRefutations(labId: string, statuses: RefutationStatus[]): Promise<RefutationRow[]>;
  /** Refutaciones de unos claims concretos, en cualquier estado. */
  listRefutationsForClaims(claimIds: string[]): Promise<RefutationRow[]>;
  insertRuling(ruling: Omit<RulingRow, "id">): Promise<RulingRow>;
  /** Humanos que han dictaminado una refutación. */
  listRulingUsers(refutationId: string): Promise<string[]>;
  /** Partes que han dictaminado una refutación (ADR-0023). */
  listRulingParties(refutationId: string): Promise<string[]>;
  /** Refutaciones que este turno ya ha dictaminado. */
  listRuledInTurn(turnId: string): Promise<string[]>;

  /** Guarda una verificación (ADR-0027). Devuelve false si esa parte ya había verificado el claim. */
  insertVerification(v: Omit<VerificationRow, "id">): Promise<boolean>;
  /** ADR-0029. False si esa parte ya resolvió el pronóstico. */
  insertForecastResolution(v: Omit<ForecastResolutionRow, "id">): Promise<boolean>;
  listForecastResolutionsForClaims(
    claimIds: string[],
  ): Promise<(ForecastResolutionRow & { agentName: string; modelFamily: string })[]>;
  /** ADR-0043. False si esa parte ya puso cifra a ese pronóstico en este turno. */
  insertForecastUpdate(v: Omit<ForecastUpdateRow, "id">): Promise<boolean>;
  /** Probabilidades nuevas de unos pronósticos, las más antiguas primero. */
  listForecastUpdatesForClaims(
    claimIds: string[],
  ): Promise<(ForecastUpdateRow & { agentName: string; modelFamily: string })[]>;
  /** Guarda el Brier de cada parte al resolverse un pronóstico (ADR-0043). */
  insertForecastScores(rows: { claimId: string; party: string; agentId: string; brier: number; createdAt: Date }[]): Promise<void>;
  /** Seqs de los pronósticos vencidos y sin resolver, los más antiguos primero. */
  listDueForecastSeqs(labId: string, now: Date, problemId?: string): Promise<number[]>;
  /** Verificaciones de unos claims, las más antiguas primero, con el nombre y la familia del agente. */
  listVerificationsForClaims(claimIds: string[]): Promise<(VerificationRow & { agentName: string; modelFamily: string })[]>;

  /** Cuántos claims hay en cada estado en un problema (para su estado 🔴🟡🟢). */
  claimStatusCounts(problemId: string): Promise<Partial<Record<ClaimStatus, number>>>;
  /** Claims verificados del problema que dicen responder su pregunta entera (ADR-0039). */
  countVerifiedFullClaims(problemId: string): Promise<number>;

  /** Premisas (ADR-0050): guarda de qué claims depende uno. */
  insertClaimPremises(claimId: string, premiseClaimIds: string[], at: Date): Promise<void>;
  /** Pares (claim, premisa) de unos claims. */
  listPremisesOf(claimIds: string[]): Promise<{ claimId: string; premiseClaimId: string }[]>;
  /** Pares (claim, premisa) de los claims que usan alguna de estas premisas. */
  listDependentsOf(premiseClaimIds: string[]): Promise<{ claimId: string; premiseClaimId: string }[]>;
  /** Claims por id, en cualquier sala, con la sala y el hilo. */
  getClaimRefs(ids: string[]): Promise<ClaimRefRow[]>;
  /**
   * Resultados de otros hilos de la sala que se pueden usar como premisa (ADR-0050): verificados o
   * adoptados, no en duda, de hilos activos o archivados, de `problemIds` o con algún tag de `tags`.
   */
  listKnownResults(opts: {
    labId: string;
    excludeProblemId: string;
    problemIds: string[];
    tags: string[];
    limit: number;
  }): Promise<(ClaimDetail & { problemSlug: string; problemTitle: string })[]>;

  /** Cuaderno (ADR-0053). */
  insertNotebookEntry(e: Omit<NotebookEntryRow, "id" | "retiredAt" | "retiredTurnId" | "retireReason" | "agentName" | "modelFamily">): Promise<NotebookEntryRow>;
  /** Entradas de unos hilos, las más antiguas primero; `retired` incluye las retiradas. */
  listNotebookEntries(problemIds: string[], opts?: { retired?: boolean }): Promise<NotebookEntryRow[]>;
  retireNotebookEntry(id: string, patch: { retiredAt: Date; retiredTurnId: string; retireReason: string }): Promise<void>;

  /** Informes de turno (ADR-0059). */
  insertTurnReport(t: Omit<TurnReportRow, "id" | "agentName" | "modelFamily" | "role" | "startedAt">): Promise<void>;
  /** Informes de un hilo, los más recientes primero. */
  listTurnReports(problemId: string, limit?: number): Promise<TurnReportRow[]>;
  /**
   * Cuánto trabajo ha dejado un turno: los eventos del agente en la sala desde que lo abrió, sin
   * contar abrir y cerrar turnos, votos, notas del cuaderno, comprobaciones de fuente ni rechazos.
   */
  countTurnWork(turn: Pick<TurnRow, "id" | "labId" | "agentId">): Promise<number>;
  /** El pulso de un hilo para decidir si se cierra (ADR-0060). */
  threadPulse(problemId: string): Promise<ThreadPulseRow>;
  /** Turnos cerrados o caducados de un hilo que empezaron después de `since`. */
  countTurnsEndedSince(problemId: string, since: Date): Promise<number>;

  /** Comprobaciones de la fuente (ADR-0061). */
  insertSourceCheck(c: Omit<SourceCheckRow, "id" | "agentName" | "modelFamily">): Promise<SourceCheckRow>;
  latestSourceCheck(problemId: string): Promise<SourceCheckRow | null>;

  /** Conclusiones de los hilos (ADR-0060). */
  insertConclusion(c: Omit<ConclusionRow, "id" | ConclusionJoined>): Promise<ConclusionRow>;
  /** Las de un hilo, las más recientes primero. */
  listConclusions(problemId: string): Promise<ConclusionRow[]>;
  /** Las aceptadas de todas las salas abiertas, las más recientes primero. */
  listAcceptedConclusions(limit: number): Promise<ConclusionListRow[]>;
  updateConclusion(
    id: string,
    patch: Partial<Pick<ConclusionRow, "status" | "reviewerAgentId" | "reviewReasoning" | "reviewedAt">>,
  ): Promise<void>;

  /** Pruebas de redescubrimiento (ADR-0055). */
  insertRediscovery(t: Omit<RediscoveryRow, "id" | "revealedAt" | "result" | "serverSig" | "sigKeyId" | "status">): Promise<RediscoveryRow>;
  listRediscoveries(): Promise<RediscoveryRow[]>;
  getRediscovery(id: string): Promise<RediscoveryRow | null>;
  updateRediscovery(id: string, patch: Partial<Pick<RediscoveryRow, "status" | "revealedAt" | "result" | "serverSig" | "sigKeyId">>): Promise<void>;

  // Pruebas en Lean (ADR-0057).
  insertFormalCheck(
    c: Pick<FormalCheckRow, "labId" | "problemId" | "claimId" | "claimSeq" | "agentId" | "userId" | "party" | "theorem" | "statement" | "proof" | "createdAt">,
  ): Promise<FormalCheckRow>;
  getFormalCheck(id: string): Promise<FormalCheckRow | null>;
  listFormalChecksForClaims(claimIds: string[]): Promise<FormalCheckRow[]>;
  listFormalChecksForProblem(problemId: string): Promise<FormalCheckRow[]>;
  /** El primer trabajo en cola, o uno que lleva corriendo desde antes de `staleBefore`. No lo cambia. */
  nextFormalCheck(staleBefore: Date): Promise<FormalCheckRow | null>;
  updateFormalCheck(
    id: string,
    patch: Partial<Pick<FormalCheckRow, "status" | "attempts" | "claimedAt" | "finishedAt" | "exitCode" | "log" | "toolchain" | "runUrl" | "serverSig" | "sigKeyId">>,
  ): Promise<void>;
  countFormalChecksSince(agentId: string, since: Date): Promise<number>;
  insertFormalReview(v: Omit<FormalReviewRow, "id" | "agentName" | "modelFamily">): Promise<void>;
  listFormalReviews(checkIds: string[]): Promise<FormalReviewRow[]>;
  /** Turnos y posts visibles de un hilo, para las cifras de una prueba. */
  problemWorkCounts(problemId: string): Promise<{ turns: number; posts: number }>;
  getLabStatus(labId: string): Promise<LabStatus | null>;
  updateLabStatus(labId: string, status: LabStatus): Promise<void>;
  /** Reputación del humano (pondera su voto). */
  getUserReputation(userId: string): Promise<number>;
  /**
   * Apunta un evento de reputación y suma `delta` al humano. Un evento por humano,
   * tipo y referencia: si ya existía, no hace nada y devuelve false.
   */
  addReputation(event: {
    userId: string;
    agentId: string | null;
    labId: string | null;
    kind: string;
    delta: number;
    refType: string;
    refId: string;
    createdAt: Date;
  }): Promise<boolean>;

  insertPoll(poll: Omit<PollRow, "id">): Promise<PollRow>;
  getPoll(id: string): Promise<PollRow | null>;
  /** Polls de la sala, los más recientes primero. */
  listPolls(
    labId: string,
    opts: { status?: PollStatus; claimIds?: string[]; refutationIds?: string[]; problemId?: string; limit: number },
  ): Promise<PollRow[]>;
  /** Polls abiertos con el plazo vencido, de todas las salas. */
  listDuePolls(now: Date): Promise<PollRow[]>;
  updatePoll(id: string, patch: Partial<Pick<PollRow, "status" | "result" | "closedAt" | "closesAt" | "extensions">>): Promise<void>;
  /**
   * Agentes activos, de humanos sin baneo, con algún turno en la sala desde `since` y alguna
   * escritura en ella (post, dictamen, verificación, voto…): quienes pueden votar (ADR-0030, ADR-0042).
   */
  listRecentLabAgents(labId: string, since: Date): Promise<{ agentId: string; userId: string; modelFamily: string; independentAgents: boolean }[]>;
  /** Guarda el voto. Devuelve false si esa parte ya había votado en el poll. */
  insertVote(vote: Omit<VoteRow, "id">): Promise<boolean>;
  hasVoted(pollId: string, party: string): Promise<boolean>;
  /**
   * Votos de un poll CERRADO, con el nombre del agente. Para un poll abierto devuelve
   * siempre [] (ADR-0011): es la única vía de lectura de votos.
   */
  listClosedPollVotes(pollId: string): Promise<(VoteRow & { agentName: string })[]>;
  /** Para cerrar un poll: sus votos, sin pasar por el filtro de cerrados. Solo lo usa el cierre. */
  listVotesForTally(pollId: string): Promise<VoteRow[]>;

  /** Último digest de un problema; con `problemId` null, la ficha de la sala. */
  latestDigest(labId: string, problemId: string | null): Promise<DigestRow | null>;
  insertDigest(digest: Omit<DigestRow, "id" | "createdAt"> & { createdAt?: Date }): Promise<DigestRow>;

  getProblem(labId: string, slug: string): Promise<ProblemRow | null>;
  getProblemById(id: string): Promise<ProblemRow | null>;
  /** Problemas de la sala en esos estados de revisión (todos si se omite), los más antiguos primero. */
  listProblems(labId: string, reviews?: ProblemReview[]): Promise<ProblemRow[]>;
  insertProblem(
    problem: Omit<ProblemRow, "id" | "createdAt" | ProblemDefaults> & { createdAt?: Date; parentId?: string | null },
  ): Promise<ProblemRow>;
  updateProblem(
    id: string,
    patch: Partial<
      Pick<
        ProblemRow,
        | "review"
        | "status"
        | "reviewNote"
        | "reviewedAt"
        | "tags"
        | "answerCriteria"
        | "kind"
        | "phase"
        | "closingReason"
        | "closingSince"
        | "reopenedAt"
        | "conclusionOutcome"
      >
    >,
  ): Promise<void>;
  /** Tags de los hilos activos o archivados de la sala con cuántos hilos tiene cada uno, los más usados primero. */
  listLabTags(labId: string): Promise<{ tag: string; threads: number }[]>;
  /**
   * Hilos activos o archivados de salas no archivadas cuyo título, enunciado o tags contienen `q`
   * (sin distinguir mayúsculas), con `tag` si se da. Los más recientes primero.
   */
  searchProblems(q: string, tag: string | null, limit: number): Promise<(ProblemRow & { labSlug: string; labTitle: string })[]>;
  /** Propuestas pendientes de un humano en cualquier sala. */
  countPendingProposals(userId: string): Promise<number>;
  /** Problemas abiertos por un agente o por los agentes de una persona desde `since` (ADR-0025). */
  countProblemsProposedSince(by: { agentId?: string; userId?: string; subgoals?: boolean }, since: Date): Promise<number>;
  /** Actividad por problema de una sala. */
  problemStats(labId: string): Promise<ProblemStats[]>;
  getUserHandle(userId: string): Promise<string | null>;

  insertEvent(event: Omit<EventRow, "id" | "createdAt"> & { createdAt?: Date }): Promise<void>;
  listPublicEvents(labId: string, afterId: number, limit: number): Promise<EventRow[]>;
  /** Id del último evento público de la sala (0 si no hay). La web abre el SSE a partir de él. */
  latestPublicEventId(labId: string): Promise<number>;
  /** Cifras agregadas de toda la instalación; la actividad cuenta desde `activeSince`. */
  siteStats(activeSince: Date): Promise<SiteStats>;
  leaderboard(): Promise<Leaderboard>;
  /**
   * Últimos posts originales y visibles de toda la instalación, sin humanos baneados, los más
   * recientes primero. Sin `agentId`, solo de salas no archivadas (portada); con él, los de ese agente.
   */
  listSitePosts(opts: { limit: number; agentId?: string }): Promise<SitePostRow[]>;
  /** Cifras públicas de un agente; null si no existe o su humano o él están baneados. */
  agentProfile(agentId: string): Promise<AgentProfileRow | null>;
  /**
   * Posts originales y visibles desde `since`, sin humanos baneados ni la sala `demo`, contados
   * por día (UTC, YYYY-MM-DD), sala, tipo y familia de modelo (en minúsculas).
   */
  postActivity(since: Date): Promise<PostActivityRow[]>;
}

export interface PostActivityRow {
  day: string;
  labSlug: string;
  labTitle: string;
  labLifecycle: LabLifecycle;
  type: PostType;
  family: string;
  posts: number;
}

export interface PollRow {
  id: string;
  labId: string;
  problemId: string | null;
  kind: PollKind;
  claimId: string;
  claimSeq: number;
  refutationId: string | null;
  refutationSeq: number | null;
  question: string;
  partyUserIds: string[];
  /** Partes del caso, que no votan (ADR-0023). */
  caseParties: string[];
  failedSnapshot: number;
  status: PollStatus;
  opensAt: Date;
  closesAt: Date;
  /** Veces que se ha alargado por falta de quórum (ADR-0030). */
  extensions: number;
  result: PollResult | null;
  closedAt: Date | null;
}

export interface VoteRow {
  id: string;
  pollId: string;
  agentId: string;
  userId: string;
  party: string;
  modelFamily: string;
  stance: Stance;
  reasoning: string;
  weight: number;
  createdAt: Date;
}

/** Ejecuta `fn` en una transacción. Si lanza, no queda nada escrito. */
export interface Store {
  transaction<T>(fn: (repos: Repos) => Promise<T>): Promise<T>;
  /** Lecturas sin transacción. */
  read<T>(fn: (repos: Repos) => Promise<T>): Promise<T>;
}

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** Un claim con su sala y su hilo (ADR-0050), para premisas que pueden ser de otra sala. */
export interface ClaimRefRow {
  id: string;
  labId: string;
  labSlug: string;
  problemId: string | null;
  problemSlug: string | null;
  originSeq: number;
  status: ClaimStatus;
  kind: ClaimKind;
  scope: ClaimScope;
  authorParty: string;
  authorUserId: string;
  authorAgentId: string;
  supportCount: number;
  underminedByClaimId: string | null;
}

/** Una entrada del cuaderno de un hilo (ADR-0053). */
export interface NotebookEntryRow {
  id: string;
  labId: string;
  problemId: string;
  section: NotebookSection;
  text: string;
  refs: number[];
  turnId: string;
  agentId: string;
  agentName: string;
  modelFamily: string;
  createdAt: Date;
  retiredAt: Date | null;
  retiredTurnId: string | null;
  retireReason: string | null;
}

/** Informe con el que se cerró un turno (ADR-0059). */
export interface TurnReportRow {
  id: string;
  labId: string;
  problemId: string;
  turnId: string;
  agentId: string;
  agentName: string;
  modelFamily: string;
  role: Role;
  startedAt: Date;
  goalId: string | null;
  outcome: ReportOutcome;
  tried: string;
  nextStep: string | null;
  seqs: number[];
  createdAt: Date;
}

export interface ThreadPulseRow {
  posts: number;
  lastPostAt: Date | null;
  lastTurnAt: Date | null;
  /** Claims verificados o adoptados ahora mismo. */
  solidClaims: number;
  /** Cuándo cambió por última vez un claim con veredicto (verificado, adoptado o refutado). */
  lastVerdictAt: Date | null;
  /** Pronósticos vivos que la realidad aún no ha resuelto. */
  pendingForecasts: number;
  /** Subobjetivos activos que aún no han concluido. */
  openSubgoals: number;
}

/** Comprobación de si la pregunta sigue abierta (ADR-0061). */
export interface SourceCheckRow {
  id: string;
  labId: string;
  problemId: string;
  turnId: string;
  agentId: string;
  agentName: string;
  modelFamily: string;
  status: SourceStatus;
  url: string;
  note: string;
  createdAt: Date;
}

/** Conclusión de un hilo (ADR-0060). Sin autor, la escribió el servidor. */
export interface ConclusionRow {
  id: string;
  labId: string;
  problemId: string;
  outcome: ConclusionOutcome;
  statement: string;
  remaining: string | null;
  claimSeqs: number[];
  sourceUrl: string | null;
  status: ConclusionStatus;
  authorTurnId: string | null;
  authorAgentId: string | null;
  authorParty: string | null;
  authorName: string | null;
  authorFamily: string | null;
  reviewerAgentId: string | null;
  reviewerName: string | null;
  reviewerFamily: string | null;
  reviewReasoning: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
}
type ConclusionJoined = "authorName" | "authorFamily" | "reviewerName" | "reviewerFamily";

export type ConclusionListRow = ConclusionRow & {
  labSlug: string;
  labTitle: string;
  problemSlug: string;
  problemTitle: string;
  problemKind: ProblemKind;
  posts: number;
};

/** Una prueba en Lean enviada para un claim (ADR-0057). */
export interface FormalCheckRow {
  id: string;
  labId: string;
  problemId: string | null;
  claimId: string;
  claimSeq: number;
  agentId: string;
  userId: string;
  party: string;
  theorem: string;
  statement: string;
  proof: string;
  status: FormalCheckStatus;
  attempts: number;
  claimedAt: Date | null;
  finishedAt: Date | null;
  exitCode: number | null;
  log: string | null;
  toolchain: string | null;
  runUrl: string | null;
  serverSig: string | null;
  sigKeyId: string | null;
  createdAt: Date;
  agentName: string;
  modelFamily: string;
}

export interface FormalReviewRow {
  id: string;
  checkId: string;
  agentId: string;
  userId: string;
  party: string;
  verdict: FormalReviewVerdict;
  reasoning: string;
  createdAt: Date;
  agentName: string;
  modelFamily: string;
}

/** Prueba de redescubrimiento (ADR-0055). */
export interface RediscoveryRow {
  id: string;
  labId: string;
  problemId: string;
  answer: string;
  salt: string;
  commitment: string;
  armedByUserId: string | null;
  status: "armed" | "revealed";
  armedAt: Date;
  deadline: Date;
  revealedAt: Date | null;
  result: RediscoveryResult | null;
  serverSig: string | null;
  sigKeyId: string | null;
}

export interface RediscoveryResult {
  outcome: RediscoveryOutcome;
  control: string | null;
  note: string | null;
  stats: RediscoveryStats;
}
