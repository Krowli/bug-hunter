import type { OracleCollector, Finding } from "../oracles/collector.js";
import type { Page, InteractiveElement } from "../driver/page.js";

/**
 * The autonomous exploration loop. One new interactive element per step (so it
 * re-reads the page after every action and survives navigation), bounded by a
 * hard step cap and visited-action dedup. Inputs are stress-filled with a small
 * rotation of nasty values; everything else is clicked. After each action it
 * drains the oracle stream and checks for a blank screen, attaching findings to
 * the step that triggered them — that step list IS the minimal repro.
 */
export interface Step {
  n: number;
  action: string;
  url: string;
}

export interface HuntFinding extends Finding {
  step: number;
  action: string;
  url: string;
}

export interface HuntResult {
  url: string;
  steps: Step[];
  findings: HuntFinding[];
  visitedActions: number;
}

/** Nasty input values to surface validation/handling bugs. */
const INPUT_VALUES = [
  "test",
  "",
  "x".repeat(600),
  "<script>alert(1)</script>",
  "' OR 1=1; --",
  "😀🔥𝕏",
  "-1",
  "999999999999999999",
];

export interface ExploreOptions {
  maxSteps: number;
  perActionWaitMs: number;
}

export async function explore(
  page: Page,
  oracles: OracleCollector,
  opts: ExploreOptions,
): Promise<HuntResult> {
  const startUrl = await page.url();
  const steps: Step[] = [];
  const findings: HuntFinding[] = [];
  const actioned = new Set<string>();
  const probedUrls = new Set<string>();
  let inputRotation = 0;

  // Step 0: whatever the initial load produced (console/network/exceptions, blank).
  await record(0, "initial load");

  let n = 0;
  while (n < opts.maxSteps) {
    const url = await page.url();
    const els = await page.interactiveElements();
    const next = els.find((e) => !actioned.has(actionKey(url, e)));
    if (!next) break; // nothing new to do on this state
    actioned.add(actionKey(url, next));
    n++;

    let action: string;
    // Guardrail: never auto-click a control that looks destructive/outbound
    // (delete / pay / send / log out …). Record the skip so coverage stays honest.
    if (!next.editable && isDestructive(next.name)) {
      action = `skipped (potentially destructive): "${label(next)}"`;
      steps.push({ n, action, url });
      continue;
    }
    if (next.editable) {
      const value = INPUT_VALUES[inputRotation++ % INPUT_VALUES.length] ?? "test";
      await page.type(next.index, value);
      action = `type ${JSON.stringify(value.slice(0, 24))} into "${label(next)}"`;
    } else {
      await page.click(next.index);
      action = `click "${label(next)}"`;
    }
    await wait(opts.perActionWaitMs);
    await record(n, action);
  }

  return { url: startUrl, steps, findings, visitedActions: actioned.size };

  async function record(step: number, action: string): Promise<void> {
    const url = await page.url();
    steps.push({ n: step, action, url });
    if (await page.isBlank()) {
      findings.push({
        kind: "white-screen",
        message: "Screen is blank — no visible content or interactive elements",
        at: Date.now(),
        step,
        action,
        url,
      });
    }
    for (const f of oracles.drain()) {
      findings.push({ ...f, step, action, url });
    }
    // Cheap layout/CSS probe, once per unique URL (no vision tokens).
    if (!probedUrls.has(url)) {
      probedUrls.add(url);
      try {
        for (const li of await page.layoutIssues()) {
          findings.push({
            kind: "layout",
            message: `${li.rule}: ${li.message}`,
            detail: { selector: li.selector },
            at: Date.now(),
            step,
            action,
            url,
          });
        }
      } catch {
        // probe is best-effort; never let it break the hunt
      }
    }
  }
}

const DESTRUCTIVE =
  /(\bdelete|\bremove\b|destroy|\bdrop\b|erase|wipe|deactivate|\bpay\b|payment|purchase|checkout|\bbuy\b|charge|\bsend\b|log\s?out|sign\s?out|удал|очист|оплат|купить|отправ|выход|деактив)/i;

function isDestructive(name: string): boolean {
  return DESTRUCTIVE.test(name);
}

function actionKey(url: string, e: InteractiveElement): string {
  return `${url}|${e.tag}|${e.role}|${e.name}|${e.index}`;
}

function label(e: InteractiveElement): string {
  return e.name || `${e.tag}${e.type ? `[${e.type}]` : ""}`;
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
