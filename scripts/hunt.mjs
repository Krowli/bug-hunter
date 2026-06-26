#!/usr/bin/env node
// Self-bootstrapping entry point for the bug-hunter skill.
//
// One command for the agent:  node scripts/hunt.mjs <url> [--headed] [--max-steps N]
//
// FIRST run (nothing built yet): it checks Node + Chrome, runs a one-time
// `npm install` + build, then runs the hunt.
// LATER runs (already built): it skips setup and runs immediately.
//
// This file is plain JavaScript on purpose — it must run BEFORE the TypeScript
// helper is compiled. It has zero dependencies of its own.

import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, ".."); // skill root (folder that contains scripts/, src/)
const distEntry = join(root, "dist", "hunt.js");

// 1. Node >= 22 is required (built-in WebSocket + fetch, no third-party libs).
const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor < 22) {
  fail(
    `Node >= 22 is required (built-in WebSocket). You have ${process.versions.node}.\n` +
      `Install a newer Node from https://nodejs.org or via nvm.`,
  );
}

// 2. A Chrome/Chromium binary must exist — that is the only runtime dependency.
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
];
const chrome = CHROME_CANDIDATES.find((p) => p && existsSync(p));
if (!chrome) {
  fail(
    "Google Chrome / Chromium was not found. Install it, then re-run:\n" +
      "  macOS:  brew install --cask google-chrome   (or download from https://google.com/chrome)\n" +
      "  Linux:  sudo apt install chromium-browser    (or your distro's package)\n" +
      "  Windows: install Chrome from https://google.com/chrome\n" +
      "If Chrome is in a non-standard location, set CHROME_PATH=<path-to-binary>.",
  );
}

// 3. One-time build on first use. A present dist/hunt.js marks "already set up".
if (!existsSync(distEntry)) {
  console.error("[bug-hunter] First run — installing the build tool and compiling (one-time)…");
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], root);
  run("npm", ["run", "build"], root);
  if (!existsSync(distEntry)) fail("Build finished but dist/hunt.js is missing — check the build output above.");
  console.error("[bug-hunter] Setup complete. Future runs skip this step.\n");
}

// 4. Run the hunt, forwarding all args and the resolved Chrome path.
const res = spawnSync("node", [distEntry, ...process.argv.slice(2)], {
  cwd: process.cwd(),
  stdio: "inherit",
  env: { ...process.env, CHROME_PATH: chrome },
});
process.exit(res.status ?? 0);

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (r.status !== 0) fail(`\`${cmd} ${args.join(" ")}\` failed (exit ${r.status}).`);
}

function fail(msg) {
  console.error(`\n[bug-hunter] ${msg}\n`);
  process.exit(1);
}
