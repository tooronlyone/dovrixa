import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.dhag.supportchat",
  appName: "D-HAG Support",
  webDir: "www",
  server: {
    url: "https://chat.d-hag.com",
    cleartext: false,
    allowNavigation: ["chat.d-hag.com"],
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
