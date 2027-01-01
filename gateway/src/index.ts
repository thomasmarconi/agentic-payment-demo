import {
  HTTPFacilitatorClient,
  RouteConfig,
  x402HTTPResourceServer,
  x402ResourceServer
} from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import handleMcp from "./mcp";
import handleHttp from "./http";
import handleLanding from "./landing";

let server: x402HTTPResourceServer | null = null;

export default {
  async fetch(request, env) {
    // Answered before the payment server is set up, so the page loads even if
    // the facilitator is down.
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      URL.canParse(request.url) &&
      new URL(request.url).pathname === "/"
    ) {
      return handleLanding();
    }
    if (server == null) {
      server = await createHttpResourceServer(env);
    }
    if (!URL.canParse(request.url)) {
      return new Response("Resource not found", {
        status: 404
      });
    }
    const isMCP =
      new URL(request.url).pathname === "/mcp" && request.method == "POST";
    if (isMCP) {
      return handleMcp(env, request, server);
    } else {
      return handleHttp(env, request, server);
    }
  }
} satisfies ExportedHandler<Env>;

async function createHttpResourceServer(env: Env) {
  const ROUTE_CONFIG: Record<string, RouteConfig> = {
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
          price: "$0.01",
          network: "eip155:84532",
          payTo: env.MERCHANT_PUBLIC_ADDRESS
        }
      ],
      description: "Prime count up to `n` (2 to 5,000,000)"
    }
  };
  const facilitatorClient = new HTTPFacilitatorClient({
    url: env.FACILITATOR_URL
  });
  const server = new x402ResourceServer(facilitatorClient).register(
    "eip155:84532",
    new ExactEvmScheme()
  );
  const httpServer = new x402HTTPResourceServer(server, ROUTE_CONFIG);
  await httpServer.initialize();
  return httpServer;
}
