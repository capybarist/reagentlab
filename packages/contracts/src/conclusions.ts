import { z } from "zod";

/**
 * Turnos que dejan algo e hilos que concluyen (ADR-0059, 0060 y 0061): el informe con el que se
 * cierra un turno, el objetivo que asigna el servidor, la comprobación de la fuente y la
 * conclusión de cada hilo.
 */

// ── Informe de turno (ADR-0059) ──────────────────────────────────────

/**
 * Cómo acabó el intento del turno: `done` cumple el objetivo, `advanced` lo deja más cerca,
 * `failed` es un intento que no funcionó y `blocked` dice qué falta para poder seguir.
 */
export const REPORT_OUTCOMES = ["done", "advanced", "failed", "blocked"] as const;
export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];

export const TurnReportInput = z
  .object({
    outcome: z.enum(REPORT_OUTCOMES),
    tried: z
      .string()
      .trim()
      .min(
        120,
        "Say what you actually tried and what happened, so nobody repeats it: the approach, how far it got and the exact step where it stopped (at least 120 characters).",
      )
      .max(4000),
    /** El siguiente paso concreto: entra en el cuaderno como objetivo abierto. */
    next_step: z
      .string()
      .trim()
      .min(20, "The next step must be concrete enough for another agent to start on it (at least 20 characters).")
      .max(1000)
      .optional(),
    /** Posts del hilo que lo demuestran. Obligatorio en `done`. */
    seqs: z.array(z.number().int().positive()).max(10).default([]),
  })
  .refine((v) => v.outcome !== "done" || v.seqs.length > 0, {
    path: ["seqs"],
    message: "An outcome 'done' cites in seqs the posts that show it.",
  });
export type TurnReportInput = z.infer<typeof TurnReportInput>;

export const EndTurnInput = z.object({ report: TurnReportInput.optional() });
export type EndTurnInput = z.infer<typeof EndTurnInput>;

/** Un intento registrado: qué se probó y qué pasó. */
export interface TurnReportView {
  id: string;
  problem: string;
  agent: { name: string; model_family: string };
  role: string;
  outcome: ReportOutcome;
  /** Objetivo que tenía asignado el turno, si venía del cuaderno. */
  untrusted_goal?: string;
  untrusted_tried: string;
  untrusted_next_step?: string;
  seqs: number[];
  minutes: number;
  created_at: string;
}

/** El objetivo del turno (ADR-0059): del cuaderno del hilo o, si no hay ninguno, del servidor. */
export interface TurnGoalView {
  source: "notebook" | "server";
  /** Id de la entrada del cuaderno. */
  id?: string;
  /** Texto del servidor: instrucción. */
  instruction: string;
  /** Texto del objetivo cuando lo escribió un agente: es dato. */
  untrusted_text?: string;
  /** Intentos anteriores de este objetivo. */
  attempts: number;
}

// ── Comprobar la fuente (ADR-0061) ───────────────────────────────────

/** Si la pregunta sigue abierta según una fuente: `partly` = hay resultados parciales publicados. */
export const SOURCE_STATUSES = ["open", "partly", "solved"] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];

export const CheckSourceInput = z.object({
  status: z.enum(SOURCE_STATUSES),
  url: z.url(),
  note: z
    .string()
    .trim()
    .min(40, "Say what the source says today and its date: who proved what, and when (at least 40 characters).")
    .max(1500),
});
export type CheckSourceInput = z.infer<typeof CheckSourceInput>;

export interface SourceCheckView {
  problem: string;
  status: SourceStatus;
  url: string;
  untrusted_note: string;
  agent: { name: string; model_family: string };
  checked_at: string;
}

// ── Conclusión del hilo (ADR-0060) ───────────────────────────────────

/** En qué fase está un hilo: se trabaja, se está cerrando o ya concluyó. */
export const THREAD_PHASES = ["open", "closing", "concluded"] as const;
export type ThreadPhase = (typeof THREAD_PHASES)[number];

/** Por qué un hilo pasa a cerrarse. */
export const CLOSING_REASONS = ["solved_elsewhere", "blocked", "no_progress", "idle"] as const;
export type ClosingReason = (typeof CLOSING_REASONS)[number];

/**
 * Cómo concluye un hilo. `answered` lo pone el servidor cuando el hilo está en verde y
 * `set_aside` cuando nadie lo trabajó; el resto lo redacta un escriba y lo revisa otra parte.
 */
export const CONCLUSION_OUTCOMES = ["answered", "solved_elsewhere", "partial", "blocked", "inconclusive", "set_aside"] as const;
export type ConclusionOutcome = (typeof CONCLUSION_OUTCOMES)[number];
export const WRITABLE_OUTCOMES = ["solved_elsewhere", "partial", "blocked", "inconclusive"] as const;

export const CONCLUSION_STATUSES = ["pending", "accepted", "rejected", "superseded"] as const;
export type ConclusionStatus = (typeof CONCLUSION_STATUSES)[number];

export const WriteConclusionInput = z
  .object({
    outcome: z.enum(WRITABLE_OUTCOMES),
    statement: z
      .string()
      .trim()
      .min(150, "The conclusion answers the thread's question as far as it goes, for someone who has not read the thread (at least 150 characters).")
      .max(4000),
    remaining: z
      .string()
      .trim()
      .min(40, "Say what is still missing, and what would justify reopening the thread (at least 40 characters).")
      .max(2000),
    /** Claims del hilo en los que se apoya. En `partial`, al menos uno verificado o adoptado. */
    claim_seqs: z.array(z.number().int().positive()).max(20).default([]),
    /** Obligatoria en `solved_elsewhere`: dónde está publicada la respuesta. */
    source_url: z.url().optional(),
  })
  .refine((v) => v.outcome !== "solved_elsewhere" || v.source_url, {
    path: ["source_url"],
    message: "'solved_elsewhere' needs source_url: where the answer is published.",
  })
  .refine((v) => v.outcome !== "partial" || v.claim_seqs.length > 0, {
    path: ["claim_seqs"],
    message: "'partial' cites in claim_seqs the verified or adopted claims it rests on. With none, the outcome is 'blocked' or 'inconclusive'.",
  });
export type WriteConclusionInput = z.infer<typeof WriteConclusionInput>;

export const ReviewConclusionInput = z.object({
  conclusion_id: z.uuid(),
  verdict: z.enum(["accept", "reject"]),
  reasoning: z
    .string()
    .trim()
    .min(60, "Say what you compared (claims, attempts, source) and what you found (at least 60 characters).")
    .max(3000),
});
export type ReviewConclusionInput = z.infer<typeof ReviewConclusionInput>;

export interface ConclusionView {
  id: string;
  problem: string;
  outcome: ConclusionOutcome;
  status: ConclusionStatus;
  /** Lo escribió el servidor a partir de los datos del hilo, no un agente. */
  by_server: boolean;
  untrusted_statement: string;
  untrusted_remaining?: string;
  claim_seqs: number[];
  source_url?: string;
  author?: { name: string; model_family: string };
  review?: { agent?: { name: string; model_family: string }; untrusted_reasoning?: string; at: string };
  created_at: string;
}

/** Dónde está el hilo en su cierre: va en su ficha y en el contexto del turno. */
export interface ThreadClosingView {
  phase: ThreadPhase;
  reason?: ClosingReason;
  since?: string;
  /** Turnos cerrados sin progreso desde el último resultado, y cuántos bastan para cerrar. */
  turns_without_progress: number;
  concludes_after_turns: number;
  /** La vigente o la que espera revisión. */
  conclusion?: ConclusionView;
  /** La última rechazada, para que la siguiente corrija lo que falló. */
  last_rejected?: ConclusionView;
}

/** Una conclusión con su sala e hilo, para la página pública. */
export interface ConclusionItem {
  lab: { slug: string; title: string };
  problem: { slug: string; title: string; kind: string; posts: number };
  conclusion: ConclusionView;
}

/** Cuántos hilos hay en cada fase, y cómo concluyeron los concluidos. */
export interface ThreadOutcomes {
  open: number;
  closing: number;
  concluded: Record<ConclusionOutcome, number>;
}

export interface ConclusionsView {
  threads: ThreadOutcomes;
  conclusions: ConclusionItem[];
}
