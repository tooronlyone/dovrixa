import type { Metadata } from "next";
import Script from "next/script";
import BrandFooter from './UpdateNotice';
import "./globals.css";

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

export const metadata: Metadata = {
  title: "Orvexa",
  description: "A secure workspace for organizations, people and role-based AI leaders.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <BrandFooter />
        <Script
          id="legacy-webview-polyfills"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: legacyWebViewPolyfills }}
        />
      </body>
    </html>
  );
}
