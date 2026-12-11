import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * Frontend test runner lives under `src/lib/__tests__` because `frontend/*`
 * branches may not add root config files. Run with `npm run test:frontend`.
 */
export default defineConfig({
  root: fileURLToPath(new URL("../../../", import.meta.url)),
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("../../", import.meta.url)),
      "next/navigation": fileURLToPath(
        new URL("./next-navigation-stub.ts", import.meta.url),
      ),
      "next/link": fileURLToPath(
        new URL("./next-link-stub.tsx", import.meta.url),
      ),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/lib/__tests__/setup.ts"],
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    clearMocks: true,
  },
});
