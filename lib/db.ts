import { neon, Pool } from "@neondatabase/serverless";
import { drizzle, NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzleServerless, NeonDatabase } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

let database: NeonHttpDatabase<typeof schema> | null = null;

export function getDb() {
  if (!database) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is missing. Add your Neon connection string to .env.local.");
    }
    const sql = neon(connectionString);
    database = drizzle(sql, { schema });
  }
  return database;
}

export type DbTransaction = Parameters<Parameters<NeonDatabase<typeof schema>["transaction"]>[0]>[0];

/**
 * Executes a callback inside a real PostgreSQL interactive transaction
 * (supporting SELECT ... FOR UPDATE and advisory locks) via @neondatabase/serverless Pool.
 */
export async function withTransaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is missing. Add your Neon connection string to .env.local.");
  }
  const pool = new Pool({ connectionString });
  try {
    const db = drizzleServerless(pool, { schema });
    return await db.transaction(fn);
  } finally {
    await pool.end();
  }
}
