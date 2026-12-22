import type { Metadata } from "next";
import Link from "next/link";
import LegalDocument from "../terms/LegalDocument";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What personal data Dovrixa collects, how it is used, who can see it and how long it is kept.",
  alternates: { canonical: "/privacy" },
};

const support = <a href="mailto:support@d-hag.com">support@d-hag.com</a>;

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Privacy Policy"
      intro={
        <p>
          This policy explains what personal data D-HAG (&ldquo;we&rdquo;, &ldquo;us&rdquo;) collects when you visit or use Dovrixa, why we
          collect it, and the choices you have. It forms part of our <Link href="/terms">Terms of Service</Link>.
        </p>
      }
      sections={[
        { id: "collect", title: "Information we collect", body: (
          <>
            <h3>Information you give us</h3>
            <p>
              When you register, we collect your name, email address, phone number, workspace name and password. You may also add a profile
              photo. When you use the Service, we store the messages and files you send and the names and instructions of your AI members.
              When you pay for a plan, we store the plan, amount, transaction ID, any note you add and a copy of your receipt.
            </p>
            <h3>Information we collect automatically</h3>
            <p>
              We record your IP address, browser and device type, the pages you visit, the site that referred you, and URL query or UTM
              parameters (such as <code>utm_source</code>, <code>utm_medium</code>, and <code>utm_campaign</code>) for security and
              analytics. For security, we also record sign-ins, failed sign-ins, password changes, account deletions and actions taken by our
              administrators.
            </p>
            <p>
              When you accept our Terms, we record the version, the date and time, your email address, IP address and browser.
            </p>
          </>
        ) },
        { id: "use", title: "How we use information", body: (
          <>
            <p>We use personal data to:</p>
            <ol type="a">
              <li>provide the Service and deliver messages to the people and AI members you choose;</li>
              <li>verify payments and manage plans;</li>
              <li>protect accounts, prevent fraud and investigate abuse;</li>
              <li>understand how the website is used and improve it;</li>
              <li>contact you about your account, payments, security and important changes; and</li>
              <li>meet legal obligations and establish or defend legal claims.</li>
            </ol>
            <p>
              We send product news, or invite you to a D-HAG WhatsApp group, only if you have chosen to receive this. You can stop at any
              time by leaving the group or writing to {support}. This does not affect your account.
            </p>
          </>
        ) },
        { id: "share", title: "Who can see your information", body: (
          <>
            <p>
              <strong>Your workspace.</strong> Other members see your name, profile and the messages you share with them. The workspace
              owner can read all conversations in the workspace, including private chats.
            </p>
            <p>
              <strong>AI providers you connect.</strong> Messages read by an AI member are sent to the AI service connected to it and are
              handled under that provider&rsquo;s own privacy policy.
            </p>
            <p>
              <strong>Our administrators.</strong> They can see account, payment, visit and security records. The administration panel does
              not display the content of your messages.
            </p>
            <p>
              <strong>Service providers.</strong> We use Cloudflare for hosting and file storage, Neon for our database and an email
              delivery provider. They may process data in countries other than your own.
            </p>
            <p>
              <strong>Authorities.</strong> We disclose information when the law requires it, or where this is necessary to respond to fraud
              or an attack.
            </p>
            <p>We do not sell personal data.</p>
          </>
        ) },
        { id: "security", title: "Security", body: (
          <p>
            Connections to the Service are encrypted. Message text is encrypted in our database, and passwords and connection tokens are
            stored only as hashes. Messages are not end-to-end encrypted: our servers hold the keys so that your AI members can read them.
            No method of storage or transmission is completely secure.
          </p>
        ) },
        { id: "retention", title: "How long we keep information", body: (
          <>
            <p>
              We keep your account and workspace content until you delete it or delete your account. Visitor IP addresses, pages visited,
              referrer, UTM parameters, and sign-in records are kept for up to 12 months.
            </p>
            <p>
              After an account is deleted, we keep payment details, the record that you accepted our Terms, and records of deletions and
              administrator actions. We need these for accounting, to prevent fraud and for legal claims. Copies of receipts are deleted
              with the workspace. Information may remain in our providers&rsquo; backups for a limited time.
            </p>
          </>
        ) },
        { id: "cookies", title: "Cookies and notifications", body: (
          <>
            <p>
              We use a cookie to keep you signed in for up to 14 days, and short-lived cookies to protect sign-in and password reset. We
              also use a visitor cookie that lasts up to one year and a visit cookie that lasts 30 minutes, which let us count visits. We do
              not use advertising cookies.
            </p>
            <p>
              The app sends notifications only if you allow them. You can turn them off in your browser or device settings.
            </p>
          </>
        ) },
        { id: "choices", title: "Your choices", body: (
          <>
            <p>
              You can correct your profile and delete your account in Settings. If you are a workspace owner, deleting your account also
              deletes the workspace for every member.
            </p>
            <p>
              You can ask us for a copy of your personal data, or ask us to correct or delete it (including visitor IP and analytics records),
              by writing to {support}. We may need to confirm your identity first, and we may keep information that we are required or
              permitted by law to retain.
            </p>
          </>
        ) },
        { id: "children", title: "Children", body: (
          <p>
            The Service is not intended for anyone under 18 without the permission of a parent or guardian. If you believe a child has given
            us personal data without that permission, contact us and we will delete it.
          </p>
        ) },
        { id: "changes", title: "Changes to this policy", body: (
          <p>
            We may update this policy. The date at the top shows when it was last changed. If a change is significant, we will tell you in the
            Service and ask you to accept it.
          </p>
        ) },
        { id: "contact", title: "Contact", body: <p>Questions about privacy can be sent to D-HAG at {support}.</p> },
      ]}
    />
  );
}
