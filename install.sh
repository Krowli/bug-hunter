#!/usr/bin/env bash
# bug-hunter installer — clones/updates the skill into the skills dir(s) of
# whichever agent CLIs you have (Claude Code, Codex, Gemini CLI).
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/Krowli/bug-hunter/main/install.sh | bash
#   curl -fsSL .../install.sh | bash -s -- claude     # or: codex | gemini | all
#
# Re-run any time to update (it git-pulls an existing clone). The skill builds
# itself on first hunt — no build step needed at install time.
set -eo pipefail

REPO="https://github.com/Krowli/bug-hunter.git"
NAME="bug-hunter"
WANT="${1:-auto}"

have () { command -v "$1" >/dev/null 2>&1; }

install_into () {  # $1 = skills parent dir (…/skills)
  local parent="$1" dir="$1/$NAME"
  mkdir -p "$parent"
  if [ -d "$dir/.git" ]; then
    git -C "$dir" pull --ff-only --quiet && echo "✓ updated   $dir"
  elif [ -e "$dir" ]; then
    echo "• exists (not a git clone), skipping: $dir"
  else
    git clone --depth 1 --quiet "$REPO" "$dir" && echo "✓ installed $dir"
  fi
}

have git || { echo "error: git is required" >&2; exit 1; }

targets=()
case "$WANT" in
  claude) targets=("$HOME/.claude/skills") ;;
  codex)  targets=("$HOME/.codex/skills") ;;
  gemini) targets=("$HOME/.gemini/skills") ;;
  all)    targets=("$HOME/.claude/skills" "$HOME/.codex/skills" "$HOME/.gemini/skills") ;;
  auto)
    if [ -d "$HOME/.claude" ] || have claude; then targets+=("$HOME/.claude/skills"); fi
    if [ -d "$HOME/.codex" ]  || have codex;  then targets+=("$HOME/.codex/skills");  fi
    if [ -d "$HOME/.gemini" ] || have gemini; then targets+=("$HOME/.gemini/skills"); fi
    ;;
  *) echo "usage: install.sh [auto|all|claude|codex|gemini]" >&2; exit 2 ;;
esac

if [ "${#targets[@]}" -eq 0 ]; then
  echo "No agent CLI detected (~/.claude, ~/.codex, ~/.gemini)."
  echo "Defaulting to Claude Code. Pass 'all' to install everywhere."
  targets=("$HOME/.claude/skills")
fi

for t in "${targets[@]}"; do install_into "$t"; done
echo "Done. Ask your agent to 'use bug-hunter to test <url>'."
