import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running records migration (terms acceptances, activity log, payment archive)...");

// These tables deliberately do not cascade: the records must outlive a deleted account.
await sql`
  CREATE TABLE IF NOT EXISTS terms_acceptances (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    email varchar(180) NOT NULL,
    terms_version varchar(16) NOT NULL,
    marketing_opt_in boolean NOT NULL DEFAULT false,
    source varchar(16) NOT NULL,
    ip_address varchar(64),
    user_agent text,
    accepted_at timestamptz NOT NULL DEFAULT now()
  )
`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS terms_acceptances_user_version_idx ON terms_acceptances(user_id, terms_version)`;

await sql`
  CREATE TABLE IF NOT EXISTS audit_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event varchar(40) NOT NULL,
    actor varchar(180) NOT NULL,
    user_id uuid,
    organization_id uuid,
    email varchar(180),
    ip_address varchar(64),
    user_agent text,
    detail text,
    created_at timestamptz NOT NULL DEFAULT now()
  )
`;
await sql`CREATE INDEX IF NOT EXISTS audit_events_created_idx ON audit_events(created_at DESC)`;
await sql`CREATE INDEX IF NOT EXISTS audit_events_user_idx ON audit_events(user_id, created_at DESC)`;

await sql`
  CREATE TABLE IF NOT EXISTS payment_archive (
    payment_request_id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    user_name varchar(120) NOT NULL,
    user_email varchar(180) NOT NULL,
    user_phone varchar(24),
    organization_id uuid NOT NULL,
    organization_name varchar(140) NOT NULL,
    plan_id varchar(32) NOT NULL,
    amount_pkr integer NOT NULL,
    transaction_id varchar(120) NOT NULL,
    status varchar(24) NOT NULL,
    admin_note text,
    user_ip varchar(64),
    submitted_at timestamptz NOT NULL,
    reviewed_at timestamptz,
    archived_at timestamptz NOT NULL DEFAULT now()
  )
`;
await sql`CREATE INDEX IF NOT EXISTS payment_archive_txid_idx ON payment_archive(lower(transaction_id))`;

console.log("Records migration complete!");
