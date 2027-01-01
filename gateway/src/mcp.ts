import { ResourceConfig, x402HTTPResourceServer } from "@x402/core/server";
import { ResourceInfo } from "@x402/core/types";
import { MCPCall } from "./types";

export default async function handleMcp(
  env: Env,
  request: Request<unknown, IncomingRequestCfProperties<unknown>>,
  server: x402HTTPResourceServer
) {
  const PAYMENT_CONFIG: Record<string, ResourceConfig> = {
    count_primes: {
      scheme: "exact",
      price: "$0.01",
      network: "eip155:84532",
      payTo: env.MERCHANT_PUBLIC_ADDRESS
    }
  };

  const requestText = JSON.parse(await request.clone().text());
  if (Array.isArray(requestText)) {
    // this is a batch request. we don't support these yet
    // FIXME Implement batch requests
    return Response.json({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32600,
        message: "Batch requests not supported"
      }
    });
  }
  if (requestText?.method != "tools/call") {
    // if not a tool call we can just forward to origin
    return env.ORIGIN.fetch(request);
  }
  const mcp_call: MCPCall = {
    id: requestText?.id,
    name: requestText?.params?.name,
    arguments: requestText?.params?.arguments,
    _meta: requestText?.params?._meta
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
        // the payment requirements that the agent provided don't match what we advertised
        return getPaymentRequired(server, mcp_call, price);
      }
      const verification = await server.server.verifyPayment(payment, matched);
      if (!verification.isValid) {
        // their payment details didn't verify
        return getPaymentRequired(server, mcp_call, price);
      }
    } catch {
      // something failed. we'll just send the payment required response
      return getPaymentRequired(server, mcp_call, price);
    }
    // if we're here the payment info the user provided matched our advertised
    // requirements and the facilitator verified their info

    // call the origin
    const originResponse = await env.ORIGIN.fetch(request);
    const originClone = originResponse.clone();
    const originJson = await originClone.json<{
      result?: { isError?: boolean };
    }>();
    if (originJson?.result?.isError) {
      // the origin errored out so return without charging
      return originResponse;
    }
    // settle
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
        // bad settle so we tell them the payment requirements again
        // FIXME we may want to implement rate limiting to avoid bad settlements
        // continuing to fail.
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
    // they didn't include payment info
    return getPaymentRequired(server, mcp_call, price);
  }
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
