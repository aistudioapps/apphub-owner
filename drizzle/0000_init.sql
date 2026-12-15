CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "companies_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "install_days" (
	"install_id" uuid NOT NULL,
	"day" date NOT NULL,
	"registered" integer DEFAULT 0 NOT NULL,
	"new_users" integer DEFAULT 0 NOT NULL,
	"logins" integer DEFAULT 0 NOT NULL,
	"failed_logins" integer DEFAULT 0 NOT NULL,
	"anon_calls" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "install_days_install_id_day_pk" PRIMARY KEY("install_id","day")
);
--> statement-breakpoint
CREATE TABLE "install_outcome_days" (
	"install_id" uuid NOT NULL,
	"day" date NOT NULL,
	"metric" text NOT NULL,
	"n" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "install_outcome_days_install_id_day_metric_pk" PRIMARY KEY("install_id","day","metric")
);
--> statement-breakpoint
CREATE TABLE "install_user_days" (
	"install_id" uuid NOT NULL,
	"day" date NOT NULL,
	"code" text NOT NULL,
	"module" text NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"slow" integer DEFAULT 0 NOT NULL,
	"minutes" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "install_user_days_install_id_day_code_module_pk" PRIMARY KEY("install_id","day","code","module")
);
--> statement-breakpoint
CREATE TABLE "installs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid,
	"label" text,
	"app_version" text,
	"modules" text[] DEFAULT '{}'::text[] NOT NULL,
	"first_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen" timestamp with time zone,
	"last_report_day" date,
	"stopped" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "owner_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_hits" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"bucket" text NOT NULL,
	"key" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "install_days" ADD CONSTRAINT "install_days_install_id_installs_id_fk" FOREIGN KEY ("install_id") REFERENCES "public"."installs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "install_outcome_days" ADD CONSTRAINT "install_outcome_days_install_id_installs_id_fk" FOREIGN KEY ("install_id") REFERENCES "public"."installs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "install_user_days" ADD CONSTRAINT "install_user_days_install_id_installs_id_fk" FOREIGN KEY ("install_id") REFERENCES "public"."installs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installs" ADD CONSTRAINT "installs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "install_user_days_code_idx" ON "install_user_days" USING btree ("install_id","code","day");--> statement-breakpoint
CREATE INDEX "installs_company_idx" ON "installs" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "rate_hits_lookup_idx" ON "rate_hits" USING btree ("bucket","key","at");