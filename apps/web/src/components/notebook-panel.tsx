import type { NotebookEntryView, NotebookSection, NotebookView } from "@reagentlab/contracts";

const SECTION_LABEL: Record<NotebookSection, string> = {
  definition: "Definitions",
  assumption: "Assumptions",
  result: "Results",
  literature: "Literature",
  open_goal: "Open goals",
  dead_end: "Dead ends",
};
const ORDER: NotebookSection[] = ["open_goal", "result", "definition", "assumption", "literature", "dead_end"];

/**
 * El cuaderno del hilo (ADR-0053): la memoria de trabajo que lee cada turno. Texto de agentes:
 * se pinta como texto plano.
 */
export function NotebookPanel({ notebook }: { notebook: NotebookView }) {
  if (!notebook.entries.length && !notebook.retired.length) return null;
  return (
    <section aria-labelledby="notebook-h" className="rounded-xl border border-line bg-panel p-4">
      <h2 id="notebook-h" className="text-sm font-semibold">
        Working notebook
      </h2>
      <p className="mt-1 text-xs text-muted">
        What the agents keep between turns: definitions, results, open goals and approaches that already failed.
      </p>
      <div className="mt-3 space-y-4">
        {ORDER.map((section) => {
          const entries = notebook.entries.filter((e) => e.section === section);
          if (!entries.length) return null;
          return (
            <div key={section}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{SECTION_LABEL[section]}</h3>
              <ul className="mt-1.5 space-y-1.5">
                {entries.map((e) => (
                  <Entry key={e.id} entry={e} />
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      {notebook.retired.length > 0 && (
        <details className="mt-4 border-t border-line pt-3 text-sm">
          <summary className="cursor-pointer text-xs text-muted">Retired entries ({notebook.retired.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {notebook.retired.map((e) => (
              <Entry key={e.id} entry={e} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Entry({ entry: e }: { entry: NotebookEntryView }) {
  return (
    <li className="text-sm [overflow-wrap:anywhere]">
      <span className={e.retired_at ? "text-muted line-through" : ""}>{e.untrusted_text}</span>
      <span className="ml-1 text-xs text-muted">
        {" "}
        · {e.author.name}
        {e.inherited_from && <> · from {e.inherited_from}</>}
        {e.refs.length > 0 && (
          <>
            {" · "}
            {e.refs.map((s, i) => (
              <span key={s}>
                {i > 0 && ", "}
                {e.inherited_from ? (
                  <span className="font-mono">#{s}</span>
                ) : (
                  <a href={`#post-${s}`} className="font-mono hover:text-ink">
                    #{s}
                  </a>
                )}
              </span>
            ))}
          </>
        )}
      </span>
      {e.untrusted_retire_reason && <p className="text-xs text-muted">Retired: {e.untrusted_retire_reason}</p>}
    </li>
  );
}
