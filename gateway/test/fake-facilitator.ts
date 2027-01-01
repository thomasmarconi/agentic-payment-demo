import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { vi } from "vitest";

export const FACILITATOR_URL = "https://facilitator.test";

interface Call {
  path: "/verify" | "/settle";
  paymentPayload: PaymentPayload;
  paymentRequirements: PaymentRequirements;
}

/**
 * Replaces global `fetch` with a facilitator for Base Sepolia `exact` payments.
 * Flip `verify` or `settle` to force a refusal; `calls` records the order.
 */
export function fakeFacilitator() {
  const state = {
    verify: "ok" as "ok" | "refuse",
    settle: "ok" as "ok" | "refuse" | "error",
    calls: [] as Call[],
  };

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== FACILITATOR_URL) throw new Error(`unexpected outbound request: ${url}`);

    if (url.pathname === "/supported") {
      return Response.json({
        kinds: [{ x402Version: 2, scheme: "exact", network: "eip155:84532" }],
        extensions: [],
        signers: {},
      });
    }

    if (url.pathname !== "/verify" && url.pathname !== "/settle") {
      return new Response(null, { status: 404 });
    }
    const body = await request.json<Omit<Call, "path">>();
    state.calls.push({ ...body, path: url.pathname });
    const payer = "0x0000000000000000000000000000000000000001";

    if (url.pathname === "/verify") {
      return Response.json(
        state.verify === "ok"
          ? { isValid: true, payer }
          : { isValid: false, invalidReason: "insufficient_funds", payer },
      );
    }
    if (state.settle === "error") return new Response("facilitator down", { status: 500 });
    const network = body.paymentRequirements.network;
    return Response.json(
      state.settle === "ok"
        ? { success: true, transaction: `0x${"ab".repeat(32)}`, network, payer }
        : { success: false, errorReason: "settlement_failed", transaction: "", network, payer },
    );
  });

  return state;
}
