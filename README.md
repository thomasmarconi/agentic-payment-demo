# Agentic Payment Gateway Demo

A payment gateway on Cloudflare Workers that charges for HTTP routes and MCP tools using the x402 protocol. It sits in front of a demo origin, also a Worker, and takes payment in testnet USDC on Base Sepolia.

**Live:** https://gateway.thomas-marconi.workers.dev/

## Why I built this

Agents are starting to pay for the APIs and tools they use, and I want to help build that. I wrote the verify, work and settle sequence myself to understand where a payment can go wrong. This is my first step.


## Try it

No wallet needed. Request a paid route without paying:

```bash
curl -i https://gateway.thomas-marconi.workers.dev/lookup/pt
```

The gateway answers `402 Payment Required`, with the price and payment details Base64-encoded in the `PAYMENT-REQUIRED` header:

```http
HTTP/1.1 402 Payment Required
Content-Type: application/json
PAYMENT-REQUIRED: eyJ4NDAyVmVyc2lvbiI6MiwiZXJyb3IiOiJQYXltZW50IHJlcXVpcmVkIiwi...

{"error":"Payment required"}
```

## How it works

```mermaid
sequenceDiagram
  participant B as Buyer
  participant G as Gateway
  participant F as Facilitator
  participant O as Origin
  B->>G: request
  G-->>B: payment required
  B->>G: request + signed payment
  G->>F: verify
  G->>O: forward
  O-->>G: result
  G->>F: settle
  G-->>B: result + receipt
```

1. The buyer sends a request to the gateway.
2. The gateway replies that payment is required.
3. The buyer sends the request again with a signed payment.
4. The gateway asks the facilitator to verify the payment. No funds move.
5. If it is valid, the gateway forwards the request to the origin.
6. The origin returns the result.
7. The gateway settles the payment. Funds move.
8. If settlement succeeds, the gateway returns the result with a receipt.

Verifying first means no work is done for a payment that is not valid. Settling last means the buyer is not charged if the origin fails.

## What it sells

| Route or tool | Binding | Price (USDC) | Returns |
|---|---|---|---|
| `GET /lookup/:code` | HTTP | $0.01 | One country by ISO alpha-2 code |
| `GET /search?q=` | HTTP | $0.05 | Countries whose name, capital, or currency contains `q` |
| `POST /compute` `{"limit": n}` | HTTP | $0.01 | Prime count up to `n` (2 to 5,000,000) |
| `lookup_country` | MCP, `POST /mcp` | free | One country |
| `count_primes` | MCP, `POST /mcp` | $0.01 | Prime count |

## Proof it works

- [HTTP payment on Base Sepolia](https://sepolia.basescan.org/tx/0xe76a9be816bca7ffcf81c4e4e8a68d2c4b6a809d611fde6b6f313d01a74e446e)
- [MCP payment on Base Sepolia](https://sepolia.basescan.org/tx/0xa1cfb2d63c49eb459d5437d1321b52d824e287d28b292c4c3b8d151aa5dda187)

Tests cover unpaid, paid, and malformed-payment requests over both HTTP and MCP, against a fake facilitator.

## Design decisions

- **I control the order of verify, work, and settle** instead of using payment middleware, to understand the data flow. Over HTTP I use the lower-level `@x402/core` server. Over MCP I build the replies myself, including what the buyer gets when verification or settlement fails. If settlement is refused after the origin has done the work, the result is withheld and payment is requested again.
- **The gateway reaches the origin through a Cloudflare service binding,** so the origin needs no public URL and buyers cannot go around the gateway.
- **MCP batch requests are rejected.** A batch has no single `method`, so an early version forwarded it as free, including calls to paid tools.

## Known limitations

- If the facilitator errors during settlement, it is unknown whether money moved. Over HTTP the buyer gets the same `402` as for a refused payment, which invites paying again. Over MCP the buyer gets a JSON-RPC error. The result is withheld in both cases.
- MCP batch requests are not supported.
- There is no ledger or caller identity yet, so the gateway cannot tell who is calling or rate limit them.
- Large `/compute` calls may exceed the CPU limit of the Workers Free plan.

## Run it locally

```sh
npm install
npm run dev:gateway     # gateway in front of the origin, http://localhost:8787
npm run dev:origin      # or the origin alone, with no payments
npm test
npm run typecheck
```

To make paid calls, put `BUYER_PRIVATE_KEY` in `.dev.vars` (gitignored). Use a throwaway wallet holding only Base Sepolia USDC from the [Circle faucet](https://faucet.circle.com/). The buyer script pays the live gateway:

```sh
node --env-file=.dev.vars scripts/buyer.ts
```

## Roadmap

- Agent identity with Web Bot Auth
- Pricing rules
- Metering ledger
- Revenue console
- Buyer harness

## Pinned versions

`package.json` has exact versions only (`npm install --save-exact`). Node v22.23.2.

| Package | Version |
|---|---|
| @modelcontextprotocol/sdk | 1.32.2 |
| @x402/core | 2.32.0 |
| @x402/evm | 2.32.0 |
| @x402/fetch | 2.32.0 |
| @x402/mcp | 2.32.0 |
| agents | 0.34.1 |
| zod | 4.6.7 |
| wrangler | 4.177.0 |
| vitest | 4.1.12 |
| @cloudflare/vitest-plugin | 1.13.2 |
| typescript | 7.1.2 |
