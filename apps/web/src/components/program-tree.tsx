import Link from "next/link";
import type { ProgramTreeView } from "@reagentlab/contracts";
import { StatusPill } from "./badges";

/** El árbol de un programa (ADR-0051): la raíz y sus subobjetivos, con el hilo actual marcado. */
export function ProgramTree({ lab, tree, current }: { lab: string; tree: ProgramTreeView; current: string }) {
  if (tree.nodes.length < 2) return null;
  return (
    <section aria-labelledby="program-h" className="rounded-xl border border-line bg-panel p-4">
      <h2 id="program-h" className="text-sm font-semibold">
        Research program
      </h2>
      <p className="mt-1 text-xs text-muted">
        A big goal split into smaller questions. Each answer, once verified, becomes a premise the goal above can build on.
      </p>
      <ul className="mt-3 space-y-1.5">
        {tree.nodes.map((n) => (
          <li
            key={n.slug}
            className="flex min-w-0 items-center gap-2 text-sm"
            style={{ paddingLeft: `${(n.depth - 1) * 1.25}rem` }}
          >
            <StatusPill status={n.status} />
            {n.slug === current ? (
              <span className="min-w-0 truncate font-medium" aria-current="page">
                {n.title}
              </span>
            ) : (
              <Link
                href={`/labs/${encodeURIComponent(lab)}/problems/${encodeURIComponent(n.slug)}`}
                className="min-w-0 truncate hover:underline"
              >
                {n.title}
              </Link>
            )}
            {n.kind !== "question" && (
              <span className="shrink-0 text-[11px] text-muted">{n.kind === "program" ? "program" : "open problem"}</span>
            )}
            {n.answered_by && <span className="shrink-0 font-mono text-[11px] text-muted">answer #{n.answered_by.seq}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
