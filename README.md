# bug-hunter

An agent **skill** that autonomously tests a running **web app** for bugs. It
launches a real Chrome over the **DevTools Protocol** (no Playwright, no
third-party automation libraries), clicks through the app on its own, fills
inputs, and writes a report of **console errors, network failures (any HTTP
status), uncaught exceptions, crashes / white-screens, and cheap layout/CSS
issues** — each with reproduction steps. Findings come from the browser's own
signals, so they're precise, not guessed.

It's a plain [Agent Skill](https://agentskills.io) (`SKILL.md` + a bundled script),
so the **same folder works across Claude Code, Codex, and Gemini CLI**.

## What it catches

- JavaScript **console errors** + **uncaught exceptions / promise rejections**
- **Network failures** — any error HTTP status (4xx/5xx), plus failed/timed-out
  requests (not hard-coded to 404/500)
- **Crashes / blank white-screens / unresponsive** states
- Cheap **layout/CSS** issues — broken images, horizontal overflow, tiny/off-screen
  click targets, low contrast on flat backgrounds

What it does **not** do: business-logic correctness ("no error" ≠ "did the right
thing"), deep visual/aesthetic judgement (needs a vision model), or desktop/native
apps (web only). See [`SKILL.md`](./SKILL.md) for the honest limits.

## Requirements

- **Node.js ≥ 22** (uses the built-in `WebSocket`/`fetch` — no networking libs)
- **Google Chrome or Chromium** — the only runtime dependency (set `CHROME_PATH`
  if it's in a non-standard location)

No Playwright/Puppeteer. The one build-time tool (the TypeScript compiler) is
fetched automatically on first run and never reaches the app under test.

## Install

The skill is one folder. Drop it into your agent's skills directory.

### One-liner (auto-detects Claude Code / Codex / Gemini)

```bash
curl -fsSL https://raw.githubusercontent.com/Krowli/bug-hunter/main/install.sh | bash
```

Installs into each of `~/.claude/skills`, `~/.codex/skills`, `~/.gemini/skills`
that exists. Re-run to update. Target one: `… | bash -s -- claude` (or `codex`,
`gemini`).

### Manual (any platform — same `git clone`)

```bash
git clone https://github.com/Krowli/bug-hunter.git ~/.claude/skills/bug-hunter   # Claude Code
git clone https://github.com/Krowli/bug-hunter.git ~/.codex/skills/bug-hunter    # Codex
git clone https://github.com/Krowli/bug-hunter.git ~/.gemini/skills/bug-hunter   # Gemini CLI
```

### Gemini CLI — native installer

```bash
gemini skills install https://github.com/Krowli/bug-hunter.git --consent
```

### Claude Code — plugin marketplace

See [`PUBLISHING.md`](./PUBLISHING.md) for packaging this as a Claude Code plugin
(`/plugin marketplace add` → `/plugin install`).

After installing, ask your agent to "use bug-hunter to test \<url>".

## Usage (one command, self-bootstrapping)

```bash
node scripts/hunt.mjs <url> [--headed] [--max-steps N]
```

The first run installs the build tool + compiles `src/` → `dist/` once; later runs
go straight to hunting. When it finishes it prints `Report: <path>` — open and
read that markdown file.

- `--headed` — show the Chrome window so you can watch it click live (default headless).
- `--max-steps N` — bound the exploration (default 40). Use a small N for a quick pass.

> **Safety:** the explorer clicks and fills inputs autonomously. It skips controls
> that look destructive/outbound (delete / pay / send / log out, EN + RU), but
> still point it at a **test environment / throwaway account**, never production
> with real data — and prefer a low `--max-steps` on the first run.

## Layout

```
bug-hunter/
├── SKILL.md          # the skill: when to use + how to run + how to present findings
├── scripts/hunt.mjs  # self-bootstrapping entry point (build-on-first-run)
├── src/              # TypeScript: CDP client, explorer, oracles, report
├── ROADMAP.md        # direction + design decisions
├── install.sh        # multi-platform installer
├── PUBLISHING.md     # how to ship it via the Claude Code plugin marketplace
└── LICENSE           # MIT
```

Zero third-party **runtime** dependencies; `dist/` and `node_modules/` are built
locally and git-ignored.

## License

MIT © 2026 Yehven Shcherbynskyi. See [`LICENSE`](./LICENSE).
