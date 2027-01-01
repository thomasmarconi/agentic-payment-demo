import { HTTPRequestContext, x402HTTPResourceServer } from "@x402/core/server";

export default async function handleHttp(
  env: Env,
  request: Request<unknown, IncomingRequestCfProperties<unknown>>,
  server: x402HTTPResourceServer
) {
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
        const originCopy = new Response(originResponse.body, originResponse);
        for (const [name, value] of Object.entries(settleResponse.headers)) {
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
}
