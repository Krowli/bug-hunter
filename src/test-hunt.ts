import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { CdpClient } from "./cdp/client.js";
import { OracleCollector } from "./oracles/collector.js";
import { Page } from "./driver/page.js";
import { explore } from "./hunt/explorer.js";
import { writeReport } from "./hunt/report.js";

/**
 * End-to-end demo: serve a tiny "app" with buttons that each trigger a different
 * bug, then run the full autonomous hunt against it and print the report. Proves
 * the robot clicks on its own, fills inputs, and catches every bug class.
 *
 * Run: npm run build && node dist/test-hunt.js
 */
const APP = `<!doctype html><meta charset="utf-8"><title>buggy demo app</title>
<body>
  <h1>Demo app</h1>
  <button id="ok">Safe button (no bug)</button>
  <button onclick="throw new Error('crash on click')">Crash on click</button>
  <button onclick="fetch('/api/fail')">Call failing API</button>
  <button onclick="console.error('something went wrong')">Log an error</button>
  <button onclick="console.error('DELETED — guardrail failed!')">Delete account</button>
  <input placeholder="search query">
  <button style="width:6px;height:6px;font-size:0;overflow:hidden">.</button>
  <img src="/missing.png" alt="logo">
  <p style="color:#bbbbbb;background:#ffffff">Low-contrast disclaimer text nobody can read</p>
  <div style="width:3000px;height:4px;background:#eee"></div>
  <button onclick="document.body.innerHTML=''">Blank the whole screen</button>
  <script>document.getElementById('ok').addEventListener('click', function(){});</script>
</body>`;

async function main(): Promise<void> {
  const server = createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(APP);
    } else if (req.url === "/api/fail") {
      res.writeHead(500);
      res.end("server error");
    } else {
      res.writeHead(404);
      res.end("nf");
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}/`;

  const cdp = new CdpClient({ headless: true });
  await cdp.connect();
  const oracles = new OracleCollector(cdp);
  await oracles.start();
  const page = new Page(cdp);
  await page.navigate(url);
  await delay(1200);

  const result = await explore(page, oracles, { maxSteps: 20, perActionWaitMs: 300 });

  oracles.stop();
  await cdp.close();
  await new Promise<void>((r) => server.close(() => r()));

  const reportPath = writeReport(result, join(process.cwd(), ".runs", "demo"));
  console.log("\n──────── REPORT ────────");
  console.log(readFileSync(reportPath, "utf8"));
  process.exit(0);
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((e: unknown) => {
  console.error("demo crashed:", e);
  process.exit(1);
});
