import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { MAX_PRIME_LIMIT } from "../src/catalog";

const get = (path: string) => exports.default.fetch(`https://origin.test${path}`);

const compute = (body: string) =>
  exports.default.fetch("https://origin.test/compute", { method: "POST", body });

describe("HTTP API", () => {
  it("looks up a country regardless of code case", async () => {
    const response = await get("/lookup/pt");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ code: "PT", capital: "Lisbon" });
  });

  it("returns 404 for an unknown code", async () => {
    expect((await get("/lookup/zz")).status).toBe(404);
  });

  it("searches across fields and returns an empty list on no match", async () => {
    const hit = await (await get("/search?q=eur")).json<{ results: { code: string }[] }>();
    expect(hit.results.map((c) => c.code)).toEqual(["DE", "FR", "PT"]);
    const miss = await (await get("/search?q=atlantis")).json();
    expect(miss).toEqual({ query: "atlantis", results: [] });
  });

  it("rejects a missing or blank search query", async () => {
    expect((await get("/search")).status).toBe(400);
    expect((await get("/search?q=%20")).status).toBe(400);
  });

  it.each([
    [2, { count: 1, largest: 2 }],
    [97, { count: 25, largest: 97 }],
    [MAX_PRIME_LIMIT, { count: 348_513, largest: 4_999_999 }],
  ])("counts primes up to %i", async (limit, expected) => {
    const response = await compute(JSON.stringify({ limit }));
    expect(await response.json()).toEqual({ limit, ...expected });
  });

  it.each(["not json", "{}", '{"limit":1}', '{"limit":2.5}', `{"limit":${MAX_PRIME_LIMIT + 1}}`])(
    "rejects compute body %s",
    async (body) => {
      expect((await compute(body)).status).toBe(400);
    },
  );

  it("enforces the method on each route", async () => {
    const response = await get("/compute");
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("POST");
  });
});

describe("MCP server", () => {
  async function connect() {
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("https://origin.test/mcp"), {
        fetch: (input, init) => exports.default.fetch(new Request(input, init)),
      }),
    );
    return client;
  }

  const text = (value: object) => [{ type: "text", text: JSON.stringify(value) }];

  it("lists and serves both tools", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["lookup_country", "count_primes"]);

    const free = await client.callTool({ name: "lookup_country", arguments: { code: "jp" } });
    expect(free.content).toEqual(
      text({ code: "JP", name: "Japan", capital: "Tokyo", currency: "JPY" }),
    );

    const paid = await client.callTool({ name: "count_primes", arguments: { limit: 97 } });
    expect(paid.content).toEqual(text({ limit: 97, count: 25, largest: 97 }));
    await client.close();
  });

  it("flags an unknown code and an out-of-range limit as tool errors", async () => {
    const client = await connect();
    const unknown = await client.callTool({ name: "lookup_country", arguments: { code: "zz" } });
    expect(unknown.isError).toBe(true);
    const tooBig = await client.callTool({
      name: "count_primes",
      arguments: { limit: MAX_PRIME_LIMIT + 1 },
    });
    expect(tooBig.isError).toBe(true);
    await client.close();
  });
});
