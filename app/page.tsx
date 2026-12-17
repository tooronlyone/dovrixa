import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  Cpu,
  Globe,
  Info,
  LayoutDashboard,
  Lock,
  Megaphone,
  MessageCircle,
  MessageSquare,
  PlayCircle,
  Plug,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Wallet,
} from "lucide-react";
import { GetAppButton } from "./InstallApp";
import { ContactForm, DemoVideo } from "./HomeClient";
import styles from "./home.module.css";
import { getCurrentUser } from "@/lib/auth";
import { AI_PRESETS, PLANS, PLAN_IDS, planLimitLabel } from "@/lib/plans";

export const dynamic = "force-dynamic";

const DESCRIPTION =
  "Your AI team — CEO, Marketing, Sales & Finance — in one chat. Write a task in plain language and get plans, posts, customer replies and budgets. Runs on the Claude or ChatGPT you already use. Start free, no card needed.";

const TITLE = "Dovrixa — Your AI Team (CEO, Marketing, Sales, Finance) in One Chat";

// A page's openGraph/twitter blocks replace the layout's blocks entirely, so repeat every field here.
export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "/",
    siteName: "Dovrixa by D-HAG",
    title: TITLE,
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
  },
};

const STEPS = [
  { icon: LayoutDashboard, text: "Create your free workspace" },
  { icon: Plug, text: "Connect your Claude or ChatGPT with the Bridge app" },
  { icon: MessageSquare, text: "Ask your AI team: “Make this week’s plan for my business”" },
];

const EXAMPLES = [
  { icon: CalendarDays, ask: "Plan my business week", get: "A weekly plan with tasks" },
  { icon: Megaphone, ask: "Write 5 Instagram posts for my shop", get: "Ready-to-post captions" },
  { icon: MessageCircle, ask: "Reply to this angry customer", get: "A polite reply draft" },
  { icon: Wallet, ask: "Track this month’s expenses", get: "An expense summary" },
];

const NEEDS = [
  "Your own Claude or ChatGPT account (free or paid). Heavy use may hit that app’s limits.",
  "The Dovrixa Bridge app on your computer, and internet on.",
  "Dovrixa helps you think, write and plan. Decisions and payments stay with you.",
];

const FEATURED_ROLES = ["CEO", "CMO", "CFO", "Sales", "Support", "Content", "Social", "Research"];

const SECURITY = [
  {
    icon: <Cpu size={20} color="#818cf8" />,
    title: "Per-AI Revocable MCP",
    desc: "Every AI agent gets its own isolated Model Context Protocol (MCP) URL and Bearer token for external AI clients.",
  },
  {
    icon: <MessageSquare size={20} color="#34d399" />,
    title: "Group Board & Private Chats",
    desc: "Coordinate high-level decisions on the Group Board while AIs and team members collaborate in private threads.",
  },
  {
    icon: <ShieldCheck size={20} color="#60a5fa" />,
    title: "AES-256-GCM & Tenant Isolation",
    desc: "All chat messages are encrypted at rest with per-organization AES-256-GCM keys, transmitted over TLS, and strictly scoped to your organization ID.",
  },
  {
    icon: <Lock size={20} color="#fbbf24" />,
    title: "Role-Scoped Accuracy",
    desc: "Each AI operates strictly within its own domain (CEO, CTO, CFO, CMO, Legal, QA, Security) without cross-role guesswork.",
  },
];

const FAQ = [
  {
    q: "Is it really free?",
    a: `Yes. The Free plan gives you ${PLANS.free.presetLimit} AI roles (CEO, Strategy and Operations) with no time limit and no card. You only pay if you choose a bigger plan later.`,
  },
  {
    q: "Do I need ChatGPT or Claude?",
    a: "Yes. Dovrixa uses your own Claude or ChatGPT account to do the thinking — a free account works to start. The Bridge app on your computer connects that account to your AI team.",
  },
  {
    q: "Is my data safe?",
    a: "Your chats are encrypted with your workspace’s own key, sent over a secure connection, and kept separate from every other business. Each AI can only see its own work area, and you can switch off any AI’s access at any time.",
  },
  {
    q: "Can I use it outside Pakistan?",
    a: "Yes. Anyone can start on the Free plan today. Paid plans are in PKR for now; international payments are coming soon.",
  },
  {
    q: "What happens if my AI limit runs out?",
    a: "If your Claude or ChatGPT account reaches its usage limit, your AI team pauses until that limit resets, or you can upgrade that account. Your Dovrixa plan also has its own usage limit, shown in Settings; it resets automatically.",
  },
];

function tokens(n: number) {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : `${Math.round(n / 1000)}K`;
}

type Preset = (typeof AI_PRESETS)[number];

function RoleCard({ preset }: { preset: Preset }) {
  return (
    <div className={styles.role}>
      <div className={styles.roleHead}>
        <span aria-hidden="true">{preset.emoji}</span>
        <strong>{preset.displayName} ({preset.role})</strong>
      </div>
      <div className={styles.roleTitle}>{preset.title}</div>
      <p className={styles.roleText}>{preset.responsibility}</p>
    </div>
  );
}

export default async function HomePage() {
  const currentUser = await getCurrentUser();
  const startHref = currentUser ? "/chat" : "/login";
  const featured = FEATURED_ROLES.map((role) => AI_PRESETS.find((p) => p.role === role)).filter((p): p is Preset => Boolean(p));
  const otherRoles = AI_PRESETS.filter((p) => !FEATURED_ROLES.includes(p.role));

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.logo}>
            <Image src="/brand/dovrixa-logo-light.svg" alt="Dovrixa" width={136} height={40} unoptimized priority />
          </Link>
          <nav className={styles.nav}>
            <a href="#how" className={styles.navLink}>How it works</a>
            <a href="#roles" className={styles.navLink}>AI Roles</a>
            <a href="#pricing" className={styles.navLink}>Pricing</a>
            <a href="#faq" className={styles.navLink}>FAQ</a>
            <div className={styles.navActions}>
              <GetAppButton />
              {currentUser ? (
                <Link href="/chat" className={styles.btnSmall}>Open Workspace <ArrowRight size={15} /></Link>
              ) : (
                <>
                  <Link href="/login" className={styles.btnSmallGhost}>Login</Link>
                  <Link href="/login" className={styles.btnSmall}>Start Free</Link>
                </>
              )}
            </div>
          </nav>
        </div>
      </header>

      {/* 1. Hero */}
      <section className={styles.hero}>
        <div className={styles.pill}><Sparkles size={14} /> For small businesses · by D-HAG</div>
        <h1 className={styles.h1}>
          Your <em>AI team</em> — CEO, Marketing, Sales &amp; Finance — in one chat.
        </h1>
        <p className={styles.heroSub}>
          Write a task in plain language. Your AI team plans it, discusses it, and delivers the work: plans, posts,
          customer replies, budgets. Runs on the Claude or ChatGPT you already use.
        </p>
        <div className={styles.ctaRow}>
          <Link href={startHref} className={styles.btnPrimary}>
            {currentUser ? "Go to Your Workspace" : "Start Free — no card needed"} <ArrowRight size={18} />
          </Link>
          <a href="#demo" className={styles.btnSecondary}>
            <PlayCircle size={18} /> Watch 1-min demo
          </a>
        </div>
        <p className={styles.heroNote}>
          <strong>Free plan:</strong> {PLANS.free.presetLimit} AI roles · No payment required
        </p>
      </section>

      {/* 2. Demo video */}
      <section id="demo" className={styles.section} style={{ paddingTop: 16 }}>
        <div className={styles.videoWrap}>
          <DemoVideo />
          <p className={styles.caption}>Setup in 5 minutes (Urdu/Hindi)</p>
        </div>
      </section>

      {/* 3. How it works */}
      <section id="how" className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>How it works</span>
          <h2 className={styles.h2}>Start in 3 simple steps</h2>
        </div>
        <div className={styles.steps}>
          {STEPS.map(({ icon: Icon, text }, i) => (
            <div key={text} className={`${styles.card} ${styles.step}`}>
              <div className={styles.stepTop}>
                <span className={styles.stepIcon}><Icon size={22} /></span>
                <span className={styles.stepNum}>Step {i + 1}</span>
              </div>
              <p className={styles.stepText}>{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. What you can ask */}
      <section id="examples" className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>What you can ask</span>
          <h2 className={styles.h2}>Type it like you’d tell a staff member</h2>
        </div>
        <div className={styles.examples}>
          {EXAMPLES.map(({ icon: Icon, ask, get }) => (
            <div key={ask} className={styles.card}>
              <div className={styles.ask}>“{ask}”</div>
              <div className={styles.get}>
                <ArrowRight size={16} /> <Icon size={16} style={{ color: "#a5b4fc" }} /> <span>{get}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 5. What you need */}
      <section id="needs" className={styles.section}>
        <div className={styles.needs}>
          <h2 className={styles.needsTitle}><Info size={22} /> What you need</h2>
          <ul className={styles.needsList}>
            {NEEDS.map((item) => (
              <li key={item}><Check size={18} /> {item}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* 6. AI roles */}
      <section id="roles" className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>Your AI team</span>
          <h2 className={styles.h2}>Meet your AI roles</h2>
          <p className={styles.lead}>Each AI has one job and sticks to it. Start with 3 on the Free plan, grow to all 25.</p>
        </div>
        <div className={styles.roles}>
          {featured.map((preset) => <RoleCard key={preset.role} preset={preset} />)}
        </div>
        <details className={styles.moreRoles}>
          <summary>
            <span className={styles.showLabel}>See all {AI_PRESETS.length} roles</span>
            <span className={styles.hideLabel}>Show fewer roles</span>
            <ChevronDown size={16} className={styles.chev} />
          </summary>
          <div className={styles.roles}>
            {otherRoles.map((preset) => <RoleCard key={preset.role} preset={preset} />)}
          </div>
        </details>
      </section>

      {/* 7. Pricing */}
      <section id="pricing" className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>Simple plans</span>
          <h2 className={styles.h2}>Start free, grow your AI team</h2>
        </div>
        <div className={styles.plans}>
          {PLAN_IDS.map((id) => {
            const plan = PLANS[id];
            const highlight = id === "agency";
            const custom = plan.id === "custom_agency";
            return (
              <div key={plan.id} className={`${styles.plan} ${highlight ? styles.planHighlight : ""}`}>
                <div>
                  <div className={styles.planName}>{plan.name.toUpperCase()}</div>
                  <div className={styles.planPrice}>
                    {plan.pricePkr === 0 ? "Free" : custom ? `From PKR ${plan.pricePkr.toLocaleString()}` : `PKR ${plan.pricePkr.toLocaleString()}`}
                    {plan.pricePkr > 0 && <span> /month</span>}
                  </div>
                  <ul className={styles.planList}>
                    <li><Bot size={15} color="#818cf8" /> {custom ? `${plan.aiLimit}+ AI members (PKR 90/extra)` : `${planLimitLabel(plan.aiLimit)} AI members`}</li>
                    <li><UsersRound size={15} color="#818cf8" /> {custom ? `${plan.peopleLimit}+ human members (PKR 160/extra)` : `${planLimitLabel(plan.peopleLimit)} human members`}</li>
                    <li><Check size={15} color="#34d399" /> {plan.customAiProfiles ? "Fully custom AI profiles" : `${plan.presetLimit} managed AI roles`}</li>
                    <li>
                      <Check size={15} color="#34d399" /> {tokens(plan.fiveHourTokenLimit)}{custom ? "+" : ""} tokens / 5 hrs · {tokens(plan.weeklyTokenLimit)}{custom ? "+" : ""} / week
                    </li>
                  </ul>
                </div>
                <div>
                  <Link href="/login" className={`${styles.planBtn} ${highlight || plan.pricePkr === 0 ? styles.planBtnPrimary : ""}`}>
                    {plan.pricePkr === 0 ? "Start Free" : `Choose ${plan.name}`}
                  </Link>
                  {plan.pricePkr === 0 && <p className={styles.planNote}>No card needed.</p>}
                </div>
              </div>
            );
          })}
        </div>
        <p className={styles.intlNote}>
          <Globe size={18} /> Outside Pakistan? Start on the Free plan now. International payments coming soon.
        </p>
      </section>

      {/* 8. Security */}
      <section id="security" className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>Security</span>
          <h2 className={styles.h2}>Private &amp; secure by design</h2>
        </div>
        <div className={styles.grid4}>
          {SECURITY.map((item) => (
            <div key={item.title} className={styles.card}>
              <div style={{ marginBottom: 12 }}>{item.icon}</div>
              <h3 className={styles.cardTitle}>{item.title}</h3>
              <p className={styles.cardText}>{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 9. FAQ */}
      <section id="faq" className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>FAQ</span>
          <h2 className={styles.h2}>Common questions</h2>
        </div>
        <div className={styles.faq}>
          {FAQ.map((item) => (
            <details key={item.q} className={styles.faqItem}>
              <summary>{item.q} <ChevronDown size={18} className={styles.chev} /></summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* 10. Contact */}
      <section id="contact" className={styles.section} style={{ paddingBottom: 72 }}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>Free setup help</span>
          <h2 className={styles.h2}>Need help with setup?</h2>
          <p className={styles.lead}>Leave your email and we’ll help you set up Dovrixa.</p>
        </div>
        <div className={styles.contact}>
          <ContactForm />
        </div>
      </section>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span>© {new Date().getFullYear()} Dovrixa by D-HAG. All rights reserved.</span>
          <div className={styles.footerLinks}>
            <Link href="/login">Login</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
