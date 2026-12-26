-- ADR-0049: valores de la instalación (versión que ya hizo las tareas de arranque). Solo añade.
CREATE TABLE IF NOT EXISTS "app_meta" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
