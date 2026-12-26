import { Hono, type MiddlewareHandler } from "hono";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { env } from "cloudflare:workers";
import { handleMcp } from "./mcp";
import { compute, lookup, search } from "./http";

const app = new Hono();

const facilitatorClient = new HTTPFacilitatorClient({
  url: "https://x402.org/facilitator"
});
const resourceServer = new x402ResourceServer(facilitatorClient).register(
  "eip155:84532",
  new ExactEvmScheme()
);

// Built on the first request: paymentMiddleware calls the facilitator as soon as
// it is constructed, and Workers forbid I/O at global scope.
let paymentGate: MiddlewareHandler | undefined;

app.use((c, next) => {
  paymentGate ??= paymentMiddleware(
    {
      "GET /lookup/:code": {
        accepts: [
          {
            scheme: "exact",
            price: "$0.01",
            network: "eip155:84532",
            payTo: env.MERCHANT_PUBLIC_ADDRESS
          }
        ],
        description:
          "Look up a country's name, capital, and currency by ISO 3166-1 alpha-2 code."
      },
      "GET /search": {
        accepts: [
          {
            scheme: "exact",
            price: "$0.05",
            network: "eip155:84532",
            payTo: env.MERCHANT_PUBLIC_ADDRESS
          }
        ],
        description: "Countries whose name, capital, or currency contains `q`"
      },
      "POST /compute": {
        accepts: [
          {
            scheme: "exact",
            price: "$0.1",
            network: "eip155:84532",
            payTo: env.MERCHANT_PUBLIC_ADDRESS
          }
        ],
        description: "Prime count up to `n` (2 to 5,000,000)"
      }
    },
    resourceServer
  );
  return paymentGate(c, next);
});

app.get("/", (c) => c.text("Hello, World!"));
app.all("/mcp", (c) => handleMcp(c.req.raw));
app.get("/lookup/:code", (c) => lookup(c.req.param("code")));
app.get("/search", (c) => search(new URL(c.req.url).searchParams));
app.post("/compute", (c) => compute(c.req.raw));

export default app;
