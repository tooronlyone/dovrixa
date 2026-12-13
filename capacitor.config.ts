import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.dhag.dovrixa",
  appName: "Dovrixa",
  webDir: "www",
  server: {
    url: "https://dovrixa.d-hag.com",
    cleartext: false,
    allowNavigation: ["dovrixa.d-hag.com"],
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
