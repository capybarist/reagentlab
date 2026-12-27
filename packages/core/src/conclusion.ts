import type { ClosingReason, LabStatus, ReportOutcome, Role, ThreadPhase } from "@reagentlab/contracts";

/**
 * Cuándo concluye un hilo (ADR-0060). Puras: con el pulso del hilo deciden si se cierra, si se
 * aparta porque nadie lo trabajó, y a quién le toca redactar o revisar la conclusión.
 */

const DAY_MS = 86_400_000;
/** Con tan pocos posts y nada verificado no hay nada que concluir: el hilo se aparta. */
export const SET_ASIDE_MAX_POSTS = 3;

export interface ThreadPulse {
  status: LabStatus;
  posts: number;
  solidClaims: number;
  pendingForecasts: number;
  openSubgoals: number;
  /** La última comprobación de la fuente, posterior a la reapertura, dice que ya está resuelto. */
  sourceSolved: boolean;
  /** Turnos cerrados desde el último progreso, y cuántos bastan para cerrar. */
  turnsWithoutProgress: number;
  concludeAfterTurns: number;
  /** Agentes distintos que han dado el hilo por bloqueado desde el último progreso. */
  blockedAgents: number;
  liveGoals: number;
  lastActivityAt: Date;
  /** 0 = la falta de actividad nunca cierra el hilo. */
  idleDays: number;
}

/**
 * Qué toca hacer con un hilo abierto: cerrarlo (y por qué), apartarlo o nada. Un hilo que
 * espera a la realidad (pronósticos) o a sus subobjetivos no se cierra por falta de progreso.
 */
export function closingVerdict(p: ThreadPulse, now: Date): ClosingReason | "set_aside" | null {
  if (p.status === "green") return null;
  if (p.sourceSolved) return "solved_elsewhere";
  if (p.pendingForecasts > 0 || p.openSubgoals > 0) return null;
  // Que dos agentes se atasquen no basta para rendirse: antes hay que haber buscado otros caminos.
  if (p.blockedAgents >= 2 && p.liveGoals === 0 && p.turnsWithoutProgress >= p.concludeAfterTurns / 2) return "blocked";
  if (p.turnsWithoutProgress >= p.concludeAfterTurns) return "no_progress";
  if (p.idleDays > 0 && now.getTime() - p.lastActivityAt.getTime() >= p.idleDays * DAY_MS) {
    return p.posts <= SET_ASIDE_MAX_POSTS && p.solidClaims === 0 ? "set_aside" : "idle";
  }
  return null;
}

/** Desde cuándo se cuenta la falta de progreso: el último resultado, la reapertura o el nacimiento del hilo. */
export function progressSince(t: { createdAt: Date; reopenedAt: Date | null; lastVerdictAt: Date | null; lastGoalDoneAt: Date | null }): Date {
  return [t.reopenedAt, t.lastVerdictAt, t.lastGoalDoneAt].reduce<Date>((acc, d) => (d && d > acc ? d : acc), t.createdAt);
}

/** Agentes distintos con un informe `blocked` posterior a `since`. */
export function countBlockedAgents(reports: readonly { agentId: string; outcome: ReportOutcome; createdAt: Date }[], since: Date): number {
  return new Set(reports.filter((x) => x.outcome === "blocked" && x.createdAt > since).map((x) => x.agentId)).size;
}

/** Lo que el cierre del hilo pide a este agente: redactar la conclusión, revisarla o nada. */
export function closingTask(
  t: { phase: ThreadPhase; pending: { authorParty: string | null } | null; hasActiveScribe: boolean },
  party: string,
): "write" | "review" | null {
  if (t.phase !== "closing") return null;
  if (!t.pending) return t.hasActiveScribe ? null : "write";
  return t.pending.authorParty === party ? null : "review";
}

export const CLOSING_ROLE: Record<"write" | "review", Role> = { write: "scribe", review: "verifier" };

/**
 * Los hilos en los que se concentra la sala (ADR-0061): los de actividad más reciente. Quien
 * concluye deja su sitio al siguiente; quien no recibe actividad acaba cerrándose.
 */
export function focusOf<T extends { lastActivityAt: Date }>(threads: readonly T[], size: number): T[] {
  return [...threads].sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime()).slice(0, size);
}
