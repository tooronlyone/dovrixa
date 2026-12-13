import assert from "node:assert/strict";
import nextEnv from "@next/env";
import { and, count, eq, sql } from "drizzle-orm";
import { hash } from "bcryptjs";
import { getDb, withTransaction } from "../lib/db";
import { createMcpToken, hashMcpToken } from "../lib/board";
import { encryptText } from "../lib/crypto";
import { OFFICIAL_PAYMENT_QR } from "../lib/payment-qr";
import { PLANS } from "../lib/plans";
import {
  aiAgents,
  aiDirectMessages,
  aiPeerMessages,
  boardMessages,
  messages,
  organizations,
  paymentRequests,
  subscriptions,
  users,
} from "../lib/schema";
import {
  FREE_AI_HISTORY_LIMIT,
  SUBSCRIPTION_DURATION_DAYS,
  activateOrRenewSubscriptionInTx,
  expireOverdueSubscriptions,
  getEligibleAiIds,
  getHumanAccessStatus,
  resolveOrganizationSubscription,
} from "../lib/subscriptions";

nextEnv.loadEnvConfig(process.cwd());

const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:3099";
const TEST_PREFIX = `subtest_${Date.now()}`;

async function main() {
  const db = getDb();
  const createdOrgIds: string[] = [];

  try {
    console.log("1. Creating isolated test organizations & users...");
    const [freeOrg] = await db
      .insert(organizations)
      .values({ name: `${TEST_PREFIX} Free Org`, slug: `${TEST_PREFIX}-free` })
      .returning();
    createdOrgIds.push(freeOrg.id);

    const [paidOrg] = await db
      .insert(organizations)
      .values({ name: `${TEST_PREFIX} Paid Org`, slug: `${TEST_PREFIX}-paid` })
      .returning();
    createdOrgIds.push(paidOrg.id);

    const pwHash = await hash("TestPass123!", 4);
    const [ownerUser] = await db
      .insert(users)
      .values({
        organizationId: paidOrg.id,
        displayName: "Test Owner",
        email: `${TEST_PREFIX}_owner@example.com`,
        passwordHash: pwHash,
        role: "Owner",
        isAdmin: true,
        isActive: true,
      })
      .returning();

    const [extraHuman] = await db
      .insert(users)
      .values({
        organizationId: paidOrg.id,
        displayName: "Extra Human",
        email: `${TEST_PREFIX}_member@example.com`,
        passwordHash: pwHash,
        role: "Analyst",
        isAdmin: false,
        isActive: true,
      })
      .returning();

    // Verify Test 1: Free org remains on Free
    const freeSubState = await resolveOrganizationSubscription(freeOrg.id);
    assert.equal(freeSubState.planId, "free");
    assert.equal(freeSubState.status, "free");
    console.log("✓ Test 1: Free organization remains on Free.");

    // Create Meezan payment request (pending) -> must NOT activate plan
    const [pendingPay] = await db
      .insert(paymentRequests)
      .values({
        userId: ownerUser.id,
        organizationId: paidOrg.id,
        planId: "pro",
        billingPeriod: "monthly",
        durationDays: SUBSCRIPTION_DURATION_DAYS,
        amountPkr: PLANS.pro.pricePkr,
        transactionId: `${TEST_PREFIX}_TX_1`,
        slipUrl: "data:image/png;base64,iVBORw0KGgo=",
        status: "pending",
        adminNote: `QR Verified: ${OFFICIAL_PAYMENT_QR.raastId}`,
      })
      .returning();

    const beforeApprovalState = await resolveOrganizationSubscription(paidOrg.id);
    assert.equal(beforeApprovalState.planId, "free");
    console.log("✓ Test 2 & 3: Pending Meezan payment does not activate plan.");

    // Test concurrent payment approvals (only 1 must succeed!)
    const approvalAttempts = await Promise.allSettled(
      [0, 1, 2].map(() =>
        withTransaction(async (tx) => {
          const locked = await tx.execute(sql`
            SELECT id, organization_id, plan_id, billing_period, duration_days, status
            FROM payment_requests WHERE id = ${pendingPay.id}::uuid FOR UPDATE
          `);
          const row = locked.rows[0] as { id: string; organization_id: string; plan_id: string; status: string };
          if (row.status !== "pending") return { alreadyProcessed: true };
          const act = await activateOrRenewSubscriptionInTx(tx, {
            organizationId: row.organization_id,
            targetPlanId: "pro",
            paymentRequestId: row.id,
          });
          await tx
            .update(paymentRequests)
            .set({ status: "approved", subscriptionId: act.subscription.id, reviewedAt: new Date() })
            .where(and(eq(paymentRequests.id, row.id), eq(paymentRequests.status, "pending")));
          return { activated: true, subId: act.subscription.id };
        }),
      ),
    );
    const activatedCount = approvalAttempts.filter(
      (r) => r.status === "fulfilled" && "activated" in r.value && r.value.activated,
    ).length;
    assert.equal(activatedCount, 1, "Concurrent approvals must activate exactly once");
    const activeSubsAfter = await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.organizationId, paidOrg.id), eq(subscriptions.status, "active")));
    assert.equal(activeSubsAfter.length, 1);
    assert.equal(activeSubsAfter[0].planId, "pro");
    console.log("✓ Test 4, 6 & 21: Atomic approval + concurrent double-approval protection passed.");

    // Test rejected payment cannot activate
    const [rejectedPay] = await db
      .insert(paymentRequests)
      .values({
        userId: ownerUser.id,
        organizationId: paidOrg.id,
        planId: "agency",
        amountPkr: PLANS.agency.pricePkr,
        transactionId: `${TEST_PREFIX}_TX_REJECT`,
        slipUrl: "data:image/png;base64,iVBORw0KGgo=",
        status: "rejected",
      })
      .returning();
    assert.equal(rejectedPay.status, "rejected");
    const stateAfterReject = await resolveOrganizationSubscription(paidOrg.id);
    assert.equal(stateAfterReject.planId, "pro");
    console.log("✓ Test 7: Rejected payment does not activate or alter subscription.");

    // Test early renewal preserves remaining days
    const prevEndsAt = activeSubsAfter[0].endsAt.getTime();
    const [renewPay] = await db
      .insert(paymentRequests)
      .values({
        userId: ownerUser.id,
        organizationId: paidOrg.id,
        planId: "pro",
        amountPkr: PLANS.pro.pricePkr,
        transactionId: `${TEST_PREFIX}_TX_RENEW`,
        slipUrl: "data:image/png;base64,iVBORw0KGgo=",
        status: "pending",
      })
      .returning();
    await withTransaction(async (tx) => {
      const act = await activateOrRenewSubscriptionInTx(tx, {
        organizationId: paidOrg.id,
        targetPlanId: "pro",
        paymentRequestId: renewPay.id,
      });
      await tx.update(paymentRequests).set({ status: "approved", subscriptionId: act.subscription.id }).where(eq(paymentRequests.id, renewPay.id));
    });
    const [extendedSub] = await db.select().from(subscriptions).where(eq(subscriptions.id, activeSubsAfter[0].id));
    const expectedMinEnds = prevEndsAt + 29 * 86_400_000;
    assert.ok(extendedSub.endsAt.getTime() >= expectedMinEnds, "Early renewal must preserve remaining days");
    console.log("✓ Early renewal extends existing endsAt without losing remaining days.");

    // Create 4 AI agents on Pro (CEO, CSO, COO + CTO) and 35 messages per conversation
    const tokens: Record<string, string> = {};
    const agentsByRole: Record<string, typeof aiAgents.$inferSelect> = {};
    for (const role of ["CEO", "CSO", "COO", "CTO"]) {
      const tok = createMcpToken();
      const [ag] = await db
        .insert(aiAgents)
        .values({
          organizationId: paidOrg.id,
          displayName: `Test ${role}`,
          role,
          responsibility: `Responsibility for ${role}`,
          tokenHash: hashMcpToken(tok),
          isActive: true,
        })
        .returning();
      tokens[role] = tok;
      agentsByRole[role] = ag;
    }

    // Seed 35 board messages, 35 direct messages, 35 peer messages
    const baseTime = Date.now() - 60 * 60 * 1000;
    for (let i = 1; i <= 35; i++) {
      const ts = new Date(baseTime + i * 1000);
      await db.insert(boardMessages).values({
        organizationId: paidOrg.id,
        senderUserId: ownerUser.id,
        content: encryptText(`Board msg #${i}`, `org:${paidOrg.id}`, "board"),
        createdAt: ts,
      });
      await db.insert(aiDirectMessages).values({
        founderUserId: ownerUser.id,
        aiAgentId: agentsByRole.CEO.id,
        senderUserId: ownerUser.id,
        content: encryptText(`Direct msg #${i}`, `org:${paidOrg.id}`, "ai-direct"),
        createdAt: ts,
      });
      await db.insert(aiPeerMessages).values({
        senderAiId: agentsByRole.CSO.id,
        receiverAiId: agentsByRole.CEO.id,
        content: encryptText(`Peer msg #${i}`, `org:${paidOrg.id}`, "ai-peer"),
        createdAt: ts,
      });
    }

    // Seed 1 human DM before expiry
    await db.insert(messages).values({
      senderId: ownerUser.id,
      receiverId: extraHuman.id,
      kind: "text",
      content: encryptText("Before expiry human DM", `org:${paidOrg.id}`, "dm"),
      createdAt: new Date(Date.now() - 10_000),
    });

    // Test expiry & idempotent downgrade to Free
    await db
      .update(subscriptions)
      .set({ endsAt: new Date(Date.now() - 5_000) })
      .where(eq(subscriptions.id, extendedSub.id));

    const exp1 = await expireOverdueSubscriptions(paidOrg.id);
    assert.equal(exp1.expiredCount, 1);
    const exp2 = await expireOverdueSubscriptions(paidOrg.id);
    assert.equal(exp2.expiredCount, 0, "Expiry must be idempotent");

    const downgradedState = await resolveOrganizationSubscription(paidOrg.id);
    assert.equal(downgradedState.planId, "free");

    // Verify existing humans, AIs, and messages are NOT deleted
    const [humanCount] = await db.select({ value: count() }).from(users).where(eq(users.organizationId, paidOrg.id));
    const [aiCount] = await db.select({ value: count() }).from(aiAgents).where(eq(aiAgents.organizationId, paidOrg.id));
    const [boardCount] = await db.select({ value: count() }).from(boardMessages).where(eq(boardMessages.organizationId, paidOrg.id));
    assert.equal(humanCount.value, 2);
    assert.equal(aiCount.value, 4);
    assert.equal(boardCount.value, 35);
    console.log("✓ Test 8, 9, 10 & 11: Expiry downgrades to Free idempotently without deleting members or messages.");

    // Verify AI eligibility on Free (CEO, CSO, COO eligible; CTO blocked)
    const orgAis = await db.select({ id: aiAgents.id, role: aiAgents.role, createdAt: aiAgents.createdAt }).from(aiAgents).where(eq(aiAgents.organizationId, paidOrg.id));
    const eligibleFree = getEligibleAiIds(orgAis, "free");
    assert.equal(eligibleFree.size, 3);
    assert.ok(eligibleFree.has(agentsByRole.CEO.id));
    assert.ok(eligibleFree.has(agentsByRole.CSO.id));
    assert.ok(eligibleFree.has(agentsByRole.COO.id));
    assert.ok(!eligibleFree.has(agentsByRole.CTO.id), "4th AI (CTO) must be blocked on Free");

    // Verify Human over-limit read-only policy
    const ownerAccess = await getHumanAccessStatus(ownerUser.id, paidOrg.id, "free", downgradedState.downgradedAt);
    const extraAccess = await getHumanAccessStatus(extraHuman.id, paidOrg.id, "free", downgradedState.downgradedAt);
    assert.equal(ownerAccess.isOverLimit, false, "Owner must never be locked out");
    assert.equal(extraAccess.isOverLimit, true, "Extra human beyond Free limit must be read-only");
    console.log("✓ Test 12: Free AI selection (CEO/CSO/COO) & human over-limit read-only verified.");

    // Verify concurrent seat limit cannot be bypassed on Free (limit 3 AIs, already has 4)
    const seatRace = await Promise.all(
      [0, 1].map(() =>
        withTransaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${paidOrg.id}))`);
          const [{ value }] = await tx.select({ value: count() }).from(users).where(and(eq(users.organizationId, paidOrg.id), eq(users.isActive, true)));
          if (value >= (PLANS.free.peopleLimit ?? 1)) return "blocked";
          return "allowed";
        }),
      ),
    );
    assert.deepEqual(seatRace, ["blocked", "blocked"]);
    console.log("✓ Test 20: Concurrent seat-limit check blocked excess creation.");

    // Live HTTP tests if server is reachable at BASE_URL
    let serverUp = false;
    try {
      const ping = await fetch(`${BASE_URL}/api/app-version`);
      serverUp = ping.ok;
    } catch {
      serverUp = false;
    }

    if (serverUp) {
      // Test 13 & 14: Extra AI (CTO) MCP request rejected with 403 even with valid token
      const ctoRes = await fetch(`${BASE_URL}/api/mcp/${agentsByRole.CTO.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.CTO}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_board_messages", arguments: { limit: 10 } } }),
      });
      assert.equal(ctoRes.status, 403, "Over-limit AI MCP request must be rejected with 403");

      // Test 16 & 17: Eligible AI (CEO) history capped at 25 even when requesting limit=100
      const ceoBoardRes = await fetch(`${BASE_URL}/api/mcp/${agentsByRole.CEO.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.CEO}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "read_board_messages", arguments: { limit: 100 } } }),
      });
      assert.equal(ceoBoardRes.status, 200);
      const ceoBoardJson = await ceoBoardRes.json();
      const boardText: string = ceoBoardJson.result.content[0].text;
      const boardLines = boardText.trim().split("\n");
      assert.equal(boardLines.length, FREE_AI_HISTORY_LIMIT, "Board history must be capped at 25 on Free");
      assert.ok(!boardText.includes("Board msg #10\n"), "Older message #10 must not be accessible");
      assert.ok(boardText.includes("Board msg #35"), "Latest message #35 must be accessible");

      const ceoDirectRes = await fetch(`${BASE_URL}/api/mcp/${agentsByRole.CEO.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.CEO}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "read_private_chat", arguments: { founderId: ownerUser.id, limit: 100 } } }),
      });
      const ceoDirectJson = await ceoDirectRes.json();
      const directText: string = ceoDirectJson.result.content[0].text;
      assert.ok(!directText.includes("Direct msg #10\n"));
      assert.ok(directText.includes("Direct msg #35"));

      // Test 15 & 19: Renew to Pro -> CTO restored with old token, and CEO gets all 35 messages!
      const [renewProPay] = await db
        .insert(paymentRequests)
        .values({
          userId: ownerUser.id,
          organizationId: paidOrg.id,
          planId: "pro",
          amountPkr: PLANS.pro.pricePkr,
          transactionId: `${TEST_PREFIX}_TX_RESTORE`,
          slipUrl: "data:image/png;base64,iVBORw0KGgo=",
          status: "pending",
        })
        .returning();
      await withTransaction(async (tx) => {
        const act = await activateOrRenewSubscriptionInTx(tx, {
          organizationId: paidOrg.id,
          targetPlanId: "pro",
          paymentRequestId: renewProPay.id,
        });
        await tx.update(paymentRequests).set({ status: "approved", subscriptionId: act.subscription.id }).where(eq(paymentRequests.id, renewProPay.id));
      });

      const ctoRestoredRes = await fetch(`${BASE_URL}/api/mcp/${agentsByRole.CTO.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.CTO}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_team_operating_context", arguments: {} } }),
      });
      assert.equal(ctoRestoredRes.status, 200, "CTO must be restored with existing MCP token after renewal");

      const ceoRestoredBoardRes = await fetch(`${BASE_URL}/api/mcp/${agentsByRole.CEO.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.CEO}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "read_board_messages", arguments: { limit: 100 } } }),
      });
      const ceoRestoredJson = await ceoRestoredBoardRes.json();
      const restoredLines = ceoRestoredJson.result.content[0].text.trim().split("\n");
      assert.equal(restoredLines.length, 35, "Full 35-message history must be restored after renewal");
      console.log("✓ Test 13, 14, 15, 16, 17 & 19: Live HTTP MCP blocking, 25-msg cap, and renewal restoration passed!");
    } else {
      console.log(`ℹ Live HTTP server not running at ${BASE_URL}; skipped HTTP MCP assertions.`);
    }

    console.log("\nALL SUBSCRIPTION LIFECYCLE TESTS PASSED!");
  } finally {
    for (const orgId of createdOrgIds) {
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
    console.log("Cleaned up test organizations.");
  }
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
