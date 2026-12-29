import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Run in a US timezone with daylight saving, so date bugs that only show up
// west of UTC (like the user's) fail here too.
process.env.TZ ??= "America/Los_Angeles";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: { include: ["lib/**/*.test.ts"], environment: "node" },
});
