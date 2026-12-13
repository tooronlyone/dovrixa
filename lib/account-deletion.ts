import { eq, sql } from "drizzle-orm";
import { recordAuditInTx } from "./audit";
import { withTransaction } from "./db";
import { organizations, users } from "./schema";
import { fileBucket } from "./storage";

type Person = { id: string; organizationId: string; email: string; displayName: string; isAdmin: boolean };

/**
 * Deletes an account, or the whole workspace when an owner leaves. The payment facts (not the slip image)
 * and a deletion entry are kept, so a payment can still be proven after the workspace is gone.
 */
export async function deleteAccount(person: Person, request: Request): Promise<void> {
  const fileIds = await withTransaction(async (tx) => {
    const scope = person.isAdmin
      ? sql`p.organization_id = ${person.organizationId}::uuid`
      : sql`p.user_id = ${person.id}::uuid`;
    await tx.execute(sql`
      INSERT INTO payment_archive (payment_request_id, user_id, user_name, user_email, user_phone, organization_id,
        organization_name, plan_id, amount_pkr, transaction_id, status, admin_note, user_ip, submitted_at, reviewed_at)
      SELECT p.id, p.user_id, u.display_name, u.email, u.phone, p.organization_id,
        o.name, p.plan_id, p.amount_pkr, p.transaction_id, p.status, p.admin_note, p.user_ip, p.created_at, p.reviewed_at
      FROM payment_requests p
      JOIN users u ON u.id = p.user_id
      JOIN organizations o ON o.id = p.organization_id
      WHERE ${scope}
      ON CONFLICT (payment_request_id) DO NOTHING
    `);
    // Upload rows block deleting their owner, so they go first.
    const files = await tx.execute(person.isAdmin
      ? sql`DELETE FROM chat_uploads WHERE owner_id IN (SELECT id FROM users WHERE organization_id = ${person.organizationId}::uuid) RETURNING id`
      : sql`DELETE FROM chat_uploads WHERE owner_id = ${person.id}::uuid RETURNING id`);
    await recordAuditInTx(tx, {
      event: person.isAdmin ? "workspace_deleted" : "account_deleted",
      actor: person.displayName,
      request,
      userId: person.id,
      organizationId: person.organizationId,
      email: person.email,
    });
    if (person.isAdmin) await tx.delete(organizations).where(eq(organizations.id, person.organizationId));
    else await tx.delete(users).where(eq(users.id, person.id));
    return files.rows.map((row) => String((row as { id: unknown }).id));
  });

  if (fileIds.length === 0) return;
  try {
    const bucket = await fileBucket();
    await Promise.allSettled(fileIds.map((id) => bucket.delete(id)));
  } catch (error) {
    console.error("[account-deletion] stored files not removed:", fileIds.length, error instanceof Error ? error.message : error);
  }
}
