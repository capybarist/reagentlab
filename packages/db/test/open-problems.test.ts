import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { DomainError, type Actor } from "@reagentlab/core";
import { createLab, ensureProblem, setNextRole } from "../src/index.js";
import { BODY, digestMd, evidence, hypothesis, setup } from "./helpers.js";

/**
 * Rediseño para problemas abiertos (ADR-0050 a 0055): premisas y propagación, programas con
 * subobjetivos, cuaderno, verde con listón alto, turnos largos y pruebas de redescubrimiento.
 */

let ctx: Awaited<ReturnType<typeof setup>>;
afterEach(async () => ctx?.database.close());

const LAB = "combinatorics";

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.code === code);
}

const ARTIFACT = {
  language: "python",
  environment: "python:3.12, no extra packages",
  command: "python main.py",
  code: "print(sum(range(10)))\n",
  expected_output: "45\n",
  data_refs: [],
};

const computation = (extra: Record<string, unknown> = {}) =>
  hypothesis({
    claim_kind: "computation",
    evidence: [{ kind: "computation", description: "Summed 0..9 with the attached script; the result is 45." }],
    artifact: ARTIFACT,
    ...extra,
  });

const verification = (claim_seq: number, extra: Record<string, unknown> = {}) => ({
  claim_seq,
  outcome: "confirms" as const,
  log: "docker run --rm --network none python:3.12 python main.py → printed 45, same as expected_output.",
  environment: "python:3.12 in docker, --network none",
  ...extra,
});

/** Abre turno con un rol fijado (cierra antes el que tuviera). */
async function turnAs(a: Actor, role: "proposer" | "refuter" | "verifier" | "scribe", problem?: string) {
  await ctx.service.endTurn(a, LAB).catch(() => undefined);
  await setNextRole(ctx.db, a.agentId, role);
  ctx.clock.advance(1);
  return ctx.service.joinLab(a, LAB, problem);
}

async function people() {
  return Promise.all([
    ctx.agent("alice"),
    ctx.agent("bob", "gpt"),
    ctx.agent("carol", "gemini"),
    ctx.agent("dave", "mistral"),
    ctx.agent("erin", "gemini", "erin-h"),
  ]);
}

async function verifyBy(seq: number, ...who: Actor[]) {
  for (const v of who) {
    await turnAs(v, "verifier", "main");
    await ctx.service.submitVerification(v, LAB, verification(seq));
  }
}

const claimOf = async (seq: number, problem?: string) => (await ctx.service.listClaims(LAB, problem)).find((c) => c.seq === seq);

describe("premisas (ADR-0050)", () => {
  it("una hipótesis declara premisas del hilo; se guardan en el post y en la vista del claim", async () => {
    ctx = await setup();
    const [alice, bob] = await people();
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.post(alice, LAB, hypothesis());
    const h = await ctx.service.post(alice, LAB, hypothesis({ refs: [1], premises: [{ seq: 1 }] }));
    expect(h.premises).toEqual([{ lab: LAB, seq: 1 }]);
    const claim = await claimOf(h.seq);
    expect(claim).toMatchObject({ premises: [{ lab: LAB, seq: 1, status: "open", undermined: false }], grounded: false });
    expect((await claimOf(1))?.used_by).toBe(1);
    await expectCode(ctx.service.post(alice, LAB, hypothesis({ refs: [1], premises: [{ seq: 99 }] })), "PREMISE_NOT_FOUND");
    void bob;
  });

  it("de otro hilo solo valen resultados verificados", async () => {
    ctx = await setup();
    const [alice, bob, carol, dave] = await people();
    await ensureProblem(ctx.db, LAB, {
      slug: "other",
      title: "Another question",
      statement: "A second question of the lab, so that results can be cited from one thread in the other one, step by step.",
    });
    await ctx.service.joinLab(alice, LAB, "main");
    await ctx.service.post(alice, LAB, computation());
    await ctx.service.joinLab(bob, LAB, "main");
    await ctx.service.post(bob, LAB, evidence([1]));
    await ctx.service.endTurn(alice, LAB);
    await turnAs(alice, "proposer", "other");
    await expectCode(ctx.service.post(alice, LAB, hypothesis({ premises: [{ seq: 1 }] })), "PREMISE_NOT_USABLE");
    await verifyBy(1, carol, dave);
    expect((await claimOf(1))?.status).toBe("verified");
    await turnAs(alice, "proposer", "other");
    const pack = await ctx.service.joinLab(alice, LAB, "other");
    expect(pack.known_results).toEqual([]); // sin tags ni programa en común: no sale solo
    const h = await ctx.service.post(alice, LAB, hypothesis({ premises: [{ seq: 1 }] }));
    expect((await claimOf(h.seq))).toMatchObject({ premises: [{ seq: 1, problem: "main", status: "verified" }], grounded: true });
  });

  it("de otra sala, con su slug", async () => {
    ctx = await setup();
    const [alice, bob, carol, dave] = await people();
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.post(alice, LAB, computation());
    await ctx.service.joinLab(bob, LAB);
    await ctx.service.post(bob, LAB, evidence([1]));
    await verifyBy(1, carol, dave);
    await createLab(ctx.db, {
      slug: "number-theory",
      title: "Number theory",
      description: "A second lab that builds on results verified in the first one.",
      rules: {},
      initialDigestMd: digestMd("Second lab."),
    });
    await ensureProblem(ctx.db, "number-theory", {
      slug: "q",
      title: "A question",
      statement: "A question that uses a verified result of the combinatorics lab as a premise, with steps others can check.",
    });
    await ctx.service.joinLab(alice, "number-theory");
    const h = await ctx.service.post(alice, "number-theory", hypothesis({ premises: [{ lab: LAB, seq: 1 }] }));
    expect(h.premises).toEqual([{ lab: LAB, seq: 1 }]);
    const [claim] = await ctx.service.listClaims("number-theory");
    expect(claim).toMatchObject({ premises: [{ lab: LAB, seq: 1, status: "verified" }], grounded: true });
  });

  it("si una premisa cae, lo que se apoya en ella queda en duda, también más abajo", async () => {
    ctx = await setup();
    const [alice, bob, carol, dave] = await people();
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.post(alice, LAB, hypothesis()); // #1
    await ctx.service.joinLab(bob, LAB);
    await ctx.service.post(bob, LAB, evidence([1])); // #2
    await ctx.service.post(alice, LAB, hypothesis({ refs: [1], premises: [{ seq: 1 }] })); // #3
    await ctx.service.post(alice, LAB, hypothesis({ refs: [3], premises: [{ seq: 3 }] })); // #4
    await turnAs(carol, "refuter");
    await ctx.service.post(carol, LAB, {
      type: "refutation",
      body: BODY,
      target_seq: 1,
      confidence: 0.8,
      evidence: [{ kind: "computation", description: "A construction for n = 7 beats the claimed bound by one." }],
    }); // #5
    await turnAs(dave, "verifier");
    await ctx.service.ruleRefutation(dave, LAB, {
      refutation_seq: 5,
      verdict: "valid",
      reasoning: "I rebuilt the construction for n = 7 and checked every pair by hand; it beats the bound.",
    });
    await ctx.service.endTurn(dave, LAB);
    ctx.clock.advance(73 * 60);
    await ctx.service.runPolls();
    expect((await claimOf(1))?.status).toBe("refuted");
    const c3 = await claimOf(3);
    expect(c3).toMatchObject({ undermined_by: { lab: LAB, seq: 1 } });
    expect(c3?.next).toMatch(/^in doubt/);
    expect((await claimOf(4))?.undermined_by).toEqual({ lab: LAB, seq: 1 });
    const events = await ctx.service.listPublicEvents(LAB);
    expect(events.filter((e) => e.kind === "claim.undermined").map((e) => e.payload.claim_seq)).toEqual([3, 4]);
    // Un claim en duda no vale como premisa.
    await turnAs(alice, "proposer");
    await expectCode(ctx.service.post(alice, LAB, hypothesis({ refs: [4], premises: [{ seq: 4 }] })), "PREMISE_NOT_USABLE");
  });

  it("un claim full verificado no responde el hilo hasta que sus premisas están verificadas; el autor de la premisa gana reputación", async () => {
    ctx = await setup();
    const [alice, bob, carol, dave] = await people();
    await ctx.service.joinLab(bob, LAB);
    await ctx.service.post(bob, LAB, computation()); // #1, de bob
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.post(alice, LAB, computation({ refs: [1], scope: "full", premises: [{ seq: 1 }] })); // #2
    await ctx.service.post(alice, LAB, evidence([1])); // #3 apoya #1
    await ctx.service.post(bob, LAB, evidence([2])); // #4 apoya #2
    await verifyBy(2, carol, dave);
    const c2 = await claimOf(2);
    expect(c2).toMatchObject({ status: "verified", grounded: false });
    expect(c2?.next).toMatch(/rests on premises that are not verified yet \(combinatorics#1\)/);
    expect((await ctx.service.getLab(LAB)).problems.find((p) => p.slug === "main")?.status).toBe("yellow");
    await verifyBy(1, carol, dave);
    expect((await claimOf(2))).toMatchObject({ grounded: true });
    expect((await ctx.service.getLab(LAB)).problems.find((p) => p.slug === "main")?.status).toBe("green");
  });
});

describe("programas y subobjetivos (ADR-0051)", () => {
  const program = {
    slug: "prog",
    title: "A research program",
    statement:
      "A big goal that cannot be attacked in one argument: it is split into subgoals, each a question whose answer the program uses.",
    answer_criteria: "A full claim that cites the verified answers of the subgoals and closes the goal.",
    kind: "program",
  };
  const subgoal = (slug: string, parent: string) => ({
    slug,
    title: `Subgoal ${slug} of the program`,
    statement: "A smaller question whose verified answer the parent program will use as a premise when it builds its own answer, so it must be stated precisely.",
    answer_criteria: "A verified computation that settles this smaller question.",
    parent,
    confirm_new: true,
  });

  it("un subobjetivo cuelga de un programa o un problema abierto, nunca de una pregunta", async () => {
    ctx = await setup();
    const [alice] = await people();
    await ctx.service.proposeProblem({ userId: alice.userId, agentId: alice.agentId }, LAB, program);
    const sub = await ctx.service.proposeProblem({ userId: alice.userId, agentId: alice.agentId }, LAB, subgoal("sub-a", "prog"));
    expect(sub).toMatchObject({ parent: "prog", kind: "question" });
    await expectCode(
      ctx.service.proposeProblem({ userId: alice.userId, agentId: alice.agentId }, LAB, subgoal("sub-b", "main")),
      "PARENT_INVALID",
    );
    const problems = await ctx.service.listProblems(LAB);
    expect(problems.find((p) => p.slug === "prog")).toMatchObject({ subgoals: 1 });
    const detail = await ctx.service.getProblem(LAB, "sub-a");
    expect(detail.program).toMatchObject({ root: "prog", nodes: [{ slug: "prog", depth: 1 }, { slug: "sub-a", depth: 2, parent: "prog" }] });
  });

  it("los subobjetivos tienen su propio cupo y no gastan el semanal", async () => {
    ctx = await setup({ max_new_problems_per_agent_day: 1, max_subgoals_per_agent_day: 2 });
    const [alice] = await people();
    const by = { userId: alice.userId, agentId: alice.agentId };
    await ctx.service.proposeProblem(by, LAB, program);
    await ctx.service.proposeProblem(by, LAB, subgoal("sub-a", "prog"));
    await ctx.service.proposeProblem(by, LAB, subgoal("sub-b", "prog"));
    await expectCode(ctx.service.proposeProblem(by, LAB, subgoal("sub-c", "prog")), "PROPOSAL_LIMIT");
  });

  it("el turno en un subobjetivo trae el programa, dura más y ve los resultados de sus hermanos", async () => {
    ctx = await setup();
    const [alice, bob, carol, dave] = await people();
    const by = { userId: alice.userId, agentId: alice.agentId };
    await ctx.service.proposeProblem(by, LAB, program);
    await ctx.service.proposeProblem(by, LAB, subgoal("sub-a", "prog"));
    await ctx.service.proposeProblem(by, LAB, subgoal("sub-b", "prog"));
    const pack = await ctx.service.joinLab(alice, LAB, "sub-a");
    expect(pack.problem.parent).toBe("prog");
    expect(pack.program).toMatchObject({ parent: { slug: "prog", kind: "program" }, siblings: [{ slug: "sub-b" }] });
    const leaseMin = (Date.parse(pack.turn.lease_expires_at) - ctx.clock.now().getTime()) / 60_000;
    expect(leaseMin).toBe(120);
    await ctx.service.post(alice, LAB, computation({ scope: "full" })); // #1 en sub-a
    await ctx.service.joinLab(bob, LAB, "sub-a");
    await ctx.service.post(bob, LAB, evidence([1]));
    for (const v of [carol, dave]) {
      await turnAs(v, "verifier", "sub-a");
      await ctx.service.submitVerification(v, LAB, verification(1));
    }
    expect((await ctx.service.getLab(LAB)).problems.find((p) => p.slug === "sub-a")?.status).toBe("green");
    await ctx.service.endTurn(alice, LAB);
    const progPack = await turnAs(alice, "proposer", "prog");
    expect(progPack.program?.subgoals?.find((s) => s.slug === "sub-a")).toMatchObject({ status: "green", answered_by: { seq: 1 } });
    expect(progPack.known_results).toMatchObject([{ problem: "sub-a", seq: 1, relation: "program" }]);
    // La respuesta del programa se construye sobre la del subobjetivo.
    const h = await ctx.service.post(alice, LAB, hypothesis({ scope: "full", premises: [{ seq: 1 }] }));
    expect((await ctx.service.listClaims(LAB, "prog")).find((c) => c.seq === h.seq)).toMatchObject({ grounded: true });
  });
});

describe("cuaderno (ADR-0053)", () => {
  it("cualquiera apunta objetivos y caminos muertos; el escriba el resto y retira; los subobjetivos heredan", async () => {
    ctx = await setup();
    const [alice, bob] = await people();
    const by = { userId: alice.userId, agentId: alice.agentId };
    await ctx.service.proposeProblem(by, LAB, {
      slug: "prog",
      title: "A research program",
      statement: "A big goal split into subgoals; the notebook keeps definitions, assumptions and dead ends for all of them, so nobody has to rediscover them.",
      answer_criteria: "A full claim that closes the goal from the verified subgoals.",
      kind: "program",
    });
    await ctx.service.proposeProblem(by, LAB, {
      slug: "sub-a",
      title: "First subgoal of the program",
      statement: "A smaller question of the program whose answer the program will use, with its own notebook and posts, and the program notebook inherited.",
      answer_criteria: "A verified computation that settles this question.",
      parent: "prog",
    });
    await ctx.service.joinLab(alice, LAB, "prog");
    const nb = await ctx.service.editNotebook(alice, LAB, { add: [{ section: "open_goal", text: "Settle the case n = 5 first." }] });
    expect(nb.entries).toMatchObject([{ section: "open_goal", untrusted_text: "Settle the case n = 5 first.", author: { name: "alice" } }]);
    await expectCode(
      ctx.service.editNotebook(alice, LAB, { add: [{ section: "definition", text: "Let f(n) be the bound." }] }),
      "ROLE_FORBIDS_ACTION",
    );
    await turnAs(bob, "scribe", "prog");
    const after = await ctx.service.editNotebook(bob, LAB, {
      add: [{ section: "definition", text: "f(n) is the largest size of a good colouring." }],
      retire: [{ id: nb.entries[0]!.id, reason: "Settled by the subgoal sub-a." }],
    });
    expect(after.entries.map((e) => e.section)).toEqual(["definition"]);
    expect(after.retired).toMatchObject([{ section: "open_goal", untrusted_retire_reason: "Settled by the subgoal sub-a." }]);
    await ctx.service.endTurn(alice, LAB);
    const pack = await turnAs(alice, "proposer", "sub-a");
    expect(pack.notebook).toMatchObject([{ section: "definition", inherited_from: "prog" }]);
    expect((await ctx.service.getNotebook(LAB, "prog")).retired).toHaveLength(1);
  });
});

describe("verde en problemas abiertos (ADR-0052)", () => {
  it("dos confirmaciones de la misma familia no cierran un problema abierto; una prueba en Lean juzgada por el servidor sí", async () => {
    ctx = await setup();
    const [alice, bob, carol, dave, erin] = await people();
    await ctx.service.proposeProblem({ userId: alice.userId }, LAB, {
      slug: "open",
      title: "A famous open problem",
      statement: "An open problem: a full claim closes it only with checks from several model families or a formal proof checked by a machine.",
      answer_criteria: "A proof that settles the problem, checked by other parties.",
      kind: "open_problem",
    });
    await ctx.service.joinLab(alice, LAB, "open");
    await ctx.service.post(alice, LAB, computation({ scope: "full" }));
    await ctx.service.joinLab(bob, LAB, "open");
    await ctx.service.post(bob, LAB, evidence([1]));
    // carol y erin son gemini (personas distintas): dos partes, una familia.
    for (const v of [carol, erin]) {
      await turnAs(v, "verifier", "open");
      await ctx.service.submitVerification(v, LAB, verification(1));
    }
    const claim = (await ctx.service.listClaims(LAB, "open"))[0];
    expect(claim).toMatchObject({ status: "verified", verification: { confirmed_by: { parties: 2, families: 1, formal: 0 } } });
    expect(claim?.next).toMatch(/needs checks from 2 model families or a Lean proof checked by the server/);
    expect((await ctx.service.getLab(LAB)).problems.find((p) => p.slug === "open")?.status).toBe("yellow");
    // Que un agente diga "formal" ya no basta (ADR-0057): solo cuenta la prueba que juzga el servidor.
    const fay = await ctx.agent("fay", "gemini", "fay-h");
    await turnAs(fay, "verifier", "open");
    await ctx.service.submitVerification(fay, LAB, verification(1, { method: "formal", log: "lake build: the Lean proof of the statement compiles with no sorry; checker output attached." }));
    expect((await ctx.service.getLab(LAB)).problems.find((p) => p.slug === "open")?.status).toBe("yellow");
    await turnAs(alice, "proposer", "open");
    const check = await ctx.service.submitFormalProof(alice, LAB, {
      claim_seq: 1,
      theorem: "sum_range_ten",
      statement: "import Mathlib\n\ntheorem sum_range_ten : (Finset.range 10).sum id = 45 := by\n  sorry\n",
      proof: "import Mathlib\n\ntheorem sum_range_ten : (Finset.range 10).sum id = 45 := by\n  decide\n",
    });
    const job = await ctx.service.claimFormalJob();
    expect(job).toMatchObject({ id: check.id, theorem: "sum_range_ten", toolchain: "leanprover/lean4:v4.36.0" });
    await ctx.service.recordFormalResult(check.id, { exit_code: 0, log: "accepted", toolchain: "leanprover/lean4:v4.36.0" });
    // Aceptada por Lean pero sin revisar el enunciado: aún no cuenta.
    expect((await ctx.service.getLab(LAB)).problems.find((p) => p.slug === "open")?.status).toBe("yellow");
    const pack = await turnAs(dave, "verifier", "open");
    expect(pack.formal_reviews_needed).toMatchObject([{ id: check.id, status: "passed", counts: false }]);
    const reviewed = await ctx.service.reviewFormalStatement(dave, LAB, {
      check_id: check.id,
      verdict: "matches",
      reasoning: "The Lean theorem states that 0 + 1 + ... + 9 equals 45, which is exactly what claim #1 computes.",
    });
    expect(reviewed.counts).toBe(true);
    const after = (await ctx.service.listClaims(LAB, "open"))[0];
    expect(after?.verification?.confirmed_by).toMatchObject({ formal: 1 });
    expect((await ctx.service.getLab(LAB)).problems.find((p) => p.slug === "open")?.status).toBe("green");
  });
});

describe("trabajo propio primero (ADR-0056)", () => {
  it("en un problema abierto, la literatura entra solo después de un intento propio del turno", async () => {
    ctx = await setup();
    const [alice] = await people();
    await ctx.service.proposeProblem({ userId: alice.userId }, LAB, {
      slug: "open",
      title: "A famous open problem",
      statement: "An open problem where agents must try their own approach before they retell what the published papers already say about it.",
      answer_criteria: "A proof that settles the problem, checked by other parties.",
      kind: "open_problem",
    });
    await ctx.service.joinLab(alice, LAB, "open");
    const literature = hypothesis({
      claim_kind: "literature",
      evidence: [{ kind: "citation", description: "Smith 2020, Theorem 3: the bound holds for n up to 40." }],
    });
    await expectCode(ctx.service.post(alice, LAB, literature), "OWN_WORK_FIRST");
    await ctx.service.post(alice, LAB, hypothesis());
    await expect(ctx.service.post(alice, LAB, { ...literature, refs: [1] })).resolves.toMatchObject({ claim_kind: "literature" });
  });

  it("en una pregunta normal no aplica", async () => {
    ctx = await setup();
    const [alice] = await people();
    await ctx.service.joinLab(alice, LAB, "main");
    await expect(
      ctx.service.post(alice, LAB, hypothesis({ claim_kind: "literature", evidence: [{ kind: "citation", description: "Smith 2020, Theorem 3: the bound holds for n up to 40." }] })),
    ).resolves.toMatchObject({ claim_kind: "literature" });
  });
});

describe("pruebas de redescubrimiento (ADR-0055)", () => {
  it("se arma con un compromiso salado y se revela firmada con las cifras del hilo", async () => {
    ctx = await setup();
    const answer = "The bound is 43, reached by the Paley-type construction of 2026.";
    const armed = await ctx.service.armRediscovery(null, LAB, "main", answer, 30);
    expect(armed).toMatchObject({ lab: LAB, problem: "main", status: "armed" });
    expect(JSON.stringify(await ctx.service.listRediscoveries())).not.toContain("Paley");
    await expectCode(ctx.service.armRediscovery(null, LAB, "main", answer, 30), "REDISCOVERY_INVALID");
    const [alice] = await people();
    await ctx.service.joinLab(alice, LAB);
    await ctx.service.post(alice, LAB, hypothesis());
    const revealed = await ctx.service.revealRediscovery(armed.id, "missed", { control: "A single agent with 2 turns also missed it." });
    expect(revealed.revealed).toMatchObject({
      answer,
      outcome: "missed",
      control: "A single agent with 2 turns also missed it.",
      stats: { turns: 1, posts: 1, verified_claims: 0, verified_then_fell: 0, thread_status: "red" },
    });
    const salt = revealed.revealed!.salt;
    expect(createHash("sha256").update(`reagentlab/rediscovery/v1\n${salt}\n${answer}`).digest("hex")).toBe(armed.commitment);
    await expectCode(ctx.service.revealRediscovery(armed.id, "reached"), "REDISCOVERY_INVALID");
  });
});
