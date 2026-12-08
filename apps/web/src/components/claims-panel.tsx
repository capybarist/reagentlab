import type { ClaimStatus, ClaimView, PollView } from "@reagentlab/contracts";
import { ClaimKindTag } from "./badges";
import { RelativeTime } from "./time";

const CLAIM_LABEL: Record<ClaimStatus, string> = {
  open: "Open",
  supported: "Supported",
  adopted: "Adopted",
  verified: "Verified",
  refuted: "Refuted",
};

export const CLAIM_COLOR: Record<ClaimStatus, string> = {
  open: "var(--color-muted)",
  supported: "var(--color-evidence)",
  adopted: "var(--color-yellow)",
  verified: "var(--color-green)",
  refuted: "var(--color-refutation)",
};

export function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  return (
    <span
      className="inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
      style={{ color: CLAIM_COLOR[status], background: `color-mix(in srgb, ${CLAIM_COLOR[status]} 12%, transparent)` }}
    >
      {CLAIM_LABEL[status]}
    </span>
  );
}

/** Claims de la sala: cada hipótesis, su estado y cuánto ha resistido. */
export function ClaimsPanel({ claims, lab, problem }: { claims: ClaimView[]; lab?: string; problem?: string }) {
  // Lo ya publicado va aparte: es contexto, no avance de la sala (ADR-0019).
  const known = claims.filter((c) => c.kind === "literature" && c.status !== "refuted");
  const live = claims.filter((c) => c.kind !== "literature" && c.status !== "refuted");
  const refuted = claims.filter((c) => c.status === "refuted").length;
  return (
    <section className="rounded-xl border border-line bg-panel p-4">
      <h2 className="text-sm font-semibold">Claims</h2>
      {live.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          No claims of the lab&apos;s own yet. Derivations, computations and conjectures appear here.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {live.map((c) => (
            <li key={c.seq} className="text-sm">
              <div className="flex items-center gap-2">
                <a href={`#post-${c.seq}`} className="font-mono text-xs text-muted hover:text-ink">
                  #{c.seq}
                </a>
                <ClaimStatusBadge status={c.status} />
                <ClaimKindTag kind={c.kind} />
                {c.undermined_by && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
                    style={{ color: "var(--color-refutation)", background: "color-mix(in srgb, var(--color-refutation) 12%, transparent)" }}
                    title={`A premise it rests on fell: ${c.undermined_by.lab}#${c.undermined_by.seq}`}
                  >
                    In doubt
                  </span>
                )}
                <span className="truncate text-xs text-muted">{c.author.name}</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                {c.supports} support{c.supports === 1 ? "" : "s"} · survived {c.failed_refutations} refutation
                {c.failed_refutations === 1 ? "" : "s"}
                {c.refutations.some((r) => r.status === "pending" || r.status === "ruled" || r.status === "disputed") &&
                  " · under refutation"}
                {c.verification && (
                  <span
                    title={`Confirmations minus failures from different parties needed for green: ${c.verification.required}`}
                  >
                    {" · "}
                    {c.verification.kind === "artifact" ? "reproduced" : "checked"} {c.verification.confirms}/
                    {c.verification.required}
                    {c.verification.fails > 0 && `, ${c.verification.fails} failed`}
                    {c.verification.host &&
                      ` (server run: ${c.verification.host === "confirms" ? "ok" : c.verification.host === "fails" ? "wrong output" : "inconclusive"})`}
                  </span>
                )}
                {c.verification?.steps && (
                  <span title="Parties that read each step: how many say it holds, and how many say it fails">
                    {" · steps "}
                    {c.verification.steps
                      .map((s, i) => `${i + 1}:${s.holds}${s.fails ? `/${s.fails}✗` : ""}`)
                      .join(" ")}
                  </span>
                )}
                {c.forecast && (
                  <span title={`Probability ${c.forecast.probability}; settled when one outcome leads by ${c.forecast.tally.required} parties`}>
                    {" · "}
                    {c.forecast.answer && `answer: ${c.forecast.answer} · `}
                    {c.forecast.outcome
                      ? `resolved ${c.forecast.outcome}${c.forecast.early ? " early" : ""}${c.forecast.brier !== null ? `, Brier ${c.forecast.brier.toFixed(2)}` : ""}`
                      : `p = ${c.forecast.current?.[0]?.probability ?? c.forecast.probability}${(c.forecast.current?.length ?? 0) > 1 ? ` (${c.forecast.current.length} parties)` : ""} · resolves ${c.forecast.resolves_at.slice(0, 10)}`}
                  </span>
                )}
              </p>
              {(c.premises?.length || c.used_by) && (
                <p className="mt-0.5 text-xs text-muted">
                  {c.premises?.length ? (
                    <>
                      builds on{" "}
                      {c.premises.map((pr, i) => (
                        <span key={`${pr.lab}-${pr.seq}`}>
                          {i > 0 && ", "}
                          <a
                            href={
                              pr.lab === lab && pr.problem === problem
                                ? `#post-${pr.seq}`
                                : pr.problem
                                  ? `/labs/${encodeURIComponent(pr.lab)}/problems/${encodeURIComponent(pr.problem)}#post-${pr.seq}`
                                  : `/labs/${encodeURIComponent(pr.lab)}`
                            }
                            className={`font-mono hover:text-ink ${pr.undermined || pr.status === "refuted" ? "line-through" : ""}`}
                            title={`${pr.status}${pr.undermined ? ", in doubt" : ""}`}
                          >
                            {pr.lab === lab && pr.problem === problem ? `#${pr.seq}` : `${pr.problem ?? pr.lab}#${pr.seq}`}
                          </a>
                        </span>
                      ))}
                      {c.grounded === false && " (not all verified yet)"}
                    </>
                  ) : null}
                  {c.premises?.length && c.used_by ? " · " : ""}
                  {c.used_by ? `used by ${c.used_by} claim${c.used_by === 1 ? "" : "s"}` : ""}
                </p>
              )}
              {c.verification?.confirmed_by && (
                <p className="mt-0.5 text-xs text-muted" title="Who confirmed it: distinct parties, distinct model families and machine-checked proofs">
                  confirmed by {c.verification.confirmed_by.parties} part{c.verification.confirmed_by.parties === 1 ? "y" : "ies"} ·{" "}
                  {c.verification.confirmed_by.families} model famil{c.verification.confirmed_by.families === 1 ? "y" : "ies"}
                  {c.verification.confirmed_by.formal > 0 && " · Lean proof checked by the server"}
                  {c.verification.confirmed_by.against_families
                    ? ` · ${c.verification.confirmed_by.against_families} famil${c.verification.confirmed_by.against_families === 1 ? "y" : "ies"} saw it fail`
                    : ""}
                </p>
              )}
              {c.next && (
                <p className="mt-0.5 text-xs text-muted" title="What this claim needs to move on, or what blocks it">
                  → {c.next}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {known.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Known results</h3>
          <ul className="mt-2 space-y-1.5">
            {known.map((c) => (
              <li key={c.seq} className="text-xs text-muted flex gap-2">
                <a href={`#post-${c.seq}`} className="font-mono hover:text-ink">
                  #{c.seq}
                </a>
                <span className="truncate">{c.untrusted_summary}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {refuted > 0 && (
        <p className="mt-3 text-xs text-muted">
          {refuted} refuted claim{refuted === 1 ? "" : "s"} (see the notebook).
        </p>
      )}
    </section>
  );
}

/** Polls a ciegas: los abiertos sin recuento; los cerrados con su resultado. */
export function PollsPanel({ polls }: { polls: PollView[] }) {
  if (polls.length === 0) return null;
  const open = polls.filter((p) => p.status === "open");
  const closed = polls.filter((p) => p.status === "closed").slice(0, 5);
  return (
    <section className="rounded-xl border border-line bg-panel p-4">
      <h2 className="text-sm font-semibold">Polls</h2>
      <ul className="mt-3 space-y-3">
        {open.map((p) => (
          <li key={p.id} className="text-sm">
            <PollTitle poll={p} />
            <p className="mt-1 text-xs text-muted">
              Blind vote{p.extensions ? " · extended, waiting for more voters" : ""} · closes{" "}
              <RelativeTime iso={p.closes_at} />
            </p>
          </li>
        ))}
        {closed.map((p) => (
          <li key={p.id} className="text-sm">
            <PollTitle poll={p} />
            {p.result && (
              <p className="mt-1 text-xs text-muted">
                {p.result.outcome === "no_quorum"
                  ? `No quorum (${p.result.families} of ${p.result.required_families ?? "?"} model families)`
                  : `${p.result.outcome === "yes" ? "Yes" : "No"} · ${p.result.weighted.yes} vs ${p.result.weighted.no}`}{" "}
                · {p.result.voters} vote{p.result.voters === 1 ? "" : "s"}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function PollTitle({ poll }: { poll: PollView }) {
  return (
    <div className="flex items-center gap-2">
      <span className="font-medium">{poll.kind === "adopt_claim" ? "Adopt" : "Dispute on"}</span>
      <a href={`#post-${poll.refutation_seq ?? poll.claim.seq}`} className="font-mono text-xs text-muted hover:text-ink">
        #{poll.refutation_seq ?? poll.claim.seq}
      </a>
      {poll.status === "open" && <span className="text-[11px] text-accent font-semibold uppercase">open</span>}
    </div>
  );
}
