import { boolean, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 140 }).notNull(),
  slug: varchar("slug", { length: 160 }).notNull().unique(),
  plan: varchar("plan", { length: 32 }).notNull().default("free"),
  customAiLimit: integer("custom_ai_limit"),
  customPeopleLimit: integer("custom_people_limit"),
  currentSubscriptionId: uuid("current_subscription_id"),
  downgradedAt: timestamp("downgraded_at", { withTimezone: true }),
  tokenShareMode: varchar("token_share_mode", { length: 12 }).notNull().default("shared"),
  tokenShareMaxPercent: integer("token_share_max_percent").notNull().default(40),
  avatarUrl: text("avatar_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
  displayName: varchar("display_name", { length: 120 }).notNull(),
  email: varchar("email", { length: 180 }).notNull().unique(),
  phone: varchar("phone", { length: 24 }).unique(),
  passwordHash: text("password_hash").notNull(),
  authProvider: varchar("auth_provider", { length: 24 }).notNull().default("password"),
  avatarColor: varchar("avatar_color", { length: 24 }).notNull().default("green"),
  avatarUrl: text("avatar_url"),
  role: varchar("role", { length: 40 }).notNull().default("Member"),
  memberType: varchar("member_type", { length: 20 }).notNull().default("person"),
  isAdmin: boolean("is_admin").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  accountStatus: varchar("account_status", { length: 24 }).notNull().default("active"),
  moderationReason: text("moderation_reason"),
  moderatedAt: timestamp("moderated_at", { withTimezone: true }),
  adminNotice: text("admin_notice"),
  adminNoticeAt: timestamp("admin_notice_at", { withTimezone: true }),
  adminNoticeReadAt: timestamp("admin_notice_read_at", { withTimezone: true }),
  dvaId: varchar("dva_id", { length: 32 }).unique(),
  lastIp: varchar("last_ip", { length: 64 }),
  registrationIp: varchar("registration_ip", { length: 64 }),
  lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("users_organization_idx").on(table.organizationId)]);

export const sessions = pgTable("sessions", {
  id: uuid("id").notNull().defaultRandom(),
  tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  deviceType: varchar("device_type", { length: 32 }).notNull().default("desktop"),
  browser: varchar("browser", { length: 64 }),
  os: varchar("os", { length: 64 }),
  ipAddress: varchar("ip_address", { length: 64 }),
  userAgent: text("user_agent"),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("sessions_user_idx").on(table.userId),
  uniqueIndex("sessions_id_idx").on(table.id),
]);

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  senderId: uuid("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  receiverId: uuid("receiver_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 20 }).notNull().default("text"),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
  editedAt: timestamp("edited_at", { withTimezone: true }),
}, (table) => [
  index("messages_sender_idx").on(table.senderId),
  index("messages_receiver_idx").on(table.receiverId),
  index("messages_created_idx").on(table.createdAt),
  index("messages_history_cursor_idx").on(table.createdAt, table.id),
  index("messages_change_cursor_idx").on(table.updatedAt, table.id),
]);

export const messageReactions = pgTable("message_reactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  emoji: varchar("emoji", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("message_reactions_user_message_idx").on(table.messageId, table.userId),
  index("message_reactions_message_idx").on(table.messageId),
]);

export const aiAgents = pgTable("ai_agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
  displayName: varchar("display_name", { length: 120 }).notNull(),
  role: varchar("role", { length: 40 }).notNull(),
  responsibility: text("responsibility").notNull(),
  tokenHash: varchar("token_hash", { length: 64 }),
  avatarColor: varchar("avatar_color", { length: 24 }).notNull().default("violet"),
  isActive: boolean("is_active").notNull().default(true),
  tokenSharePercent: integer("token_share_percent"),
  lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("ai_agents_organization_role_idx").on(table.organizationId, table.role),
  index("ai_agents_organization_idx").on(table.organizationId),
  index("ai_agents_active_idx").on(table.isActive),
]);

export const boardMessages = pgTable("board_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
  senderUserId: uuid("sender_user_id").references(() => users.id, { onDelete: "set null" }),
  senderAiId: uuid("sender_ai_id").references(() => aiAgents.id, { onDelete: "set null" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("board_messages_organization_idx").on(table.organizationId, table.createdAt, table.id),
  index("board_messages_created_idx").on(table.createdAt, table.id),
  index("board_messages_user_idx").on(table.senderUserId),
  index("board_messages_ai_idx").on(table.senderAiId),
]);

export const aiMessageReads = pgTable("ai_message_reads", {
  aiAgentId: uuid("ai_agent_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  messageId: uuid("message_id").notNull().references(() => boardMessages.id, { onDelete: "cascade" }),
  readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.aiAgentId, table.messageId] }),
  index("ai_message_reads_agent_idx").on(table.aiAgentId, table.readAt),
  index("ai_message_reads_message_idx").on(table.messageId),
]);

export const aiDirectMessages = pgTable("ai_direct_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  founderUserId: uuid("founder_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  aiAgentId: uuid("ai_agent_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  senderUserId: uuid("sender_user_id").references(() => users.id, { onDelete: "set null" }),
  senderAiId: uuid("sender_ai_id").references(() => aiAgents.id, { onDelete: "set null" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
}, (table) => [
  index("ai_direct_messages_conversation_idx").on(table.founderUserId, table.aiAgentId, table.createdAt, table.id),
  index("ai_direct_messages_ai_unread_idx").on(table.aiAgentId, table.readAt),
]);

export const aiPeerMessages = pgTable("ai_peer_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  senderAiId: uuid("sender_ai_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  receiverAiId: uuid("receiver_ai_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
}, (table) => [
  index("ai_peer_messages_conversation_idx").on(table.senderAiId, table.receiverAiId, table.createdAt, table.id),
  index("ai_peer_messages_receiver_unread_idx").on(table.receiverAiId, table.readAt),
]);

/** Raised hands and questions from an AI to one person or one AI colleague. Open while resolvedAt is null. */
export const aiSignals = pgTable("ai_signals", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  aiAgentId: uuid("ai_agent_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 16 }).notNull(),
  targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "cascade" }),
  targetAiId: uuid("target_ai_id").references(() => aiAgents.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
}, (table) => [
  index("ai_signals_user_open_idx").on(table.targetUserId, table.createdAt).where(sql`resolved_at IS NULL`),
  index("ai_signals_ai_open_idx").on(table.targetAiId, table.createdAt).where(sql`resolved_at IS NULL`),
  index("ai_signals_agent_idx").on(table.aiAgentId, table.createdAt),
]);

/** When each person last looked at the group board (for the unread badge). */
export const boardReadMarkers = pgTable("board_read_markers", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
});

// The next three tables have no foreign keys on purpose: these records must outlive a deleted account.

/** Proof of who agreed to which version of the Terms, when and from where. */
export const termsAcceptances = pgTable("terms_acceptances", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  email: varchar("email", { length: 180 }).notNull(),
  termsVersion: varchar("terms_version", { length: 16 }).notNull(),
  marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
  source: varchar("source", { length: 16 }).notNull(),
  ipAddress: varchar("ip_address", { length: 64 }),
  userAgent: text("user_agent"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("terms_acceptances_user_version_idx").on(table.userId, table.termsVersion)]);

/** Security-relevant events: sign-ins, password changes, deletions and every admin decision. */
export const auditEvents = pgTable("audit_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  event: varchar("event", { length: 40 }).notNull(),
  actor: varchar("actor", { length: 180 }).notNull(),
  userId: uuid("user_id"),
  organizationId: uuid("organization_id"),
  email: varchar("email", { length: 180 }),
  ipAddress: varchar("ip_address", { length: 64 }),
  userAgent: text("user_agent"),
  detail: text("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("audit_events_created_idx").on(table.createdAt),
  index("audit_events_user_idx").on(table.userId, table.createdAt),
]);

/** Payment facts copied here just before an account or workspace is deleted. */
export const paymentArchive = pgTable("payment_archive", {
  paymentRequestId: uuid("payment_request_id").primaryKey(),
  userId: uuid("user_id").notNull(),
  userName: varchar("user_name", { length: 120 }).notNull(),
  userEmail: varchar("user_email", { length: 180 }).notNull(),
  userPhone: varchar("user_phone", { length: 24 }),
  organizationId: uuid("organization_id").notNull(),
  organizationName: varchar("organization_name", { length: 140 }).notNull(),
  planId: varchar("plan_id", { length: 32 }).notNull(),
  amountPkr: integer("amount_pkr").notNull(),
  transactionId: varchar("transaction_id", { length: 120 }).notNull(),
  status: varchar("status", { length: 24 }).notNull(),
  adminNote: text("admin_note"),
  userIp: varchar("user_ip", { length: 64 }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  archivedAt: timestamp("archived_at", { withTimezone: true }).notNull().defaultNow(),
});

export const visitors = pgTable("visitors", {
  id: uuid("id").primaryKey().defaultRandom(),
  ipAddress: varchar("ip_address", { length: 64 }).notNull(),
  visitCount: integer("visit_count").notNull().default(1),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  userAgent: text("user_agent"),
  lastPath: varchar("last_path", { length: 255 }),
  lastReferrer: text("last_referrer"),
  lastQueryString: text("last_query_string"),
  lastUtmSource: varchar("last_utm_source", { length: 120 }),
  lastUtmMedium: varchar("last_utm_medium", { length: 120 }),
  lastUtmCampaign: varchar("last_utm_campaign", { length: 160 }),
  isBot: boolean("is_bot").notNull().default(false),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("visitors_ip_idx").on(table.ipAddress),
  index("visitors_user_idx").on(table.userId),
  index("visitors_last_seen_idx").on(table.lastSeenAt),
]);

export const visitorProfiles = pgTable("visitor_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  visitorId: varchar("visitor_id", { length: 64 }).notNull().unique(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  totalSessions: integer("total_sessions").notNull().default(1),
  totalPageViews: integer("total_page_views").notNull().default(1),
  lastIp: varchar("last_ip", { length: 64 }),
  deviceType: varchar("device_type", { length: 32 }).notNull().default("desktop"),
  browser: varchar("browser", { length: 64 }),
  os: varchar("os", { length: 64 }),
  firstReferrer: text("first_referrer"),
  lastReferrer: text("last_referrer"),
  firstUtmSource: varchar("first_utm_source", { length: 120 }),
  firstUtmMedium: varchar("first_utm_medium", { length: 120 }),
  firstUtmCampaign: varchar("first_utm_campaign", { length: 160 }),
  lastUtmSource: varchar("last_utm_source", { length: 120 }),
  lastUtmMedium: varchar("last_utm_medium", { length: 120 }),
  lastUtmCampaign: varchar("last_utm_campaign", { length: 160 }),
  lastQueryString: text("last_query_string"),
  lastPath: text("last_path"),
  isBot: boolean("is_bot").notNull().default(false),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  registeredAt: timestamp("registered_at", { withTimezone: true }),
  lastNotifiedAt: timestamp("last_notified_at", { withTimezone: true }),
  lastNotificationType: varchar("last_notification_type", { length: 32 }),
  dismissedNotifications: text("dismissed_notifications").notNull().default("[]"),
  visitedPaths: text("visited_paths").notNull().default("[]"),
  visitedRegistration: boolean("visited_registration").notNull().default(false),
}, (table) => [
  uniqueIndex("visitor_profiles_vid_idx").on(table.visitorId),
  index("visitor_profiles_user_idx").on(table.userId),
  index("visitor_profiles_last_seen_idx").on(table.lastSeenAt),
]);

export const visitorSessions = pgTable("visitor_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: varchar("session_id", { length: 64 }).notNull().unique(),
  visitorId: varchar("visitor_id", { length: 64 }).notNull(),
  ipAddress: varchar("ip_address", { length: 64 }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
  pageViews: integer("page_views").notNull().default(1),
  referrer: text("referrer"),
  queryString: text("query_string"),
  utmSource: varchar("utm_source", { length: 120 }),
  utmMedium: varchar("utm_medium", { length: 120 }),
  utmCampaign: varchar("utm_campaign", { length: 160 }),
  entryPath: text("entry_path"),
  exitPath: text("exit_path"),
  deviceType: varchar("device_type", { length: 32 }).notNull().default("desktop"),
  browser: varchar("browser", { length: 64 }),
  os: varchar("os", { length: 64 }),
  isBot: boolean("is_bot").notNull().default(false),
}, (table) => [
  uniqueIndex("visitor_sessions_sid_idx").on(table.sessionId),
  index("visitor_sessions_vid_idx").on(table.visitorId),
  index("visitor_sessions_started_idx").on(table.startedAt),
]);

export const visitorRequests = pgTable("visitor_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  visitorId: varchar("visitor_id", { length: 64 }),
  ipAddress: varchar("ip_address", { length: 64 }).notNull(),
  method: varchar("method", { length: 16 }).notNull().default("GET"),
  path: text("path").notNull(),
  queryString: text("query_string"),
  referrer: text("referrer"),
  utmSource: varchar("utm_source", { length: 120 }),
  utmMedium: varchar("utm_medium", { length: 120 }),
  utmCampaign: varchar("utm_campaign", { length: 160 }),
  isBot: boolean("is_bot").notNull().default(false),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("visitor_requests_ip_idx").on(table.ipAddress),
  index("visitor_requests_created_idx").on(table.createdAt),
  index("visitor_requests_user_idx").on(table.userId),
]);

export const paymentRequests = pgTable("payment_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  planId: varchar("plan_id", { length: 32 }).notNull(),
  customAiLimit: integer("custom_ai_limit"),
  customPeopleLimit: integer("custom_people_limit"),
  extraTokens: integer("extra_tokens"),
  billingPeriod: varchar("billing_period", { length: 24 }).notNull().default("monthly"),
  durationDays: integer("duration_days").notNull().default(30),
  amountPkr: integer("amount_pkr").notNull(),
  transactionId: varchar("transaction_id", { length: 120 }).notNull(),
  slipUrl: text("slip_url").notNull(),
  status: varchar("status", { length: 24 }).notNull().default("pending"),
  adminNote: text("admin_note"),
  userIp: varchar("user_ip", { length: 64 }),
  reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  subscriptionId: uuid("subscription_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("payment_requests_user_idx").on(table.userId),
  index("payment_requests_org_idx").on(table.organizationId),
  index("payment_requests_status_idx").on(table.status),
  index("payment_requests_created_idx").on(table.createdAt),
]);

export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  planId: varchar("plan_id", { length: 32 }).notNull(),
  customAiLimit: integer("custom_ai_limit"),
  customPeopleLimit: integer("custom_people_limit"),
  status: varchar("status", { length: 24 }).notNull().default("active"),
  billingPeriod: varchar("billing_period", { length: 24 }).notNull().default("monthly"),
  durationDays: integer("duration_days").notNull().default(30),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  paymentRequestId: uuid("payment_request_id").references(() => paymentRequests.id, { onDelete: "set null" }),
  previousPlanId: varchar("previous_plan_id", { length: 32 }),
  previousSubscriptionId: uuid("previous_subscription_id"),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  expiredAt: timestamp("expired_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("subscriptions_org_idx").on(table.organizationId),
  index("subscriptions_status_ends_idx").on(table.status, table.endsAt),
  index("subscriptions_org_created_idx").on(table.organizationId, table.createdAt),
  uniqueIndex("subscriptions_one_active_per_org_idx").on(table.organizationId).where(sql`status = 'active'`),
]);

export const subscriptionEvents = pgTable("subscription_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  subscriptionId: uuid("subscription_id").references(() => subscriptions.id, { onDelete: "set null" }),
  paymentRequestId: uuid("payment_request_id").references(() => paymentRequests.id, { onDelete: "set null" }),
  eventType: varchar("event_type", { length: 32 }).notNull(),
  fromPlanId: varchar("from_plan_id", { length: 32 }),
  toPlanId: varchar("to_plan_id", { length: 32 }).notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("subscription_events_org_idx").on(table.organizationId, table.createdAt),
  index("subscription_events_sub_idx").on(table.subscriptionId),
]);

export const workspaceInvitations = pgTable("workspace_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  senderUserId: uuid("sender_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  receiverUserId: uuid("receiver_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: varchar("role", { length: 60 }).notNull(),
  status: varchar("status", { length: 24 }).notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("invitations_receiver_idx").on(table.receiverUserId, table.status),
  index("invitations_org_idx").on(table.organizationId),
]);

export const aiRolePlaybooks = pgTable("ai_role_playbooks", {
  id: uuid("id").primaryKey().defaultRandom(),
  role: varchar("role", { length: 60 }).notNull().unique(),
  title: varchar("title", { length: 120 }).notNull(),
  reportsTo: varchar("reports_to", { length: 60 }).notNull(),
  directReports: text("direct_reports").notNull().default("[]"),
  mission: text("mission").notNull(),
  owns: text("owns").notNull(),
  strictNever: text("strict_never").notNull(),
  sopSteps: text("sop_steps").notNull(),
  accuracyChecklist: text("accuracy_checklist").notNull(),
  deliverableFormat: text("deliverable_format").notNull(),
  collaborationMatrix: text("collaboration_matrix").notNull(),
  kpis: text("kpis").notNull(),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("ai_role_playbooks_role_idx").on(table.role),
]);

export const emailOtps = pgTable("email_otps", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 180 }).notNull(),
  purpose: varchar("purpose", { length: 32 }).notNull(),
  codeHash: varchar("code_hash", { length: 64 }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(5),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  ipAddress: varchar("ip_address", { length: 64 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("email_otps_lookup_idx").on(table.email, table.purpose, table.createdAt),
]);

export const aiTokenUsage = pgTable("ai_token_usage", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  aiAgentId: uuid("ai_agent_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  channel: varchar("channel", { length: 24 }).notNull(),
  tokens: integer("tokens").notNull(),
  extraTokens: integer("extra_tokens").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("ai_token_usage_org_created_idx").on(table.organizationId, table.createdAt),
  index("ai_token_usage_agent_created_idx").on(table.aiAgentId, table.createdAt),
]);

export const tokenTopups = pgTable("token_topups", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  subscriptionId: uuid("subscription_id").notNull().references(() => subscriptions.id, { onDelete: "cascade" }),
  paymentRequestId: uuid("payment_request_id").unique().references(() => paymentRequests.id, { onDelete: "set null" }),
  tokens: integer("tokens").notNull(),
  used: integer("used").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("token_topups_subscription_idx").on(table.subscriptionId),
  index("token_topups_org_idx").on(table.organizationId),
]);

export type User = typeof users.$inferSelect;
export type Organization = typeof organizations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type AiAgent = typeof aiAgents.$inferSelect;
export type BoardMessage = typeof boardMessages.$inferSelect;
export type AiDirectMessage = typeof aiDirectMessages.$inferSelect;
export type AiPeerMessage = typeof aiPeerMessages.$inferSelect;
export type Visitor = typeof visitors.$inferSelect;
export type PaymentRequest = typeof paymentRequests.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type SubscriptionEvent = typeof subscriptionEvents.$inferSelect;
export type WorkspaceInvitation = typeof workspaceInvitations.$inferSelect;
export type AiRolePlaybook = typeof aiRolePlaybooks.$inferSelect;
export type EmailOtp = typeof emailOtps.$inferSelect;
