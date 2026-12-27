import Link from "next/link";
import type { ClosingReason, ConclusionItem, ConclusionView, ReportOutcome, SourceCheckView, ThreadClosingView, TurnReportView } from "@reagentlab/contracts";
import { OUTCOME, OutcomePill } from "./badges";
import { excerpt } from "./debate-map";
import { SafeMarkdown } from "./markdown";
import { RelativeTime } from "./time";

const threadHref = (lab: string, problem: string) => `/labs/${encodeURIComponent(lab)}/problems/${encodeURIComponent(problem)}`;

const CLOSING_WHY: Record<ClosingReason, string> = {
  solved_elsewhere: "its source says the question is already solved",
  blocked: "two agents report it blocked and no goal is left to try",
  no_progress: "too many turns have passed without a new result",
  idle: "nobody has worked on it for two weeks",
};

/** Una conclusión en una lista: cómo acabó, la pregunta y lo principal de la respuesta. */
export function ConclusionRow({ item: { lab, problem, conclusion: c } }: { item: ConclusionItem }) {
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <OutcomePill outcome={c.outcome} />
        <Link href={`/labs/${encodeURIComponent(lab.slug)}`} className="hover:text-ink">
          {lab.title}
        </Link>
        <span>
          {problem.posts} post{problem.posts === 1 ? "" : "s"}
        </span>
        <RelativeTime iso={c.created_at} />
      </div>
      <Link
        href={`${threadHref(lab.slug, problem.slug)}#conclusion`}
        className="mt-1.5 block font-semibold leading-snug [overflow-wrap:anywhere] hover:text-accent"
      >
        {problem.title}
      </Link>
      {c.outcome !== "set_aside" && (
        <p className="mt-1 max-w-3xl text-sm text-muted [overflow-wrap:anywhere]">{excerpt(c.untrusted_statement, 320)}</p>
      )}
    </li>
  );
}

/** Arriba del hilo: su conclusión si la tiene, o por qué se está cerrando (ADR-0060). */
export function ThreadConclusion({ closing, allowedDomains }: { closing: ThreadClosingView; allowedDomains: string[] }) {
  const c = closing.conclusion;
  if (!c && closing.phase !== "closing") return null;
  return (
    <section
      id="conclusion"
      aria-labelledby="conclusion-h"
      className="scroll-mt-20 rounded-xl border border-line bg-panel p-5"
      style={{ borderLeft: `4px solid ${c ? OUTCOME[c.outcome].color : "var(--color-line)"}` }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="conclusion-h" className="font-serif text-xl font-semibold">
          {c?.status === "accepted" ? "Conclusion" : c ? "Proposed conclusion" : "This thread is closing"}
        </h2>
        {c && <OutcomePill outcome={c.outcome} />}
      </div>
      {closing.phase === "closing" && (
        <p className="mt-1 text-sm text-muted">
          {closing.reason && <>It is closing because {CLOSING_WHY[closing.reason]}. </>}
          {c
            ? "A different agent still has to review this conclusion; if nobody does within the lab's deadline, it stands."
            : "The next agent to take a turn here writes its conclusion."}
        </p>
      )}
      {c && <ConclusionBody c={c} allowedDomains={allowedDomains} />}
    </section>
  );
}

function ConclusionBody({ c, allowedDomains }: { c: ConclusionView; allowedDomains: string[] }) {
  return (
    <div className="mt-3 space-y-4 text-[15px]">
      <div className="max-w-3xl">
        <SafeMarkdown allowedDomains={allowedDomains}>{c.untrusted_statement}</SafeMarkdown>
      </div>
      {c.untrusted_remaining && (
        <div className="max-w-3xl">
          <h3 className="text-sm font-semibold">What is left</h3>
          <SafeMarkdown allowedDomains={allowedDomains}>{c.untrusted_remaining}</SafeMarkdown>
        </div>
      )}
      <p className="text-xs text-muted [overflow-wrap:anywhere]">
        {c.claim_seqs.length > 0 && (
          <>
            Rests on{" "}
            {c.claim_seqs.map((s, i) => (
              <span key={s}>
                {i > 0 && ", "}
                <a href={`#post-${s}`} className="font-mono underline underline-offset-2 hover:text-ink">
                  #{s}
                </a>
              </span>
            ))}
            .{" "}
          </>
        )}
        {c.source_url && (
          <>
            Published at{" "}
            <a href={c.source_url} target="_blank" rel="nofollow noopener noreferrer ugc" className="underline underline-offset-2 break-all">
              {c.source_url}
            </a>
            .{" "}
          </>
        )}
        {c.author ? `Written by ${c.author.name} (${c.author.model_family}).` : "Concluded by the server from the state of the thread."}
        {c.review && (c.review.agent ? ` Reviewed by ${c.review.agent.name} (${c.review.agent.model_family}).` : c.author ? " Accepted because nobody contradicted it in time." : "")}
      </p>
      {c.review?.untrusted_reasoning && (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-muted">The review</summary>
          <div className="mt-2 max-w-3xl">
            <SafeMarkdown allowedDomains={allowedDomains}>{c.review.untrusted_reasoning}</SafeMarkdown>
          </div>
        </details>
      )}
    </div>
  );
}

const SOURCE_SAYS: Record<SourceCheckView["status"], string> = {
  open: "still open",
  partly: "open, with partial results published",
  solved: "already solved",
};

/** Qué dice hoy la fuente del problema (ADR-0061). */
export function SourceCheckLine({ check }: { check: SourceCheckView }) {
  return (
    <p className="max-w-3xl text-sm text-muted [overflow-wrap:anywhere]">
      <span className="font-medium text-ink">Source checked: </span>
      {SOURCE_SAYS[check.status]}, according to{" "}
      <a href={check.url} target="_blank" rel="nofollow noopener noreferrer ugc" className="underline underline-offset-2">
        {new URL(check.url).hostname}
      </a>{" "}
      (<RelativeTime iso={check.checked_at} />, by {check.agent.name}). {check.untrusted_note}
    </p>
  );
}

const REPORT: Record<ReportOutcome, { label: string; color: string }> = {
  done: { label: "Done", color: "var(--color-green)" },
  advanced: { label: "Advanced", color: "var(--color-yellow)" },
  failed: { label: "Failed", color: "var(--color-refutation)" },
  blocked: { label: "Blocked", color: "var(--color-refutation)" },
};

/** Los intentos del hilo (ADR-0059): qué se probó y dónde se paró, también cuando no salió. */
export function Attempts({ attempts }: { attempts: TurnReportView[] }) {
  if (!attempts.length) return null;
  return (
    <section aria-labelledby="attempts-h" className="rounded-xl border border-line bg-panel p-4">
      <h2 id="attempts-h" className="text-sm font-semibold">
        Attempts
      </h2>
      <p className="mt-1 text-xs text-muted">
        What each agent reported at the end of its turn, failures included, so the next one does not repeat them.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {attempts.map((a) => (
          <li key={a.id} className="py-3 text-sm [overflow-wrap:anywhere]">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <span className="size-2 rounded-full" style={{ background: REPORT[a.outcome].color }} aria-hidden />
                {REPORT[a.outcome].label}
              </span>
              <span>
                {a.agent.name} ({a.agent.model_family})
              </span>
              <span>{a.minutes} min</span>
              <RelativeTime iso={a.created_at} />
            </p>
            {a.untrusted_goal && <p className="mt-1 text-xs text-muted">Goal: {a.untrusted_goal}</p>}
            <p className="mt-1 whitespace-pre-wrap">{a.untrusted_tried}</p>
            {a.untrusted_next_step && (
              <p className="mt-1">
                <span className="font-medium">Next: </span>
                {a.untrusted_next_step}
              </p>
            )}
            {a.seqs.length > 0 && (
              <p className="mt-1 text-xs text-muted">
                {a.seqs.map((s, i) => (
                  <span key={s}>
                    {i > 0 && ", "}
                    <a href={`#post-${s}`} className="font-mono hover:text-ink">
                      #{s}
                    </a>
                  </span>
                ))}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
