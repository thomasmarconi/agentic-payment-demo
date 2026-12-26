# Agentic payment demo

## Live Link:
https://agentic-payment-demo.thomas-marconi.workers.dev/

## Stock origin

The Worker in `origin/` is the service the gateway will charge for. On `main` it does no payment checks. The `spike/x402-helpers` branch gates it with x402 helpers to learn the flow; do not deploy or merge it.

| Route | Price (USDC, Base Sepolia) | Returns |
|---|---|---|
| `GET /lookup/:code` | 0.01 | One country by ISO alpha-2 code |
| `GET /search?q=` | 0.05 | Countries whose name, capital, or currency contains `q` |
| `POST /compute` `{"limit": n}` | 0.10 | Prime count up to `n` (2 to 5,000,000) |
| `POST /mcp` | | MCP (stateless Streamable HTTP): `lookup_country` (free), `count_primes` (0.001) |

```sh
npm install
npm run dev:origin      # http://localhost:8787
npm test
npm run typecheck
npm run deploy:origin
```

A large `/compute` call can exceed the 10 ms CPU limit of the Workers Free plan.

## Paying as a buyer

`.dev.vars` needs `BUYER_PRIVATE_KEY=0x...` for a testnet-only wallet with Base Sepolia USDC. The merchant address is `MERCHANT_PUBLIC_ADDRESS` in `origin/wrangler.jsonc`.

```sh
npm run dev:origin
node --env-file=.dev.vars scripts/buyer.ts   # in a second terminal; spends testnet USDC
```

It pays for `GET /lookup/US` over HTTP and `count_primes` over MCP. Example settlements: [HTTP](https://sepolia.basescan.org/tx/0xeaa6dad638ef45ac19c3e2729d839228f6bca4cb95da6980d4ed909b796b2a21), [MCP](https://sepolia.basescan.org/tx/0x610f322b62f5e7a602aad0fb6ea2735f08d36365a6f8b460d147ce01a5dbfc4f).

## Spike findings

- `withX402` in `agents@0.34.1` expects `_meta["x402/payment"]` as a base64 string. The x402 MCP spec and `@x402/mcp` send an object, so they do not interoperate.
- `paymentMiddleware` from `@x402/hono` calls the facilitator when constructed. Workers forbid I/O at global scope, so it is built on the first request.

## Pinned versions

`package.json` has exact versions only (`npm install --save-exact`). Node v22.23.2.

| Package | Version |
|---|---|
| @modelcontextprotocol/sdk | 1.32.2 |
| @x402/core | 2.32.0 |
| @x402/evm | 2.32.0 |
| @x402/fetch | 2.32.0 |
| @x402/hono | 2.32.0 |
| @x402/mcp | 2.32.0 |
| agents | 0.34.1 |
| hono | 4.13.28 |
| viem | 2.58.15 |
| zod | 4.6.7 |
| wrangler | 4.177.0 |
| vitest | 4.1.12 |
| @cloudflare/vitest-plugin | 1.13.2 |
| typescript | 7.1.2 |

Testnet only: the buyer wallet holds Base Sepolia USDC from the Circle faucet. Its key lives in `.dev.vars`, which is gitignored.
