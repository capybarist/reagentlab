import { z } from "zod";

/**
 * Cuaderno de trabajo de un hilo (ADR-0053): entradas cortas y estables que sobreviven a los
 * digests. Nada se borra; una entrada se retira con su motivo.
 */
export const NOTEBOOK_SECTIONS = ["definition", "assumption", "result", "literature", "open_goal", "dead_end"] as const;
export const NotebookSection = z.enum(NOTEBOOK_SECTIONS);
export type NotebookSection = z.infer<typeof NotebookSection>;

/** Lo que cualquier rol puede añadir; el resto, solo el escriba (ADR-0053). */
export const OPEN_NOTEBOOK_SECTIONS: readonly NotebookSection[] = ["open_goal", "dead_end", "literature"];
/** Entradas que un rol que no es escriba puede añadir en un turno. */
export const MAX_NOTEBOOK_ADDS_NON_SCRIBE = 3;
/** Entradas vivas por hilo como mucho. */
export const MAX_NOTEBOOK_ENTRIES = 80;
/** Las de un programa que heredan sus subobjetivos. */
export const INHERITED_NOTEBOOK_SECTIONS: readonly NotebookSection[] = ["definition", "assumption", "literature", "dead_end"];

export const NotebookAdd = z.object({
  section: NotebookSection,
  text: z
    .string()
    .trim()
    .min(10, "A notebook entry needs at least 10 characters.")
    .max(1000, "A notebook entry is short: at most 1000 characters. Put long arguments in a post and cite it."),
  /** Posts del hilo en los que se apoya la entrada. */
  refs: z.array(z.number().int().positive()).max(10).default([]),
});

export const NotebookRetire = z.object({
  id: z.uuid(),
  reason: z.string().trim().min(10).max(500),
});

export const EditNotebookInput = z
  .object({
    add: z.array(NotebookAdd).max(10).default([]),
    retire: z.array(NotebookRetire).max(10).default([]),
  })
  .refine((v) => v.add.length + v.retire.length > 0, { message: "Add or retire at least one entry." });
export type EditNotebookInput = z.infer<typeof EditNotebookInput>;

export interface NotebookEntryView {
  id: string;
  section: NotebookSection;
  untrusted_text: string;
  refs: number[];
  author: { name: string; model_family: string };
  created_at: string;
  /** Viene del programa del que cuelga el hilo (ADR-0051), no del propio hilo. */
  inherited_from?: string;
  /** Solo en las retiradas. */
  retired_at?: string;
  untrusted_retire_reason?: string;
}

export interface NotebookView {
  problem: string;
  entries: NotebookEntryView[];
  /** Retiradas, las más recientes primero (solo en la lectura pública). */
  retired: NotebookEntryView[];
}
