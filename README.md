# Agentic payment demo

## Live Link:
https://agentic-payment-demo.thomas-marconi.workers.dev/

## Stock origin

The Worker in `origin/` is the unpaid service the gateway will charge for. It does no payment checks itself.

| Route | Tier | Returns |
|---|---|---|
| `GET /lookup/:code` | cheap | One country by ISO alpha-2 code |
| `GET /search?q=` | mid | Countries whose name, capital, or currency contains `q` |
| `POST /compute` `{"limit": n}` | expensive | Prime count up to `n` (2 to 5,000,000) |
| `POST /mcp` | | MCP (stateless Streamable HTTP): `lookup_country` (free), `count_primes` (paid) |

```sh
npm install
npm run dev:origin      # origin alone, http://localhost:8787
npm run dev:gateway     # gateway in front of the origin, http://localhost:8787
npm test
npm run typecheck
npm run deploy:origin
```

A large `/compute` call can exceed the 10 ms CPU limit of the Workers Free plan.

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

Testnet only: the buyer wallet holds Base Sepolia USDC from the Circle faucet. Its key lives in `.dev.vars`, which is gitignored.
