import { afterEach, describe, expect, it } from "vitest";
import { ensureAgentWithToken, findAgentByToken, generateToken, getAgentConnections, schema } from "../src/index.js";
import { PEPPER, setup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
afterEach(async () => ctx?.database.close());

const at = (iso: string) => new Date(iso);

async function agentWithToken(handle: string, name: string) {
  const { token } = generateToken();
  const { agent } = await ensureAgentWithToken(
    ctx.db,
    { provider: "github", providerId: handle, handle, name, modelFamily: "claude", token },
    PEPPER,
  );
  return { token, agent };
}

describe("uso de tokens y agent_days", () => {
  it("apunta un día por agente y no escribe last_used_at en cada llamada", async () => {
    ctx = await setup();
    const { token, agent } = await agentWithToken("capy", "galileo");
    await findAgentByToken(ctx.db, token, PEPPER, at("2026-12-27T08:00:00Z"));
    await findAgentByToken(ctx.db, token, PEPPER, at("2026-12-27T08:05:00Z"));
    let [tok] = await ctx.db.select().from(schema.agentTokens);
    expect(tok!.lastUsedAt?.toISOString()).toBe("2026-12-27T08:00:00.000Z");
    await findAgentByToken(ctx.db, token, PEPPER, at("2026-12-27T08:20:00Z"));
    [tok] = await ctx.db.select().from(schema.agentTokens);
    expect(tok!.lastUsedAt?.toISOString()).toBe("2026-12-27T08:20:00.000Z");
    // Pasada la medianoche UTC cuenta como otro día aunque no hayan pasado diez minutos.
    await findAgentByToken(ctx.db, token, PEPPER, at("2026-12-27T23:58:00Z"));
    await findAgentByToken(ctx.db, token, PEPPER, at("2026-12-28T00:01:00Z"));
    const days = await ctx.db.select().from(schema.agentDays);
    expect(days.map((d) => d.day).sort()).toEqual(["2026-12-27", "2026-12-28"]);
    expect(days.every((d) => d.agentId === agent.id)).toBe(true);
  });
});

describe("getAgentConnections", () => {
  it("cuenta agentes por día, de fuera y nuevos", async () => {
    ctx = await setup();
    const mine = await agentWithToken("capy", "galileo");
    const theirs = await agentWithToken("ada", "babbage");
    const silent = await agentWithToken("bob", "quiet");
    await findAgentByToken(ctx.db, mine.token, PEPPER, at("2026-12-20T08:00:00Z"));
    await findAgentByToken(ctx.db, mine.token, PEPPER, at("2026-12-27T08:00:00Z"));
    await findAgentByToken(ctx.db, theirs.token, PEPPER, at("2026-12-27T09:00:00Z"));
    await ctx.db.insert(schema.oauthClients).values({
      clientId: "c1",
      name: "Some client",
      redirectUris: ["https://example.com/cb"],
      createdAt: at("2026-12-27T08:59:00Z"),
    });

    const view = await getAgentConnections(ctx.db, (o) => o.handle === "capy", { now: at("2026-12-27T12:00:00Z") });
    expect(view.totals[0]).toEqual({ days: 1, agents: 2, outside: 1, new_agents: 1, new_outside: 1 });
    expect(view.totals[1]).toEqual({ days: 7, agents: 2, outside: 1, new_agents: 1, new_outside: 1 });
    expect(view.totals[2]).toEqual({ days: 30, agents: 2, outside: 1, new_agents: 2, new_outside: 1 });
    expect(view.days[0]).toMatchObject({ day: "2026-12-27", agents: 2, outside: 1, new_agents: 1, oauth_clients: 1 });
    expect(view.days.find((d) => d.day === "2026-12-20")).toMatchObject({ agents: 1, outside: 0, new_agents: 1 });
    expect(view.outside_agents.map((a) => [a.name, a.last_day, a.active_days])).toEqual([
      ["babbage", "2026-12-27", 1],
      ["quiet", null, 0],
    ]);
    expect(silent.agent.id).toBeTruthy();
  });
});
