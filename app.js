// KILLSWITCH.GG — site script (Error-Screen Blue identity)
const STATUS_API = 'https://status.superfucked.xyz/api/status';
const SLOTS = { rust: 69, cs2: 16, surf: 32, mc: 20 };

// ── Wipe countdown: Thursday 16:00 America/Chicago ────────────────────────
function chicagoOffsetMinutes(date) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(fmt.formatToParts(date).map(x => [x.type, x.value]));
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUTC - date.getTime()) / 60000);
}
function nextWipe(from = new Date()) {
  for (let i = 0; i < 8; i++) {
    const probe = new Date(from.getTime() + i * 86400000);
    const off = chicagoOffsetMinutes(probe);
    const local = new Date(probe.getTime() + off * 60000);
    if (local.getUTCDay() !== 4) continue;
    const wipeUTC = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 16, 0, 0) - off * 60000;
    if (wipeUTC > from.getTime()) return new Date(wipeUTC);
  }
  return null;
}
function updateCountdown() {
  const target = nextWipe();
  const diff = target ? target.getTime() - Date.now() : 0;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v).padStart(2, '0'); };
  if (diff <= 0) { ['cd-days', 'cd-hours', 'cd-mins', 'cd-secs'].forEach(id => set(id, 0)); return; }
  set('cd-days', Math.floor(diff / 86400000));
  set('cd-hours', Math.floor((diff % 86400000) / 3600000));
  set('cd-mins', Math.floor((diff % 3600000) / 60000));
  set('cd-secs', Math.floor((diff % 60000) / 1000));
}
if (document.getElementById('cd-days')) { updateCountdown(); setInterval(updateCountdown, 1000); }

// ── Surf Night: Friday 20:00 America/Chicago, first official night Fri 2026-11-20 ──
// Today (2026-11-13) is a Friday and is NOT a surf night, so the countdown is floored at the first night.
const SURF_NIGHT_FIRST = Date.UTC(2026, 10, 21, 2, 0, 0);   // Fri 2026-11-20 20:00 CST = 2026-11-21 02:00Z
function nextSurfNight(from = new Date()) {
  for (let i = 0; i < 9; i++) {
    const probe = new Date(from.getTime() + i * 86400000);
    const off = chicagoOffsetMinutes(probe);
    const local = new Date(probe.getTime() + off * 60000);
    if (local.getUTCDay() !== 5) continue;
    const t = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 20, 0, 0) - off * 60000;
    if (t > from.getTime()) return new Date(Math.max(t, SURF_NIGHT_FIRST));
  }
  return null;
}
function updateSurfNight() {
  const target = nextSurfNight();
  const diff = target ? target.getTime() - Date.now() : 0;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v).padStart(2, '0'); };
  const first = document.getElementById('sn-first');
  if (first) first.hidden = Date.now() >= SURF_NIGHT_FIRST;
  if (diff <= 0) { ['sn-days', 'sn-hours', 'sn-mins', 'sn-secs'].forEach(id => set(id, 0)); return; }
  set('sn-days', Math.floor(diff / 86400000));
  set('sn-hours', Math.floor((diff % 86400000) / 3600000));
  set('sn-mins', Math.floor((diff % 3600000) / 60000));
  set('sn-secs', Math.floor((diff % 60000) / 1000));
}
if (document.getElementById('sn-days')) { updateSurfNight(); setInterval(updateSurfNight, 1000); }

// ── Wipe event cards ───────────────────────────────────────────────────────
function generateEventCards() {
  const container = document.getElementById('event-list');
  if (!container) return;
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const cards = [];
  let from = new Date();
  for (let i = 0; i < 5; i++) {
    const w = nextWipe(from);
    if (!w) break;
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'numeric', day: 'numeric' }).formatToParts(w).map(x => [x.type, x.value]));
    cards.push(`<div class="event-card">
        <div class="event-date"><div class="event-day">${String(p.day).padStart(2, '0')}</div><div class="event-month">${months[+p.month - 1]}</div></div>
        <div><div class="event-title">5.${i + 1} Rust wipe</div><div class="event-detail">16:00 CT · new seed · blueprints kept</div></div>
        <span class="event-badge">${i === 0 ? 'NEXT WIPE' : 'EVERY WEEK'}</span>
      </div>`);
    from = new Date(w.getTime() + 60000);
  }
  const convoy = `<div class="event-card">
        <div class="event-date"><div class="event-day">∞</div><div class="event-month">AUTO</div></div>
        <div><div class="event-title">5.0 Rust convoy</div><div class="event-detail">Every 60–90 min · guarded · elite crate</div></div>
        <span class="event-badge">RECURRING</span>
      </div>`;
  container.innerHTML = cards[0] + convoy + cards.slice(1).join('');
}
generateEventCards();

// ── Live status ────────────────────────────────────────────────────────────
// The status API answers about 9 times in 10, so the poller is built for the tenth:
// a hard timeout, one retry, and three honest states — live, stale (we have older
// numbers and say how old), unknown (we have never had an answer, so we show none).
const REFRESH_MS = 60000, FETCH_TIMEOUT_MS = 6000, RETRY_DELAY_MS = 1500;
// key → [boot-line name, slot count]. 'mc' is 'minecraft' in the boot lines.
const STATUS_ROWS = [['rust', 'rust', SLOTS.rust], ['cs2', 'cs2', SLOTS.cs2], ['mc', 'minecraft', SLOTS.mc], ['surf', 'surf', SLOTS.surf]];
function badge(id, state) { const el = document.getElementById(id); if (!el) return; const s = state === true ? 'online' : state === false ? 'offline' : state; el.textContent = s.toUpperCase(); el.className = 'status-badge ' + s; }
function text(id, v) { const el = document.getElementById(id); if (el) el.textContent = v; }
// One server, everywhere it appears: hero row, server card, status table, boot line.
// `s` undefined means the API did not mention this server, which is UNKNOWN, not OFFLINE.
function paintServer(key, name, s, fallbackMax) {
  const known = !!s, online = !!(s && s.online);
  const max = (s && s.max_players) || fallbackMax;
  const players = known ? (s.players ?? 0) : null;
  const count = known ? `${players} / ${max}` : `— / ${max}`;
  text('hw-' + key, count);
  const d = document.getElementById('hw-' + key + '-dot');
  if (d) d.className = known ? 's-dot ' + (online ? 'online' : 'offline') : 's-dot';
  badge(key + '-badge', known ? online : 'unknown'); text(key + '-players', count + ' players');
  badge('st-' + key + '-badge', known ? online : 'unknown'); text('st-' + key + '-players', count);
  const bl = document.getElementById('boot-' + key);
  const mark = !known ? '?' : online ? `ok (${players}/${max})` : 'down';
  // 13, not 14: the leader has to match the dots shipped in index.html, or the line
  // jiggles one character sideways the moment the first answer lands.
  if (bl) bl.innerHTML = `&gt; ${name} ${'.'.repeat(Math.max(2, 13 - name.length))} ${mark}`;
  return { ...(s || {}), max, players };
}
function applyStatus(data) {
  const src = { rust: data.rust, cs2: data.cs2, mc: data.minecraft_blockhead, surf: data.cs2_surf };
  const st = {};
  STATUS_ROWS.forEach(([key, name, fallbackMax]) => { st[key] = paintServer(key, name, src[key], fallbackMax); });
  if (st.rust.map) text('st-rust-event', `${st.rust.map} · wipes Thu 16:00 CT`);
  if (st.cs2.map) text('st-cs2-event', `now playing ${st.cs2.map}`);
  if (st.surf.map) text('st-surf-event', `now playing ${st.surf.map}`);
  // the "last updated" line belongs to setStatusState — the one place that knows how old this is
  window.__status = st;
  const tab = k => st[k].players === null ? '—' : `${st[k].players}/${st[k].max}`;
  document.title = `KILLSWITCH.GG · ${tab('rust')} · ${tab('cs2')} · ${tab('surf')} · ${tab('mc')}`;
}
// A payload is only usable if at least one server block is an object. A 200 with
// an error string in it must count as a failure, not as "every server offline".
function usableStatus(d) {
  return !!d && typeof d === 'object' &&
    ['rust', 'cs2', 'cs2_surf', 'minecraft_blockhead'].some(k => d[k] && typeof d[k] === 'object');
}
function fmtAge(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s}s`;
  const m = Math.round(s / 60);
  return m < 120 ? `${m}m` : `${Math.round(m / 60)}h`;
}
function setHead(t) { const el = document.getElementById('hw-head'); if (el) el.textContent = t; }
function setNote(t) { const el = document.getElementById('hw-note'); if (!el) return; el.textContent = t; el.hidden = !t; }
// Never invent a number: with no answer ever, the counts read "—" and the badges read UNKNOWN,
// which is not the same claim as OFFLINE.
function paintUnknown() {
  STATUS_ROWS.forEach(([key, name, max]) => paintServer(key, name, undefined, max));
  document.title = 'KILLSWITCH.GG';
}
let statusData = null, statusAt = 0, statusState = 'init', statusInFlight = false;
function paintAge() {
  const age = fmtAge(Date.now() - statusAt);
  setHead(`LIVE STATUS · LAST SEEN ${age} AGO`);
  setNote(`> these numbers are ${age} old. status API not answering, retrying.`);
  text('last-updated', `last seen ${new Date(statusAt).toLocaleTimeString()} · ${age} old, API not answering`);
}
function setStatusState(next) {
  statusState = next;
  const widget = document.getElementById('hero-widget');
  if (next === 'live') {
    applyStatus(statusData);
    if (widget) widget.classList.remove('stale');
    setHead(`LIVE STATUS · REFRESH ${REFRESH_MS / 1000}s`);
    setNote('');
    text('last-updated', `last updated ${new Date(statusAt).toLocaleTimeString()}`);
  } else if (next === 'stale') {
    if (widget) widget.classList.add('stale');
    paintAge();
  } else {
    if (widget) widget.classList.add('stale');
    setHead('LIVE STATUS · NO ANSWER YET');
    setNote('> status API not answering. retrying every minute.');
    text('last-updated', 'status API not answering — no player numbers to show');
    paintUnknown();
  }
}
const sleep = ms => new Promise(res => setTimeout(res, ms));
async function fetchStatusOnce() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  try {
    const r = await fetch(STATUS_API, { cache: 'no-store', signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    if (!usableStatus(d)) throw new Error('unusable payload');
    return d;
  } finally { clearTimeout(timer); }
}
async function fetchStatus() {
  if (statusInFlight) return;  // a slow answer must not stack, or paint older data over newer
  statusInFlight = true;
  try {
    let d;
    try { d = await fetchStatusOnce(); }
    catch (e) { await sleep(RETRY_DELAY_MS); d = await fetchStatusOnce(); }  // retry once before calling it down
    statusData = d; statusAt = Date.now();
    setStatusState('live');
  } catch (e) {
    setStatusState(statusData ? 'stale' : 'unknown');
  } finally { statusInFlight = false; }
}
// Only the homepage has somewhere to put these numbers; the other pages used to poll for nothing.
if (document.getElementById('hw-rust')) {
  fetchStatus();
  setInterval(() => { if (document.visibilityState !== 'hidden') fetchStatus(); }, REFRESH_MS);
  setInterval(() => { if (statusState === 'stale') paintAge(); }, 10000);  // keep "2m old" from freezing at 2m
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - statusAt >= REFRESH_MS) fetchStatus();
  });
}

// ── Hold to copy ───────────────────────────────────────────────────────────
// Press and hold for 600 ms; the fill completes and the value is copied. Releasing early cancels.
function showToast(msg) { const t = document.getElementById('toast'); if (!t) return; t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2500); }
function copyText(value) { return navigator.clipboard.writeText(value); }
document.querySelectorAll('.hold').forEach(btn => {
  let timer = null;
  const label = btn.querySelector('span'); const original = label ? label.textContent : '';
  const start = e => {
    if (btn.classList.contains('done')) return;
    if (e.type === 'touchstart') e.preventDefault();
    btn.classList.add('holding');
    timer = setTimeout(async () => {
      try { await copyText(btn.dataset.copy); btn.classList.remove('holding'); btn.classList.add('done'); if (label) label.textContent = 'COPIED'; showToast('> copied: ' + btn.dataset.copy); }
      catch (err) { showToast('> copy failed: ' + btn.dataset.copy); btn.classList.remove('holding'); }
      setTimeout(() => { btn.classList.remove('done'); if (label) label.textContent = original; }, 2200);
    }, 600);
  };
  const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } btn.classList.remove('holding'); };
  btn.addEventListener('mousedown', start); btn.addEventListener('touchstart', start, { passive: false });
  ['mouseup', 'mouseleave', 'touchend', 'touchcancel'].forEach(ev => btn.addEventListener(ev, cancel));
  btn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copyText(btn.dataset.copy).then(() => showToast('> copied: ' + btn.dataset.copy)); } });
});

// ── Mobile nav ─────────────────────────────────────────────────────────────
const hamburger = document.getElementById('hamburger');
if (hamburger) hamburger.addEventListener('click', () => document.getElementById('nav-links').classList.toggle('open'));
function closeMenu() { const n = document.getElementById('nav-links'); if (n) n.classList.remove('open'); }
document.querySelectorAll('[data-close-menu]').forEach(el => el.addEventListener('click', closeMenu));

// ── Keyboard: number keys jump to sections, any key scrolls past the hero ──
const DISCORD = 'https://discord.gg/Hp8sRPVgkP';
const KEYMAP = { '1': '#servers', '2': '#minecraft', '3': '/leaderboard', '4': '#events', '5': '/status', '6': '#community', '7': '/events', 'Enter': DISCORD };
function isTyping() { const t = document.activeElement; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
// Enter belongs to whatever the user has focused (link, button) before it belongs to us.
function isFocusedControl() { const t = document.activeElement; return !!t && (t.tagName === 'A' || t.tagName === 'BUTTON' || t.tagName === 'SUMMARY' || t.getAttribute('role') === 'button'); }
// [9] -> /join. Set here rather than in the literal above on purpose: the literal's
// numbering differs between this tree and the deployed one, and editing it would drag
// that difference into this patch. This line applies to either. (B110)
KEYMAP['9'] = '/join';
document.addEventListener('keydown', e => {
  if (isTyping() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Enter' && isFocusedControl()) return;
  if (e.key === '/' || e.key === '~' || e.key === '`') { e.preventDefault(); openTerm(); return; }
  const target = KEYMAP[e.key];
  if (target) { e.preventDefault(); if (target.startsWith('#')) document.querySelector(target)?.scrollIntoView({ behavior: 'smooth' }); else location.href = target; return; }
  if (e.key.length === 1 && window.scrollY < 80 && document.getElementById('servers')) { document.getElementById('servers').scrollIntoView({ behavior: 'smooth' }); }
});

// ── Wipe alert: shows inside the last 30 minutes before a Rust wipe ────────
function checkWipeAlert() {
  const el = document.getElementById('wipe-alert'); if (!el) return;
  const t = nextWipe(); const ms = t ? t.getTime() - Date.now() : Infinity;
  if (ms > 0 && ms < 30 * 60000) { const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000); el.textContent = `RUST WIPE IN ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')} — save nothing, it all goes.`; el.hidden = false; }
  else el.hidden = true;
}
checkWipeAlert(); setInterval(checkWipeAlert, 1000);

// ── Terminal ───────────────────────────────────────────────────────────────
const term = document.getElementById('term'), termOut = document.getElementById('term-out'), termIn = document.getElementById('term-in'), termForm = document.getElementById('term-form');
function openTerm() { if (!term) return; term.hidden = false; termIn.focus(); }
function closeTerm() { if (term) term.hidden = true; }
function tprint(html) { const d = document.createElement('div'); d.innerHTML = html; termOut.appendChild(d); termOut.scrollTop = termOut.scrollHeight; }
const CONNECT = { rust: 'client.connect rust.superfucked.xyz:28015', cs2: 'connect cs2.superfucked.xyz', surf: 'connect surf.superfucked.xyz:27016', minecraft: 'superfucked.xyz', mc: 'superfucked.xyz' };
const COMMANDS = {
  help: () => tprint('commands: <b>status</b> · <b>connect rust|cs2|surf|mc</b> · <b>wipe</b> · <b>rank</b> · <b>pack</b> · <b>discord</b> · <b>clear</b> · <b>exit</b>'),
  status: () => { const s = window.__status; if (!s) return tprint('status not loaded yet'); ['rust', 'cs2', 'surf', 'mc'].forEach(k => tprint(`${k.padEnd(9, '.')} ${s[k].players === null ? 'UNKNOWN' : s[k].online ? 'ONLINE ' : 'OFFLINE'} ${s[k].players === null ? '—' : s[k].players}/${s[k].max}${s[k].map ? ' · ' + s[k].map : ''}`)); },
  connect: (arg) => { const v = CONNECT[(arg || '').toLowerCase()]; if (!v) return tprint('usage: connect rust | cs2 | surf | mc'); copyText(v).then(() => tprint(`copied: <b>${v}</b>`)).catch(() => tprint(`connect string: <b>${v}</b>`)); },
  wipe: () => { const t = nextWipe(); if (!t) return; const ms = t.getTime() - Date.now(); tprint(`next rust wipe in <b>${Math.floor(ms / 86400000)}d ${Math.floor(ms % 86400000 / 3600000)}h ${Math.floor(ms % 3600000 / 60000)}m</b> (${t.toLocaleString()})`); },
  rank: () => { location.href = '/leaderboard'; },
  pack: () => { closeTerm(); document.getElementById('minecraft')?.scrollIntoView({ behavior: 'smooth' }); },
  discord: () => { tprint(`joining <b>discord.gg/Hp8sRPVgkP</b> …`); window.open(DISCORD, '_blank', 'noopener'); },
  invite: () => COMMANDS.discord(),
  clear: () => { termOut.innerHTML = ''; },
  exit: () => closeTerm(),
  sudo: () => tprint('permission denied. no mercy.'),
  ls: () => tprint('1.1 rust  1.2 cs2  1.3 minecraft  1.4 surf'),
  whoami: () => tprint('guest. type <b>discord</b>.'),
};
if (termForm) {
  termForm.addEventListener('submit', e => {
    e.preventDefault();
    const line = termIn.value.trim(); termIn.value = ''; if (!line) return;
    tprint(`<span class="cmd">&gt; ${line.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</span>`);
    const [cmd, ...rest] = line.toLowerCase().split(/\s+/);
    (COMMANDS[cmd] || (() => tprint(`unknown command: ${cmd}. try <b>help</b>`)))(rest.join(' '));
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !term.hidden) closeTerm(); });
}

// ── Rust map plate: pan + zoom, no libraries ──────────────────────────────
const MAP_API = 'https://status.superfucked.xyz/api/map';
(function initMapPlate() {
  const plate = document.getElementById('map-plate');
  if (!plate) return;
  const view = document.getElementById('map-view'), img = document.getElementById('map-img');
  const msg = document.getElementById('map-msg'), tools = document.getElementById('map-tools');
  let scale = 1, minScale = 1, x = 0, y = 0, natural = 0, loaded = false;

  const apply = () => { img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`; };
  const clamp = () => {
    const w = natural * scale, h = natural * scale;
    const vw = view.clientWidth, vh = view.clientHeight;
    x = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, x));
    y = h <= vh ? (vh - h) / 2 : Math.min(0, Math.max(vh - h, y));
  };
  const fit = () => { minScale = Math.max(view.clientWidth / natural, view.clientHeight / natural); scale = minScale; x = (view.clientWidth - natural * scale) / 2; y = (view.clientHeight - natural * scale) / 2; apply(); };
  const zoomAt = (factor, cx, cy) => {
    const next = Math.min(minScale * 6, Math.max(minScale, scale * factor));
    const r = view.getBoundingClientRect();
    const px = (cx ?? r.width / 2), py = (cy ?? r.height / 2);
    x = px - (px - x) * (next / scale); y = py - (py - y) * (next / scale);
    scale = next; clamp(); apply();
  };

  let drag = null;
  view.addEventListener('pointerdown', e => { if (!loaded) return; drag = { sx: e.clientX - x, sy: e.clientY - y }; view.setPointerCapture(e.pointerId); view.classList.add('dragging'); });
  view.addEventListener('pointermove', e => { if (!drag) return; x = e.clientX - drag.sx; y = e.clientY - drag.sy; clamp(); apply(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => view.addEventListener(ev, () => { drag = null; view.classList.remove('dragging'); }));
  view.addEventListener('wheel', e => { if (!loaded) return; e.preventDefault(); const r = view.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  view.addEventListener('dblclick', e => { const r = view.getBoundingClientRect(); zoomAt(1.6, e.clientX - r.left, e.clientY - r.top); });
  tools.addEventListener('click', e => {
    const b = e.target.closest('[data-zoom]'); if (!b) return;
    if (b.dataset.zoom === 'in') zoomAt(1.35);
    else if (b.dataset.zoom === 'out') zoomAt(1 / 1.35);
    else fit();
  });
  window.addEventListener('resize', () => { if (loaded) fit(); });

  fetch(MAP_API, { cache: 'no-store' }).then(r => r.json()).then(d => {
    const seedLine = document.getElementById('map-seed-line');
    const facts = document.getElementById('map-facts');
    const link = document.getElementById('map-link');
    if (d.url) link.href = d.url;
    seedLine.textContent = d.seed ? `SEED ${d.seed} · ${d.size}` : '';
    const top = (d.monuments || []).filter(m => !/^Powerline|^Power Substation|Rock$|^Tunnel Entrance/.test(m.type)).slice(0, 4);
    facts.innerHTML = [
      ['SEED', d.seed ?? '—'], ['SIZE', d.size ?? '—'],
      ['MONUMENTS', d.totalMonuments ?? '—'], ['WIPED', 'Thursdays 16:00 CT'],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('') +
      (top.length ? `<dt>NOTABLE</dt><dd style="grid-column: span 3">${top.map(m => `${m.type}${m.count > 1 ? ' ×' + m.count : ''}`).join(' · ')}</dd>` : '');
    if (!d.imageUrl) { msg.innerHTML = d.pending ? '&gt; map image not available for this seed yet' : `&gt; ${d.error || 'map unavailable'}`; return; }
    img.onload = () => { natural = img.naturalWidth; loaded = true; msg.hidden = true; view.hidden = false; tools.hidden = false; fit(); };
    img.onerror = () => { msg.innerHTML = '&gt; map image failed to load'; };
    img.src = d.imageUrl;
  }).catch(() => { msg.innerHTML = '&gt; map API unreachable'; });
})();
