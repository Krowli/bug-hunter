import { join } from "node:path";

import { CdpClient } from "./cdp/client.js";
import { OracleCollector } from "./oracles/collector.js";
import { Page } from "./driver/page.js";
import { explore } from "./hunt/explorer.js";
import { writeReport } from "./hunt/report.js";

/**
 * Entry point the skill runs:  node scripts/hunt.js <url> [--headed] [--max-steps N]
 *
 * Launches Chrome via CDP, autonomously explores the app, and writes a markdown
 * bug report. Prints a one-line summary + the report path to stdout so the
 * calling agent can read it.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const url = args.find((a) => !a.startsWith("--"));
  if (!url) {
    console.error("usage: hunt <url> [--headed] [--max-steps N]");
    process.exit(2);
  }
  const headed = args.includes("--headed");
  const maxSteps = numFlag(args, "--max-steps", 40);

  const runDir = join(process.cwd(), ".runs", `${ts()}`);

  const cdp = new CdpClient({ headless: !headed });
  await cdp.connect();
  const oracles = new OracleCollector(cdp);
  await oracles.start();
  const page = new Page(cdp);

  await page.navigate(url);
  await delay(1500);

  const result = await explore(page, oracles, {
    maxSteps,
    perActionWaitMs: 350,
  });

  oracles.stop();
  await cdp.close();

  const reportPath = writeReport(result, runDir);
  console.log(
    `\nHunt done: ${result.findings.length} findings over ${result.steps.length} steps.`,
  );
  console.log(`Report: ${reportPath}`);
  process.exit(0);
}

function numFlag(args: string[], name: string, fallback: number): number {
  const i = args.indexOf(name);
  if (i >= 0 && args[i + 1]) {
    const n = Number(args[i + 1]);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

/** Filesystem-safe timestamp without Date parsing pitfalls. */
function ts(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((e: unknown) => {
  console.error("hunt crashed:", e);
  process.exit(1);
});
