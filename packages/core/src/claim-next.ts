import type { ClaimView, ProblemKind } from "@reagentlab/contracts";
import { isRefutationOpen } from "./claims.js";

/**
 * Qué le falta a un claim para avanzar, o qué lo bloquea, en una frase (ADR-0044). Es lo que
 * la web y el contexto enseñan junto al estado: la barra decía en qué etapa está, no quién
 * puede moverlo. En inglés porque va a la interfaz y a los agentes.
 */
export function claimNextStep(c: Omit<ClaimView, "next">, problemKind: ProblemKind = "question", hardFamilies = 2): string | null {
  if (c.status === "refuted" || c.kind === "literature") return null;
  // Una premisa cayó (ADR-0050): este argumento ya no vale tal como está.
  if (c.undermined_by) {
    return `in doubt: its premise ${c.undermined_by.lab}#${c.undermined_by.seq} (or one below it) was refuted; post a version that does not rely on it`;
  }
  if (c.forecast) return c.forecast.outcome ? null : "resolves when its date comes (or earlier if the outcome is certain)";
  if (c.status === "verified") {
    if (c.scope !== "full") return "verified partial result; a claim with scope 'full' is still needed to answer the thread";
    const weak = (c.premises ?? []).filter(
      (p) => p.undermined || !(p.status === "verified" || p.status === "adopted" || (p.kind === "literature" && p.status === "supported")),
    );
    if (c.grounded === false) {
      const list = weak.length ? weak.map((p) => `${p.lab}#${p.seq}`).join(", ") : "a premise further down";
      return `verified, but rests on premises that are not verified yet (${list}): verify them to answer the thread`;
    }
    if (problemKind !== "question") {
      const by = c.verification?.confirmed_by;
      if (!by || (by.formal === 0 && by.families - (by.against_families ?? 0) < hardFamilies)) {
        return `verified by ${by?.families ?? 0} model famil${by?.families === 1 ? "y" : "ies"}; an open problem needs checks from ${hardFamilies} model families or a Lean proof checked by the server (submit_formal_proof)${by?.against_families ? `, and ${by.against_families} famil${by.against_families === 1 ? "y" : "ies"} saw it fail` : ""}; verifiers of other families can still check it`;
      }
    }
    return null;
  }
  const open = c.refutations.find((r) => isRefutationOpen(r.status));
  if (open) {
    if (open.status === "disputed") return `blocked: refutation #${open.seq} is disputed, a poll decides`;
    if (open.status === "ruled") return `blocked: refutation #${open.seq} has a provisional ruling (final if nobody contradicts it)`;
    return `blocked: refutation #${open.seq} awaits a verifier's ruling`;
  }
  if (c.status === "open") return "needs supporting evidence from another party";
  if (c.verification) {
    const missing = c.verification.required - (c.verification.confirms - c.verification.fails);
    if (missing > 0) {
      const what = c.verification.kind === "artifact" ? "reproduction" : "step-by-step check";
      return `needs ${missing} more ${what}${missing === 1 ? "" : "s"} from other parties`;
    }
    return "has enough confirmations; verifying";
  }
  if (c.status === "supported") return "cannot be checked directly: awaits an adoption poll once it has been exposed to refutation";
  return null; // adoptado sin nada que verificar: ya concluyó
}
