const PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Agentic Payment Gateway Demo</title>
  <style>
    :root { color-scheme: light dark; }
    body { font-family: system-ui, sans-serif; line-height: 1.6; max-width: 40rem; margin: 3rem auto; padding: 0 1rem; }
    pre { overflow-x: auto; padding: 1rem; border: 1px solid #8886; border-radius: 6px; }
  </style>
</head>
<body>
  <h1>Agentic Payment Gateway Demo</h1>
  <p>This is an API, not a website. It is a payment gateway on Cloudflare Workers that charges for HTTP routes and MCP tools using the x402 protocol, and takes payment in testnet USDC on Base Sepolia.</p>
  <h2>Try it</h2>
  <p>No wallet needed. Request a paid route without paying:</p>
  <pre><code>curl -i https://gateway.thomas-marconi.workers.dev/lookup/pt</code></pre>
  <p>The gateway answers <code>402 Payment Required</code>, with the price and payment details Base64-encoded in the <code>PAYMENT-REQUIRED</code> header.</p>
  <p><a href="https://github.com/thomasmarconi/agentic-payment-demo">Source code and documentation on GitHub</a></p>
</body>
</html>
`;

export default function handleLanding() {
  return new Response(PAGE, {
    headers: { "Content-Type": "text/html; charset=utf-8" }
  });
}
