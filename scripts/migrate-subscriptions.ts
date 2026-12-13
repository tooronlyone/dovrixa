import { neon } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is missing.");

const sql = neon(connectionString);

console.log("Running subscription lifecycle migration...");

// 1. Extend organizations table
await sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS current_subscription_id uuid`;
await sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS downgraded_at timestamptz`;

// 2. Extend payment_requests table
await sql`ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS billing_period varchar(24) NOT NULL DEFAULT 'monthly'`;
await sql`ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS duration_days integer NOT NULL DEFAULT 30`;
await sql`ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS subscription_id uuid`;

// 3. Create subscriptions table
await sql`CREATE TABLE IF NOT EXISTS subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id varchar(32) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'active',
  billing_period varchar(24) NOT NULL DEFAULT 'monthly',
  duration_days integer NOT NULL DEFAULT 30,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  payment_request_id uuid REFERENCES payment_requests(id) ON DELETE SET NULL,
  previous_plan_id varchar(32),
  previous_subscription_id uuid,
  cancelled_at timestamptz,
  expired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`CREATE INDEX IF NOT EXISTS subscriptions_org_idx ON subscriptions(organization_id)`;
await sql`CREATE INDEX IF NOT EXISTS subscriptions_status_ends_idx ON subscriptions(status, ends_at)`;
await sql`CREATE INDEX IF NOT EXISTS subscriptions_org_created_idx ON subscriptions(organization_id, created_at)`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_one_active_per_org_idx ON subscriptions(organization_id) WHERE status = 'active'`;

// 4. Create subscription_events audit history table
await sql`CREATE TABLE IF NOT EXISTS subscription_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES subscriptions(id) ON DELETE SET NULL,
  payment_request_id uuid REFERENCES payment_requests(id) ON DELETE SET NULL,
  event_type varchar(32) NOT NULL,
  from_plan_id varchar(32),
  to_plan_id varchar(32) NOT NULL,
  starts_at timestamptz,
  ends_at timestamptz,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
)`;

await sql`CREATE INDEX IF NOT EXISTS subscription_events_org_idx ON subscription_events(organization_id, created_at)`;
await sql`CREATE INDEX IF NOT EXISTS subscription_events_sub_idx ON subscription_events(subscription_id)`;

// 5. Safe idempotent backfill for existing paid organizations without an active subscription:
// Per approved policy: start from current time for 30 days.
const legacyPaidOrgs = await sql`
  SELECT o.id, o.plan
  FROM organizations o
  WHERE o.plan IN ('pro', 'agency', 'custom_agency')
    AND NOT EXISTS (
      SELECT 1 FROM subscriptions s
      WHERE s.organization_id = o.id AND s.status = 'active'
    )
`;

for (const org of legacyPaidOrgs) {
  const inserted = await sql`
    INSERT INTO subscriptions (
      organization_id, plan_id, status, billing_period, duration_days,
      starts_at, ends_at, previous_plan_id
    )
    VALUES (
      ${org.id}, ${org.plan}, 'active', 'monthly', 30,
      now(), now() + interval '30 days', ${org.plan}
    )
    ON CONFLICT (organization_id) WHERE status = 'active' DO NOTHING
    RETURNING id, starts_at, ends_at
  `;

  if (inserted[0]) {
    await sql`
      UPDATE organizations
      SET current_subscription_id = ${inserted[0].id}, downgraded_at = NULL, updated_at = now()
      WHERE id = ${org.id}
    `;
    await sql`
      INSERT INTO subscription_events (
        organization_id, subscription_id, event_type, from_plan_id, to_plan_id,
        starts_at, ends_at, note
      )
      VALUES (
        ${org.id}, ${inserted[0].id}, 'legacy_backfill', ${org.plan}, ${org.plan},
        ${inserted[0].starts_at}, ${inserted[0].ends_at},
        'Legacy paid organization backfilled with 30-day active subscription from migration time.'
      )
    `;
  }
}

console.log(`Subscription migration complete! Backfilled ${legacyPaidOrgs.length} legacy paid organization(s).`);
