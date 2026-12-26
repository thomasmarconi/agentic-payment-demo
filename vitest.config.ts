import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./origin/wrangler.jsonc" }
          })
        ],
        test: { name: "origin", include: ["origin/test/**/*.test.ts"] }
      },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./gateway/wrangler.jsonc" },
            // The origin is not running under test; each test passes its own ORIGIN.
            miniflare: {
              bindings: { FACILITATOR_URL: "https://facilitator.test" },
              serviceBindings: {
                ORIGIN: () => new Response(null, { status: 500 })
              }
            }
          })
        ],
        test: { name: "gateway", include: ["gateway/test/**/*.test.ts"] }
      }
    ]
  }
});
