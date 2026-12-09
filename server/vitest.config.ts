import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations(path.join(here, "migrations"));
      return {
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            // Test-only values, so the suite never depends on .dev.vars.
            SEED_ADMIN_USERNAME: "admin",
            SEED_ADMIN_PASSWORD: "seed-admin-password-1",
            TEST_MIGRATIONS: migrations,
          },
        },
      };
    }),
  ],
  test: {
    setupFiles: ["./test/apply-migrations.ts"],
    // Seeding the first admin hashes its password with PBKDF2, and each test starts from an empty
    // users table, so the lifecycle test needs more than the 5s default.
    testTimeout: 30_000,
  },
});
