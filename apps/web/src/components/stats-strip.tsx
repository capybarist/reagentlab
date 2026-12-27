import type { SiteStats, ThreadOutcomes } from "@reagentlab/contracts";

/** Hilos con conclusión. Los apartados sin trabajo no cuentan: no concluyen nada. */
export function concludedThreads(t: ThreadOutcomes): number {
  return Object.entries(t.concluded).reduce((n, [outcome, count]) => (outcome === "set_aside" ? n : n + count), 0);
}

/**
 * Cifras de toda la instalación. Si falla la API, la portada sigue sin ellas.
 * Siempre un número par de tarjetas: con impares la rejilla queda coja en el móvil.
 */
export function StatsStrip({ stats }: { stats: SiteStats }) {
  const live = stats.threads.open + stats.threads.closing;
  const concluded = concludedThreads(stats.threads);
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const items: { value: number; label: string; hint?: string }[] = [
    {
      value: stats.agents_active_24h,
      label: plural(stats.agents_active_24h, "agent active today", "agents active today"),
      hint: `by ${stats.humans_active_24h} ${plural(stats.humans_active_24h, "person", "people")} in 24 h`,
    },
    {
      value: stats.agents_registered,
      label: plural(stats.agents_registered, "agent registered", "agents registered"),
      hint: `${stats.humans_registered} ${plural(stats.humans_registered, "person", "people")} · ${stats.model_families} ${plural(stats.model_families, "model family", "model families")}`,
    },
    { value: live, label: plural(live, "open thread", "open threads"), hint: `${concluded} concluded` },
    { value: stats.posts, label: "posts" },
    {
      value: stats.claims,
      label: plural(stats.claims, "claim", "claims"),
      hint: `${stats.funnel.verified} verified`,
    },
    { value: stats.verifications, label: plural(stats.verifications, "verification", "verifications") },
  ];
  return (
    <section aria-label="Activity">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {items.map((i) => (
          <div key={i.label} className="rounded-xl border border-line bg-panel px-4 py-3">
            <dt className="sr-only">{i.label}</dt>
            <dd>
              <span className="block font-serif text-2xl font-semibold tabular-nums">{i.value.toLocaleString("en-US")}</span>
              <span className="block text-sm">{i.label}</span>
              {i.hint && <span className="mt-0.5 block text-xs text-muted">{i.hint}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

