CREATE TYPE "public"."app_type" AS ENUM('android', 'ios', 'desktop', 'web', 'cross_platform');--> statement-breakpoint
CREATE TYPE "public"."download_channel" AS ENUM('play_store', 'app_store', 'official_site', 'f_droid', 'github_releases', 'microsoft_store', 'web_app', 'third_party');--> statement-breakpoint
CREATE TYPE "public"."pricing" AS ENUM('free', 'freemium', 'paid', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."provider" AS ENUM('anthropic', 'openai', 'gemini', 'deepseek', 'search_tavily', 'search_brave', 'searxng');--> statement-breakpoint
CREATE TYPE "public"."usage_kind" AS ENUM('search');--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "download_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"result_id" uuid NOT NULL,
	"label" text NOT NULL,
	"url" text NOT NULL,
	"channel" "download_channel" NOT NULL,
	"requires_sideload" boolean DEFAULT false NOT NULL,
	"verified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"result_id" uuid NOT NULL,
	"helpful" boolean NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "provider" NOT NULL,
	"encrypted_key" text NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"key_hint" text NOT NULL,
	"base_url" text,
	"model" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provider_credentials_provider_unique" UNIQUE("provider")
);
--> statement-breakpoint
CREATE TABLE "search_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"search_id" uuid NOT NULL,
	"app_name" text NOT NULL,
	"summary" text NOT NULL,
	"differentiator" text NOT NULL,
	"app_type" "app_type" NOT NULL,
	"pricing" "pricing" DEFAULT 'unknown' NOT NULL,
	"source_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "searches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"query_text" text NOT NULL,
	"normalized_query" text NOT NULL,
	"include_web_apps" boolean DEFAULT false NOT NULL,
	"provider_used" text NOT NULL,
	"model_used" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usage_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"kind" "usage_kind" DEFAULT 'search' NOT NULL,
	"tokens_in" integer,
	"tokens_out" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "download_options" ADD CONSTRAINT "download_options_result_id_search_results_id_fk" FOREIGN KEY ("result_id") REFERENCES "public"."search_results"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_result_id_search_results_id_fk" FOREIGN KEY ("result_id") REFERENCES "public"."search_results"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_results" ADD CONSTRAINT "search_results_search_id_searches_id_fk" FOREIGN KEY ("search_id") REFERENCES "public"."searches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "download_options_result_id_idx" ON "download_options" USING btree ("result_id");--> statement-breakpoint
CREATE INDEX "feedback_result_id_idx" ON "feedback" USING btree ("result_id");--> statement-breakpoint
CREATE INDEX "feedback_created_at_idx" ON "feedback" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "search_results_search_id_idx" ON "search_results" USING btree ("search_id");--> statement-breakpoint
CREATE INDEX "search_results_created_at_idx" ON "search_results" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "searches_normalized_query_web_idx" ON "searches" USING btree ("normalized_query","include_web_apps");--> statement-breakpoint
CREATE INDEX "searches_created_at_idx" ON "searches" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "usage_log_created_at_idx" ON "usage_log" USING btree ("created_at");