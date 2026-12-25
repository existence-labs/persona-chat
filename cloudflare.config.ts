import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/server/index.ts" with { type: "cf-worker" };

/**
 * development: real models, no sign-in
 * mock:        canned replies, no sign-in
 * test:        the same, for the tests
 * production:  real models, and sign-in through Cloudflare Access
 */
type Mode = "development" | "mock" | "test" | "production";

export default defineConfig(({ mode }) => ({
  worker: {
    name: "persona-chat",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    observability: { enabled: true },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      MODE: bindings.text((mode ?? "production") as Mode),
      // See .env.example
      ANTHROPIC_API_KEY: bindings.secret(),
      OPENAI_API_KEY: bindings.secret(),
      GOOGLE_GENERATIVE_AI_API_KEY: bindings.secret(),
      ACCESS_TEAM_DOMAIN: bindings.secret(),
      ACCESS_AUD: bindings.secret(),
    },
    exports: {
      Hub: exports.durableObject({ storage: "sqlite" }),
      Room: exports.durableObject({ storage: "sqlite" }),
    },
  },
}));
