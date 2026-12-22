import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// Standalone build of the OSA Proof client outside the Muse runtime.
// @hatch/space-sdk is aliased to the local shim; UI sources are the
// exported space sources unchanged.
export default defineConfig({
  root: resolve(__dirname, "client"),
  base: "./",
  plugins: [
    {
      name: "osa-strip-macro-import-attributes",
      enforce: "pre",
      transform(code, id) {
        if (!/\.(ts|tsx)$/.test(id)) return null;
        if (!code.includes('with { type: "macro" }')) return null;
        return code.replaceAll(' with { type: "macro" }', "");
      },
    },
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: [
      {
        find: /^@hatch\/space-sdk\/client$/,
        replacement: resolve(__dirname, "shim/space-sdk/client.tsx"),
      },
      {
        find: /^@hatch\/space-sdk\/fields$/,
        replacement: resolve(__dirname, "shim/space-sdk/fields.ts"),
      },
      {
        find: /^@hatch\/space-sdk$/,
        replacement: resolve(__dirname, "shim/space-sdk/index.ts"),
      },
      {
        find: /^@space\/privileged$/,
        // Kontrakty (czysty zod) — handlery privileged z node:* żyją tylko
        // w backendzie zdalnym; w APK wbudowanym są uczciwie GATED.
        replacement: resolve(__dirname, "server/.generated/privileged.contract.ts"),
      },
    ],
  },
  build: {
    outDir: resolve(__dirname, "dist-client"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4096,
  },
  server: {
    proxy: {
      "/actions": "http://127.0.0.1:8787",
      "/health": "http://127.0.0.1:8787",
    },
  },
});
