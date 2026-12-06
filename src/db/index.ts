import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

export type Database = NeonHttpDatabase<typeof schema>;

let cachedDb: { url: string; db: Database } | undefined;

export function getDb(): Database {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL environment variable is required to initialize the database client.",
    );
  }
  if (!cachedDb || cachedDb.url !== databaseUrl) {
    const sql = neon(databaseUrl);
    cachedDb = {
      url: databaseUrl,
      db: drizzle({ client: sql, schema }),
    };
  }
  return cachedDb.db;
}

export * from "./schema";
