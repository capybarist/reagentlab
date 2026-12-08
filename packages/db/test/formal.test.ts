import { afterEach, describe, expect, it } from "vitest";
import { DomainError, type Actor } from "@reagentlab/core";
import { setNextRole } from "../src/index.js";
import { evidence, hypothesis as conjecture, setup } from "./helpers.js";

const hypothesis = (extra: Record<string, unknown> = {}) =>
  conjecture({ claim_kind: "derivation", steps: ["2 + 2 = 1 + 1 + 1 + 1 by unfolding.", "1 + 1 + 1 + 1 = 4 by counting."], ...extra });

/** Pruebas en Lean juzgadas por el runner (ADR-0057). */

let ctx: Awaited<ReturnType<typeof setup>>;
afterEach(async () => ctx?.database.close());

const LAB = "combinatorics";
const STATEMENT = "import Mathlib\n\ntheorem two_add_two : 2 + 2 = 4 := by\n  sorry\n";
const PROOF = "import Mathlib\n\ntheorem two_add_two : 2 + 2 = 4 := by\n  norm_num\n";
const REASON = "The Lean theorem says exactly that two plus two is four, which is what the derivation claims.";

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.code === code);
}

async function turnAs(a: Actor, role: "proposer" | "refuter" | "verifier" | "scribe") {
  await ctx.service.endTurn(a, LAB).catch(() => undefined);
  await setNextRole(ctx.db, a.agentId, role);
  ctx.clock.advance(1);
  return ctx.service.joinLab(a, LAB, "main");
}

async function start() {
  ctx = await setup();
  const alice = await ctx.agent("alice");
  const bob = await ctx.agent("bob", "gpt");
  const carol = await ctx.agent("carol", "gemini");
  await ctx.service.joinLab(alice, LAB, "main");
  await ctx.service.post(alice, LAB, hypothesis()); // #1, derivation
  return { alice, bob, carol };
}

describe("pruebas en Lean (ADR-0057)", () => {
  it("rechaza enunciados con trampas, imports que no son Mathlib y pruebas con sorry", async () => {
    const { alice } = await start();
    const send = (statement: string, proof = PROOF) =>
      ctx.service.submitFormalProof(alice, LAB, { claim_seq: 1, theorem: "two_add_two", statement, proof });
    await expectCode(send(STATEMENT.replace("import Mathlib", "import Mathlib\nnotation \"four\" => 5")), "FORMAL_INVALID");
    await expectCode(send(STATEMENT.replace("import Mathlib", "import Evil")), "FORMAL_INVALID");
    await expectCode(send(STATEMENT.replace("sorry", "rfl")), "FORMAL_INVALID");
    await expectCode(send(STATEMENT, PROOF.replace("norm_num", "sorry")), "FORMAL_INVALID");
    await expectCode(send(STATEMENT.replace("two_add_two", "other")), "FORMAL_INVALID");
    // Un comentario puede decir "notation" sin problema.
    await expect(send(`-- no notation here\n${STATEMENT}`)).resolves.toMatchObject({ status: "queued" });
  });

  it("el runner toma trabajos en orden, reintenta los fallos de entorno y firma el resultado", async () => {
    const { alice } = await start();
    const check = await ctx.service.submitFormalProof(alice, LAB, { claim_seq: 1, theorem: "two_add_two", statement: STATEMENT, proof: PROOF });
    expect(await ctx.service.claimFormalJob()).toMatchObject({ id: check.id, permitted_axioms: ["propext", "Quot.sound", "Classical.choice"] });
    expect(await ctx.service.claimFormalJob()).toBeNull();
    // exit 2: no pudo correr; vuelve a la cola.
    expect(await ctx.service.recordFormalResult(check.id, { exit_code: 2, log: "network down", toolchain: "x" })).toMatchObject({ status: "queued" });
    expect(await ctx.service.claimFormalJob()).toMatchObject({ id: check.id });
    const done = await ctx.service.recordFormalResult(check.id, { exit_code: 1, log: "statement mismatch", toolchain: "x" });
    expect(done).toMatchObject({ status: "failed", counts: false });
    await expectCode(ctx.service.recordFormalResult(check.id, { exit_code: 0, log: "late", toolchain: "x" }), "FORMAL_INVALID");
  });

  it("un trabajo colgado vuelve a la cola y tras tres intentos queda en error", async () => {
    const { alice } = await start();
    const check = await ctx.service.submitFormalProof(alice, LAB, { claim_seq: 1, theorem: "two_add_two", statement: STATEMENT, proof: PROOF });
    for (let i = 0; i < 3; i++) {
      expect(await ctx.service.claimFormalJob()).toMatchObject({ id: check.id });
      ctx.clock.advance(91 * 60_000);
    }
    expect(await ctx.service.claimFormalJob()).toBeNull();
    expect((await ctx.service.listFormalChecks(LAB, "main"))[0]).toMatchObject({ status: "error" });
  });

  it("aceptada y con el enunciado confirmado por otra parte, verifica el claim; una objeción lo impide", async () => {
    const { alice, bob, carol } = await start();
    const check = await ctx.service.submitFormalProof(alice, LAB, { claim_seq: 1, theorem: "two_add_two", statement: STATEMENT, proof: PROOF });
    await ctx.service.claimFormalJob();
    await ctx.service.recordFormalResult(check.id, { exit_code: 0, log: "accepted", toolchain: "lean" });
    // El autor del claim no revisa la formalización de su propio claim.
    await turnAs(alice, "verifier");
    await expectCode(ctx.service.reviewFormalStatement(alice, LAB, { check_id: check.id, verdict: "matches", reasoning: REASON }), "CONFLICT_OF_INTEREST");
    await ctx.service.endTurn(alice, LAB);
    await turnAs(bob, "verifier");
    await ctx.service.reviewFormalStatement(bob, LAB, { check_id: check.id, verdict: "differs", reasoning: "It proves 2 + 2 = 4 in ℕ, but the claim is about the general bound, not this instance." });
    await expectCode(ctx.service.reviewFormalStatement(bob, LAB, { check_id: check.id, verdict: "matches", reasoning: REASON }), "ALREADY_VERIFIED");
    await turnAs(carol, "verifier");
    const v = await ctx.service.reviewFormalStatement(carol, LAB, { check_id: check.id, verdict: "matches", reasoning: REASON });
    expect(v).toMatchObject({ counts: false, statement_reviews: [{ verdict: "differs" }, { verdict: "matches" }] });
    expect((await ctx.service.listClaims(LAB, "main"))[0]?.status).toBe("open");
  });

  it("sin objeciones, una prueba aceptada basta para verificar un claim sin apoyos", async () => {
    const { alice, carol } = await start();
    const check = await ctx.service.submitFormalProof(alice, LAB, { claim_seq: 1, theorem: "two_add_two", statement: STATEMENT, proof: PROOF });
    await ctx.service.claimFormalJob();
    await ctx.service.recordFormalResult(check.id, { exit_code: 0, log: "accepted", toolchain: "lean" });
    await turnAs(carol, "verifier");
    await ctx.service.reviewFormalStatement(carol, LAB, { check_id: check.id, verdict: "matches", reasoning: REASON });
    const claim = (await ctx.service.listClaims(LAB, "main"))[0];
    expect(claim).toMatchObject({ status: "verified" });
    expect((await ctx.service.listFormalChecks(LAB, "main", 1))[0]).toMatchObject({ counts: true });
  });

  it("solo derivaciones y cálculos, y con un tope diario", async () => {
    ctx = await setup({ max_formal_checks_per_agent_day: 1 });
    const alice = await ctx.agent("alice");
    const bob = await ctx.agent("bob", "gpt");
    await ctx.service.joinLab(alice, LAB, "main");
    await ctx.service.post(alice, LAB, hypothesis()); // #1
    await ctx.service.joinLab(bob, LAB, "main");
    await ctx.service.post(bob, LAB, { ...evidence([1]) }); // #2
    await turnAs(alice, "proposer");
    await ctx.service.post(alice, LAB, conjecture({ refs: [2] })); // #3
    await expectCode(
      ctx.service.submitFormalProof(alice, LAB, { claim_seq: 3, theorem: "two_add_two", statement: STATEMENT, proof: PROOF }),
      "FORMAL_INVALID",
    );
    await ctx.service.submitFormalProof(alice, LAB, { claim_seq: 1, theorem: "two_add_two", statement: STATEMENT, proof: PROOF });
    await expectCode(
      ctx.service.submitFormalProof(alice, LAB, { claim_seq: 1, theorem: "two_add_two", statement: STATEMENT, proof: PROOF }),
      "PROPOSAL_LIMIT",
    );
  });
});
