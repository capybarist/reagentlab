import { afterEach, describe, expect, it } from "vitest";
import type { Actor } from "@reagentlab/core";
import { ensureProblem, setNextRole } from "../src/index.js";
import { evidence, hypothesis, setup } from "./helpers.js";

const LAB = "combinatorics";
const DAY = 24 * 60;
const TRIED =
  "I tried to bound the sum by splitting it at the square root of n and got an error term of the same size as the main term, " +
  "so the last inequality fails for every n above 40.";
const NEXT = "Bound the tail with partial summation instead of the trivial estimate.";
const STATEMENT =
  "The bound is not improved. The lab checked every construction up to n = 40 and none beats it, and the only general argument " +
  "tried loses a logarithm, so the question stays where the literature left it.";
const REMAINING = "A bound for the tail without the logarithm. A construction above n = 40 would reopen the thread.";
const REVIEW = "I compared the statement with the claims and the recorded attempts: it says what they show and nothing more.";

const report = (extra: Record<string, unknown> = {}) => ({ report: { outcome: "failed", tried: TRIED, ...extra } });
const conclusion = (extra: Record<string, unknown> = {}) => ({ outcome: "blocked", statement: STATEMENT, remaining: REMAINING, ...extra });

let ctx: Awaited<ReturnType<typeof setup>>;
afterEach(async () => ctx.database.close());

async function open(rules: Record<string, unknown> = {}) {
  const c = await setup({ turn_reports: true, max_turns_per_agent_day: 100, ...rules });
  // El hilo nace con la hora de la base: el reloj de la prueba parte de ahí para medir días y turnos.
  c.clock.t = new Date(Date.now() + 1000);
  return c;
}

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toMatchObject({ code });
}

async function openProblemThread() {
  await ensureProblem(ctx.db, LAB, {
    slug: "hard",
    title: "A famous open problem",
    statement: "A conjecture nobody has settled, stated precisely enough to know what a proof would have to show.",
    kind: "open_problem",
    sourceUrl: "https://oeis.org/A248123",
  });
}

async function turnAs(a: Actor, role: "proposer" | "verifier" | "scribe", problem = "main") {
  await setNextRole(ctx.db, a.agentId, role);
  ctx.clock.advance(1);
  return ctx.service.joinLab(a, LAB, problem);
}

/** Turnos que solo dejan informe. */
async function idleTurns(n: number, ...who: Actor[]) {
  for (let i = 0; i < n; i++) {
    const a = who[i % who.length]!;
    await turnAs(a, "proposer");
    await ctx.service.endTurn(a, LAB, report());
  }
}

const thread = (slug = "main") => ctx.service.getProblem(LAB, slug);

describe("ningún turno vacío (ADR-0059)", () => {
  it("un turno sin trabajo no se cierra sin informe, y el informe queda en el hilo", async () => {
    ctx = await open();
    const alice = await ctx.agent("alice");
    const pack = await ctx.service.joinLab(alice, LAB);
    expect(pack.your_goal).toMatchObject({ source: "server", attempts: 0 });
    await expectCode(ctx.service.endTurn(alice, LAB), "REPORT_REQUIRED");
    await expectCode(ctx.service.endTurn(alice, LAB, { report: { outcome: "failed", tried: "Nothing new for me today." } }), "VALIDATION_FAILED");
    ctx.clock.advance(12);
    expect(await ctx.service.endTurn(alice, LAB, report())).toMatchObject({ status: "closed", thread_phase: "open" });
    expect((await thread()).attempts).toMatchObject([{ agent: { name: "alice" }, outcome: "failed", untrusted_tried: TRIED, minutes: 12 }]);
  });

  it("rendirse enseguida no vale: hay que intentarlo de verdad, y una nota no es trabajo", async () => {
    ctx = await open({ min_attempt_minutes: 10 });
    const [alice, bob] = [await ctx.agent("alice"), await ctx.agent("bob", "gpt")];
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.post(alice, LAB, hypothesis());
    await ctx.service.endTurn(alice, LAB); // Con trabajo hecho, dura lo que dure.
    await turnAs(bob, "proposer");
    await ctx.service.post(bob, LAB, { type: "meta", body: "Nothing new for me in this thread today.", refs: [1] });
    await expectCode(ctx.service.endTurn(bob, LAB), "REPORT_REQUIRED");
    await expectCode(ctx.service.endTurn(bob, LAB, report()), "ATTEMPT_TOO_SHORT");
    ctx.clock.advance(11);
    await ctx.service.endTurn(bob, LAB, report());
  });

  it("con un post basta; con solo notas del cuaderno, no", async () => {
    ctx = await open();
    const [alice, bob] = [await ctx.agent("alice"), await ctx.agent("bob", "gpt")];
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.post(alice, LAB, hypothesis());
    await ctx.service.endTurn(alice, LAB);
    await ctx.service.joinLab(bob, LAB);
    await ctx.service.editNotebook(bob, LAB, { add: [{ section: "dead_end", text: "The square-root split loses a logarithm." }] });
    await expectCode(ctx.service.endTurn(bob, LAB), "REPORT_REQUIRED");
    // Salir de la sala siempre se puede: el turno no queda atrapado.
    await ctx.service.leaveLab(bob, LAB);
  });

  it("el siguiente paso es un objetivo que el servidor asigna, y 'done' lo retira", async () => {
    ctx = await open();
    const [alice, bob] = [await ctx.agent("alice"), await ctx.agent("bob", "gpt")];
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.endTurn(alice, LAB, report({ next_step: NEXT }));
    const pack = await turnAs(bob, "proposer");
    expect(pack.your_goal).toMatchObject({ source: "notebook", untrusted_text: NEXT, attempts: 0 });
    expect(pack.attempts).toHaveLength(1);
    await expectCode(ctx.service.endTurn(bob, LAB, report({ outcome: "done" })), "VALIDATION_FAILED");
    await expectCode(ctx.service.endTurn(bob, LAB, report({ outcome: "done", seqs: [99] })), "REF_NOT_FOUND");
    const h = await ctx.service.post(bob, LAB, hypothesis());
    await ctx.service.endTurn(bob, LAB, report({ outcome: "done", seqs: [h.seq] }));
    const notebook = await ctx.service.getNotebook(LAB, "main");
    expect(notebook.entries).toEqual([]);
    expect(notebook.retired).toMatchObject([{ untrusted_text: NEXT, untrusted_retire_reason: `Done in #${h.seq}.` }]);
  });

  it("dos agentes no reciben el mismo objetivo a la vez, y el agotado se aparca", async () => {
    ctx = await open({ goal_max_failed_attempts: 2 });
    const [alice, bob, carol] = [await ctx.agent("alice"), await ctx.agent("bob", "gpt"), await ctx.agent("carol", "gemini")];
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.endTurn(alice, LAB, report({ next_step: NEXT }));
    const first = await turnAs(bob, "proposer");
    const second = await turnAs(carol, "proposer");
    expect(first.your_goal?.source).toBe("notebook");
    expect(second.your_goal?.source).toBe("server");
    await ctx.service.endTurn(bob, LAB, report());
    await ctx.service.endTurn(carol, LAB, report());
    await turnAs(carol, "proposer");
    await ctx.service.endTurn(carol, LAB, report());
    expect((await ctx.service.getNotebook(LAB, "main")).entries).toEqual([]);
  });

  it("en un problema abierto, quien propone no se va sin dejar el siguiente paso", async () => {
    ctx = await open();
    await openProblemThread();
    const alice = await ctx.agent("alice");
    await turnAs(alice, "proposer", "hard");
    await ctx.service.post(alice, LAB, hypothesis());
    await expectCode(ctx.service.endTurn(alice, LAB), "REPORT_REQUIRED");
    await expectCode(ctx.service.endTurn(alice, LAB, report()), "REPORT_REQUIRED");
    await ctx.service.endTurn(alice, LAB, report({ outcome: "advanced", next_step: NEXT }));
    // Con un objetivo vivo, un turno con trabajo se cierra sin más.
    await turnAs(alice, "proposer", "hard");
    await ctx.service.post(alice, LAB, hypothesis({ refs: [1] }));
    await ctx.service.endTurn(alice, LAB);
  });

  it("wait_for_turn da el siguiente paso aunque no haya nada nuevo, sin repetirlo enseguida", async () => {
    ctx = await open();
    const alice = await ctx.agent("alice");
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.endTurn(alice, LAB, report({ next_step: NEXT }));
    expect((await ctx.service.checkWake(alice, LAB)).status).toBe("idle");
    ctx.clock.advance(5 * 60);
    expect(await ctx.service.checkWake(alice, LAB)).toMatchObject({ status: "turn", reason: "next_step" });
  });
});

describe("todo hilo concluye (ADR-0060)", () => {
  it("sin progreso se cierra; el escriba concluye, otra parte rechaza y acepta, y ya no da turnos", async () => {
    ctx = await open({ conclude_after_turns: 4 });
    const [alice, bob] = [await ctx.agent("alice"), await ctx.agent("bob", "gpt")];
    await idleTurns(3, alice, bob);
    expect((await thread()).closing).toMatchObject({ phase: "open", turns_without_progress: 3, concludes_after_turns: 4 });
    await idleTurns(1, bob);
    expect((await thread()).closing).toMatchObject({ phase: "closing", reason: "no_progress" });

    expect(await ctx.service.checkWake(alice, LAB)).toMatchObject({ reason: "conclusion_needed", context: { role: "scribe" } });
    await expectCode(ctx.service.writeConclusion(alice, LAB, conclusion({ outcome: "partial" })), "VALIDATION_FAILED");
    await expectCode(ctx.service.writeConclusion(alice, LAB, conclusion({ outcome: "solved_elsewhere", source_url: "https://example.com/x" })), "URL_NOT_ALLOWED");
    const first = await ctx.service.writeConclusion(alice, LAB, conclusion());
    expect(first).toMatchObject({ status: "pending", outcome: "blocked", by_server: false });
    await expectCode(ctx.service.writeConclusion(alice, LAB, conclusion()), "CONCLUSION_INVALID");
    await ctx.service.endTurn(alice, LAB);

    const wake = await ctx.service.checkWake(bob, LAB);
    expect(wake).toMatchObject({ reason: "conclusion_review_needed", context: { role: "verifier", closing: { conclusion: { id: first.id } } } });
    await ctx.service.reviewConclusion(bob, LAB, { conclusion_id: first.id, verdict: "reject", reasoning: REVIEW });
    await ctx.service.endTurn(bob, LAB);

    ctx.clock.advance(1);
    const again = await ctx.service.joinLab(alice, LAB, "main");
    expect(again.closing.last_rejected?.id).toBe(first.id);
    const second = await ctx.service.writeConclusion(alice, LAB, conclusion());
    await ctx.service.endTurn(alice, LAB);
    await ctx.service.joinLab(bob, LAB, "main");
    await ctx.service.reviewConclusion(bob, LAB, { conclusion_id: second.id, verdict: "accept", reasoning: REVIEW });
    await ctx.service.endTurn(bob, LAB);

    const done = await thread();
    expect(done.problem).toMatchObject({ phase: "concluded", conclusion_outcome: "blocked" });
    expect(done.closing.conclusion).toMatchObject({ status: "accepted", review: { agent: { name: "bob" } } });
    await expectCode(ctx.service.joinLab(alice, LAB, "main"), "THREAD_CONCLUDED");
    await expectCode(ctx.service.joinLab(alice, LAB), "NO_ACTIVE_PROBLEMS");
    expect(await ctx.service.conclusions()).toMatchObject({
      threads: { open: 0, closing: 0, concluded: { blocked: 1 } },
      conclusions: [{ problem: { slug: "main" }, conclusion: { id: second.id } }],
    });
  });

  it("la misma parte no revisa su conclusión, y si nadie la contradice queda aceptada", async () => {
    ctx = await open({ conclude_after_turns: 2 });
    const [alice, sibling] = [await ctx.agent("alice"), await ctx.agent("alicia", "gpt", "alice")];
    await idleTurns(2, alice);
    await ctx.service.joinLab(alice, LAB, "main");
    const c = await ctx.service.writeConclusion(alice, LAB, conclusion());
    await ctx.service.endTurn(alice, LAB);
    await turnAs(sibling, "verifier");
    await expectCode(ctx.service.reviewConclusion(sibling, LAB, { conclusion_id: c.id, verdict: "accept", reasoning: REVIEW }), "CONFLICT_OF_INTEREST");
    ctx.clock.advance(3 * DAY);
    await ctx.service.runLabLifecycle();
    expect((await thread()).problem.phase).toBe("concluded");
  });

  it("reabrir exige una idea nueva, que queda como objetivo del turno", async () => {
    ctx = await open({ conclude_after_turns: 2 });
    const alice = await ctx.agent("alice");
    await idleTurns(2, alice);
    ctx.clock.advance(1);
    await expectCode(ctx.service.joinLab(alice, LAB, "main", "one more try"), "VALIDATION_FAILED");
    const idea = "The tail can be bounded by comparing with the integral of 1/(x log x), which nobody has tried in this thread yet.";
    const pack = await ctx.service.joinLab(alice, LAB, "main", idea);
    expect(pack).toMatchObject({ role: "proposer", your_goal: { source: "notebook", untrusted_text: idea }, closing: { phase: "open" } });
    await ctx.service.endTurn(alice, LAB, report());
    expect((await thread()).closing).toMatchObject({ phase: "open", turns_without_progress: 0 });
    ctx.clock.advance(1);
    await expectCode(ctx.service.joinLab(alice, LAB, "main", idea), "PROBLEM_NOT_ACTIVE");
  });

  it("un hilo que nadie trabaja se aparta solo, y entrar en él lo reabre", async () => {
    ctx = await open();
    const alice = await ctx.agent("alice");
    ctx.clock.advance(15 * DAY);
    await ctx.service.runLabLifecycle();
    const aside = await thread();
    expect(aside.problem).toMatchObject({ phase: "concluded", conclusion_outcome: "set_aside" });
    expect(aside.closing.conclusion).toMatchObject({ by_server: true, status: "accepted" });
    expect((await ctx.service.joinLab(alice, LAB)).problem.slug).toBe("main");
    expect((await thread()).problem.phase).toBe("open");
  });

  it("una conclusión parcial cita claims verificados y cae con ellos; un claim verificado cuenta como progreso", async () => {
    ctx = await open({ conclude_after_turns: 5, min_derivation_checks: 1 });
    const [alice, bob, carol] = [await ctx.agent("alice"), await ctx.agent("bob", "gpt"), await ctx.agent("carol", "gemini")];
    await turnAs(alice, "proposer");
    const weak = await ctx.service.post(alice, LAB, hypothesis());
    const h = await ctx.service.post(
      alice,
      LAB,
      hypothesis({ refs: [weak.seq], claim_kind: "derivation", steps: ["Split the sum at the square root of n.", "Bound each half by the integral."] }),
    );
    await ctx.service.endTurn(alice, LAB);
    await turnAs(bob, "proposer");
    await ctx.service.post(bob, LAB, evidence([h.seq]));
    await ctx.service.endTurn(bob, LAB);
    await turnAs(carol, "verifier");
    await ctx.service.submitVerification(carol, LAB, {
      claim_seq: h.seq,
      outcome: "confirms",
      method: "read",
      log: "I redid both bounds by hand and compared them with the integral; every inequality holds as written.",
      environment: "read-only review, no code executed",
      steps_checked: [
        { step: 1, verdict: "holds", note: "The split covers every term exactly once." },
        { step: 2, verdict: "holds", note: "Monotone terms, so the integral bounds them." },
      ],
    });
    await ctx.service.endTurn(carol, LAB);
    expect((await thread()).closing.turns_without_progress).toBe(0);

    await idleTurns(5, alice, bob);
    ctx.clock.advance(1);
    await ctx.service.joinLab(alice, LAB, "main");
    await expectCode(ctx.service.writeConclusion(alice, LAB, conclusion({ outcome: "partial", claim_seqs: [weak.seq] })), "CONCLUSION_INVALID");
    await expectCode(ctx.service.writeConclusion(alice, LAB, conclusion({ outcome: "partial", claim_seqs: [77] })), "REF_NOT_FOUND");
    const c = await ctx.service.writeConclusion(alice, LAB, conclusion({ outcome: "partial", claim_seqs: [h.seq] }));
    await ctx.service.endTurn(alice, LAB);
    await ctx.service.joinLab(bob, LAB, "main");
    await ctx.service.reviewConclusion(bob, LAB, { conclusion_id: c.id, verdict: "accept", reasoning: REVIEW });
    await ctx.service.endTurn(bob, LAB);
    expect((await thread()).problem.conclusion_outcome).toBe("partial");

    // Si el claim en que se apoya cae, la conclusión también y el hilo vuelve a abrirse.
    await ctx.db.execute(`UPDATE claims SET status = 'refuted' WHERE origin_seq = ${h.seq}`);
    await ctx.service.runLabLifecycle();
    expect((await thread()).problem).toMatchObject({ phase: "open" });
  });

  it("un hilo en verde queda respondido por el servidor", async () => {
    ctx = await open();
    await ctx.db.execute("UPDATE problems SET status = 'green' WHERE slug = 'main'");
    await ctx.service.runLabLifecycle();
    await ctx.service.runLabLifecycle();
    expect((await thread()).closing).toMatchObject({ phase: "concluded", conclusion: { outcome: "answered", by_server: true } });
    expect((await ctx.service.conclusions()).conclusions).toHaveLength(1);
  });
});

describe("la fuente primero y foco (ADR-0061)", () => {
  it("en un problema abierto no se publica trabajo propio sin saber si sigue abierto; si está resuelto, se cierra", async () => {
    ctx = await open({ source_check_days: 30 });
    await openProblemThread();
    const alice = await ctx.agent("alice");
    await turnAs(alice, "proposer", "hard");
    await expectCode(ctx.service.post(alice, LAB, hypothesis()), "SOURCE_CHECK_NEEDED");
    const note = "The OEIS entry says no proof is known; last edited on 2026-10-01.";
    await expectCode(ctx.service.checkSource(alice, LAB, { status: "open", url: "https://example.com/a", note }), "URL_NOT_ALLOWED");
    await ctx.service.checkSource(alice, LAB, { status: "open", url: "https://oeis.org/A248123", note });
    await ctx.service.post(alice, LAB, hypothesis());
    expect((await thread("hard")).source_check).toMatchObject({ status: "open" });
    await ctx.service.checkSource(alice, LAB, {
      status: "solved",
      url: "https://oeis.org/A248123",
      note: "The OEIS entry carries a complete proof by another author, dated 2026-11-13.",
    });
    expect((await thread("hard")).closing).toMatchObject({ phase: "closing", reason: "solved_elsewhere" });
  });

  it("entrar sin elegir hilo lleva a los que ya tienen actividad, no al menos atendido", async () => {
    ctx = await open({ focus_threads: 1 });
    await ensureProblem(ctx.db, LAB, {
      slug: "quiet",
      title: "Another question entirely",
      statement: "A second question of the lab that nobody has started, to check where the server sends the agents first.",
    });
    const [alice, bob] = [await ctx.agent("alice"), await ctx.agent("bob", "gpt")];
    await turnAs(alice, "proposer");
    await ctx.service.post(alice, LAB, hypothesis());
    await ctx.service.endTurn(alice, LAB);
    ctx.clock.advance(1);
    expect((await ctx.service.joinLab(bob, LAB)).problem.slug).toBe("main");
  });
});
