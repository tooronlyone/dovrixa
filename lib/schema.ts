import { boolean, index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 140 }).notNull(),
  slug: varchar("slug", { length: 160 }).notNull().unique(),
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
  lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("users_organization_idx").on(table.organizationId)]);

export const sessions = pgTable("sessions", {
  tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("sessions_user_idx").on(table.userId)]);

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

export type User = typeof users.$inferSelect;
export type Organization = typeof organizations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type AiAgent = typeof aiAgents.$inferSelect;
export type BoardMessage = typeof boardMessages.$inferSelect;
export type AiDirectMessage = typeof aiDirectMessages.$inferSelect;
export type AiPeerMessage = typeof aiPeerMessages.$inferSelect;
