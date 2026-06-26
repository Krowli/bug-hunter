import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { CdpClient } from "./cdp/client.js";
import { OracleCollector } from "./oracles/collector.js";

/**
 * End-to-end smoke test of the supply-chain-free CDP path. Spins a local server
 * (no external network) that serves a page with deliberate bugs, then launches
 * Chrome via CDP and verifies the oracle collector catches all of them.
 *
 * Run: npm run smoke
 */
const PAGE = `<!doctype html><meta charset="utf-8"><title>buggy</title>
<body><h1>hello</h1><script>
  console.error("deliberate console error");
  fetch("/api/boom");      // -> 500
  fetch("/missing");       // -> 404
  setTimeout(function () { throw new Error("deliberate uncaught exception"); }, 100);
</script>`;

async function main(): Promise<void> {
  const server = createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(PAGE);
    } else if (req.url === "/api/boom") {
      res.writeHead(500);
      res.end("boom");
    } else {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}/`;

  const cdp = new CdpClient({ headless: true });
  await cdp.connect();
  const oracles = new OracleCollector(cdp);
  await oracles.start();

  await cdp.send("Page.navigate", { url });
  await delay(2500);

  const findings = oracles.all();
  console.log(`\n=== ${findings.length} findings ===`);
  for (const f of findings) console.log(`  [${f.kind}] ${f.message}`);

  const kinds = new Set(findings.map((f) => f.kind));
  const expected = ["console-error", "uncaught-exception", "network-error"] as const;
  const missing = expected.filter((k) => !kinds.has(k));

  oracles.stop();
  await cdp.close();
  await new Promise<void>((r) => server.close(() => r()));

  if (missing.length > 0) {
    console.error(`\nFAIL — missing oracle kinds: ${missing.join(", ")}`);
    process.exit(1);
  }
  console.log("\nPASS — all oracle kinds detected via CDP, zero third-party deps.");
  process.exit(0);
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((e: unknown) => {
  console.error("smoke crashed:", e);
  process.exit(1);
});
