import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { CdpClient } from "./cdp/client.js";
import { OracleCollector } from "./oracles/collector.js";

/**
 * Proof that the detector sees EVERY HTTP status (not just 500/404) plus
 * request failures — and a console error and an uncaught exception. The server
 * returns whatever code /code/<n> asks for; one fetch hits a dead port to prove
 * connection-failure detection.
 *
 * Run: npm run build && node dist/test-statuses.js
 */
const STATUSES = [301, 400, 401, 403, 404, 418, 429, 500, 502, 503];

async function main(): Promise<void> {
  const server = createServer((req, res) => {
    const m = /^\/code\/(\d+)$/.exec(req.url ?? "");
    if (req.url === "/") {
      const fetches = STATUSES.map((s) => `fetch("/code/${s}").catch(()=>{});`).join("\n");
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`<!doctype html><meta charset="utf-8"><body><h1>statuses</h1><script>
        ${fetches}
        fetch("http://127.0.0.1:1/dead").catch(()=>{});  /* connection failure */
        console.error("a console error");
        setTimeout(function(){ throw new Error("an uncaught exception"); }, 80);
      </script>`);
    } else if (m) {
      res.writeHead(Number(m[1]));
      res.end("x");
    } else {
      res.writeHead(404);
      res.end("nf");
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;

  const cdp = new CdpClient({ headless: true });
  await cdp.connect();
  const oracles = new OracleCollector(cdp);
  await oracles.start();
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
  await delay(3000);

  const findings = oracles.all();
  const statusesSeen = new Set(
    findings
      .filter((f) => f.kind === "network-error")
      .map((f) => f.detail?.["status"])
      .filter((s): s is number => typeof s === "number"),
  );
  console.log("\n=== network statuses caught ===");
  console.log([...statusesSeen].sort((a, b) => a - b).join(", ") || "(none)");
  console.log("\n=== other findings ===");
  for (const f of findings.filter((f) => f.kind !== "network-error")) {
    console.log(`  [${f.kind}] ${f.message.split("\n")[0]}`);
  }
  console.log("\n=== connection failures ===");
  for (const f of findings.filter((f) => /Load failed/.test(f.message))) {
    console.log(`  ${f.message}`);
  }

  oracles.stop();
  await cdp.close();
  await new Promise<void>((r) => server.close(() => r()));
  process.exit(0);
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((e: unknown) => {
  console.error("test crashed:", e);
  process.exit(1);
});
