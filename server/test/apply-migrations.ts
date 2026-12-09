import { applyD1Migrations, env } from "cloudflare:test";

// The Worker assumes its tables exist, as they do after `wrangler d1 migrations apply`.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
