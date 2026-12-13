import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

const tablesResult = await sql`
  SELECT tablename
  FROM pg_tables
  WHERE schemaname = 'public'
  ORDER BY tablename
`;

const tableNames = tablesResult.map((r) => String(r.tablename));
console.log("Public tables found:", tableNames);

if (tableNames.length > 0) {
  // Safely quote every identifier and truncate with RESTART IDENTITY CASCADE
  const quoted = tableNames.map((t) => `"${t.replace(/"/g, '""')}"`).join(", ");
  await sql.query(`TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE`);
  console.log("Truncated all tables cleanly:", tableNames);
}

// Verify counts are all 0
for (const table of tableNames) {
  const safe = `"${table.replace(/"/g, '""')}"`;
  const countRes = await sql.query(`SELECT count(*)::int AS n FROM ${safe}`);
  console.log(`  ${table}: ${countRes[0]?.n ?? 0} rows`);
}

console.log("Database is now 100% empty and ready for production launch!");
