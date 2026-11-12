#!/usr/bin/env bash
# KILLSWITCH.GG site QA sweep
BASE="${1:-https://killswitch-gg.pages.dev}"
# A private temp dir per run. This was a hardcoded path under one session's
# scratchpad, which meant a run as root left 0700 root-owned chromium profiles
# behind that no later run could clear - every render then wrote an empty file
# and the DOM checks all "failed" while the site was perfectly fine.
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
PASS=0; FAIL=0
ok(){ printf '  ok   %s\n' "$1"; PASS=$((PASS+1)); }
bad(){ printf '  FAIL %s\n' "$1"; FAIL=$((FAIL+1)); }

echo "=== 1. routes ==="
# Ranked is HELD by Grant (2026-11-11), so no held path is in this 200 list. They are
# asserted the other way round - every one MUST 404 - in section 9 below.
# -L follows redirects, so every path here must end at a 200.
for p in "" status leaderboard events appeal join \
         status.html leaderboard.html events.html appeal.html join.html \
         404.html robots.txt sitemap.xml favicon.ico; do
  code=$(curl -sL -o /dev/null -w '%{http_code}' -m 20 "$BASE/$p")
  [ "$code" = 200 ] && ok "/$p ($code)" || bad "/$p ($code)"
done
code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 "$BASE/definitely-not-a-page")
[ "$code" = 404 ] && ok "unknown path returns 404" || bad "unknown path returns $code (want 404)"

echo "=== 2. assets ==="
for a in style.css app.js join.js img/og.png img/favicon.svg img/apple-touch-icon.png \
         img/rust-banner-wide.png img/cs2-banner.png img/mc-banner.png img/rust-header.png img/mc-hero.svg \
         img/surf-banner.png img/discord-icon.png; do
  read -r code type < <(curl -s -o /dev/null -w '%{http_code} %{content_type}' -m 20 "$BASE/$a")
  [ "$code" = 200 ] && ok "$a ($type)" || bad "$a ($code)"
done

# The second grep drops ANY url with a scheme, not just http/mailto. The site ships
# steam://connect/... launch links; curl-ing those as relative paths returns 404 and
# reads as a broken internal link when nothing is broken.
# The link loop used to be the tail of a pipeline, so ok()/bad() ran in a subshell
# and every broken internal link printed FAIL while the summary still said 0 failed.
# Stage the list in a file so the counters are the parent shell's.
echo "=== 3. internal links resolve ==="
for page in "" status leaderboard events appeal join; do
  curl -s -m 20 "$BASE/$page" -o "$TMP/p.html"
  grep -oE 'href="[^"#][^"]*"' "$TMP/p.html" | sed 's/href="//; s/"$//' \
    | grep -vE '^(https?:|mailto:|//)' \
    | grep -vE '^[a-z][a-z0-9+.-]*:' \
    | sort -u > "$TMP/links.txt"
  while read -r l; do
    u="$BASE/${l#/}"
    code=$(curl -sL -o /dev/null -w '%{http_code}' -m 20 "$u")
    [ "$code" = 200 ] && ok "[/$page] $l" || bad "[/$page] $l ($code)"
  done < "$TMP/links.txt"
done

echo "=== 4. external links ==="
curl -s -m 20 "$BASE/" -o "$TMP/home.html"
grep -oE 'https?://[^"]+' "$TMP/home.html" | grep -vE 'killswitch-gg|fonts\.(googleapis|gstatic)|schema.org' | sort -u | while read -r u; do
  code=$(curl -sLI -o /dev/null -w '%{http_code}' -m 25 "$u")
  case "$code" in 200|30*) echo "  ok   $u ($code)";; *) echo "  WARN $u ($code)";; esac
done

echo "=== 5. APIs ==="
for ep in api/status api/leaderboard api/cs2/leaderboard api/surf/leaderboard api/events api/map health; do
  code=$(curl -s -o "$TMP/api.json" -w '%{http_code}' -m 25 "https://status.superfucked.xyz/$ep")
  cors=$(curl -sI -m 15 "https://status.superfucked.xyz/$ep" | grep -ci 'access-control-allow-origin' || true)
  if [ "$code" = 200 ]; then ok "$ep (200, CORS hdr: $cors)"; else bad "$ep ($code)"; fi
done
python3 - "$TMP" <<'PY'
import json, sys, urllib.request
base = "https://status.superfucked.xyz"
# Cloudflare 403s the default Python-urllib user agent. That 403 used to raise on
# the FIRST call and kill this whole block, so every schema check below silently
# never ran - the traceback was dismissed as noise for weeks. Send a real UA.
UA = "Mozilla/5.0 (X11; Linux x86_64) killswitch-qa/1.0"
def get(p):
    req = urllib.request.Request(base + p, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r: return json.load(r)
s = get("/api/status")
for k in ("rust", "cs2", "minecraft_blockhead"):
    d = s.get(k, {})
    missing = [f for f in ("online", "players", "max_players") if f not in d]
    print(f"  {'ok  ' if not missing else 'FAIL'} status.{k} {'' if not missing else 'missing ' + str(missing)}")
m = get("/api/map")
# "pending" is a legitimate state, not a failure: rustmaps takes a few minutes to
# render a freshly wiped seed, and the API says so explicitly. Only demand the
# image fields once the map actually exists.
need = ("seed", "size") if m.get("pending") else ("seed", "size", "imageUrl", "totalMonuments")
print(f"  {'ok  ' if all(x in m for x in need) else 'FAIL'} map fields {[x for x in need if x not in m]}" + (" (map still rendering)" if m.get("pending") else ""))
print(f"  ok   map seed={m.get('seed')} size={m.get('size')} monuments={m.get('totalMonuments')}")
for p, keys in (("/api/leaderboard", ("players", "total_kills")), ("/api/cs2/leaderboard", ("players", "total_kills", "weapons")), ("/api/surf/leaderboard", ("players", "records", "recent", "maps_claimed", "ranked_count"))):
    d = get(p); miss = [k for k in keys if k not in d]
    print(f"  {'ok  ' if not miss else 'FAIL'} {p} {miss if miss else ''}")
surf = get("/api/surf/leaderboard")
# Records must be Standard style only. A mixed-style board double-counts maps
# and is the farming hole the in-game points design was warned about.
print(f"  {'ok  ' if len({r['map'] for r in surf['records']}) == len(surf['records']) else 'FAIL'} surf records are one row per map ({len(surf['records'])})")
PY

echo "=== 6. rendered DOM (JS actually ran) ==="
render(){ timeout 90 chromium --headless=new --no-sandbox --disable-gpu --user-data-dir="$TMP/cr-$2" --virtual-time-budget=12000 --dump-dom "$1" 2>/dev/null; }
render "$BASE/" home > "$TMP/r-home.html"
for pat in 'id="event-list"><div class="event-card"' 'FIG. 5.0' 'SEED [0-9]' 'ok (' 'class="status-badge online"' 'map-img'; do
  grep -q "$pat" "$TMP/r-home.html" && ok "home renders: $pat" || bad "home missing: $pat"
done
# The shipped markup must not assert a server is "ok" before anything is fetched:
# when the status API is in its ~10% (or just slow), that text is all a visitor gets.
raw=$(curl -s -m 20 "$BASE/")
printf '%s' "$raw" | grep -qE '&gt; (rust|cs2|minecraft|surf) \.+ ok' \
  && bad "index.html hardcodes a boot line as 'ok' before any fetch" \
  || ok "index.html ships no pre-fetch 'ok' boot line"
printf '%s' "$raw" | grep -q 'LIVE STATUS · REFRESH 60s' \
  && ok "hero widget advertises the refresh rate it uses" \
  || bad "hero widget refresh label missing or out of step with app.js"
curl -s -m 20 "$BASE/app.js" | grep -q 'REFRESH_MS = 60000' \
  && ok "app.js polls the status API at 60s" || bad "app.js poll interval is not 60s"
render "$BASE/status" st > "$TMP/r-status.html"
grep -qE 'players' "$TMP/r-status.html" && grep -q 'ONLINE' "$TMP/r-status.html" && ok "status page shows live players" || bad "status page not populated"
render "$BASE/leaderboard" lb > "$TMP/r-lb.html"
grep -q 'lb-tab' "$TMP/r-lb.html" && ok "leaderboard tabs render" || bad "leaderboard tabs missing"
grep -qE 'NOBODY|No arena|lb-table' "$TMP/r-lb.html" && ok "leaderboard shows data or empty state" || bad "leaderboard neither data nor empty state"
grep -q 'id="tab-surf"' "$TMP/r-lb.html" && ok "surf tab present" || bad "surf tab missing"
grep -qE 'id="s-records"|No completed runs' "$TMP/r-lb.html" && ok "surf view shows records or empty state" || bad "surf view neither records nor empty state"
render "$BASE/events" ev > "$TMP/r-events.html"
grep -q 'id="cal-list"><div class="event-card"' "$TMP/r-events.html" && grep -q 'Rust wipe' "$TMP/r-events.html" && ok "events page renders the calendar" || bad "events page calendar empty"
render "$BASE/join" jn > "$TMP/r-join.html"
grep -qE 'id="jn-updated">&gt; [0-9]+/4 online' "$TMP/r-join.html" && ok "join page reached the status API" || bad "join page never painted a status line"
grep -qE 'id="jn-players-rust">[0-9]+ / [0-9]+ players|id="jn-players-rust">Offline' "$TMP/r-join.html" && ok "join page shows live players or offline" || bad "join page player count not populated"

echo "=== 6b. /join launch links ==="
# The connect buttons are the whole point of the page: a typo'd host or a dropped
# port is a dead end for a player and nothing else on the site would notice.
# They must also never carry a raw IP - the repo is public (TOOLS.md trap 9).
curl -s -m 20 "$BASE/join" -o "$TMP/join.html"
for want in 'steam://run/252490//+connect%20rust.superfucked.xyz:28015' \
            'steam://connect/cs2.superfucked.xyz:27015' \
            'steam://connect/surf.superfucked.xyz:27016'; do
  grep -qF "$want" "$TMP/join.html" && ok "launch link $want" || bad "launch link missing: $want"
done
for want in 'client.connect rust.superfucked.xyz:28015' 'connect cs2.superfucked.xyz' \
            'connect surf.superfucked.xyz:27016' 'superfucked.xyz'; do
  grep -qF "data-copy=\"$want\"" "$TMP/join.html" && ok "copy line $want" || bad "copy line missing: $want"
done
grep -qE '(steam://|data-copy=")[^"]*[0-9]{1,3}(\.[0-9]{1,3}){3}' "$TMP/join.html" \
  && bad "/join ships a raw IP in a connect string" || ok "/join uses hostnames only"
# Every launch button and copy button has to be reachable by keyboard and screen reader.
n=$(grep -o 'class="btn-primary jn-go"' "$TMP/join.html" | wc -l)
[ "$n" -eq 4 ] && ok "/join has 4 full-width primary buttons" || bad "/join has $n primary buttons (want 4)"
n=$(grep -o 'class="hold"' "$TMP/join.html" | wc -l)
[ "$n" -eq 4 ] && ok "/join has 4 copy buttons" || bad "/join has $n copy buttons (want 4)"
# Every [n] in the nav is drawn from data-key by style.css, so a key bound to the
# wrong page is a label a player can see and press to end up somewhere else. Check
# /join's keys against the KEYMAP this deployment actually serves, not the repo's.
# A nav href is page-relative ("/#servers"); the KEYMAP target is not ("#servers").
curl -s -m 20 "$BASE/app.js" -o "$TMP/join-app.js"
grep -oE '<a href="[^"]+" data-key="[0-9]+"' "$TMP/join.html" | while read -r line; do
  href=$(printf '%s' "$line" | sed -E 's/.*href="([^"]+)".*/\1/; s|^/#|#|')
  k=$(printf '%s' "$line" | sed -E 's/.*data-key="([0-9]+)".*/\1/')
  grep -qF "'$k': '$href'" "$TMP/join-app.js" \
    && echo "  ok   /join nav [$k] -> $href matches the deployed KEYMAP" \
    || echo "  FAIL /join nav [$k] claims $href, deployed KEYMAP disagrees"
done | tee "$TMP/join-keys.txt"
n=$(grep -c '^  FAIL' "$TMP/join-keys.txt" || true)
[ "${n:-0}" -eq 0 ] && ok "/join nav keys all match the deployed KEYMAP" || bad "/join nav: $n key(s) point elsewhere"
grep -q 'href="/ranked"' "$TMP/join.html" && bad "/join links /ranked (held path)" || ok "/join links no held path"
# The [9] on the homepage CTA is the same kind of promise: if the label ships, the
# deployed KEYMAP has to bind 9 to /join, and SECTION 9 on /join has to agree.
# Either binding form counts: inside the literal, or the KEYMAP['9'] line B110 adds.
curl -s -m 20 "$BASE/" -o "$TMP/join-home.html"
if grep -qF '[9] Join' "$TMP/join-home.html"; then
  grep -qE "'9': *'/join'|KEYMAP\['9'\] *= *'/join'" "$TMP/join-app.js" \
    && ok "[9] Join CTA is bound in the deployed KEYMAP" \
    || bad "[9] Join CTA ships but the deployed KEYMAP does not bind 9"
  grep -qF 'SECTION 9' "$TMP/join.html" && ok "/join sec-num agrees with the [9] label" \
    || bad "/join sec-num disagrees with the [9] CTA label"
else
  ok "no [9] CTA on the homepage yet (nothing to keep)"
fi

echo "=== 7. accessibility / meta basics ==="
for f in r-home r-status r-lb r-join; do
  n=$(grep -o '<img ' "$TMP/$f.html" | wc -l); a=$(grep -o '<img [^>]*alt=' "$TMP/$f.html" | wc -l)
  [ "$n" -eq "$a" ] && ok "$f: all $n <img> have alt" || bad "$f: $a/$n <img> have alt"
  grep -q '<html lang=' "$TMP/$f.html" && ok "$f: html lang" || bad "$f: no html lang"
  grep -q 'name="viewport"' "$TMP/$f.html" && ok "$f: viewport" || bad "$f: no viewport"
  grep -q 'og:image' "$TMP/$f.html" && ok "$f: og:image" || bad "$f: no og:image"
done

echo "=== 8. security headers (pre-hardening baseline) ==="
curl -sI -m 20 "$BASE/" | grep -iE 'content-security-policy|x-frame-options|x-content-type|referrer-policy|permissions-policy|strict-transport' || echo "  (none set)"

echo "=== 9. the Ranked hold (every path here MUST 404) ==="
# One probe for a held path, used by this section and by section 10 below, so
# the two cannot drift apart. Sets HOLD_PROBE to held|breached|unreachable.
# It lives here rather than next to ok()/bad() at the top of the file on
# purpose: everything about the hold is in one place, and a patch that adds a
# route to section 1 does not collide with it.
#
# curl reports 000 when it got no HTTP response AT ALL - connection refused,
# timeout, DNS failure. Both sections used to test `[ "$code" = 404 ]` and take
# the else branch, so an unreachable host printed "HOLD BREACHED: the Ranked
# bundle leaked publicly" about a site nobody had managed to contact. That is
# the loudest wrong diagnosis in this harness. 000 is "we did not look".
#
# It is still a FAILURE: an unchecked hold is not a held hold. Section 9 is what
# Grant reads to answer "is Ranked still held?", and it must not answer yes
# without having looked. No -L on purpose - following a redirect can land on a
# 404 and pass a 404 assertion while the redirect rule had in fact leaked.
hold_probe(){ # <path> [label]
  local p="$1" label="${2:-/$1}" code
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 "$BASE/$p")
  case "$code" in
    404) HOLD_PROBE=held;        ok  "held: $label is 404";;
    000) HOLD_PROBE=unreachable; bad "UNVERIFIED: no HTTP response from $BASE/$p - the hold is UNCHECKED here, neither held nor breached";;
    *)   HOLD_PROBE=breached;    bad "HOLD BREACHED: $label is $code (want 404) - a deploy leaked the Ranked bundle";;
  esac
}

# HELD by Grant (shared/TOOLS.append.md L107): /ranked and its bundle 404 ON
# PURPOSE and the Sea of Thieves tab is not on /leaderboard. The live site
# deploys from branch live/events-20261109, a deliberately reduced tree, not
# from main. So while the hold is on, a 200 here is the ALARM, not the pass: it
# means a deploy leaked main's Ranked bundle. When Grant launches Ranked, flip this section (and drop the
# HOLD list from deploy.sh) in one edit.
#
# The raw status must be 404: see hold_probe just above, which also explains why
# curl's 000 is UNVERIFIED here rather than a breach.
for p in ranked ranked.html bot manual KILLSWITCH-Ranked-Manual.pdf \
         img/ranked-banner.png img/ranked-avatar.png; do
  hold_probe "$p"
done
# The two checks below need a DOCUMENT, and that is a different failure mode
# from a status probe. curl writes NO file when the fetch fails, and `grep -q`
# on a missing file returns non-zero, so the `|| ok` arm fired and this printed
# "held: no id=tab-sot" having never fetched anything: a hold assertion passing
# on evidence that does not exist. Measured against a rig that answers normally
# but hangs on /leaderboard and /sitemap.xml - output was byte-identical to a
# healthy run.
#
# `[ -s "$f" ]` is NOT a sufficient guard either, and that was my first attempt:
# Pages serves a NON-EMPTY 404 body (1181 bytes, measured on live), so where
# /leaderboard 404s the grep would run over the 404 page and still "pass". The
# guard has to be the HTTP code. -L here on purpose: this wants the document,
# wherever it is served from, not the raw status.
lbcode=$(curl -sL -m 20 "$BASE/leaderboard" -o "$TMP/lb-hold.html" -w '%{http_code}')
if [ "$lbcode" = 200 ]; then
  grep -q 'id="tab-sot"' "$TMP/lb-hold.html" \
    && bad "HOLD BREACHED: /leaderboard ships the Sea of Thieves tab (id=\"tab-sot\")" \
    || ok "held: no id=\"tab-sot\" on /leaderboard"
else
  bad "UNVERIFIED: /leaderboard returned $lbcode, so there is no document to check - cannot say whether the SoT tab is held"
fi
# A held page must not be advertised to search engines either.
smcode=$(curl -sL -m 20 "$BASE/sitemap.xml" -o "$TMP/sitemap.xml" -w '%{http_code}')
if [ "$smcode" = 200 ]; then
  grep -q '/ranked' "$TMP/sitemap.xml" \
    && bad "HOLD BREACHED: sitemap.xml advertises /ranked" \
    || ok "held: sitemap.xml does not list /ranked"
else
  bad "UNVERIFIED: /sitemap.xml returned $smcode, so there is no document to check - cannot say whether /ranked is listed"
fi

echo; echo "=== summary: $PASS ok, $FAIL failed ==="
