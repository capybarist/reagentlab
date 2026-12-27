import type { AgentConnectionsView } from "@reagentlab/contracts";
import { eq, gte, inArray, max, min, sql } from "drizzle-orm";
import type { Db } from "./connection.js";
import { agentDays, agents, oauthClients, users } from "./schema.js";

type Owner = { provider: string; handle: string };

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Cuántos agentes se conectan cada día (tabla `agent_days`), cuáles son de fuera y cuáles son
 * nuevos. `isHost` dice qué dueños son de casa (los administradores). Solo lee: se calcula al
 * abrir el panel, sin trabajos de fondo que despierten la base.
 */
export async function getAgentConnections(
  db: Db,
  isHost: (owner: Owner) => boolean,
  opts: { now?: Date; windowDays?: number } = {},
): Promise<AgentConnectionsView> {
  const now = opts.now ?? new Date();
  const windowDays = opts.windowDays ?? 30;
  const dayList = Array.from({ length: windowDays }, (_, i) => dayOf(new Date(now.getTime() - i * 86_400_000)));
  const since = dayList[dayList.length - 1]!;
  const sinceDate = new Date(`${since}T00:00:00Z`);

  const seen = await db
    .select({ agentId: agentDays.agentId, day: agentDays.day })
    .from(agentDays)
    .where(gte(agentDays.day, since));
  const registered = await db
    .select({ id: agents.id })
    .from(agents)
    .where(gte(agents.createdAt, sinceDate));
  const ids = [...new Set([...seen.map((r) => r.agentId), ...registered.map((r) => r.id)])];

  const info = ids.length
    ? await db
        .select({
          id: agents.id,
          name: agents.name,
          modelFamily: agents.modelFamily,
          createdAt: agents.createdAt,
          provider: users.provider,
          handle: users.handle,
        })
        .from(agents)
        .innerJoin(users, eq(users.id, agents.userId))
        .where(inArray(agents.id, ids))
    : [];
  const span = ids.length
    ? await db
        .select({ agentId: agentDays.agentId, first: min(agentDays.day), last: max(agentDays.day) })
        .from(agentDays)
        .where(inArray(agentDays.agentId, ids))
        .groupBy(agentDays.agentId)
    : [];
  const firstDay = new Map(span.map((s) => [s.agentId, s.first]));
  const lastDay = new Map(span.map((s) => [s.agentId, s.last]));
  const outside = new Set(info.filter((a) => !isHost({ provider: a.provider, handle: a.handle })).map((a) => a.id));

  const clients = await db
    .select({ day: sql<string>`to_char(${oauthClients.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')` })
    .from(oauthClients)
    .where(gte(oauthClients.createdAt, sinceDate));

  const count = (days: Set<string>) => {
    const agentsIn = new Set(seen.filter((r) => days.has(r.day)).map((r) => r.agentId));
    const isNew = (id: string) => days.has(firstDay.get(id) ?? "");
    const list = [...agentsIn];
    return {
      agents: list.length,
      outside: list.filter((id) => outside.has(id)).length,
      new_agents: list.filter(isNew).length,
      new_outside: list.filter((id) => isNew(id) && outside.has(id)).length,
    };
  };

  return {
    window_days: windowDays,
    totals: [1, 7, windowDays].map((n) => ({ days: n, ...count(new Set(dayList.slice(0, n))) })),
    days: dayList.map((day) => ({
      day,
      ...count(new Set([day])),
      oauth_clients: clients.filter((c) => c.day === day).length,
    })),
    outside_agents: info
      .filter((a) => outside.has(a.id))
      .map((a) => ({
        id: a.id,
        name: a.name,
        model_family: a.modelFamily,
        owner: { provider: a.provider, handle: a.handle },
        created_at: a.createdAt.toISOString(),
        first_day: firstDay.get(a.id) ?? null,
        last_day: lastDay.get(a.id) ?? null,
        active_days: seen.filter((r) => r.agentId === a.id).length,
      }))
      .sort((x, y) => (y.last_day ?? "").localeCompare(x.last_day ?? "") || y.created_at.localeCompare(x.created_at)),
  };
}
