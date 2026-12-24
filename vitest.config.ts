import { defineConfig } from "vitest/config";
// Starting programs is slow on Windows.
export default defineConfig({ test: { testTimeout: 60000, hookTimeout: 60000 } });
