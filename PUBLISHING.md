# Publishing bug-hunter

This repo is a plain [Agent Skill](https://agentskills.io): `SKILL.md` lives at the
repo root, so it installs unchanged on **Claude Code, Codex, and Gemini CLI** via
`git clone` (or `install.sh`, or `gemini skills install`). Nothing extra is needed
for those — see the README.

The one platform that wants a wrapper is the **Claude Code plugin marketplace**
(the `/plugin install` UX), because a Claude Code plugin discovers skills from a
`skills/<name>/` subdirectory. Here's how to offer that without disturbing the
clone-install layout.

## Make a marketplace (one extra repo or branch)

Create a thin "plugin" repo (or a branch) laid out like this:

```
bug-hunter-plugin/
├── .claude-plugin/
│   ├── plugin.json
│   └── marketplace.json
└── skills/
    └── bug-hunter/          ← the contents of THIS repo
        ├── SKILL.md
        ├── scripts/
        ├── src/
        ├── package.json
        └── tsconfig.json
```

Assemble it in one shot (the skill still builds itself on first run, so don't
vendor `dist/` or `node_modules/`):

```bash
git clone https://github.com/Krowli/bug-hunter.git
mkdir -p bug-hunter-plugin/skills
cp -R bug-hunter bug-hunter-plugin/skills/bug-hunter
rm -rf bug-hunter-plugin/skills/bug-hunter/.git \
       bug-hunter-plugin/skills/bug-hunter/dist \
       bug-hunter-plugin/skills/bug-hunter/node_modules
mkdir -p bug-hunter-plugin/.claude-plugin
# add the two JSON files below, then: git init && commit && push
```

### `.claude-plugin/plugin.json`

```json
{
  "name": "bug-hunter",
  "description": "Autonomously test a running web app for bugs over the Chrome DevTools Protocol — console/network/crash/layout findings with reproduction steps.",
  "version": "1.0.0",
  "author": { "name": "Yehven Shcherbynskyi" },
  "homepage": "https://github.com/Krowli/bug-hunter",
  "repository": "https://github.com/Krowli/bug-hunter",
  "license": "MIT"
}
```

### `.claude-plugin/marketplace.json`

```json
{
  "name": "bug-hunter",
  "owner": { "name": "Yehven Shcherbynskyi" },
  "plugins": [
    {
      "name": "bug-hunter",
      "source": "./",
      "description": "Autonomous web-app bug hunter (CDP) — finds console/network/crash/layout bugs with repro steps."
    }
  ]
}
```

## Install (what users run)

```text
/plugin marketplace add Krowli/bug-hunter-plugin
/plugin install bug-hunter@bug-hunter
```

## Notes

- Verify the exact manifest fields against the current Claude Code docs before
  publishing — the plugin format evolves: <https://code.claude.com/docs/en/plugins>.
- Keep this skill repo (`Krowli/bug-hunter`) as the canonical source; the plugin
  repo just vendors `skills/bug-hunter/` from it. Re-`cp` to update.
