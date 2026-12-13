import type { Metadata, Viewport } from "next";
import Script from "next/script";
import BrandFooter from "./UpdateNotice";
import VisitorTracker from "./VisitorTracker";
import "./globals.css";

function getSiteUrl(): URL {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (raw) {
    return new URL(raw.startsWith("http") ? raw : `https://${raw}`);
  }
  return new URL("https://dovrixa.d-hag.com");
}

const legacyWebViewPolyfills = `
if (typeof Object.hasOwn !== "function") {
  Object.defineProperty(Object, "hasOwn", {
    configurable: true,
    value: function (object, property) {
      return Object.prototype.hasOwnProperty.call(object, property);
    },
    writable: true
  });
}
`;

// The browser may offer installation before React is ready, so keep the event for InstallApp.tsx.
const captureInstallPrompt = `
window.addEventListener("beforeinstallprompt", function (event) {
  event.preventDefault();
  window.__dovrixaInstall = event;
  window.dispatchEvent(new Event("dovrixa-install-ready"));
});
`;

const siteUrl = getSiteUrl();

export const viewport: Viewport = {
  themeColor: "#4f46e5",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: {
    default: "Dovrixa — Secure Team & Role-Based AI Workspace by D-HAG",
    template: "%s | Dovrixa by D-HAG",
  },
  description:
    "Bring your team and role-based AI leaders together in one private, AES-256-GCM encrypted command center. Direct messaging, MCP AI orchestration, and organization-isolated security by D-HAG.",
  keywords: [
    "Dovrixa",
    "D-HAG",
    "AI workspace",
    "team chat",
    "MCP AI agents",
    "role-based AI",
    "organization communication platform",
    "secure enterprise chat",
  ],
  authors: [{ name: "D-HAG", url: "https://d-hag.com" }],
  creator: "D-HAG",
  publisher: "D-HAG",
  applicationName: "Dovrixa",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: siteUrl,
    siteName: "Dovrixa by D-HAG",
    title: "Dovrixa — Secure Team & AI Command Center",
    description:
      "Connect humans and custom MCP AI leaders inside a secure, organization-owned workspace built by D-HAG.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Dovrixa — Secure Team & AI Command Center",
    description:
      "Connect humans and custom MCP AI leaders inside a secure workspace built by D-HAG.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

const structuredDataJson = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Dovrixa",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web, Android",
  description:
    "Secure collaborative organization workspace uniting human team members and role-based MCP AI leaders.",
  publisher: {
    "@type": "Organization",
    name: "D-HAG",
    url: "https://d-hag.com",
  },
});

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <VisitorTracker />
        {children}
        <BrandFooter />
        <Script
          id="dovrixa-structured-data"
          type="application/ld+json"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: structuredDataJson }}
        />
        <Script
          id="capture-install-prompt"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: captureInstallPrompt }}
        />
        <Script
          id="legacy-webview-polyfills"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: legacyWebViewPolyfills }}
        />
      </body>
    </html>
  );
}
