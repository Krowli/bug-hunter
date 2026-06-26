# bug-hunter — Roadmap & continuation plan

> Snapshot: 2026-06-22. **V1 (web, exploratory bug-hunting) is built and working.**
> Everything below is the remaining work to finish and improve the skill, ordered
> by priority, with enough detail to pick up cold (alone or with an agent).
>
> Core principle to preserve: **signal-first, not vision-first.** Cheap
> deterministic oracles (console / network / exceptions / crash / white-screen)
> run continuously and near-free; vision is a sparse, budgeted escalation, never
> the loop. **No Playwright / no third-party automation library** — the only
> runtime dependency is a Chrome/Chromium binary; talk raw CDP.

---

## 1. What's DONE (V1)

Web target, exploratory "find bugs" mode, shipped as a self-bootstrapping skill.

- **CDP client without Playwright** — launches system Chrome with
  `--remote-debugging-port`, discovers the page target via `/json`, talks raw
  JSON-RPC over Node's built-in `WebSocket`. `src/cdp/client.ts`.
- **Oracle collector** (the near-free detector) — console errors, uncaught
  exceptions / promise rejections, network **any** error status (4xx/5xx) +
  load failures; favicon noise + network/console double-report deduped.
  `src/oracles/collector.ts`.
- **Driver / "hands"** — read interactive elements (tagged `data-ubh-idx`),
  click by index, fill inputs, blank-screen check. `src/driver/page.ts`.
- **Cheap layout probe** (no vision tokens) — broken images, horizontal
  overflow, tiny/zero-size/off-screen targets, low contrast on flat background.
  `src/driver/page.ts` (`PROBE_JS`).
- **Autonomous explorer** — one new element per step (survives navigation),
  visited-action dedup, hard step cap; each finding tied to the step that
  caused it (minimal repro). `src/hunt/explorer.ts`.
- **Destructive guardrail** — skips controls whose label looks destructive/
  outbound (delete/pay/send/checkout/logout, EN + RU). `src/hunt/explorer.ts`.
- **Markdown report** with findings-by-kind + repro + steps. `src/hunt/report.ts`.
- **Self-bootstrapping launcher** — `scripts/hunt.mjs`: checks Node ≥22 + Chrome,
  builds once on first run, then just runs. `CHROME_PATH` supported.
- **Detailed `SKILL.md`** — requirements, first-run-vs-cached, run, what it
  catches / doesn't, guardrails, how to present. Portable across Claude Code /
  Codex / Gemini (SKILL.md is an open standard those three support).

Proven by `src/smoke.ts`, `src/test-statuses.ts` (every status), and
`src/test-hunt.ts` (autonomous hunt over a buggy demo → 9 findings incl. layout,
guardrail skip, no false positives).

---

## 2. Architecture map (so the code is pickup-able)

Pluggable-driver design — the rest of the system is driver-agnostic so a desktop
driver can slot in later behind the same surface:

- **`Driver` capability surface** (today implicit in `Page` + `CdpClient`):
  `navigate, eval, captureConsole, captureNetwork, captureErrors, snapshotText,
  screenshotToFile, click(index), type(index,text)`. When the desktop driver
  lands, formalize this as an interface both backends implement.
- **Oracle collector** subscribes to the driver's console/exception/network
  streams → candidate findings.
- **Observation builder** (partial today: interactive-element list). Should grow
  into a numbered accessibility-tree list + per-step diff + state-hash dedup.
- **Explorer/planner** drives coverage; does NOT judge bugs.
- **Detector/triager** (future): decide real-vs-noise, decide if vision needed.
- **Vision tier** (future): on-demand VLM over one set-of-marks screenshot.
- **Artifact store + GC** (future): per-run temp dir, keep only finding-referenced
  evidence, TTL sweep.
- **Report writer** → minimal repro + evidence.

---

## 3. Roadmap (remaining work, by priority)

### P1 — Make the web hunt genuinely strong

1. **Smarter exploration (LLM-in-the-loop).** Today the explorer is a built-in
   heuristic crawler. For real coverage, let the agent drive: expose granular
   tools (`open`, `snapshot`, `click N`, `type N text`, `findings`) and keep ONE
   browser session alive between calls. That needs a **persistent process** — so
   this is where an **MCP server** (or a long-lived local helper the launcher
   manages) becomes worth it. Keep the autonomous one-shot mode too (cheap, no
   background).
2. **Accessibility-tree observation + cost controls.** Replace/augment the raw
   element list with CDP `Accessibility.getFullAXTree` → numbered role/name/state
   list (~200–400 tokens, ~10–15× cheaper than DOM). Add per-step DELTA
   (only what changed), SimHash/structural state-dedup, and hard budget caps
   (steps / screenshots / tokens / wall-clock). NOTE: `getFullAXTree` and
   `DOMSnapshot.captureSnapshot` are CDP "experimental" but de-facto stable
   (used by chromedp/nodriver/puppeteer/Stagehand) — track churn, don't assume frozen.
3. **CDP robustness watchdogs.** A hand-written CDP client must handle what
   Playwright did for free: tab crashes ("~10 ways a tab can crash" — browser-use),
   `Page.javascriptDialogOpening` (alert/confirm/prompt auto-dismiss), popups /
   new targets (`Target.targetCreated`), navigation timeouts. Add these so a
   crash mid-hunt is reported, not a hang.
4. **Layout probe — more rules + honest "undecidable".** Add: element overlap
   (AABB of interactive/text), clipped/truncated text (`scrollWidth>clientWidth`,
   ellipsis), layout-shift (PerformanceObserver, Chromium only). For contrast on
   gradient/image backgrounds, emit an explicit **"undecidable → needs pixel"**
   flag (axe-core's 14 "incomplete" reasons) instead of guessing — that flag is a
   vision trigger (P2). Consider not reinventing axe-core's catalogue.
5. **Guardrail hardening.** Configurable allow/deny lists; detect & never submit
   payment forms (card fields); a `--safe`/`--allow-destructive` switch; optional
   "dry-run" (list what it WOULD click). Today it's a regex on labels only.
6. **Click realism.** Optionally use `Input.dispatchMouseEvent` at element center
   (real press/release) instead of `el.click()`, for hover/focus-dependent bugs.

### P2 — Vision tier (deep visual / design)

The honest gap: cheap heuristics cover only a SLICE of design bugs; aesthetic /
gradient / font / hierarchy / compositing issues need pixels.

- **Sparse triggers only** (never per-step): (a) an "undecidable, needs pixel"
  flag from the layout probe; (b) confirm a borderline finding before reporting;
  (c) ONE per-screen "global sanity" checkpoint — but gate it on *state-hash
  changed* and **do not** skip a screen just because the probe already fired
  (compositing/aesthetic defects co-occur with probe hits — this was a flaw in
  the original plan).
- **Screenshot-to-file + return as a path/resource_link**, pull into vision
  on-demand; never inline a screenshot every step (≈1,300–1,600 tokens/megapixel).
- **Set-of-marks**: overlay the SAME numbered boxes the text observation uses, so
  vision picks an index, not raw pixel coordinates.
- **Artifact GC**: per-run temp dir; on finalize keep only artifacts referenced
  by an emitted finding; TTL sweep so run dirs auto-purge.

### P3 — Acceptance mode (verify it WORKS, not just "no error")

Second mode beyond exploratory. User supplies acceptance criteria
("after creating table X, X must appear; deleting removes it"). The agent
executes the scenario and checks each criterion against the observed state.
This is what turns "found no crash" into "the feature actually works."
Needs: a criteria format, an assertion/observe step, pass/fail + evidence report.

### P4 — Recorded / regression mode

Human (or agent) performs a flow once → record the index-action sequence →
replay later, self-healing when selectors drift. Turns a one-off hunt into a
repeatable test the user can re-run on every change.

### P5 — Desktop / Tauri driver (test Tauri / Electron / WKWebView apps)

The web/CDP driver CANNOT test desktop-app features (their native backend calls
— e.g. Tauri `invoke()` — don't exist in plain Chrome).

- **WKWebView has no CDP.** Drive it by injecting JS through the host's eval
  channel and hooking `console.*` + `window.onerror` + `unhandledrejection` +
  monkey-patching `fetch`/`XMLHttpRequest`, forwarded over an event bridge.
  (If the host app already exposes a webview eval/inspector bridge, reuse it.)
- **Native screenshot is the risk pole.** `wry` has no screenshot API
  (issue #1358 OPEN) → needs unsafe `objc2` `WKWebView.takeSnapshot` FFI on
  macOS. De-risk this as its own sub-task before committing.
- **Document the WKWebView network blind spots** honestly: fetch/XHR hooks miss
  subresources/redirects, can't read true status for opaque/CORS/failed
  responses, WebKit forbids http(s) interception (bug 138169). The desktop driver
  is strictly weaker than CDP — don't sell it as equivalent.
- **Windows:** prefer WebView2's native CDP (`CallDevToolsProtocolMethodAsync`).
- Keep the `Driver` interface uniform so CDP stays the primary web path.

### P6 — Packaging, distribution, cross-provider

- **Verify install for real** in Codex CLI (`~/.codex/skills/`) and Gemini CLI
  (`.gemini/skills/`), not just on paper. Note Ollama is best-effort (no native
  skills/MCP — needs a bridge), not first-class.
- **Optional prebuilt ship**: commit a `scripts/` runnable (or single bundled
  `.mjs`) so first run needs no `npm install`/build at all.
- **MCP-server form** (alternative to / alongside the skill) for tighter
  integration where the host supports MCP — exposes the same tools; keep it a
  thin wrapper over the SAME core, not a fork. (If the host's MCP envelope is
  text-only, extend it to return `image`/`resource_link` before routing the
  screenshot evidence channel through it.)

---

## 4. Known limitations (keep documented & honest)

- **Breakage ≠ correctness.** Finds errors/crashes, not whether business logic is
  right. (P3 addresses this.)
- **Web only.** Tauri/desktop needs P5.
- **Deep visual is partial** without the vision tier (P2). Cheap probe ≈ a slice.
- **CDP tests Chromium, not the app's real WKWebView** → misses WebKit-specific
  rendering bugs. (Why the driver must stay pluggable.)
- **Injected-JS hooks** (desktop path) can be defeated by pages that restore
  `console`/`fetch`, or by strict CSP blocking the init script.
- **Runtime dep:** a Chrome/Chromium binary must be installed for the web driver.

---

## 5. Key decisions & sources (so the rationale survives)

- **No Playwright; raw CDP.** Proven viable — Stagehand v3 and browser-use both
  dropped Playwright for raw CDP. Avoids the supply-chain risk that was a stated
  dealbreaker.
- **Skill (SKILL.md) + bundled script, not "an app" and not a workflow.**
  SKILL.md is an open standard officially supported by **Codex CLI**
  (developers.openai.com/codex/skills) and **Gemini CLI**
  (geminicli.com/docs/cli/skills) — same `SKILL.md` + `scripts/` folder works in
  Claude Code too. A workflow is in-harness orchestration, not portable/installable.
- **Signal-first.** Deterministic oracles are near-free and high-precision;
  programmatic UI-defect coverage (axe-core analogy) is ~30–40% of WCAG *criteria*
  with contrast breaking on gradients (Deque needed ML) — so vision must be a
  budgeted escalation, sized honestly, not "rare".
- **MCP image return** is fragmented across clients → prefer screenshot-to-file +
  path/resource_link over inline base64 (MCP spec 2025-11-25 makes resource_link
  first-class).

---

## 6. Quick "where do I start next" pointers

- Cheapest high-value next step: **P1.3 (CDP watchdogs)** + **P1.4 (overlap +
  clipped-text rules)** — small, makes the existing hunt sturdier and broader.
- Highest user value for testing **desktop apps**: **P5 (desktop driver)** —
  but front-load the `objc2` screenshot spike first.
- If you want repeatable tests: **P4 (recorded mode)** is mostly explorer reuse.

Run `node dist/test-hunt.js` to see the current behaviour end-to-end before
changing anything.
