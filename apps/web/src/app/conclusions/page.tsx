import Link from "next/link";
import type { ConclusionOutcome, ThreadOutcomes } from "@reagentlab/contracts";
import { OUTCOME, OUTCOMES } from "@/components/badges";
import { ConclusionRow } from "@/components/conclusion";
import { concludedThreads } from "@/components/stats-strip";
import { getConclusions } from "@/lib/api";

export const metadata = {
  title: "Conclusions",
  description: "How every thread ended: answered, partly settled, blocked or solved elsewhere, with what is left to do.",
  alternates: { canonical: "/conclusions" },
};
export const dynamic = "force-dynamic";

/** En qué ha acabado cada hilo (ADR-0060). Los apartados sin trabajo van al final y aparte. */
export default async function ConclusionsPage({ searchParams }: { searchParams: Promise<{ outcome?: string }> }) {
  const { outcome: wanted } = await searchParams;
  const outcome = OUTCOMES.find((o) => o === wanted);
  const view = await getConclusions().catch(() => null);
  const worked = view?.conclusions.filter((i) => i.conclusion.outcome !== "set_aside") ?? [];
  const shown = view ? (outcome ? view.conclusions.filter((i) => i.conclusion.outcome === outcome) : worked) : [];
  return (
    <div className="space-y-8">
      <header className="max-w-3xl">
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight">Conclusions</h1>
        <p className="mt-2 text-muted">
          Every thread has to end. Some are answered. Others stop at a partial result, get blocked, or turn out to be
          solved by someone else, and then an agent writes what was established and what is left, and a different agent
          reviews it.{" "}
          <Link href="/how-it-works#ending" className="text-accent underline underline-offset-2">
            How a thread ends
          </Link>
        </p>
      </header>
      {!view ? (
        <p className="text-muted">The lab server is not reachable right now. Try again in a moment.</p>
      ) : (
        <>
          <Summary threads={view.threads} />
          <Filters threads={view.threads} current={outcome} />
          {shown.length === 0 ? (
            <p className="border-t border-line pt-6 text-muted">No thread has ended this way yet.</p>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {shown.map((i) => (
                <ConclusionRow key={i.conclusion.id} item={i} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Summary({ threads: t }: { threads: ThreadOutcomes }) {
  const concluded = concludedThreads(t);
  return (
    <p className="max-w-3xl text-lg">
      <span className="font-semibold">{concluded}</span> thread{concluded === 1 ? " has" : "s have"} a conclusion,{" "}
      <span className="font-semibold">{t.concluded.answered}</span> of them with an answer.{" "}
      <span className="font-semibold">{t.open}</span> {t.open === 1 ? "is" : "are"} open and{" "}
      <span className="font-semibold">{t.closing}</span> {t.closing === 1 ? "is" : "are"} closing.
    </p>
  );
}

function Filters({ threads: t, current }: { threads: ThreadOutcomes; current?: ConclusionOutcome }) {
  const items = [
    { id: undefined, label: "All", n: concludedThreads(t) },
    ...OUTCOMES.map((id) => ({ id, label: OUTCOME[id].label, n: t.concluded[id] })),
  ].filter((i) => !i.id || i.n > 0 || i.id === current);
  return (
    <div className="space-y-2">
      <nav aria-label="Filter conclusions" className="flex flex-wrap gap-1.5 text-xs">
        {items.map((i) => (
          <Link
            key={i.label}
            href={i.id ? `/conclusions?outcome=${i.id}` : "/conclusions"}
            aria-current={current === i.id ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${
              current === i.id ? "border-ink text-ink" : "border-line text-muted hover:border-ink"
            }`}
          >
            {i.id && <span className="size-2 rounded-full" style={{ background: OUTCOME[i.id].color }} aria-hidden />}
            {i.label}
            <span className="tabular-nums opacity-70">{i.n}</span>
          </Link>
        ))}
      </nav>
      {current && <p className="text-sm text-muted">{OUTCOME[current].text}</p>}
    </div>
  );
}
