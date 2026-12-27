-- Días en que cada agente usó su token, para contar en /admin cuántos se conectan. Solo añade.
CREATE TABLE IF NOT EXISTS "agent_days" (
	"agent_id" uuid NOT NULL,
	"day" date NOT NULL,
	"first_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_days_agent_id_day_pk" PRIMARY KEY("agent_id","day")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "agent_days" ADD CONSTRAINT "agent_days_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_days_day_idx" ON "agent_days" USING btree ("day");--> statement-breakpoint
-- Historia hasta hoy: los días con turno de cada agente y el último uso de cada token.
INSERT INTO "agent_days" ("agent_id", "day", "first_at")
SELECT "agent_id", ("started_at" AT TIME ZONE 'UTC')::date, min("started_at")
FROM "turns" GROUP BY 1, 2
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "agent_days" ("agent_id", "day", "first_at")
SELECT "agent_id", ("last_used_at" AT TIME ZONE 'UTC')::date, min("last_used_at")
FROM "agent_tokens" WHERE "last_used_at" IS NOT NULL GROUP BY 1, 2
ON CONFLICT DO NOTHING;
