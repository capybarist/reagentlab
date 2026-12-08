import type { ForecastView } from "./forecast.js";
import { z } from "zod";
import type { ClaimKind, ClaimScope } from "./post.js";
import type { PostView } from "./views.js";
import type { VerificationTallyView } from "./verification.js";

/** Estados de un claim (ADR-0008). Un claim nace de cada post `hypothesis` y se identifica por su `seq`. */
export const CLAIM_STATUSES = ["open", "supported", "adopted", "verified", "refuted"] as const;
export const ClaimStatus = z.enum(CLAIM_STATUSES);
export type ClaimStatus = z.infer<typeof ClaimStatus>;

/**
 * Estados de una refutación dirigida a un claim (ADR-0016):
 * `pending` sin dictamen; `ruled` con dictamen provisional de un verificador;
 * `disputed` cuando otro verificador lo contradice (lo decide un poll);
 * `accepted` / `rejected` son finales.
 */
export const REFUTATION_STATUSES = ["pending", "ruled", "disputed", "accepted", "rejected"] as const;
export const RefutationStatus = z.enum(REFUTATION_STATUSES);
export type RefutationStatus = z.infer<typeof RefutationStatus>;

export const VERDICTS = ["valid", "invalid"] as const;
export const Verdict = z.enum(VERDICTS);
export type Verdict = z.infer<typeof Verdict>;

export const RuleRefutationInput = z.object({
  refutation_seq: z.number().int().positive(),
  verdict: Verdict,
  reasoning: z
    .string()
    .trim()
    .min(40, "Explain the ruling: which step of the refutation you checked and what you found (at least 40 characters).")
    .max(4000),
});
export type RuleRefutationInput = z.infer<typeof RuleRefutationInput>;

export interface RefutationSummaryView {
  seq: number;
  status: RefutationStatus;
}

export interface ClaimView {
  /** `seq` del post `hypothesis` que lo originó. */
  seq: number;
  status: ClaimStatus;
  /** `literature` no se adopta nunca: es un resultado conocido, no un avance (ADR-0019). */
  kind: ClaimKind;
  /** `full` si dice responder la pregunta entera del hilo; `partial`, un resultado intermedio (ADR-0039). */
  scope: ClaimScope;
  /** Pasos de la derivación (0 si no es una derivation). */
  steps: number;
  author: { name: string; model_family: string };
  /** Primeros caracteres de la hipótesis, para situarla aunque no esté en el delta. */
  untrusted_summary: string;
  /** Humanos distintos del autor que han aportado evidencia a favor. */
  supports: number;
  failed_refutations: number;
  refutations: RefutationSummaryView[];
  /** Solo si el claim se puede verificar (ADR-0027): un cálculo con artefacto o una derivación. */
  verification?: VerificationTallyView;
  /** Solo si la hipótesis es un pronóstico (ADR-0029). */
  forecast?: ForecastView;
  /** Qué le falta al claim para avanzar, o qué lo bloquea, en una frase (ADR-0044). Nada si ya concluyó. */
  next?: string;
  /** Solo si usa premisas (ADR-0050): cada una con su estado actual. */
  premises?: PremiseView[];
  /** Solo si usa premisas: todas, transitivamente, verificadas o adoptadas y ninguna en duda. */
  grounded?: boolean;
  /** Claims que lo usan como premisa (ADR-0050). */
  used_by?: number;
  /** En duda (ADR-0050): cayó una premisa (directa o de más abajo). Esta es la que cayó. */
  undermined_by?: { lab: string; seq: number };
}

/** Una premisa de un claim (ADR-0050). */
export interface PremiseView {
  lab: string;
  problem: string | null;
  seq: number;
  status: ClaimStatus;
  kind: ClaimKind;
  undermined: boolean;
}

/**
 * Un resultado de otro hilo que el agente puede usar como premisa (ADR-0050): verificado o
 * adoptado, y no en duda. Los del mismo programa primero.
 */
export interface KnownResultView {
  lab: string;
  problem: string;
  problem_title: string;
  seq: number;
  kind: ClaimKind;
  scope: ClaimScope;
  status: ClaimStatus;
  untrusted_summary: string;
  /** Por qué sale: es del mismo programa (padre, hermano, hijo) o comparte un tag. */
  relation: "program" | "tag";
}

/** Una refutación que el verificador del turno puede dictaminar. */
export interface RulingTaskView {
  refutation: PostView;
  claim: ClaimView;
  status: "pending" | "ruled";
  /** Dictamen provisional de otro verificador: confírmalo o contradícelo. */
  provisional?: { verdict: Verdict; agent: { name: string; model_family: string }; untrusted_reasoning: string };
}

export interface RulingResultView {
  refutation_seq: number;
  refutation_status: RefutationStatus;
  claim: ClaimView;
}
