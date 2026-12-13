import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);
await sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan varchar(32) NOT NULL DEFAULT 'free'`;
await sql`UPDATE organizations SET plan = 'free' WHERE plan IS NULL OR plan NOT IN ('free','pro','agency','custom_agency')`;

console.log("Dovrixa plan limits are ready. Existing workspaces remain on the Free plan.");
