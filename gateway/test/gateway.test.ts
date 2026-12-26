import { describe, expect, it, vi } from "vitest";
import gateway from "../src/index";

describe("gateway", () => {
  it("forwards a request to the origin and returns its response", async () => {
    const originResponse = new Response("from origin", { status: 201 });
    const fetch = vi.fn(async (_request: Request) => originResponse);
    const request = new Request("https://gateway.test/compute", { method: "POST", body: "{}" });

    const response = await gateway.fetch(request as Parameters<typeof gateway.fetch>[0], {
      ORIGIN: { fetch } as unknown as Fetcher,
    });

    expect(fetch).toHaveBeenCalledExactlyOnceWith(request);
    expect(response).toBe(originResponse);
  });
});
