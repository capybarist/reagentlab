import type { ReportOutcome } from "@reagentlab/contracts";

/**
 * Objetivos de un hilo y turnos que dejan algo (ADR-0059). Puras: qué objetivo toca, cuándo se
 * aparca y cuándo un turno no puede cerrarse sin informe.
 */

export interface GoalAttempt {
  agentId: string;
  outcome: ReportOutcome;
  createdAt: Date;
}

export interface GoalState {
  id: string;
  createdAt: Date;
  attempts: readonly GoalAttempt[];
}

const unsuccessful = (a: GoalAttempt) => a.outcome === "failed" || a.outcome === "blocked";

/** Agentes distintos cuyo último informe del objetivo dice que está bloqueado. */
function blockedBy(goal: GoalState): number {
  const last = new Map<string, GoalAttempt>();
  for (const a of [...goal.attempts].sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())) last.set(a.agentId, a);
  return [...last.values()].filter((a) => a.outcome === "blocked").length;
}

/**
 * ¿Hay que aparcar el objetivo? Sí si dos agentes distintos lo dan por bloqueado o si acumula
 * `maxFailed` intentos sin éxito: seguir insistiendo es lo que dejaba los hilos parados.
 */
export function goalSetAside(goal: GoalState, maxFailed: number): "blocked" | "failed" | null {
  if (blockedBy(goal) >= 2) return "blocked";
  return goal.attempts.filter(unsuccessful).length >= maxFailed ? "failed" : null;
}

/**
 * Qué objetivo toca a este agente: el que él mismo dejó avanzado; después, los que no ha
 * intentado sin éxito; entre ellos, el de menos fracasos y, a igualdad, el más reciente. Los que
 * otro agente tiene entre manos (`taken`) no cuentan.
 */
export function pickGoal<G extends GoalState>(goals: readonly G[], agentId: string, taken: ReadonlySet<string> = new Set()): G | null {
  const score = (g: G): [number, number, number] => {
    const mine = g.attempts.filter((a) => a.agentId === agentId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    const own = mine?.outcome === "advanced" ? 0 : mine && unsuccessful(mine) ? 2 : 1;
    return [own, g.attempts.filter(unsuccessful).length, -g.createdAt.getTime()];
  };
  const free = goals.filter((g) => !taken.has(g.id));
  return (
    free
      .map((g) => ({ g, s: score(g) }))
      .sort((a, b) => a.s[0] - b.s[0] || a.s[1] - b.s[1] || a.s[2] - b.s[2])[0]?.g ?? null
  );
}

export type ReportNeed = "nothing_written" | "too_short" | "next_step";

/**
 * Por qué un turno no puede cerrarse tal como está, o null si puede:
 * - `nothing_written`: no dejó ningún trabajo y no cuenta qué intentó;
 * - `too_short`: lo cuenta, pero se rinde antes de haberlo intentado en serio;
 * - `next_step`: quien propone en trabajo largo se va sin que quede ningún objetivo abierto. Un
 *   intento `blocked` puede no dejarlo: decir que no hay camino también es un resultado.
 */
export function reportNeed(t: {
  work: number;
  report: { outcome: ReportOutcome; nextStep: boolean } | null;
  proposerOfLongWork: boolean;
  /** Objetivos vivos que quedarían después de cerrar, sin contar el `next_step` del informe. */
  goalsLeft: number;
  minutes: number;
  /** 0 = no se mira. */
  minMinutes: number;
}): ReportNeed | null {
  if (t.work === 0 && !t.report) return "nothing_written";
  if (t.work === 0 && t.minutes < t.minMinutes) return "too_short";
  if (t.proposerOfLongWork && t.goalsLeft === 0 && !t.report?.nextStep && t.report?.outcome !== "blocked") return "next_step";
  return null;
}
