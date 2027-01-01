import { PaymentPayload } from "@x402/core/types";

export type MCPCall = {
  id: number;
  name: string;
  arguments?: Record<string, unknown>;
  _meta?: { "x402/payment"?: PaymentPayload };
};
