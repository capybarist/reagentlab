import { describe, expect, it } from "vitest";
import {
  closingTask,
  closingVerdict,
  countBlockedAgents,
  focusOf,
  goalSetAside,
  pickGoal,
  progressSince,
  reportNeed,
  type GoalAttempt,
  type GoalState,
  type ThreadPulse,
} from "../src/index.js";

const day = (n: number) => new Date(Date.UTC(2026, 11, n));
const attempt = (agentId: string, outcome: GoalAttempt["outcome"], at = 1): GoalAttempt => ({ agentId, outcome, createdAt: day(at) });
const goal = (id: string, attempts: GoalAttempt[] = [], at = 1): GoalState => ({ id, createdAt: day(at), attempts });

describe("objetivos (ADR-0059)", () => {
  it("se aparca si dos agentes lo dan por bloqueado o tras los intentos fallidos de la norma", () => {
    expect(goalSetAside(goal("g"), 3)).toBeNull();
    expect(goalSetAside(goal("g", [attempt("a", "blocked"), attempt("a", "blocked", 2)]), 3)).toBeNull();
    expect(goalSetAside(goal("g", [attempt("a", "blocked"), attempt("b", "blocked", 2)]), 3)).toBe("blocked");
    expect(goalSetAside(goal("g", [attempt("a", "blocked"), attempt("a", "advanced", 2), attempt("b", "blocked", 3)]), 3)).toBeNull();
    expect(goalSetAside(goal("g", [attempt("a", "failed"), attempt("b", "failed", 2), attempt("a", "failed", 3)]), 3)).toBe("failed");
    expect(goalSetAside(goal("g", [attempt("a", "advanced"), attempt("b", "advanced", 2), attempt("a", "advanced", 3)]), 3)).toBeNull();
  });

  it("primero el que uno dejó avanzado, luego los que no ha fallado, luego los de menos fracasos y los más recientes", () => {
    const mine = goal("mine", [attempt("a", "advanced")], 1);
    const failedByMe = goal("failed", [attempt("a", "failed")], 9);
    const failedByOther = goal("other", [attempt("b", "failed")], 8);
    const old = goal("old", [], 2);
    const recent = goal("recent", [], 5);
    const all = [old, failedByMe, recent, mine, failedByOther];
    expect(pickGoal(all, "a")?.id).toBe("mine");
    expect(pickGoal(all.filter((g) => g !== mine), "a")?.id).toBe("recent");
    expect(pickGoal([failedByMe, failedByOther], "a")?.id).toBe("other");
    expect(pickGoal([failedByMe], "a")?.id).toBe("failed");
    expect(pickGoal([recent, old], "a", new Set(["recent"]))?.id).toBe("old");
    expect(pickGoal([], "a")).toBeNull();
  });

  it("un turno vacío pide informe; quien propone en trabajo largo deja un siguiente paso", () => {
    const base = { work: 1, report: null, proposerOfLongWork: false, goalsLeft: 0, minutes: 30, minMinutes: 10 };
    expect(reportNeed(base)).toBeNull();
    expect(reportNeed({ ...base, work: 0 })).toBe("nothing_written");
    expect(reportNeed({ ...base, work: 0, report: { outcome: "failed", nextStep: false } })).toBeNull();
    // Rendirse a los pocos segundos no es un intento; con trabajo hecho, la duración da igual.
    expect(reportNeed({ ...base, work: 0, minutes: 0.1, report: { outcome: "failed", nextStep: true } })).toBe("too_short");
    expect(reportNeed({ ...base, work: 0, minutes: 10, report: { outcome: "failed", nextStep: true } })).toBeNull();
    expect(reportNeed({ ...base, minutes: 0.1 })).toBeNull();
    const long = { ...base, proposerOfLongWork: true };
    expect(reportNeed(long)).toBe("next_step");
    expect(reportNeed({ ...long, goalsLeft: 1 })).toBeNull();
    expect(reportNeed({ ...long, report: { outcome: "failed", nextStep: false } })).toBe("next_step");
    expect(reportNeed({ ...long, report: { outcome: "failed", nextStep: true } })).toBeNull();
    expect(reportNeed({ ...long, report: { outcome: "blocked", nextStep: false } })).toBeNull();
  });
});

describe("cierre de un hilo (ADR-0060)", () => {
  const now = day(20);
  const pulse = (extra: Partial<ThreadPulse> = {}): ThreadPulse => ({
    status: "yellow",
    posts: 10,
    solidClaims: 1,
    pendingForecasts: 0,
    openSubgoals: 0,
    sourceSolved: false,
    turnsWithoutProgress: 0,
    concludeAfterTurns: 10,
    blockedAgents: 0,
    liveGoals: 1,
    lastActivityAt: day(19),
    idleDays: 14,
    ...extra,
  });

  it.each<[string, Partial<ThreadPulse>, ReturnType<typeof closingVerdict>]>([
    ["sigue abierto si avanza", {}, null],
    ["verde no se cierra: ya está respondido", { status: "green", sourceSolved: true }, null],
    ["resuelto fuera, aunque espere pronósticos", { sourceSolved: true, pendingForecasts: 1 }, "solved_elsewhere"],
    ["espera a la realidad", { pendingForecasts: 1, turnsWithoutProgress: 50, lastActivityAt: day(1) }, null],
    ["espera a sus subobjetivos", { openSubgoals: 1, turnsWithoutProgress: 50, lastActivityAt: day(1) }, null],
    ["dos agentes bloqueados y sin objetivos", { blockedAgents: 2, liveGoals: 0, turnsWithoutProgress: 5 }, "blocked"],
    ["bloqueado demasiado pronto: aún hay que buscar otro camino", { blockedAgents: 2, liveGoals: 0, turnsWithoutProgress: 4 }, null],
    ["bloqueado, pero queda un objetivo", { blockedAgents: 2 }, null],
    ["un solo agente bloqueado no basta", { blockedAgents: 1, liveGoals: 0 }, null],
    ["justo antes del límite de turnos", { turnsWithoutProgress: 9 }, null],
    ["en el límite de turnos", { turnsWithoutProgress: 10 }, "no_progress"],
    ["parado con contenido", { lastActivityAt: day(6) }, "idle"],
    ["parado un día menos", { lastActivityAt: day(7) }, null],
    ["parado y casi vacío", { lastActivityAt: day(6), posts: 3, solidClaims: 0, status: "red" }, "set_aside"],
    ["pocos posts pero con un resultado", { lastActivityAt: day(6), posts: 3 }, "idle"],
    ["norma de inactividad apagada", { lastActivityAt: day(1), idleDays: 0 }, null],
  ])("%s", (_name, extra, expected) => {
    expect(closingVerdict(pulse(extra), now)).toBe(expected);
  });

  it("el progreso se cuenta desde lo último que pasó", () => {
    const t = { createdAt: day(1), reopenedAt: null, lastVerdictAt: null, lastGoalDoneAt: null };
    expect(progressSince(t)).toEqual(day(1));
    expect(progressSince({ ...t, lastVerdictAt: day(3), lastGoalDoneAt: day(5), reopenedAt: day(4) })).toEqual(day(5));
  });

  it("los bloqueos se cuentan por agente y solo desde el último progreso", () => {
    const reports = [attempt("a", "blocked", 5), attempt("a", "blocked", 6), attempt("b", "blocked", 2), attempt("c", "failed", 6)];
    expect(countBlockedAgents(reports, day(3))).toBe(1);
    expect(countBlockedAgents(reports, day(1))).toBe(2);
  });

  it("la conclusión la escribe un escriba y la revisa otra parte", () => {
    const closing = { phase: "closing" as const, pending: null, hasActiveScribe: false };
    expect(closingTask(closing, "a")).toBe("write");
    expect(closingTask({ ...closing, hasActiveScribe: true }, "a")).toBeNull();
    expect(closingTask({ ...closing, pending: { authorParty: "a" } }, "a")).toBeNull();
    expect(closingTask({ ...closing, pending: { authorParty: "a" } }, "b")).toBe("review");
    expect(closingTask({ ...closing, phase: "open" }, "a")).toBeNull();
    expect(closingTask({ ...closing, phase: "concluded" }, "a")).toBeNull();
  });

  it("el foco son los hilos con actividad más reciente (ADR-0061)", () => {
    const t = (id: string, d: number) => ({ id, lastActivityAt: day(d) });
    expect(focusOf([t("a", 1), t("b", 9), t("c", 5)], 2).map((x) => x.id)).toEqual(["b", "c"]);
  });
});
