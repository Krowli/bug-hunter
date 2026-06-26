import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { HuntResult, HuntFinding } from "./explorer.js";

/** Write a markdown report into runDir and return its path. */
export function writeReport(result: HuntResult, runDir: string): string {
  mkdirSync(runDir, { recursive: true });

  const byKind = new Map<string, HuntFinding[]>();
  for (const f of result.findings) {
    const arr = byKind.get(f.kind) ?? [];
    arr.push(f);
    byKind.set(f.kind, arr);
  }

  const out: string[] = [];
  out.push(`# Bug hunt — ${result.url}`);
  out.push("");
  out.push(`- Steps taken: **${result.steps.length}**`);
  out.push(`- Actions explored: **${result.visitedActions}**`);
  out.push(`- Findings: **${result.findings.length}**`);
  out.push("");

  out.push("## Summary");
  if (byKind.size === 0) {
    out.push("No bugs detected in this run.");
  } else {
    for (const [kind, arr] of byKind) out.push(`- **${kind}**: ${arr.length}`);
  }
  out.push("");

  if (result.findings.length > 0) {
    out.push("## Findings");
    out.push("");
    let i = 1;
    for (const f of result.findings) {
      out.push(`### ${i++}. \`${f.kind}\` — ${truncate(f.message, 200)}`);
      out.push(`- **Repro:** step ${f.step} — ${f.action}`);
      out.push(`- **URL:** ${f.url}`);
      if (f.detail) {
        out.push(`- **Detail:** \`${truncate(JSON.stringify(f.detail), 300)}\``);
      }
      out.push("");
    }
  }

  out.push("## Steps");
  out.push("");
  for (const s of result.steps) out.push(`${s.n}. ${s.action}`);
  out.push("");

  const path = join(runDir, "report.md");
  writeFileSync(path, out.join("\n"), "utf8");
  return path;
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}
