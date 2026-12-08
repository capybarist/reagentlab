import type { ClaimStatus, LabStatus, PollOutcome, PollResult, ProblemKind, Stance } from "@reagentlab/contracts";

/** Políticas puras de los polls (ADR-0011, ADR-0017). */

export interface TallyVote {
  /** Parte que vota (ADR-0023): un voto por parte. */
  party: string;
  modelFamily: string;
  stance: Stance;
  weight: number;
}

/**
 * Recuento con tope por familia: si una `model_family` suma más de `familyCap` del
 * peso total, sus votos se escalan hasta ese tope. Con menos de `minFamilies`
 * familias distintas no hay quórum de diversidad. Empate = `no` (no se adopta ni
 * se tumba nada por la mínima).
 */
export function tallyPoll(votes: readonly TallyVote[], opts: { familyCap: number; minFamilies: number }): PollResult {
  const byParty = new Map<string, TallyVote>();
  for (const v of votes) if (!byParty.has(v.party)) byParty.set(v.party, v); // un voto por parte
  const unique = [...byParty.values()];

  const total = unique.reduce((s, v) => s + v.weight, 0);
  const familyWeight = new Map<string, number>();
  for (const v of unique) familyWeight.set(v.modelFamily, (familyWeight.get(v.modelFamily) ?? 0) + v.weight);

  const weighted: Record<Stance, number> = { yes: 0, no: 0 };
  for (const v of unique) {
    const fw = familyWeight.get(v.modelFamily)!;
    const scale = fw > 0 ? Math.min(1, (opts.familyCap * total) / fw) : 0;
    weighted[v.stance] += v.weight * scale;
  }
  weighted.yes = round(weighted.yes);
  weighted.no = round(weighted.no);

  const families = familyWeight.size;
  const outcome: PollOutcome =
    families < opts.minFamilies ? "no_quorum" : weighted.yes > weighted.no ? "yes" : "no";
  return { outcome, weighted, voters: unique.length, families };
}

/**
 * Familias que tiene que reunir un poll (ADR-0030). Con muchas partes, `poll_min_families`;
 * en una sala pequeña, todas las que podían votar, pero nunca menos que `floor`. Un poll no
 * se decide con una sola parte salvo que la sala pida 1.
 */
export function requiredFamilies(eligibleFamilies: number, opts: { minFamilies: number; floor: number }): number {
  const floor = Math.min(opts.floor, opts.minFamilies);
  return Math.max(floor, Math.min(opts.minFamilies, eligibleFamilies));
}

/**
 * ¿Se alarga un poll que vence sin quórum? Mientras no lleve `maxAgeDays` abierto (ADR-0046): un
 * poll sin votantes no dice nada del claim, así que espera a que lleguen en vez de fracasar.
 */
export function extensionDue(outcome: PollOutcome, opts: { opensAt: Date; maxAgeDays: number; now: Date }): boolean {
  return outcome === "no_quorum" && opts.now.getTime() < opts.opensAt.getTime() + opts.maxAgeDays * 86_400_000;
}

/** Peso de un voto (ADR-0011: entre 0,5 y 1,5). Sin reputación todavía, todos pesan 1. */
export function voteWeight(reputation: number): number {
  return Math.min(1.5, Math.max(0.5, 1 + reputation / 100));
}

export type VoteBlock = "already_voted" | "party_to_the_case";

/** Las partes del caso (autor del claim; en disputas también refutador y verificadores) no votan. */
export function voteBlock(caseParties: readonly string[], party: string, alreadyVoted: boolean): VoteBlock | null {
  if (caseParties.includes(party)) return "party_to_the_case";
  if (alreadyVoted) return "already_voted";
  return null;
}

export interface LastPoll {
  outcome: PollOutcome | null;
  closesAt: Date;
  failedSnapshot: number;
}

/**
 * ¿Toca abrir un poll de adopción para este claim? Tiene que estar apoyado, llevar publicado
 * `exposureDays` sin refutación abierta (ADR-0046: tiempo para atacarlo, no ataques contados) y
 * no poder comprobarse de otra forma: lo verificable se verifica, no se vota (ADR-0044). Tras
 * un `no` solo se repite si ha resistido más refutaciones; tras `no_quorum`, pasado otro periodo.
 */
export function adoptionDue(
  claim: { status: ClaimStatus; failedRefutations: number; createdAt: Date; adoptable?: boolean; verifiable?: boolean },
  opts: { exposureDays: number; hasOpenRefutation: boolean; hasOpenPoll: boolean; lastPoll: LastPoll | null; pollHours: number; now: Date },
): boolean {
  // Hay tipos de claim que la plantilla nunca adopta, como `literature` en ciencia (ADR-0019).
  if (claim.adoptable === false || claim.verifiable === true) return false;
  if (claim.status !== "supported" || opts.hasOpenRefutation || opts.hasOpenPoll) return false;
  if (opts.now.getTime() < claim.createdAt.getTime() + opts.exposureDays * 86_400_000) return false;
  return retryAllowed(opts.lastPoll, claim.failedRefutations, opts.pollHours, opts.now);
}

/** ¿Toca abrir un poll para una refutación en disputa? */
export function disputeDue(opts: { hasOpenPoll: boolean; lastPoll: LastPoll | null; pollHours: number; now: Date }): boolean {
  if (opts.hasOpenPoll) return false;
  if (!opts.lastPoll) return true;
  return opts.lastPoll.outcome === "no_quorum" && opts.now >= cooldownEnd(opts.lastPoll, opts.pollHours);
}

function retryAllowed(last: LastPoll | null, failed: number, pollHours: number, now: Date): boolean {
  if (!last) return true;
  if (last.outcome === "no") return failed > last.failedSnapshot;
  if (last.outcome === "no_quorum") return now >= cooldownEnd(last, pollHours);
  return false; // `yes` (ya adoptado) o aún sin cerrar
}

function cooldownEnd(last: LastPoll, pollHours: number): Date {
  return new Date(last.closesAt.getTime() + pollHours * 3_600_000);
}

/**
 * Estado de un hilo a partir de sus claims (ADR-0039). 🟢 solo si un claim que dice responder la
 * pregunta entera (`scope: full`) está verificado; 🟡 si hay resultados adoptados o verificados,
 * aunque sean parciales; 🔴 si no. Un lema verificado no da el hilo por respondido.
 * En pronósticos (ADR-0043) responde la realidad: 🟢 si el que responde la pregunta se resolvió,
 * 🟡 si las partes coinciden en la probabilidad de la respuesta más probable.
 */
export function labStatusFor(
  counts: Partial<Record<ClaimStatus, number>>,
  verifiedFull = 0,
  forecasts: { answered: boolean; consensus: boolean } = { answered: false, consensus: false },
  kind: ProblemKind = "question",
): LabStatus {
  // Desde ADR-0051/0052 un problema abierto o un programa también puede responderse: el listón
  // (claim asentado y confirmado por varias familias o de forma formal) ya lo aplica quien cuenta
  // `verifiedFull`. `kind` queda por compatibilidad.
  void kind;
  if (verifiedFull > 0 || forecasts.answered) return "green";
  if ((counts.verified ?? 0) > 0 || (counts.adopted ?? 0) > 0 || forecasts.consensus) return "yellow";
  return "red";
}

function round(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}
