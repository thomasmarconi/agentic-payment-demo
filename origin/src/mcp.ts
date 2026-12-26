import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { countPrimes, lookupCountry, primeLimit } from "./catalog";
import { withX402 } from "agents/x402";
import { env } from "cloudflare:workers";

function json(value: object): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

const X402_CONFIG = {
  network: "base-sepolia",
  recipient: env.MERCHANT_PUBLIC_ADDRESS,
  facilitator: { url: "https://x402.org/facilitator" } // Payment facilitator URL
};

/** `lookup_country` is the free tool and `count_primes` the paid one; charging is the gateway's job. */
function createServer(): McpServer {
  const server = withX402(
    new McpServer({ name: "stock-origin", version: "0.1.0" }),
    X402_CONFIG
  );

  server.registerTool(
    "lookup_country",
    {
      description:
        "Look up a country's name, capital, and currency by ISO 3166-1 alpha-2 code.",
      inputSchema: { code: z.string().length(2) }
    },
    ({ code }) => {
      const country = lookupCountry(code);
      if (country) return json(country);
      return {
        isError: true,
        content: [{ type: "text", text: "unknown country code" }]
      };
    }
  );

  server.paidTool(
    "count_primes",
    "Count the primes up to a limit and return the largest one. CPU-intensive.",
    0.001,
    { limit: primeLimit },
    {},
    ({ limit }) => json(countPrimes(limit))
  );

  return server;
}

/** Stateless Streamable HTTP: a fresh server and transport per POST, no sessions or SSE stream. */
export async function handleMcp(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });
  await createServer().connect(transport);
  return transport.handleRequest(request);
}
