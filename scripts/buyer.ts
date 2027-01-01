import {
  x402Client,
  wrapFetchWithPayment,
  decodePaymentResponseHeader
} from "@x402/fetch";
import { wrapMCPClientWithPayment } from "@x402/mcp";
import { AuthCaptureEvmScheme } from "@x402/evm/auth-capture/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { UptoEvmScheme } from "@x402/evm/upto/client";
import { privateKeyToAccount } from "viem/accounts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const evmPrivateKey = process.env.BUYER_PRIVATE_KEY as `0x${string}`;
if (!evmPrivateKey) {
  console.error("❌ BUYER_PRIVATE_KEY environment variable is required");
  process.exit(1);
}
const evmSigner = privateKeyToAccount(evmPrivateKey);
console.log("💳 Using wallet:", evmSigner.address);

const client = new x402Client()
  .register("eip155:*", new ExactEvmScheme(privateKeyToAccount(evmPrivateKey)))
  .register("eip155:*", new UptoEvmScheme(privateKeyToAccount(evmPrivateKey)))
  .register(
    "eip155:*",
    new AuthCaptureEvmScheme(privateKeyToAccount(evmPrivateKey))
  )
  .setSpendControls({
    maxAmountPerPayment: "$1"
  });

const fetchWithPayment = wrapFetchWithPayment(fetch, client);

const response = await fetchWithPayment(
  "https://gateway.thomas-marconi.workers.dev/lookup/US"
);
console.log(await response.json());
const receipt = response.headers.get("PAYMENT-RESPONSE");
if (receipt) console.log(decodePaymentResponseHeader(receipt));

const mcp = new Client({ name: "buyer", version: "1.0.0" });
await mcp.connect(
  new StreamableHTTPClientTransport(
    new URL("https://gateway.thomas-marconi.workers.dev/mcp")
  )
);
const paid = wrapMCPClientWithPayment(mcp, client);
const result = await paid.callTool("count_primes", { limit: 10 });
console.log(result.content, result.paymentResponse);
await mcp.close();
