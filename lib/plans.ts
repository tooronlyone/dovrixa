export const PLAN_IDS = ["free", "pro", "agency", "custom_agency"] as const;
export type PlanId = typeof PLAN_IDS[number];

export type PlanDefinition = {
  id: PlanId;
  name: string;
  pricePkr: number;
  aiLimit: number | null;
  peopleLimit: number | null;
  presetLimit: number;
  customAiProfiles: boolean;
  fiveHourTokenLimit: number;
  weeklyTokenLimit: number;
};

export const CUSTOM_AGENCY_BASE_PRICE_PKR = 1599;
export const CUSTOM_AGENCY_BASE_AI_LIMIT = 25;
export const CUSTOM_AGENCY_BASE_PEOPLE_LIMIT = 10;
export const CUSTOM_AGENCY_MIN_AI_LIMIT = 26;
export const CUSTOM_AGENCY_MIN_PEOPLE_LIMIT = 11;
export const CUSTOM_AGENCY_EXTRA_AI_PRICE_PKR = 90;
export const CUSTOM_AGENCY_EXTRA_PEOPLE_PRICE_PKR = 160;
export const CUSTOM_AGENCY_BASE_5H_TOKENS = 1_500_000;
export const CUSTOM_AGENCY_BASE_WEEKLY_TOKENS = 7_500_000;
export const CUSTOM_AGENCY_EXTRA_AI_5H_TOKENS = 60_000;
export const CUSTOM_AGENCY_EXTRA_AI_WEEKLY_TOKENS = 300_000;

/** Extra tokens: bought once in millions (M), usable while the current plan stays active. */
export const EXTRA_TOKENS_ID = "extra_tokens";
export const EXTRA_TOKENS_MIN_M = 1;
export const EXTRA_TOKENS_MAX_M = 100;
export const EXTRA_TOKENS_PRICE_PER_M_PKR = 300;

/**
 * How a workspace divides its AI tokens:
 * shared = one pool for all, equal = the same part for every AI,
 * max = no AI may use more than a set part, custom = the owner sets a part per AI.
 */
export const TOKEN_SHARE_MODES = ["shared", "equal", "max", "custom"] as const;
export type TokenShareMode = typeof TOKEN_SHARE_MODES[number];

export function normalizeTokenShareMode(value: unknown): TokenShareMode {
  return (TOKEN_SHARE_MODES as readonly unknown[]).includes(value) ? value as TokenShareMode : "shared";
}

/** Label for a payment: a plan name, or the number of extra tokens bought. */
export function paymentLabel(planId: string, extraTokens?: number | null): string {
  if (planId === EXTRA_TOKENS_ID) return extraTokens ? `${(extraTokens / 1_000_000).toLocaleString()}M EXTRA TOKENS` : "EXTRA TOKENS";
  return planId.replace(/_/g, " ").toUpperCase();
}

export function normalizeCustomAgencyLimits(aiLimit?: number | null, peopleLimit?: number | null) {
  const ai = Number.isFinite(Number(aiLimit))
    ? Math.max(CUSTOM_AGENCY_MIN_AI_LIMIT, Math.floor(Number(aiLimit)))
    : CUSTOM_AGENCY_MIN_AI_LIMIT;
  const people = Number.isFinite(Number(peopleLimit))
    ? Math.max(CUSTOM_AGENCY_MIN_PEOPLE_LIMIT, Math.floor(Number(peopleLimit)))
    : CUSTOM_AGENCY_MIN_PEOPLE_LIMIT;
  return { aiLimit: ai, peopleLimit: people };
}

export function calculateCustomAgencyPrice(aiLimit?: number | null, peopleLimit?: number | null): number {
  const normalized = normalizeCustomAgencyLimits(aiLimit, peopleLimit);
  const extraAis = normalized.aiLimit - CUSTOM_AGENCY_BASE_AI_LIMIT;
  const extraPeople = normalized.peopleLimit - CUSTOM_AGENCY_BASE_PEOPLE_LIMIT;
  return (
    CUSTOM_AGENCY_BASE_PRICE_PKR +
    extraAis * CUSTOM_AGENCY_EXTRA_AI_PRICE_PKR +
    extraPeople * CUSTOM_AGENCY_EXTRA_PEOPLE_PRICE_PKR
  );
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    pricePkr: 0,
    aiLimit: 3,
    peopleLimit: 1,
    presetLimit: 3,
    customAiProfiles: false,
    fiveHourTokenLimit: 100_000,
    weeklyTokenLimit: 500_000,
  },
  pro: {
    id: "pro",
    name: "Pro",
    pricePkr: 999,
    aiLimit: 10,
    peopleLimit: 5,
    presetLimit: 10,
    customAiProfiles: false,
    fiveHourTokenLimit: 500_000,
    weeklyTokenLimit: 2_500_000,
  },
  agency: {
    id: "agency",
    name: "Agency",
    pricePkr: 1599,
    aiLimit: 25,
    peopleLimit: 10,
    presetLimit: 25,
    customAiProfiles: false,
    fiveHourTokenLimit: 1_500_000,
    weeklyTokenLimit: 7_500_000,
  },
  custom_agency: {
    id: "custom_agency",
    name: "Custom Agency",
    pricePkr: calculateCustomAgencyPrice(CUSTOM_AGENCY_MIN_AI_LIMIT, CUSTOM_AGENCY_MIN_PEOPLE_LIMIT),
    aiLimit: CUSTOM_AGENCY_MIN_AI_LIMIT,
    peopleLimit: CUSTOM_AGENCY_MIN_PEOPLE_LIMIT,
    presetLimit: 25,
    customAiProfiles: true,
    fiveHourTokenLimit: CUSTOM_AGENCY_BASE_5H_TOKENS + CUSTOM_AGENCY_EXTRA_AI_5H_TOKENS,
    weeklyTokenLimit: CUSTOM_AGENCY_BASE_WEEKLY_TOKENS + CUSTOM_AGENCY_EXTRA_AI_WEEKLY_TOKENS,
  },
};

export function resolveEffectivePlan(
  planId: PlanId,
  customLimits?: { aiLimit?: number | null; peopleLimit?: number | null } | null,
): PlanDefinition {
  const base = PLANS[planId];
  if (planId !== "custom_agency") return base;
  const normalized = normalizeCustomAgencyLimits(customLimits?.aiLimit, customLimits?.peopleLimit);
  const extraAis = normalized.aiLimit - CUSTOM_AGENCY_BASE_AI_LIMIT;
  return {
    ...base,
    aiLimit: normalized.aiLimit,
    peopleLimit: normalized.peopleLimit,
    pricePkr: calculateCustomAgencyPrice(normalized.aiLimit, normalized.peopleLimit),
    fiveHourTokenLimit: CUSTOM_AGENCY_BASE_5H_TOKENS + extraAis * CUSTOM_AGENCY_EXTRA_AI_5H_TOKENS,
    weeklyTokenLimit: CUSTOM_AGENCY_BASE_WEEKLY_TOKENS + extraAis * CUSTOM_AGENCY_EXTRA_AI_WEEKLY_TOKENS,
  };
}

export const AI_PRESETS = [
  { role: "CEO", displayName: "Apex", title: "Chief Executive", emoji: "👑", responsibility: "Coordinates executive priorities, aligns the AI team, and prepares final recommendations." },
  { role: "CSO", displayName: "Atlas", title: "Strategy Lead", emoji: "🧠", responsibility: "Builds business strategy, decision frameworks, market plans, and expansion roadmaps." },
  { role: "COO", displayName: "Orbit", title: "Operations Lead", emoji: "⚙️", responsibility: "Plans daily operations, workflows, task ownership, and execution follow-through." },
  { role: "CTO", displayName: "Nova", title: "Technology Lead", emoji: "💻", responsibility: "Handles system architecture, technical specifications, code review, and engineering roadmaps." },
  { role: "CMO", displayName: "Echo", title: "Marketing Lead", emoji: "📣", responsibility: "Plans branding, campaigns, content direction, and customer acquisition." },
  { role: "CFO", displayName: "Ledger", title: "Finance Lead", emoji: "💰", responsibility: "Supports budgeting, revenue analysis, cost planning, and financial reporting." },
  { role: "CPO", displayName: "Pixel", title: "Product Lead", emoji: "📦", responsibility: "Shapes product strategy, feature priorities, user experience, and release planning." },
  { role: "CAIO", displayName: "Neural", title: "AI Research Lead", emoji: "🔬", responsibility: "Evaluates AI models, automation opportunities, research, and responsible AI adoption." },
  { role: "CRO", displayName: "Quota", title: "Revenue Lead", emoji: "📊", responsibility: "Develops sales strategy, revenue experiments, pipeline reviews, and growth forecasts." },
  { role: "HR", displayName: "People", title: "People Operations", emoji: "🤝", responsibility: "Supports hiring plans, onboarding, team policies, performance systems, and culture." },
  { role: "Legal", displayName: "Lex", title: "Legal Advisor", emoji: "⚖️", responsibility: "Organizes legal questions, contract review checklists, compliance risks, and policy drafts." },
  { role: "Sales", displayName: "Closer", title: "Sales Coach", emoji: "🎯", responsibility: "Creates outreach plans, discovery questions, objection handling, and sales playbooks." },
  { role: "Support", displayName: "Care", title: "Customer Support", emoji: "🎧", responsibility: "Drafts customer replies, support workflows, help content, and service improvement plans." },
  { role: "Growth", displayName: "Scale", title: "Growth Marketer", emoji: "🚀", responsibility: "Runs funnel analysis, acquisition experiments, retention ideas, and growth reporting." },
  { role: "Content", displayName: "Scribe", title: "Content Strategist", emoji: "✍️", responsibility: "Plans editorial calendars, brand messaging, content briefs, and distribution." },
  { role: "Social", displayName: "Pulse", title: "Social Media Manager", emoji: "📱", responsibility: "Plans social content, community engagement, publishing schedules, and performance reviews." },
  { role: "SEO", displayName: "Rank", title: "SEO Specialist", emoji: "🔎", responsibility: "Builds keyword plans, content optimization briefs, technical SEO checks, and ranking reports." },
  { role: "Data", displayName: "Prism", title: "Data Analyst", emoji: "📈", responsibility: "Turns business data into dashboards, insights, performance summaries, and decisions." },
  { role: "Research", displayName: "Scout", title: "Market Researcher", emoji: "🗺️", responsibility: "Researches markets, competitors, customers, trends, and opportunity signals." },
  { role: "Project", displayName: "Sprint", title: "Project Manager", emoji: "🗂️", responsibility: "Creates project plans, milestones, risk logs, status reports, and action tracking." },
  { role: "Executive Assistant", displayName: "Memo", title: "Executive Assistant", emoji: "📋", responsibility: "Prepares meeting notes, executive summaries, schedules, and action-item follow-up." },
  { role: "Design", displayName: "Canvas", title: "Design Advisor", emoji: "🎨", responsibility: "Supports visual direction, design critiques, creative briefs, and interface consistency." },
  { role: "QA", displayName: "Verify", title: "Quality Assurance", emoji: "✅", responsibility: "Creates test plans, acceptance checks, bug reports, and release-quality reviews." },
  { role: "Security", displayName: "Guard", title: "Security Advisor", emoji: "🛡️", responsibility: "Reviews security risks, access controls, incident checklists, and safe operating practices." },
  { role: "Procurement", displayName: "Source", title: "Procurement Advisor", emoji: "🧾", responsibility: "Supports vendor comparisons, purchasing checklists, negotiation preparation, and cost reviews." },
] as const;

export function normalizePlan(value: unknown): PlanId {
  return typeof value === "string" && (PLAN_IDS as readonly string[]).includes(value) ? value as PlanId : "free";
}

export function planLimitLabel(value: number | null) {
  return value === null ? "Unlimited" : String(value);
}
