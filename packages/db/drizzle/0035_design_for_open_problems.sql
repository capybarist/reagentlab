-- ADR-0050 a 0055: premisas y propagación, programas con subobjetivos, cuaderno de trabajo y pruebas de redescubrimiento. Solo añade.
CREATE TABLE "claim_premises" (
	"claim_id" uuid NOT NULL,
	"premise_claim_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notebook_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lab_id" uuid NOT NULL,
	"problem_id" uuid NOT NULL,
	"section" text NOT NULL,
	"text" text NOT NULL,
	"refs" integer[] DEFAULT ARRAY[]::integer[] NOT NULL,
	"turn_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"retired_at" timestamp with time zone,
	"retired_turn_id" uuid,
	"retire_reason" text
);
--> statement-breakpoint
CREATE TABLE "rediscovery_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lab_id" uuid NOT NULL,
	"problem_id" uuid NOT NULL,
	"answer" text NOT NULL,
	"salt" text NOT NULL,
	"commitment" text NOT NULL,
	"armed_by_user_id" uuid,
	"status" text DEFAULT 'armed' NOT NULL,
	"armed_at" timestamp with time zone NOT NULL,
	"deadline" timestamp with time zone NOT NULL,
	"revealed_at" timestamp with time zone,
	"result" jsonb,
	"server_sig" text,
	"sig_key_id" text
);
--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "undermined_by_claim_id" uuid;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "undermined_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "premises" jsonb;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "claim_premises" ADD CONSTRAINT "claim_premises_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_premises" ADD CONSTRAINT "claim_premises_premise_claim_id_claims_id_fk" FOREIGN KEY ("premise_claim_id") REFERENCES "public"."claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notebook_entries" ADD CONSTRAINT "notebook_entries_lab_id_labs_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."labs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notebook_entries" ADD CONSTRAINT "notebook_entries_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notebook_entries" ADD CONSTRAINT "notebook_entries_turn_id_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."turns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notebook_entries" ADD CONSTRAINT "notebook_entries_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notebook_entries" ADD CONSTRAINT "notebook_entries_retired_turn_id_turns_id_fk" FOREIGN KEY ("retired_turn_id") REFERENCES "public"."turns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rediscovery_tests" ADD CONSTRAINT "rediscovery_tests_lab_id_labs_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."labs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rediscovery_tests" ADD CONSTRAINT "rediscovery_tests_problem_id_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."problems"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rediscovery_tests" ADD CONSTRAINT "rediscovery_tests_armed_by_user_id_users_id_fk" FOREIGN KEY ("armed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "claim_premises_uq" ON "claim_premises" USING btree ("claim_id","premise_claim_id");--> statement-breakpoint
CREATE INDEX "claim_premises_premise_idx" ON "claim_premises" USING btree ("premise_claim_id");--> statement-breakpoint
CREATE INDEX "notebook_entries_problem_idx" ON "notebook_entries" USING btree ("problem_id","retired_at");--> statement-breakpoint
CREATE UNIQUE INDEX "rediscovery_tests_problem_uq" ON "rediscovery_tests" USING btree ("problem_id");--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_parent_id_problems_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."problems"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "problems_parent_idx" ON "problems" USING btree ("parent_id");