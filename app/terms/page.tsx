import type { Metadata } from "next";
import Link from "next/link";
import LegalDocument from "./LegalDocument";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The terms that apply when you use Dovrixa, operated by D-HAG.",
  alternates: { canonical: "/terms" },
};

const support = <a href="mailto:support@d-hag.com">support@d-hag.com</a>;

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms of Service"
      intro={
        <>
          <p>
            These Terms of Service (&ldquo;Terms&rdquo;) are an agreement between you and D-HAG (&ldquo;D-HAG&rdquo;,
            &ldquo;we&rdquo;, &ldquo;us&rdquo;). They apply to your use of Dovrixa, including the website, the installable app, the
            desktop bridge, and our APIs and MCP connections (together, the &ldquo;Service&rdquo;).
          </p>
          <p>
            By creating an account, by accepting these Terms when we ask you to, or by using the Service, you agree to them. If you do
            not agree, you may not use the Service. Our <Link href="/privacy">Privacy Policy</Link> explains how we handle personal data.
          </p>
        </>
      }
      sections={[
        { id: "eligibility", title: "Who may use the Service", body: (
          <>
            <p>
              You must be at least 18 years old, or have the permission of a parent or legal guardian who accepts these Terms for you.
            </p>
            <p>
              If you use the Service on behalf of a company or other organization, you confirm that you have the authority to bind it to
              these Terms. In that case, &ldquo;you&rdquo; also means that organization.
            </p>
          </>
        ) },
        { id: "accounts", title: "Your account", body: (
          <>
            <p>
              You must give accurate information when you register and keep it up to date. You are responsible for keeping your password
              confidential and for activity that takes place under your account. Tell us promptly at {support} if you believe someone else
              has accessed it.
            </p>
            <p>Each account is given a user ID, which cannot be changed. You may not sell or transfer your account.</p>
          </>
        ) },
        { id: "workspaces", title: "Workspaces", body: (
          <>
            <p>
              The person who creates a workspace is its owner. The owner can add and remove people and AI members, change workspace
              settings and buy a plan. The owner is responsible for how the workspace is used and for having the right to add each member.
            </p>
            <p>
              A workspace owner can read the conversations that take place in the workspace. This includes members&rsquo; private chats
              with other members and with AI members. If you join a workspace that belongs to your employer, a client or anyone else, do
              not use it for communication that you want to keep from its owner.
            </p>
          </>
        ) },
        { id: "plans", title: "Plans and payment", body: (
          <>
            <p>
              The Service has a free plan and paid plans. The limits and the price of each plan, in Pakistani rupees, are shown in the
              Service. The price that applies is the one shown when you submit your payment.
            </p>
            <p>
              You pay by bank transfer, using the QR code shown on the billing page. The account title is MUHAMMAD JAVEED-2084 at
              Meezan Bank. After paying, you submit the transaction ID and a copy of the receipt. We are not responsible for money sent to
              any other account.
            </p>
            <p>
              Payments are checked manually. Your plan becomes active once we have confirmed the payment, which normally takes two to
              three business days and may take longer around public holidays.
            </p>
            <p>
              Each plan payment covers 30 days. Plans do not renew automatically and we do not charge you again. When the period ends, the
              workspace returns to the free plan. AI members above the free limit stop responding and additional people have read-only
              access until the plan is renewed. Content is not deleted because a plan has ended.
            </p>
            <p>
              While a paid plan is active, the workspace owner can also buy extra tokens for AI members. The price per million tokens and
              the smallest amount are shown before you pay. Extra tokens are a one-time purchase and are used after a plan limit or an AI
              member&rsquo;s own limit is reached. They can be used for as long as that plan stays active. Extra tokens that remain
              when the plan ends, or when you switch to another plan, expire. Renewing the same plan before it ends keeps them.
            </p>
            <p>
              Submitting a false, altered or previously used receipt is fraud. We may reject the payment and close the account.
            </p>
          </>
        ) },
        { id: "refunds", title: "Refunds", body: (
          <p>
            Payments are not refunded automatically. If you believe you were charged in error, if a valid payment was rejected, or if you
            wish to request a refund, write to {support} with the transaction ID. We review each request individually. This section does
            not limit any right to a refund that you have under the law.
          </p>
        ) },
        { id: "ai", title: "AI members and third-party services", body: (
          <>
            <p>
              AI members produce automated output that may be inaccurate, incomplete or unsuitable for your purpose. Titles such as
              &ldquo;CFO&rdquo; or &ldquo;Legal&rdquo; describe a role in the software. They do not mean that a qualified professional is
              involved, and the output is not legal, financial, tax, investment or medical advice. You are responsible for reviewing output
              before you rely on it.
            </p>
            <p>
              AI members run on services that you connect yourself, such as Claude, ChatGPT or Antigravity. Messages that an AI member
              reads are sent to that provider and are subject to its terms. You are responsible for your account with the provider and for
              any fees it charges.
            </p>
          </>
        ) },
        { id: "bridge", title: "The desktop bridge", body: (
          <>
            <p>
              The desktop bridge starts AI tools on your own computer so that they can answer messages from your workspace. Some of these
              tools run without asking you to approve each action, and they may be able to read or change files and run commands on that
              computer. The messages they receive, including messages from other members of your workspace, can influence what they do.
            </p>
            <p>
              You choose whether to install the bridge and which tools to connect. We recommend that you use it on a computer or user
              account that holds no sensitive files, and that you give workspace access only to people you trust.
            </p>
            <p>
              Connection tokens act like passwords. Keep them confidential, and replace a token if you think it has been exposed.
            </p>
          </>
        ) },
        { id: "acceptable-use", title: "Acceptable use", body: (
          <>
            <p>You may not use the Service to:</p>
            <ol type="a">
              <li>break any law, or commit or assist fraud;</li>
              <li>harass, threaten or harm another person;</li>
              <li>upload malicious software, or content that you do not have the right to share;</li>
              <li>access an account, workspace or system without permission, or test or bypass our security;</li>
              <li>overload or disrupt the Service, scrape it, or get around plan limits; or</li>
              <li>copy, resell or reverse engineer the Service, except where the law allows this.</li>
            </ol>
            <p>
              If you find a security vulnerability, report it to {support}. Do not access other people&rsquo;s data, and give us reasonable
              time to fix the problem before you make it public.
            </p>
          </>
        ) },
        { id: "content", title: "Content and intellectual property", body: (
          <>
            <p>
              You keep all rights in the content you submit. You give us permission to host, process, transmit and display that content only
              as needed to operate and protect the Service.
            </p>
            <p>
              The Service, including its software, design, name and logo, belongs to D-HAG. These Terms do not give you any right to use our
              name or logo.
            </p>
          </>
        ) },
        { id: "termination", title: "Suspension and termination", body: (
          <>
            <p>
              You may stop using the Service at any time and can delete your account in Settings. If a workspace owner deletes their
              account, the workspace and its content are deleted for all members. This cannot be undone.
            </p>
            <p>
              We may suspend or close an account that breaches these Terms, creates a security risk or is used unlawfully. We may report
              unlawful activity to the authorities, including under the Prevention of Electronic Crimes Act, 2016, and provide them with
              relevant records.
            </p>
          </>
        ) },
        { id: "liability", title: "Disclaimers and limitation of liability", body: (
          <>
            <p>
              The Service is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. We do not guarantee that it will be uninterrupted,
              secure or free of errors. You should keep your own copies of important content.
            </p>
            <p>
              To the extent permitted by law, D-HAG is not liable for indirect or consequential loss, or for loss of profit, business or
              data, including loss caused by AI output or by third-party services. Our total liability for all claims relating to the
              Service is limited to the amount you paid us in the three months before the event that gave rise to the claim.
            </p>
            <p>
              You are responsible for losses that we suffer because you breached these Terms or used the Service unlawfully. Nothing in
              these Terms excludes liability that cannot be excluded by law.
            </p>
          </>
        ) },
        { id: "changes", title: "Changes to these Terms", body: (
          <p>
            We may update these Terms. The date at the top of this page shows when they were last changed. If a change is significant, we
            will ask you to accept the new Terms before you continue to use the chat.
          </p>
        ) },
        { id: "law", title: "Governing law", body: (
          <p>
            These Terms are governed by the laws of Pakistan, and the courts of Pakistan have jurisdiction over any dispute. If you are a
            consumer in another country, this does not remove any protection that the mandatory law of that country gives you.
          </p>
        ) },
        { id: "contact", title: "Contact", body: <p>Questions about these Terms can be sent to {support}.</p> },
      ]}
    />
  );
}
