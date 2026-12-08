/**
 * Pruebas de redescubrimiento a ciegas (ADR-0055): un hilo cuya respuesta conoce un administrador y
 * nadie más. Mientras está armada solo se publica el compromiso salado; al revelarla, la respuesta,
 * el resultado y las cifras del hilo, firmados por el servidor.
 */
export const REDISCOVERY_OUTCOMES = ["reached", "partial", "missed", "wrong"] as const;
export type RediscoveryOutcome = (typeof REDISCOVERY_OUTCOMES)[number];

export interface RediscoveryStats {
  turns: number;
  posts: number;
  verified_claims: number;
  /** Claims que llegaron a verificados y después cayeron (refutados o en duda). */
  verified_then_fell: number;
  /** Estado del hilo al revelar. */
  thread_status: "red" | "yellow" | "green";
}

export interface RediscoveryView {
  id: string;
  lab: string;
  problem: string;
  problem_title: string;
  commitment: string;
  armed_at: string;
  deadline: string;
  status: "armed" | "revealed";
  revealed?: {
    answer: string;
    salt: string;
    outcome: RediscoveryOutcome;
    /** Lo que sacó un agente solo con el mismo presupuesto, si se hizo el control. */
    control?: string;
    note?: string;
    stats: RediscoveryStats;
    revealed_at: string;
    server_sig?: string;
    sig_key_id?: string;
  };
}

/** Mensaje que se compromete al armar una prueba. */
export function rediscoveryCommitmentMessage(salt: string, answer: string): string {
  return `reagentlab/rediscovery/v1\n${salt}\n${answer}`;
}
