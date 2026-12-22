import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "dev.osatechgpt.osaproof",
  appName: "OSA Proof",
  webDir: "dist-client",
  server: {
    androidScheme: "https",
    // The APK talks to the owner's backend over HTTPS/Tailscale;
    // cleartext stays off. For a LAN-only backend use an HTTPS tunnel.
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
