import type { LabService, Sandbox } from "@reagentlab/core";

/**
 * Trabajos periódicos de la API. En el servidor los programa pg-boss (worker.ts); en Vercel,
 * Vercel Cron llama a `/internal/cron/:job` (ADR-0049). Cada uno es idempotente: correr de más
 * o con retraso no rompe nada.
 */

export interface JobContext {
  /** Sandbox del host (ADR-0033); sin él no se reproduce nada. */
  sandbox?: Sandbox;
}

export const JOBS = {
  "expire-turns": (s: LabService) => s.expireTurns(),
  "run-polls": (s: LabService) => s.runPolls(),
  "lab-lifecycle": (s: LabService) => s.runLabLifecycle(),
  "reveal-canaries": (s: LabService) => s.revealDueCanaries(),
  "host-reproductions": (s: LabService, ctx: JobContext) => (ctx.sandbox ? s.runHostReproductions(ctx.sandbox) : 0),
  "arena-rounds": (s: LabService) => s.runArena(),
} as const;

export type JobName = keyof typeof JOBS;

export function isJobName(name: string): name is JobName {
  return Object.hasOwn(JOBS, name);
}
