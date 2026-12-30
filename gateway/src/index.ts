import {
  HTTPFacilitatorClient,
  HTTPRequestContext,
  ResourceConfig,
  RouteConfig,
  x402HTTPResourceServer,
  x402ResourceServer
} from "@x402/core/server";
import { PaymentPayload, ResourceInfo } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/server";

let server: x402HTTPResourceServer | null = null;

type MCPCall = {
  id: number;
  name: string;
  arguments?: Record<string, unknown>;
  _meta?: { "x402/payment"?: PaymentPayload };
};

export default {
  async fetch(request, env) {
    if (server == null) {
      server = await createPayments(env);
    }
    const isMCP =
      new URL(request.url).pathname === "/mcp" && request.method == "POST";
    if (isMCP) {
      // --------------- START MCP ------------------------
      const clone = request.clone();
      const requestText = JSON.parse(await clone.text());
      if (requestText?.method != "tools/call") {
        return env.ORIGIN.fetch(request);
      }
      const mcp_call: MCPCall = {
        id: requestText?.id,
        name: requestText?.params?.name,
        arguments: requestText?.params?.arguments,
        _meta: requestText?.params?._meta
      };
      const PAYMENT_CONFIG: Record<string, ResourceConfig> = {
        count_primes: {
          scheme: "exact",
          price: "$0.001",
          network: "eip155:84532",
          payTo: env.MERCHANT_PUBLIC_ADDRESS
        }
      };
      const price = PAYMENT_CONFIG[mcp_call.name];
      if (!price) {
        // free route
        return env.ORIGIN.fetch(request);
      }
      const payment = mcp_call?._meta?.["x402/payment"];
      if (payment) {
        const paymentRequirements =
          await server.server.buildPaymentRequirements(price);
        // call the facilitator and verify
        let matched;
        try {
          matched = server.server.findMatchingRequirements(
            paymentRequirements,
            payment
          );
          if (!matched) {
            return getPaymentRequired(server, mcp_call, price);
          }
          const verification = await server.server.verifyPayment(
            payment,
            matched
          );
          if (!verification.isValid) {
            return getPaymentRequired(server, mcp_call, price);
          }
        } catch {
          return getPaymentRequired(server, mcp_call, price);
        }
        //call the origin
        const originResponse = await env.ORIGIN.fetch(request);
        const originClone = originResponse.clone();
        const originJson = await originClone.json<{
          result?: { isError?: boolean };
        }>();
        if (originJson?.result?.isError) {
          return originResponse;
        }
        //settle
        try {
          const settleResponse = await server.server.settlePayment(
            payment,
            matched
          );
          //return based on settle
          if (settleResponse.success) {
            //good settle
            return Response.json({
              ...originJson,
              result: {
                ...originJson.result,
                _meta: {
                  "x402/payment-response": settleResponse
                }
              }
            });
          } else {
            //bad settle
            return getPaymentRequired(server, mcp_call, price);
          }
        } catch {
          return Response.json({
            jsonrpc: "2.0",
            id: mcp_call.id,
            error: {
              code: -32603,
              message: "Settlement failed after execution"
            }
          });
        }
      } else {
        return getPaymentRequired(server, mcp_call, price);
      }
      // --------------- END MCP ------------------------
    } else {
      // -------------- START HTTP ----------------------
      const RequestContext: HTTPRequestContext = {
        adapter: {
          getHeader: (name: string) => {
            return request.headers.get(name) ?? "";
          },
          getMethod: () => {
            return request.method;
          },
          getPath: () => {
            return new URL(request.url).pathname;
          },
          getUrl: () => {
            return request.url;
          },
          getAcceptHeader: () => {
            return request.headers.get("accept") ?? "";
          },
          getUserAgent: () => {
            return request.headers.get("user-agent") ?? "";
          }
        },
        path: new URL(request.url).pathname,
        method: request.method
      };

      const result = await server.processHTTPRequest(RequestContext);
      switch (result.type) {
        case "no-payment-required":
          return env.ORIGIN.fetch(request);

        case "payment-verified":
          const originResponse = await env.ORIGIN.fetch(request);
          if (!originResponse.ok) {
            // This means it failed. Don't charge them
            return originResponse;
          }
          const settleResponse = await server.processSettlement(
            result.paymentPayload,
            result.paymentRequirements
          );
          if (settleResponse.success) {
            const originCopy = new Response(
              originResponse.body,
              originResponse
            );
            for (const [name, value] of Object.entries(
              settleResponse.headers
            )) {
              originCopy.headers.set(name, value);
            }
            return new Response(originCopy.body, {
              status: originCopy.status,
              headers: originCopy.headers
            });
          } else {
            return Response.json(settleResponse.response.body, {
              status: settleResponse.response.status,
              headers: settleResponse.response.headers
            });
          }

        case "payment-error":
          return Response.json(result.response.body, {
            status: result.response.status,
            headers: result.response.headers
          });

        default:
          break;
      }
      return new Response(); // Shouldn't get here
      // -------------- END HTTP ----------------------
    }
  }
} satisfies ExportedHandler<Env>;

async function createPayments(env: Env) {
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
          price: "$0.1",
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

async function getPaymentRequired(
  server: x402HTTPResourceServer,
  mcp_call: MCPCall,
  price: ResourceConfig
) {
  const RESOURCE_INFO: ResourceInfo = {
    url: `mcp://tool/${mcp_call.name}`
  };
  const paymentRequirements =
    await server.server.buildPaymentRequirements(price);
  const payReqRes = await server.server.createPaymentRequiredResponse(
    paymentRequirements,
    RESOURCE_INFO
  );
  const body = {
    jsonrpc: "2.0",
    id: mcp_call.id,
    result: {
      isError: true,
      structuredContent: payReqRes,
      content: [
        {
          type: "text",
          text: JSON.stringify(payReqRes)
        }
      ]
    }
  };
  return Response.json(body);
}
