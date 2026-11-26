import type { defineConfig } from "vitest/config";
import { mkdirSync } from "node:fs";
import path from "node:path";

const results = path.resolve("test/results");
mkdirSync(results, { recursive: true });

export default {
  cacheDir: path.join(results, "vite"),
  test: {
    include: ["test/*.test.ts"],
    pool: "threads",
    env: { TMP: results, TEMP: results, TMPDIR: results },
    testTimeout: 30000
  }
} satisfies Parameters<typeof defineConfig>[0];
