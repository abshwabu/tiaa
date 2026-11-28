import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { getDatabaseUrl, getDbPoolMax } from "@/lib/config";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  __pgClient?: Sql;
  __drizzleDb?: PostgresJsDatabase<typeof schema>;
};

function createClient(): Sql {
  return postgres(getDatabaseUrl(), {
    max: getDbPoolMax(),
    prepare: false,
  });
}

export function getDb(): PostgresJsDatabase<typeof schema> {
  if (globalForDb.__drizzleDb) {
    return globalForDb.__drizzleDb;
  }

  const client = globalForDb.__pgClient ?? createClient();
  const db = drizzle(client, { schema });

  if (process.env.NODE_ENV !== "production") {
    globalForDb.__pgClient = client;
    globalForDb.__drizzleDb = db;
  }

  return db;
}

export { schema };
