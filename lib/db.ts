import { neon } from "@neondatabase/serverless";
import { drizzle, NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

let database: NeonHttpDatabase<typeof schema> | null = null;

if (process.env.DATABASE_URL) {
  const sql = neon(process.env.DATABASE_URL);
  database = drizzle(sql, { schema });
}

export function getDb() {
  if (!database) {
    throw new Error("DATABASE_URL is missing. Add your Neon connection string to .env.local.");
  }
  return database;
}
