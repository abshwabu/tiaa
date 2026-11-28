import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// =============================================================================
// Enums
// =============================================================================

export const appTypeEnum = pgEnum("app_type", [
  "android",
  "ios",
  "desktop",
  "web",
  "cross_platform",
]);

export const pricingEnum = pgEnum("pricing", ["free", "freemium", "paid", "unknown"]);

export const downloadChannelEnum = pgEnum("download_channel", [
  "play_store",
  "app_store",
  "official_site",
  "f_droid",
  "github_releases",
  "microsoft_store",
  "web_app",
  "third_party",
]);

export const providerEnum = pgEnum("provider", [
  "anthropic",
  "openai",
  "gemini",
  "deepseek",
  "search_tavily",
  "search_brave",
  "searxng",
]);

export const usageKindEnum = pgEnum("usage_kind", ["search"]);

// =============================================================================
// Tables
// =============================================================================

export const searches = pgTable(
  "searches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    queryText: text("query_text").notNull(),
    normalizedQuery: text("normalized_query").notNull(),
    includeWebApps: boolean("include_web_apps").notNull().default(false),
    providerUsed: text("provider_used").notNull(),
    modelUsed: text("model_used").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("searches_normalized_query_web_idx").on(table.normalizedQuery, table.includeWebApps),
    index("searches_created_at_idx").on(table.createdAt),
  ]
);

export const searchResults = pgTable(
  "search_results",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    searchId: uuid("search_id")
      .notNull()
      .references(() => searches.id, { onDelete: "cascade" }),
    appName: text("app_name").notNull(),
    summary: text("summary").notNull(),
    differentiator: text("differentiator").notNull(),
    appType: appTypeEnum("app_type").notNull(),
    pricing: pricingEnum("pricing").notNull().default("unknown"),
    sourceUrls: jsonb("source_urls").$type<string[]>().notNull().default([]),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("search_results_search_id_idx").on(table.searchId),
    index("search_results_created_at_idx").on(table.createdAt),
  ]
);

export const downloadOptions = pgTable(
  "download_options",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    resultId: uuid("result_id")
      .notNull()
      .references(() => searchResults.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    url: text("url").notNull(),
    channel: downloadChannelEnum("channel").notNull(),
    requiresSideload: boolean("requires_sideload").notNull().default(false),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
  },
  (table) => [index("download_options_result_id_idx").on(table.resultId)]
);

export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    resultId: uuid("result_id")
      .notNull()
      .references(() => searchResults.id, { onDelete: "cascade" }),
    helpful: boolean("helpful").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("feedback_result_id_idx").on(table.resultId),
    index("feedback_created_at_idx").on(table.createdAt),
  ]
);

export const providerCredentials = pgTable("provider_credentials", {
  id: uuid("id").defaultRandom().primaryKey(),
  provider: providerEnum("provider").notNull().unique(),
  encryptedKey: text("encrypted_key").notNull(),
  keyVersion: integer("key_version").notNull().default(1),
  keyHint: text("key_hint").notNull(),
  baseUrl: text("base_url"),
  model: text("model"),
  enabled: boolean("enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const usageLog = pgTable(
  "usage_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    kind: usageKindEnum("kind").notNull().default("search"),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("usage_log_created_at_idx").on(table.createdAt)]
);

// =============================================================================
// Relations
// =============================================================================

export const searchesRelations = relations(searches, ({ many }) => ({
  results: many(searchResults),
}));

export const searchResultsRelations = relations(searchResults, ({ one, many }) => ({
  search: one(searches, {
    fields: [searchResults.searchId],
    references: [searches.id],
  }),
  downloadOptions: many(downloadOptions),
  feedback: many(feedback),
}));

export const downloadOptionsRelations = relations(downloadOptions, ({ one }) => ({
  result: one(searchResults, {
    fields: [downloadOptions.resultId],
    references: [searchResults.id],
  }),
}));

export const feedbackRelations = relations(feedback, ({ one }) => ({
  result: one(searchResults, {
    fields: [feedback.resultId],
    references: [searchResults.id],
  }),
}));

// =============================================================================
// Inferred TypeScript Types
// =============================================================================

export type AppType = (typeof appTypeEnum.enumValues)[number];
export type Pricing = (typeof pricingEnum.enumValues)[number];
export type DownloadChannel = (typeof downloadChannelEnum.enumValues)[number];
export type Provider = (typeof providerEnum.enumValues)[number];
export type UsageKind = (typeof usageKindEnum.enumValues)[number];

export type Search = typeof searches.$inferSelect;
export type NewSearch = typeof searches.$inferInsert;

export type SearchResult = typeof searchResults.$inferSelect;
export type NewSearchResult = typeof searchResults.$inferInsert;

export type DownloadOption = typeof downloadOptions.$inferSelect;
export type NewDownloadOption = typeof downloadOptions.$inferInsert;

export type Feedback = typeof feedback.$inferSelect;
export type NewFeedback = typeof feedback.$inferInsert;

export type ProviderCredential = typeof providerCredentials.$inferSelect;
export type NewProviderCredential = typeof providerCredentials.$inferInsert;

export type AppSetting = typeof appSettings.$inferSelect;
export type NewAppSetting = typeof appSettings.$inferInsert;

export type UsageLog = typeof usageLog.$inferSelect;
export type NewUsageLog = typeof usageLog.$inferInsert;
