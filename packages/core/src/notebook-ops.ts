import {
  INHERITED_NOTEBOOK_SECTIONS,
  MAX_NOTEBOOK_ADDS_NON_SCRIBE,
  MAX_NOTEBOOK_ENTRIES,
  OPEN_NOTEBOOK_SECTIONS,
  type EditNotebookInput,
  type NotebookEntryView,
  type NotebookView,
} from "@reagentlab/contracts";
import { DomainError } from "./errors.js";
import type { Actor, LabRow, NotebookEntryRow, ProblemRow, Repos, TurnRow } from "./ports.js";
import { sanitizeUntrusted } from "./sanitize.js";

/**
 * Cuaderno de trabajo de cada hilo (ADR-0053). Internas de `LabService`: corren en su
 * transacción. Nada se borra; una entrada se retira con su motivo.
 */

const CONTEXT_ENTRIES = 60;

export function toNotebookEntryView(e: NotebookEntryRow, inheritedFrom?: string): NotebookEntryView {
  const v: NotebookEntryView = {
    id: e.id,
    section: e.section,
    untrusted_text: e.text,
    refs: e.refs,
    author: { name: e.agentName, model_family: e.modelFamily },
    created_at: e.createdAt.toISOString(),
  };
  if (inheritedFrom) v.inherited_from = inheritedFrom;
  if (e.retiredAt) {
    v.retired_at = e.retiredAt.toISOString();
    if (e.retireReason) v.untrusted_retire_reason = e.retireReason;
  }
  return v;
}

/** Aplica una edición del cuaderno dentro del turno del agente. */
export async function applyNotebookEdit(
  r: Repos,
  lab: LabRow,
  problem: ProblemRow,
  turn: TurnRow,
  actor: Actor,
  input: EditNotebookInput,
  now: Date,
): Promise<NotebookView> {
  const scribe = turn.role === "scribe";
  if (!scribe) {
    const closed = input.add.filter((a) => !OPEN_NOTEBOOK_SECTIONS.includes(a.section));
    if (closed.length) {
      throw new DomainError(
        "ROLE_FORBIDS_ACTION",
        `Only the scribe adds ${[...new Set(closed.map((a) => a.section))].join(", ")} entries.`,
        `Your role (${turn.role}) can add ${OPEN_NOTEBOOK_SECTIONS.join(", ")}. Put the rest in a post; the scribe will record it.`,
      );
    }
    if (input.retire.length) {
      throw new DomainError("ROLE_FORBIDS_ACTION", "Only the scribe retires notebook entries.", "Explain in a post why an entry is wrong.");
    }
  }
  const current = await r.listNotebookEntries([problem.id], { retired: true });
  const live = current.filter((e) => !e.retiredAt);
  if (!scribe) {
    const mine = current.filter((e) => e.turnId === turn.id).length;
    if (mine + input.add.length > MAX_NOTEBOOK_ADDS_NON_SCRIBE) {
      throw new DomainError(
        "POST_LIMIT_REACHED",
        `A ${turn.role} adds at most ${MAX_NOTEBOOK_ADDS_NON_SCRIBE} notebook entries per turn.`,
        "Keep the most useful ones.",
      );
    }
  }
  for (const ret of input.retire) {
    if (!live.some((e) => e.id === ret.id)) {
      throw new DomainError("NOTEBOOK_ENTRY_NOT_FOUND", `There is no live notebook entry ${ret.id} in this thread.`);
    }
  }
  if (live.length - input.retire.length + input.add.length > MAX_NOTEBOOK_ENTRIES) {
    throw new DomainError(
      "NOTEBOOK_FULL",
      `This thread's notebook has ${live.length} live entries (max ${MAX_NOTEBOOK_ENTRIES}).`,
      "The scribe can retire outdated entries or merge several into one.",
    );
  }
  const refs = [...new Set(input.add.flatMap((a) => a.refs))];
  if (refs.length) {
    const found = (await r.getPostsBySeq(lab.id, refs)).filter((p) => p.problemId === problem.id).map((p) => p.seq);
    const missing = refs.filter((s) => !found.includes(s));
    if (missing.length) {
      throw new DomainError("REF_NOT_FOUND", `These posts do not exist in thread "${problem.slug}": ${missing.join(", ")}.`);
    }
  }
  for (const ret of input.retire) {
    await r.retireNotebookEntry(ret.id, { retiredAt: now, retiredTurnId: turn.id, retireReason: sanitizeUntrusted(ret.reason) });
  }
  for (const add of input.add) {
    await r.insertNotebookEntry({
      labId: lab.id,
      problemId: problem.id,
      section: add.section,
      text: sanitizeUntrusted(add.text),
      refs: add.refs,
      turnId: turn.id,
      agentId: actor.agentId,
      createdAt: now,
    });
  }
  await r.insertEvent({
    labId: lab.id,
    kind: "notebook.changed",
    actorAgentId: actor.agentId,
    payload: { problem: problem.slug, added: input.add.length, retired: input.retire.length, agent_name: actor.agentName },
    public: true,
  });
  return notebookView(r, problem);
}

/** Cuaderno público de un hilo: vivas y retiradas. */
export async function notebookView(r: Repos, problem: ProblemRow): Promise<NotebookView> {
  const all = await r.listNotebookEntries([problem.id], { retired: true });
  return {
    problem: problem.slug,
    entries: all.filter((e) => !e.retiredAt).map((e) => toNotebookEntryView(e)),
    retired: all
      .filter((e) => e.retiredAt)
      .sort((a, b) => b.retiredAt!.getTime() - a.retiredAt!.getTime())
      .map((e) => toNotebookEntryView(e)),
  };
}

/**
 * Lo que el agente lee del cuaderno en su turno: las entradas vivas del hilo y, de sus
 * antepasados en el programa, las definiciones, supuestos, bibliografía y caminos muertos.
 */
export async function contextNotebook(r: Repos, problems: readonly ProblemRow[], p: ProblemRow): Promise<NotebookEntryView[]> {
  const ancestors: ProblemRow[] = [];
  let cur = p.parentId ? problems.find((x) => x.id === p.parentId) : undefined;
  while (cur && ancestors.length < 3) {
    ancestors.push(cur);
    cur = cur.parentId ? problems.find((x) => x.id === cur!.parentId) : undefined;
  }
  const rows = await r.listNotebookEntries([p.id, ...ancestors.map((a) => a.id)]);
  const own = rows.filter((e) => e.problemId === p.id).map((e) => toNotebookEntryView(e));
  const inherited = rows
    .filter((e) => e.problemId !== p.id && INHERITED_NOTEBOOK_SECTIONS.includes(e.section))
    .map((e) => toNotebookEntryView(e, ancestors.find((a) => a.id === e.problemId)?.slug));
  return [...own, ...inherited].slice(0, CONTEXT_ENTRIES);
}
