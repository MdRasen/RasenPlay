import type { D1Migration } from "@cloudflare/vitest-plugin";

// The new Workers Vitest integration types `env` from the Cloudflare namespace.
// Keep these bindings in step with `Env` in src/types.ts and the test bindings in vitest.config.ts.
declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      SEED_ADMIN_USERNAME?: string;
      SEED_ADMIN_PASSWORD?: string;
      ACCOUNT_VERSION?: string;
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}

export {};
