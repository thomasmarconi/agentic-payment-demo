import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { MAX_PRIME_LIMIT } from "../src/catalog";
import { compute, lookup, search } from "../src/http";

// Both payment helpers ask the facilitator what it supports before quoting a
// price. Answer locally so the tests never touch the network.
vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url !== "https://x402.org/facilitator/supported") {
    throw new Error(`unexpected outbound request: ${url}`);
  }
  return Response.json({
    kinds: [{ x402Version: 2, scheme: "exact", network: "eip155:84532" }],
    extensions: [],
    signers: {}
  });
});

/** What every price quote shares; only the amount (USDC atomic units) differs. */
const TERMS = {
  scheme: "exact",
  network: "eip155:84532",
  payTo: env.MERCHANT_PUBLIC_ADDRESS
};

describe("HTTP payment gate", () => {
  it.each([
    ["GET", "/lookup/pt", "10000"],
    ["GET", "/search?q=eur", "50000"],
    ["POST", "/compute", "100000"]
  ])("quotes a price for unpaid %s %s", async (method, path, amount) => {
    const response = await exports.default.fetch(`https://origin.test${path}`, {
      method,
      body: method === "POST" ? '{"limit":97}' : undefined
    });
    expect(response.status).toBe(402);
    const header = response.headers.get("PAYMENT-REQUIRED");
    expect(header).not.toBeNull();
    expect(decodePaymentRequiredHeader(header!).accepts).toEqual([
      expect.objectContaining({ ...TERMS, amount })
    ]);
  });

  it("neither charges for nor serves the wrong method", async () => {
    const response = await exports.default.fetch("https://origin.test/compute");
    expect(response.status).toBe(404);
  });
});

// The handlers are called directly: over HTTP they sit behind the payment gate.
describe("HTTP handlers", () => {
  const computeBody = (body: string) =>
    compute(
      new Request("https://origin.test/compute", { method: "POST", body })
    );

  it("looks up a country regardless of code case", async () => {
    const response = lookup("pt");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      code: "PT",
      capital: "Lisbon"
    });
  });

  it("returns 404 for an unknown code", () => {
    expect(lookup("zz").status).toBe(404);
  });

  it("searches across fields and returns an empty list on no match", async () => {
    const hit = await search(new URLSearchParams("q=eur")).json<{
      results: { code: string }[];
    }>();
    expect(hit.results.map((c) => c.code)).toEqual(["DE", "FR", "PT"]);
    const miss = await search(new URLSearchParams("q=atlantis")).json();
    expect(miss).toEqual({ query: "atlantis", results: [] });
  });

  it("rejects a missing or blank search query", () => {
    expect(search(new URLSearchParams()).status).toBe(400);
    expect(search(new URLSearchParams("q=%20")).status).toBe(400);
  });

  it.each([
    [2, { count: 1, largest: 2 }],
    [97, { count: 25, largest: 97 }],
    [MAX_PRIME_LIMIT, { count: 348_513, largest: 4_999_999 }]
  ])("counts primes up to %i", async (limit, expected) => {
    const response = await computeBody(JSON.stringify({ limit }));
    expect(await response.json()).toEqual({ limit, ...expected });
  });

  it.each([
    "not json",
    "{}",
    '{"limit":1}',
    '{"limit":2.5}',
    `{"limit":${MAX_PRIME_LIMIT + 1}}`
  ])("rejects compute body %s", async (body) => {
    expect((await computeBody(body)).status).toBe(400);
  });
});

describe("MCP server", () => {
  async function connect() {
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("https://origin.test/mcp"), {
        fetch: (input, init) => exports.default.fetch(new Request(input, init))
      })
    );
    return client;
  }

  const text = (value: object) => [
    { type: "text", text: JSON.stringify(value) }
  ];

  it("serves the free tool and quotes a price for the paid one", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      "lookup_country",
      "count_primes"
    ]);

    const free = await client.callTool({
      name: "lookup_country",
      arguments: { code: "jp" }
    });
    expect(free.content).toEqual(
      text({ code: "JP", name: "Japan", capital: "Tokyo", currency: "JPY" })
    );

    const paid = await client.callTool({
      name: "count_primes",
      arguments: { limit: 97 }
    });
    expect(paid.isError).toBe(true);
    const [quote] = paid.content as { text: string }[];
    expect(JSON.parse(quote!.text)).toMatchObject({
      error: "PAYMENT_REQUIRED",
      accepts: [{ ...TERMS, amount: "1000" }]
    });
    await client.close();
  });

  it("flags an unknown code and an out-of-range limit as tool errors", async () => {
    const client = await connect();
    const unknown = await client.callTool({
      name: "lookup_country",
      arguments: { code: "zz" }
    });
    expect(unknown.isError).toBe(true);
    const tooBig = await client.callTool({
      name: "count_primes",
      arguments: { limit: MAX_PRIME_LIMIT + 1 }
    });
    // A payment quote is also an error result, so check which error this is.
    expect(tooBig.isError).toBe(true);
    expect(JSON.stringify(tooBig.content)).toContain("Input validation error");
    await client.close();
  });
});
