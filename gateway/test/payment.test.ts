import { env } from "cloudflare:workers";
import { expect, it, Mock, vi } from "vitest";
import gateway from "../src/index";
import { fakeFacilitator } from "./fake-facilitator";
import {
  decodePaymentRequiredHeader,
  encodePaymentSignatureHeader
} from "@x402/core/http";
import { PaymentPayload, PaymentRequired } from "@x402/core/types";

type x402MCPPaymentRequired = {
  jsonrpc: string;
  id: number;
  result: {
    isError: boolean;
    structuredContent: PaymentRequired;
    content: {
      type: string;
      text: string;
    }[];
  };
};

// ------------------ BEGIN HELPERS ---------------------

async function request402(
  env: Cloudflare.Env,
  originFetch: Mock<() => Promise<Response>>
) {
  const request = new Request("https://gateway.text/lookup/pt");
  const unpaid = await gateway.fetch(request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  const required = decodePaymentRequiredHeader(
    unpaid.headers.get("PAYMENT-REQUIRED") ?? ""
  );
  const payment = encodePaymentSignatureHeader({
    x402Version: 2,
    accepted: required.accepts[0]!,
    resource: required.resource,
    payload: {}
  });
  const pay_request = new Request("https://gateway.text/lookup/pt", {
    headers: { "PAYMENT-SIGNATURE": payment }
  });
  const paid = await gateway.fetch(pay_request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  return paid;
}

function getToolsCall(
  name: string,
  _meta?: { "x402/payment"?: PaymentPayload },
  args?: Object
) {
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream"
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: name,
        arguments: args,
        _meta: _meta
      }
    })
  };
}
// ------------------ END HELPERS ---------------------

// ------------------ BEGIN HTTP TESTS ---------------------

it("HTTP: asks for payment and does not call the origin", async () => {
  fakeFacilitator();
  const originFetch = vi.fn();
  const request = new Request("https://gateway.text/lookup/pt");
  const response = await gateway.fetch(request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  expect(response.status).toBe(402);
  expect(originFetch).not.toHaveBeenCalled();
});

it("HTTP: makes an unpaid request to /nothing and reaches the origin", async () => {
  fakeFacilitator();
  const originFetch = vi.fn(async () => new Response("hi"));
  const request = new Request("https://gateway.text/nothing");
  const response = await gateway.fetch(request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  expect(response.status).toBe(200);
  expect(originFetch).toHaveBeenCalled();
  expect(await response.text()).toBe("hi");
});

it("HTTP: makes malformed payment request", async () => {
  const fake = fakeFacilitator();
  const originFetch = vi.fn(
    async () => new Response("Hello, World!", { status: 200 })
  );
  const pay_request = new Request("https://gateway.text/lookup/pt", {
    headers: { "PAYMENT-SIGNATURE": "garbage" }
  });
  const paid = await gateway.fetch(pay_request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  expect(paid.status).toBe(402);
  expect(originFetch).not.toHaveBeenCalled();
  expect(fake.calls.map((call) => call.path)).toEqual([]);
  expect(await paid.text()).not.toContain("Hello, World!");
});

it("HTTP: asks for payment, calls the origin, but the origin fails, so nobody is charged", async () => {
  const fake = fakeFacilitator();
  const originFetch = vi.fn(async () => new Response("boom", { status: 500 }));
  const paid = await request402(env, originFetch);
  expect(paid.status).toBe(500);
  expect(originFetch).toHaveBeenCalledTimes(1);
  expect(fake.calls.map((call) => call.path)).toEqual(["/verify"]);
});

it("HTTP: asks for payment, verfiy refuses", async () => {
  const fake = fakeFacilitator();
  fake.verify = "refuse";
  const originFetch = vi.fn(async () => new Response("boom", { status: 500 }));
  const paid = await request402(env, originFetch);
  expect(paid.status).toBe(402);
  expect(originFetch).toHaveBeenCalledTimes(0);
  expect(fake.calls.map((call) => call.path)).toEqual(["/verify"]);
});

it("HTTP: asks for payment, verfiy succeeds, origin succeeds, settle fails", async () => {
  const fake = fakeFacilitator();
  fake.settle = "refuse";
  const originFetch = vi.fn(
    async () => new Response("Hello, World!", { status: 200 })
  );
  const paid = await request402(env, originFetch);
  expect(paid.status).toBe(402);
  expect(originFetch).toHaveBeenCalledTimes(1);
  expect(fake.calls.map((call) => call.path)).toEqual(["/verify", "/settle"]);
  expect(await paid.text()).not.toContain("Hello, World!");
});

// TODO: Currently a erroring out facilitator still returns 402. With an automatic buyer this would
// get it stuck in a loop. We as a gateway will probably want to communicate to our buyers that
// the facilitator that is down and not the origin (500) or the payment not going through (402)
it("HTTP: asks for payment, verfiy succeeds, origin succeeds, settle errors out", async () => {
  const fake = fakeFacilitator();
  fake.settle = "error";
  const originFetch = vi.fn(
    async () => new Response("Hello, World!", { status: 200 })
  );
  const paid = await request402(env, originFetch);
  expect(paid.status).toBe(402);
  expect(originFetch).toHaveBeenCalledTimes(1);
  expect(fake.calls.map((call) => call.path)).toEqual(["/verify", "/settle"]);
  expect(await paid.text()).not.toContain("Hello, World!");
});

it.each([
  ["GET", "/lookup/pt", "10000"],
  ["GET", "/search", "50000"],
  ["POST", "/compute", "10000"]
])("HTTP: verifies that a %s on %s costs %s", async (method, route, amount) => {
  fakeFacilitator();
  const originFetch = vi.fn(
    async () => new Response("Hello, World!", { status: 200 })
  );
  const url = `https://gateway.text${route}`;
  const request = new Request(url, {
    method: method
  });
  const unpaid = await gateway.fetch(request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  const required = decodePaymentRequiredHeader(
    unpaid.headers.get("PAYMENT-REQUIRED") ?? ""
  );
  const payment = encodePaymentSignatureHeader({
    x402Version: 2,
    accepted: required.accepts[0]!,
    resource: required.resource,
    payload: {}
  });
  const pay_request = new Request(url, {
    method: method,
    headers: { "PAYMENT-SIGNATURE": payment }
  });
  const paid = await gateway.fetch(pay_request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  expect(required.accepts[0]!.amount).toBe(amount);
  expect(paid.status).toBe(200);
  expect(originFetch).toHaveBeenCalledTimes(1);
  expect(await paid.text()).toContain("Hello, World!");
});

// ------------------ END HTTP TESTS ---------------------

// ------------------ BEGIN MCP TESTS ---------------------

it("MCP: makes an unpaid request and checks for isError and that origin wasn't called", async () => {
  fakeFacilitator();
  const tool = "count_primes";
  const originFetch = vi.fn(
    async () => new Response("Hello, World!", { status: 200 })
  );
  const url = `https://gateway.text/mcp`;
  const request = new Request(url, getToolsCall(tool));
  const unpaid = await gateway.fetch(request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  expect(originFetch).not.toHaveBeenCalled();
  expect(((await unpaid?.json()) as any).result.isError).toEqual(true);
});

it("MCP: makes a malformed request and checks for isError and that origin wasn't called", async () => {
  fakeFacilitator();
  const tool = "count_primes";
  const originFetch = vi.fn(
    async () => new Response("Hello, World!", { status: 200 })
  );
  const url = `https://gateway.text/mcp`;
  const request = new Request(
    url,
    getToolsCall(tool, { "x402/payment": {} } as any)
  );
  const unpaid = await gateway.fetch(request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  expect(originFetch).not.toHaveBeenCalled();
  expect(((await unpaid?.json()) as any).result.isError).toEqual(true);
});

it("MCP: makes a paid request and checks the origin response", async () => {
  const fake = fakeFacilitator();
  const tool = "count_primes";
  const originFetch = vi.fn(async () =>
    Response.json({ jsonrpc: "2.0", id: 1, result: { content: ["BOOM"] } })
  );
  const url = `https://gateway.text/mcp`;
  const request = new Request(url, getToolsCall(tool));
  const unpaid = await gateway.fetch(request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  const unpaidJson = (await unpaid.json()) as x402MCPPaymentRequired;

  const requestWithPayment = new Request(
    url,
    getToolsCall(tool, {
      "x402/payment": {
        x402Version: unpaidJson?.result?.structuredContent?.x402Version,
        accepted: unpaidJson?.result?.structuredContent?.accepts[0]!,
        resource: unpaidJson?.result?.structuredContent?.resource,
        payload: {}
      }
    })
  );

  const paid = await gateway.fetch(requestWithPayment as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });

  const paidJ = (await paid.json()) as any;

  expect(originFetch).toHaveBeenCalled();
  expect(fake.calls.map((call) => call.path)).toEqual(["/verify", "/settle"]);
  expect(paidJ?.result?.content).toEqual(["BOOM"]);
  expect(paidJ?.result?._meta?.["x402/payment-response"]?.success).toEqual(
    true
  );
});

it("MCP: makes a batch request and returns an not implemented error", async () => {
  const fake = fakeFacilitator();
  const tool = "count_primes";
  const originFetch = vi.fn(async () =>
    Response.json({ jsonrpc: "2.0", id: 1, result: { content: ["BOOM"] } })
  );
  const url = `https://gateway.text/mcp`;
  const toolCallBody = getToolsCall(tool);
  const request = new Request(url, {
    ...toolCallBody,
    body: `[${toolCallBody.body}]`
  });
  const unpaid = await gateway.fetch(request as any, {
    ...env,
    ORIGIN: { fetch: originFetch } as unknown as Fetcher
  });
  const unpaidJson = await unpaid.json();

  expect(originFetch).not.toHaveBeenCalled();
  expect((unpaidJson as any)?.error?.code).toEqual(-32600);
});
