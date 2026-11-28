import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Runtime application settings stored in PostgreSQL.
 * Values that represent secrets should be encrypted at rest via src/lib/security.
 */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
