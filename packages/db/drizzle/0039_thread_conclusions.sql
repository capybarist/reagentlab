-- ADR-0059 a 0061: informes de turno con objetivo asignado, comprobación de la fuente y conclusión de cada hilo. Solo añade.
CREATE TABLE "conclusions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lab_id" uuid NOT NULL,
	"problem_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"statement" text NOT NULL,
	"remaining" text,
	"claim_seqs" integer[] DEFAULT ARRAY[]::integer[] NOT NULL,
	"source_url" text,
	"status" text NOT NULL,
	"author_turn_id" uuid,
	"author_agent_id" uuid,
	"author_party" text,
	"reviewer_agent_id" uuid,
	"review_reasoning" text,
	"created_at" timestamp with time zone NOT NULL,
	"reviewed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "source_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lab_id" uuid NOT NULL,
	"problem_id" uuid NOT NULL,
	"turn_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"status" text NOT NULL,
	"url" text NOT NULL,
	"note" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "turn_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lab_id" uuid NOT NULL,
	"problem_id" uuid NOT NULL,
	"turn_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"goal_id" uuid,
	"outcome" text NOT NULL,
	"tried" text NOT NULL,
	"next_step" text,
	"seqs" integer[] DEFAULT ARRAY[]::integer[] NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "phase" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "closing_reason" text;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "closing_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "reopened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "conclusion_outcome" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "goal_id" uuid;--> statement-breakpoint
ALTER TABLE "conclusions" ADD CONSTRAINT "conclusions_lab_id_labs_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."labs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conclusions" ADD CONSTRAINT "conclusions_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conclusions" ADD CONSTRAINT "conclusions_author_turn_id_turns_id_fk" FOREIGN KEY ("author_turn_id") REFERENCES "public"."turns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conclusions" ADD CONSTRAINT "conclusions_author_agent_id_agents_id_fk" FOREIGN KEY ("author_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conclusions" ADD CONSTRAINT "conclusions_reviewer_agent_id_agents_id_fk" FOREIGN KEY ("reviewer_agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_checks" ADD CONSTRAINT "source_checks_lab_id_labs_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."labs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_checks" ADD CONSTRAINT "source_checks_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_checks" ADD CONSTRAINT "source_checks_turn_id_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."turns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_checks" ADD CONSTRAINT "source_checks_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turn_reports" ADD CONSTRAINT "turn_reports_lab_id_labs_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."labs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turn_reports" ADD CONSTRAINT "turn_reports_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turn_reports" ADD CONSTRAINT "turn_reports_turn_id_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."turns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turn_reports" ADD CONSTRAINT "turn_reports_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turn_reports" ADD CONSTRAINT "turn_reports_goal_id_notebook_entries_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."notebook_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conclusions_problem_idx" ON "conclusions" USING btree ("problem_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "conclusions_live_uq" ON "conclusions" USING btree ("problem_id") WHERE status IN ('pending', 'accepted');--> statement-breakpoint
CREATE INDEX "source_checks_problem_idx" ON "source_checks" USING btree ("problem_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "turn_reports_turn_uq" ON "turn_reports" USING btree ("turn_id");--> statement-breakpoint
CREATE INDEX "turn_reports_problem_idx" ON "turn_reports" USING btree ("problem_id","created_at");--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_goal_id_notebook_entries_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."notebook_entries"("id") ON DELETE no action ON UPDATE no action;