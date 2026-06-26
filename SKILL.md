---
name: bug-hunter
description: Autonomously test a running WEB app for bugs. Use when the user asks to test/QA a web app or page, find bugs, check for errors, or do exploratory UI testing. Launches a real Chrome via the DevTools Protocol (no Playwright, no third-party automation libraries), clicks through the app on its own, fills inputs, and reports console errors, network failures (any HTTP status), uncaught exceptions, crashes/white-screens, and cheap layout/CSS issues — each with reproduction steps. Self-bootstrapping: the first run installs and builds the helper automatically, later runs just execute.
---

# Bug Hunter

Autonomously explores a running web app and reports bugs with reproduction
steps. It drives a real Chrome over the Chrome DevTools Protocol (CDP) on a
single WebSocket — **no Playwright, no third-party automation library** — and
detects bugs from the browser's own signals, so findings are precise, not
guessed.

## When to use this skill
Trigger on: "test this web app", "find bugs in `<url>`", "QA this page", "click
through it and tell me what breaks", "do exploratory UI testing". The target
must be a reachable URL — a local dev server (`http://localhost:5173`) or a
deployed site.

---

## Requirements (what must be present)
- **Node.js ≥ 22** — the helper uses Node's built-in `WebSocket`/`fetch`, so it
  needs no networking libraries. Check with `node --version`.
- **Google Chrome or Chromium** — this is the ONLY runtime dependency. The skill
  launches it in headless mode (or headed with `--headed`) and talks CDP to it.
  If Chrome is in a non-standard path, set the `CHROME_PATH` env var to the binary.

There are **no other runtime dependencies** — no Playwright, Puppeteer, or any
automation package. The one build-time tool (the TypeScript compiler) is fetched
automatically on first run and is never shipped to the app under test.

---

## How to run it — ONE command, self-bootstrapping

```
node scripts/hunt.mjs <url> [--headed] [--max-steps N]
```

`scripts/hunt.mjs` handles the whole lifecycle, so you (the agent) always run
this same command. It works on the standard **"set up once, then cached"** model:

- **First run (skill freshly downloaded — nothing built yet):**
  `hunt.mjs` automatically, in order:
  1. verifies Node ≥ 22;
  2. locates a Chrome/Chromium binary (or stops with install instructions if none);
  3. runs `npm install` (fetches ONLY the TypeScript compiler, a dev tool) and
     `npm run build` (compiles `src/*.ts` → `dist/`). This is the one-time setup;
  4. runs the hunt.
  You will see a `First run — installing… / Setup complete` line. This happens
  exactly once.

- **Later runs (already set up — `dist/hunt.js` exists):**
  `hunt.mjs` skips steps 3 entirely and goes straight to running the hunt.

You normally never need to set anything up by hand. If you prefer the explicit
steps (or want to pre-build), the manual equivalent is:
`cd <this skill dir> && npm install && npm run build`, then
`node dist/hunt.js <url>`.

### Flags
- `--headed` — show the Chrome window so the user can watch it click live (default is headless).
- `--max-steps N` — bound the exploration (default 40). Use a small N for a quick smoke pass.

When it finishes it prints `Report: <path>` — **open and read that markdown
file**, then present its findings to the user.

---

## What it catches reliably (deterministic, near-free signals)
- **JavaScript console errors** and **uncaught exceptions / promise rejections**.
- **Network failures** — ANY error HTTP status (400/401/403/404/418/429/500/502/503/…),
  plus failed or timed-out requests. Not hard-coded to 404/500.
- **Crashes / blank white-screen / unresponsive** states.
- **Cheap layout/CSS issues** — broken images, horizontal page overflow,
  tiny/zero-size or off-screen interactive targets, low text contrast on a flat
  background.

## What it does NOT do — tell the user honestly
- It detects **breakage**, not **business-logic correctness**. "No error" does
  NOT prove the feature did the right thing. If the user wants to verify a feature
  actually **works correctly** (e.g. "creating table X must make X appear in the
  list"), ask for those acceptance criteria and check them step by step.
- **Deep visual/aesthetic** judgement ("this looks wrong", gradients, fonts,
  hierarchy) needs screenshots + a vision model. The cheap probe only covers a
  programmatic slice (geometry, contrast on flat backgrounds, broken images).
- It tests **web** apps. **Desktop / Tauri** apps need their native runtime
  (their backend `invoke()` calls don't exist in a plain browser) — separate
  driver, not in this skill yet.

---

## Guardrails — destructive-action safety (IMPORTANT)
The explorer clicks and fills inputs **autonomously**:
- It already **skips controls whose label looks destructive/outbound**
  (delete / remove / pay / send / checkout / log out — English and Russian) and
  records them as skipped instead of clicking.
- Still, **tell the user to point it at a test environment / throwaway account**,
  never production with real data, and prefer a low `--max-steps` on the first run.

---

## How to present results to the user
1. Run the hunt; read the report file it prints.
2. Summarize findings grouped by kind; **lead with crashes and uncaught
   exceptions** (most severe), then network errors, then console errors, then layout.
3. For each finding, give the concrete **repro step** ("clicking *Call failing
   API* → HTTP 500 on `/api/fail`").
4. If there are **zero findings**, say so plainly and show what was explored (the
   steps list) so "clean" is credible, not just silence.
5. Offer to re-run focused, with more `--max-steps`, or `--headed` so the user can watch.
