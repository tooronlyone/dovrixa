import { getDb, type DbTransaction } from "./db";
import { getClientIp } from "./rate-limit";
import { auditEvents, termsAcceptances } from "./schema";
import { TERMS_VERSION } from "./legal";

export type AuditEvent =
  | "account_created" | "account_deleted" | "workspace_deleted"
  | "login" | "login_failed" | "bridge_login"
  | "password_changed" | "password_reset" | "terms_accepted"
  | "admin_login" | "admin_login_failed"
  | "payment_approved" | "payment_rejected"
  | `user_${string}`;

type AuditInput = {
  event: AuditEvent;
  actor: string;
  request: Request;
  userId?: string | null;
  organizationId?: string | null;
  email?: string | null;
  detail?: string | null;
};

function auditRow(input: AuditInput) {
  return {
    event: input.event,
    actor: input.actor.slice(0, 180),
    userId: input.userId ?? null,
    organizationId: input.organizationId ?? null,
    email: input.email?.slice(0, 180) ?? null,
    ipAddress: getClientIp(input.request),
    userAgent: input.request.headers.get("user-agent")?.slice(0, 500) ?? null,
    detail: input.detail?.slice(0, 1000) ?? null,
  };
}

/** Best effort: a logging problem must never stop someone from signing in. Never pass passwords or message text. */
export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await getDb().insert(auditEvents).values(auditRow(input));
  } catch (error) {
    console.error("[audit] could not save event", input.event, error instanceof Error ? error.message : error);
  }
}

/** Same, but saved together with the change it describes: both happen or neither does. */
export async function recordAuditInTx(tx: DbTransaction, input: AuditInput): Promise<void> {
  await tx.insert(auditEvents).values(auditRow(input));
}

export async function recordTermsAcceptance(input: {
  request: Request; userId: string; email: string; source: "signup" | "in_app"; marketingOptIn: boolean;
}): Promise<void> {
  await getDb().insert(termsAcceptances).values({
    userId: input.userId,
    email: input.email,
    termsVersion: TERMS_VERSION,
    marketingOptIn: input.marketingOptIn,
    source: input.source,
    ipAddress: getClientIp(input.request),
    userAgent: input.request.headers.get("user-agent")?.slice(0, 500) ?? null,
  }).onConflictDoNothing();
}
