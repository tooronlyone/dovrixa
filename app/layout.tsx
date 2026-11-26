import type { Metadata } from "next";
import Script from "next/script";
import UpdateNotice from './UpdateNotice';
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
  title: "Boardroom AI",
  description: "A private executive workspace for founders, people and role-based AI leaders.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <UpdateNotice />
        <Script
          id="legacy-webview-polyfills"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: legacyWebViewPolyfills }}
        />
      </body>
    </html>
  );
}
