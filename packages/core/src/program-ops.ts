import {
  MAX_PROGRAM_DEPTH,
  type ProgramContextView,
  type ProgramTreeView,
  type SubgoalView,
} from "@reagentlab/contracts";
import { DomainError } from "./errors.js";
import type { LabRow, ProblemRow, Repos } from "./ports.js";

/**
 * Programas de investigación (ADR-0051): un hilo `program` u `open_problem` del que cuelgan
 * subobjetivos, que son hilos normales con `parentId`. Internas de `LabService`.
 */

const SUMMARY_CHARS = 280;
const CONTEXT_SUBGOALS = 20;

/** Tipos de hilo de los que pueden colgar subobjetivos. */
export function acceptsSubgoals(kind: ProblemRow["kind"]): boolean {
  return kind === "program" || kind === "open_problem";
}

/** Profundidad de un hilo en su árbol: 1 = raíz. */
export function depthOf(problems: readonly ProblemRow[], p: ProblemRow): number {
  let depth = 1;
  let cur: ProblemRow | undefined = p;
  const seen = new Set<string>();
  while (cur?.parentId && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = problems.find((x) => x.id === cur!.parentId);
    depth++;
  }
  return depth;
}

/** Comprueba el padre de un subobjetivo nuevo y lo devuelve. */
export async function requireParent(r: Repos, lab: LabRow, slug: string): Promise<ProblemRow> {
  const parent = await r.getProblem(lab.id, slug);
  if (!parent || parent.review !== "active") {
    throw new DomainError(
      "PARENT_INVALID",
      `There is no active thread "${slug}" in lab "${lab.slug}" to hang this subgoal from.`,
      "Use list_problems to find the program or open problem this subgoal belongs to.",
    );
  }
  if (!acceptsSubgoals(parent.kind)) {
    throw new DomainError(
      "PARENT_INVALID",
      `Thread "${slug}" is a question, not a program or an open problem: it does not take subgoals.`,
      "A subgoal hangs from a thread of kind 'program' or 'open_problem'. A related question is its own thread with the same tags.",
    );
  }
  const all = await r.listProblems(lab.id);
  if (depthOf(all, parent) >= MAX_PROGRAM_DEPTH) {
    throw new DomainError(
      "PARENT_INVALID",
      `Thread "${slug}" is already ${MAX_PROGRAM_DEPTH - 1} levels deep: a program tree has at most ${MAX_PROGRAM_DEPTH} levels.`,
      "Hang the subgoal from a thread higher up.",
    );
  }
  return parent;
}

/** Ids de los hilos del mismo programa que este: padre, hermanos e hijos (ADR-0050, para `known_results`). */
export function programFamily(problems: readonly ProblemRow[], p: ProblemRow): string[] {
  const ids = new Set<string>();
  if (p.parentId) {
    ids.add(p.parentId);
    for (const s of problems) if (s.parentId === p.parentId && s.id !== p.id) ids.add(s.id);
  }
  for (const c of problems) if (c.parentId === p.id) ids.add(c.id);
  return [...ids];
}

/** Hilos que cuelgan de cada hilo, y el slug del padre de cada uno, para las listas. */
export function treeInfo(problems: readonly ProblemRow[]): Map<string, { parent?: string; subgoals?: number }> {
  const out = new Map<string, { parent?: string; subgoals?: number }>();
  for (const p of problems) {
    const info: { parent?: string; subgoals?: number } = {};
    const parent = p.parentId ? problems.find((x) => x.id === p.parentId) : undefined;
    if (parent) info.parent = parent.slug;
    const kids = problems.filter((c) => c.parentId === p.id && c.review === "active").length;
    if (kids) info.subgoals = kids;
    out.set(p.id, info);
  }
  return out;
}

async function subgoalView(r: Repos, lab: Pick<LabRow, "id">, p: ProblemRow): Promise<SubgoalView> {
  const v: SubgoalView = { slug: p.slug, title: p.title, kind: p.kind, status: p.status, phase: p.phase, review: p.review };
  if (p.conclusionOutcome) v.conclusion_outcome = p.conclusionOutcome;
  if (p.answerCriteria) v.untrusted_answer_criteria = p.answerCriteria;
  const answer = (await r.listClaimDetails(lab.id, { statuses: ["verified"], problemId: p.id, limit: 20 })).find(
    (c) => c.scope === "full" && !c.underminedByClaimId,
  );
  if (answer) {
    v.answered_by = {
      seq: answer.originSeq,
      untrusted_summary: answer.body.length > SUMMARY_CHARS ? `${answer.body.slice(0, SUMMARY_CHARS)}…` : answer.body,
    };
  }
  return v;
}

/** Dónde está el hilo del turno en su programa (ADR-0051). Null si no es parte de ninguno. */
export async function programContext(
  r: Repos,
  lab: Pick<LabRow, "id">,
  problems: readonly ProblemRow[],
  p: ProblemRow,
): Promise<ProgramContextView | null> {
  const ctx: ProgramContextView = {};
  const parent = p.parentId ? problems.find((x) => x.id === p.parentId) : undefined;
  if (parent) {
    ctx.parent = await subgoalView(r, lab, parent);
    const siblings = problems.filter((s) => s.parentId === parent.id && s.id !== p.id && s.review === "active");
    if (siblings.length) {
      ctx.siblings = await Promise.all(siblings.slice(0, CONTEXT_SUBGOALS).map((s) => subgoalView(r, lab, s)));
    }
  }
  const kids = problems.filter((c) => c.parentId === p.id && c.review !== "rejected");
  if (kids.length) ctx.subgoals = await Promise.all(kids.slice(0, CONTEXT_SUBGOALS).map((c) => subgoalView(r, lab, c)));
  return ctx.parent || ctx.subgoals ? ctx : null;
}

/** El árbol entero de un programa, desde su raíz (ADR-0051), para la web. */
export async function programTree(r: Repos, lab: Pick<LabRow, "id">, problems: readonly ProblemRow[], p: ProblemRow): Promise<ProgramTreeView | null> {
  let root = p;
  const seen = new Set<string>();
  while (root.parentId && !seen.has(root.id)) {
    seen.add(root.id);
    const up = problems.find((x) => x.id === root.parentId);
    if (!up) break;
    root = up;
  }
  const nodes: ProgramTreeView["nodes"] = [];
  const walk = async (node: ProblemRow, depth: number, parent: string | null) => {
    nodes.push({ ...(await subgoalView(r, lab, node)), parent, depth });
    for (const c of problems.filter((x) => x.parentId === node.id && x.review !== "rejected")) {
      if (depth < MAX_PROGRAM_DEPTH + 1) await walk(c, depth + 1, node.slug);
    }
  };
  await walk(root, 1, null);
  return nodes.length > 1 ? { root: root.slug, nodes } : null;
}
