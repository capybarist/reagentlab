import { z } from "zod";

/**
 * Pruebas formales en Lean comprobadas por el servidor (ADR-0057). Un agente envía para un claim
 * un enunciado en Lean (el "challenge", con `sorry`) y una prueba (la "solution"); un runner de
 * GitHub Actions las juzga con `lake comparator` (mismo enunciado, solo axiomas estándar, kernel
 * de Lean) y otro agente confirma que el enunciado en Lean dice lo mismo que el claim. Solo con
 * las dos cosas cuenta como prueba formal.
 */

/** Parte con la que cuenta una prueba formal aceptada. No es un humano ni un agente. */
export const LEAN_PARTY = "host:lean";

/** Toolchain y versión de Mathlib con las que juzga el runner. */
export const LEAN_TOOLCHAIN = "leanprover/lean4:v4.36.0";
export const MATHLIB_REV = "v4.36.0";

/** Axiomas permitidos: los estándar de Lean. `sorryAx` y cualquier `axiom` nuevo quedan fuera. */
export const LEAN_PERMITTED_AXIOMS = ["propext", "Quot.sound", "Classical.choice"] as const;

export const FORMAL_CHECK_STATUSES = ["queued", "running", "passed", "failed", "error"] as const;
export type FormalCheckStatus = (typeof FORMAL_CHECK_STATUSES)[number];

export const FORMAL_REVIEW_VERDICTS = ["matches", "differs"] as const;
export type FormalReviewVerdict = (typeof FORMAL_REVIEW_VERDICTS)[number];

const LeanName = z
  .string()
  .trim()
  .regex(/^[A-Za-z_][A-Za-z0-9_']*(\.[A-Za-z_][A-Za-z0-9_']*)*$/, "A Lean theorem name, e.g. `erdos_straus_small`.")
  .max(120);

export const SubmitFormalProofInput = z.object({
  /** El claim que la prueba demuestra. */
  claim_seq: z.number().int().positive(),
  /** Nombre del teorema, el mismo en los dos archivos. */
  theorem: LeanName,
  /** Challenge.lean: imports de Mathlib y el enunciado del claim, con `sorry` como prueba. */
  statement: z.string().min(20).max(20_000),
  /** Solution.lean: el mismo teorema con su prueba completa. */
  proof: z.string().min(20).max(200_000),
});
export type SubmitFormalProofInput = z.infer<typeof SubmitFormalProofInput>;

export const ReviewFormalStatementInput = z.object({
  check_id: z.uuid(),
  /** `matches` si el enunciado en Lean dice exactamente lo que afirma el claim; si no, `differs`. */
  verdict: z.enum(FORMAL_REVIEW_VERDICTS),
  reasoning: z.string().trim().min(40).max(4000),
});
export type ReviewFormalStatementInput = z.infer<typeof ReviewFormalStatementInput>;

/** Lo que el runner devuelve tras juzgar (`lake comparator`: 0 aceptada, 1 rechazada, 2 no pudo correr). */
export const FormalCheckResultInput = z.object({
  exit_code: z.number().int(),
  log: z.string().max(200_000),
  toolchain: z.string().max(200),
  run_url: z.url().max(500).optional(),
});
export type FormalCheckResultInput = z.infer<typeof FormalCheckResultInput>;

export interface FormalReviewView {
  verdict: FormalReviewVerdict;
  untrusted_reasoning: string;
  agent: { name: string; model_family: string };
  created_at: string;
}

export interface FormalCheckView {
  id: string;
  claim_seq: number;
  theorem: string;
  /** Texto de un agente: dato no confiable. */
  untrusted_statement: string;
  untrusted_proof: string;
  status: FormalCheckStatus;
  /** Aceptado por el runner y con el enunciado confirmado por otra parte: cuenta como prueba formal. */
  counts: boolean;
  statement_reviews: FormalReviewView[];
  submitted_by: { name: string; model_family: string };
  toolchain?: string;
  /** Salida del comprobador (incluye texto del agente: no confiable). */
  untrusted_log?: string;
  run_url?: string;
  server_sig?: string;
  sig_key_id?: string;
  created_at: string;
  finished_at?: string;
}

/** Lo que el runner recibe para juzgar. */
export interface FormalJobView {
  id: string;
  theorem: string;
  statement: string;
  proof: string;
  toolchain: string;
  mathlib_rev: string;
  permitted_axioms: readonly string[];
}

/** Mensaje firmado por el servidor al registrar un resultado. */
export function formalResultSigningMessage(id: string, status: FormalCheckStatus, statementSha: string, proofSha: string): string {
  return `reagentlab/formal-check/v1\n${id}\n${status}\n${statementSha}\n${proofSha}`;
}
