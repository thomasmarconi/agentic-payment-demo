import {
  x402Client,
  wrapFetchWithPayment,
  decodePaymentResponseHeader
} from "@x402/fetch";
import { AuthCaptureEvmScheme } from "@x402/evm/auth-capture/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { UptoEvmScheme } from "@x402/evm/upto/client";
import { privateKeyToAccount } from "viem/accounts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { withX402Client } from "agents/x402";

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

const response = await fetchWithPayment("http://localhost:8787/lookup/US");
console.log(await response.json());
const receipt = response.headers.get("PAYMENT-RESPONSE");
if (receipt) console.log(decodePaymentResponseHeader(receipt));

const mcp = new Client({ name: "buyer", version: "1.0.0" });
await mcp.connect(
  new StreamableHTTPClientTransport(new URL("http://localhost:8787/mcp"))
);
const paid = withX402Client(mcp, {
  account: evmSigner,
  network: "eip155:84532"
});

const result = await paid.callTool(
  async (accepts) => (console.log(accepts), true),
  { name: "count_primes", arguments: { limit: 10 } }
);
console.log(result.content, result._meta?.["x402/payment-response"]);
await mcp.close();
