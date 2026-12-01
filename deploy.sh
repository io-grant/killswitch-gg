#!/usr/bin/env bash
# Deploy killswitch-gg to Cloudflare Pages.
#
#   ./deploy.sh                               → deploys to killswitch-gg.pages.dev
#   SITE_DOMAIN=killswitch.gg ./deploy.sh     → stamps the real domain into every
#                                               absolute URL, then deploys
#
# Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the environment.
# Never ships: .git, deploy.sh, src-art/ (SVG masters), README, qa.sh.
#
#   PREVIEW=<name> ./deploy.sh                → preview deploy to
#                                               https://<name>.killswitch-gg.pages.dev
#                                               (any branch; production is untouched)
#
# Production deploys only from main (K1, 2026-12-01). Since K1, main IS the live
# tree; the old "deploy from live/surf-*" branches are history.
#
# Escape hatches, both off by default:
#   ALLOW_DIRTY=1     deploy a working tree that does not match HEAD
#   RANKED_LAUNCH=1   Grant has launched Ranked: ship the held bundle (see below)
set -euo pipefail
cd "$(dirname "$0")"

# ── The Ranked hold ───────────────────────────────────────────────────────────
# HELD by Grant (shared/TOOLS.append.md L107): /ranked, /ranked.html, /bot,
# /manual, the Ranked PDF and the two ranked images 404 ON PURPOSE, and the Sea
# of Thieves tab is not on /leaderboard. The live site deploys from a
# reduced tree; since K1 (2026-12-01) that tree is main. Grant decides when Ranked launches.
# Verified against the live site 2026-11-11 03:30Z: all seven paths 404 (raw, no
# redirect), id="tab-sot" absent from /leaderboard, and no live file references
# any held path.
#
# The hold lives here rather than in somebody's memory. Two things it enforces:
#   1. these files never reach the staged tree;
#   2. no staged file LINKS to them - main's nav carries
#      <a href="/ranked" data-key="7">Ranked bot</a> on five pages and app.js
#      maps key [7] to /ranked, so deploying a fresh clone of main would put a
#      404 in the nav of every page even with the four files excluded.
HOLD=(
  ranked.html
  img/ranked-banner.png
  img/ranked-avatar.png
  KILLSWITCH-Ranked-Manual.pdf
)
# References that point AT the hold. Deliberately narrow: /api/surf/leaderboard
# has a ranked_count field and leaderboard.js says "ranked" in prose - neither is
# a leak, and both appear in the tree that is live right now.
HOLD_REFS='/ranked['"'"'"[:space:]]|/ranked\.html|/bot['"'"'"[:space:]]|/manual['"'"'"[:space:]]|KILLSWITCH-Ranked-Manual\.pdf|ranked-(banner|avatar)\.png|id="tab-sot"'

hold_re=""
for h in "${HOLD[@]}"; do
  hold_re="${hold_re:+$hold_re|}$(printf '%s' "$h" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
done

# ── Preflight ─────────────────────────────────────────────────────────────────
# This script ships the working DIRECTORY (tar .), not the commit, and passes
# --commit-dirty=true, so it will publish a tree that does not match the commit
# and say nothing. The dirty-tree refusal below closes that.
# Production must be on main (checked below); PREVIEW=<name> may deploy any branch.
IN_GIT=0
if git rev-parse --git-dir >/dev/null 2>&1; then
  IN_GIT=1
  # A held file that is absent or deleted is the hold working, not a dirty tree.
  DIRTY="$(git status --porcelain | grep -vE "^.. ($hold_re)$" || true)"
  if [ -n "$DIRTY" ] && [ "${ALLOW_DIRTY:-0}" != 1 ]; then
    { echo "refusing to deploy: working tree does not match HEAD."
      printf '%s\n' "$DIRTY"
      echo "Commit, stash or restore these, or re-run with ALLOW_DIRTY=1."; } >&2
    exit 1
  fi
  BR="$(git rev-parse --abbrev-ref HEAD)"
  [ "${PREVIEW:-}" = main ] && { echo "PREVIEW=main is production; use another name." >&2; exit 1; }
  if [ -z "${PREVIEW:-}" ] && [ "$BR" != main ]; then
    { echo "refusing to deploy: production deploys only from main (you are on $BR)."
      echo "For a preview: PREVIEW=<name> ./deploy.sh"; } >&2
    exit 1
  fi
  echo "deploying $(git rev-parse --short HEAD) — $(git log -1 --format=%s)"
  echo "  branch $BR${PREVIEW:+ → preview '$PREVIEW'}"
else
  echo "warning: not a git checkout; shipping this directory as-is" >&2
fi

DEFAULT="killswitch-gg.pages.dev"
DOMAIN="${SITE_DOMAIN:-$DEFAULT}"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

HOLD_TAR=()
if [ "${RANKED_LAUNCH:-0}" = 1 ]; then
  echo "RANKED_LAUNCH=1 — the Ranked hold is OFF for this deploy; the ${#HOLD[@]} held paths must ship (checked below)"
else
  for h in "${HOLD[@]}"; do HOLD_TAR+=( --exclude="./$h" ); done
fi

# Editor and backup junk must never ship: a stray index.html.bak-<ts> is a public page.
tar --exclude='./.git' --exclude='./.gitignore' --exclude='./deploy.sh' \
    --exclude='./src-art' --exclude='./README.md' --exclude='./qa.sh' \
    --exclude='*.bak' --exclude='*.bak-*' --exclude='*.orig' --exclude='*.rej' \
    --exclude='*~' --exclude='.*.swp' \
    ${HOLD_TAR[@]+"${HOLD_TAR[@]}"} \
    -cf - . | (cd "$OUT" && tar xf -)

# Launch day, checked against the STAGED TREE rather than against git.
# The completeness gate below iterates `git ls-files`, so it can only see a held
# file that is tracked-and-missing. But the live deploy tree is "a branch without
# them" (shared/TOOLS.append.md), which most likely does not track them at all -
# and then RANKED_LAUNCH=1 announces four held paths, ships none, and nothing
# refuses. It fails safe (it cannot leak Ranked) but the line it prints is false
# and launch day stays the one deploy nothing checks. `git ls-files` is the wrong
# source for this one check, so look in $OUT directly.
if [ "${RANKED_LAUNCH:-0}" = 1 ]; then
  HOLD_MISSING=""
  for h in "${HOLD[@]}"; do
    [ -e "$OUT/$h" ] || HOLD_MISSING="$HOLD_MISSING  $h"$'\n'
  done
  if [ -n "$HOLD_MISSING" ]; then
    { echo "refusing to deploy: RANKED_LAUNCH=1 is set, so these held files must ship -"
      echo "but they are not in the staged tree:"
      printf '%s' "$HOLD_MISSING"
      echo "This tree does not carry the Ranked bundle. Deploy Ranked from a tree that has"
      echo "all ${#HOLD[@]} (main does), or drop RANKED_LAUNCH=1 and keep the hold."; } >&2
    exit 1
  fi
  echo "ranked launch: ok — all ${#HOLD[@]} held paths are in the staged tree"
fi

# Every tracked file that is MEANT to ship must have landed in the staged tree:
# tracked − never-shipped − HOLD. This is the gate that catches an over-broad
# exclude or a file that only exists in the commit. It checks tracked minus the
# hold, not tracked, because the held files are absent ON PURPOSE - demanding all
# of `tracked` would fail every deploy and blame the hold.
# Under RANKED_LAUNCH=1 the hold is off, so the held files go back INTO the set
# that must ship - otherwise launch day is the one deploy nothing checks.
if [ "$IN_GIT" = 1 ]; then
  NEVER='^(\.gitignore|deploy\.sh|README\.md|qa\.sh)$|^src-art/'
  if [ "${RANKED_LAUNCH:-0}" = 1 ]; then SKIP='^$'; else SKIP="^($hold_re)$"; fi
  MISSING=""
  while IFS= read -r f; do
    [ -e "$OUT/$f" ] || MISSING="$MISSING  $f"$'\n'
  done < <(git ls-files | grep -vE "$NEVER" | grep -vE "$SKIP")
  if [ -n "$MISSING" ]; then
    { echo "refusing to deploy: tracked files that should ship are missing from the staged tree:"
      printf '%s' "$MISSING"
      [ "$SKIP" = '^$' ] \
        && echo "(RANKED_LAUNCH=1, so the held paths are IN this check: ${HOLD[*]})" \
        || echo "(held paths are excluded on purpose and are never listed here: ${HOLD[*]})"; } >&2
    exit 1
  fi
fi

# Nothing that ships may LINK to a held path. A fresh clone of main trips this on
# _redirects, app.js and the nav of five pages - which is exactly the accident
# this gate exists to prevent.
if [ "${RANKED_LAUNCH:-0}" != 1 ]; then
  LEAKS="$( (cd "$OUT" && grep -rInE "$HOLD_REFS" .) | sed 's|^\./||' || true)"
  if [ -n "$LEAKS" ]; then
    { echo "refusing to deploy: the staged tree points at held Ranked paths."
      printf '%s\n' "$LEAKS" | sed 's/^/  /'
      echo "Ranked is HELD by Grant (shared/TOOLS.append.md L107). Strip these references"
      echo "from the deploy tree, or, if Grant has launched Ranked:"
      echo "  RANKED_LAUNCH=1 ./deploy.sh"; } >&2
    exit 1
  fi
  echo "ranked hold: ok — ${#HOLD[@]} paths excluded, nothing staged links to them"
fi

if [ "$DOMAIN" != "$DEFAULT" ]; then
  grep -rl "$DEFAULT" "$OUT" 2>/dev/null | xargs -r sed -i "s|$DEFAULT|$DOMAIN|g"
  echo "stamped $DEFAULT -> $DOMAIN"
fi

echo "shipping $(find "$OUT" -type f | wc -l) files"
npx --yes wrangler@3 pages deploy "$OUT" \
  --project-name killswitch-gg --branch "${PREVIEW:-main}" --commit-dirty=true
