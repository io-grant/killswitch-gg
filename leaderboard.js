const RUST_API = 'https://status.superfucked.xyz/api/leaderboard';
const CS2_API  = 'https://status.superfucked.xyz/api/cs2/leaderboard';
const SURF_API = 'https://status.superfucked.xyz/api/surf/leaderboard';
const STATUS_API = 'https://status.superfucked.xyz/api/status';
const REFRESH_MS = 60000;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function timeAgo(ts) { if (!ts) return '—'; const s = Math.max(0, Math.floor(Date.now() / 1000 - ts)); if (s < 60) return `${s}s ago`; if (s < 3600) return `${Math.floor(s / 60)}m ago`; if (s < 86400) return `${Math.floor(s / 3600)}h ago`; return `${Math.floor(s / 86400)}d ago`; }
function fmtPlaytime(sec) { if (!sec) return '—'; const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? `${h}h ${m}m` : `${m}m`; }
const TABS = ['rust', 'cs2', 'surf'];
let activeTab = 'rust';
function showTab(name) {
  activeTab = name;
  TABS.forEach(t => { $('view-' + t).hidden = t !== name; $('tab-' + t).classList.toggle('active', t === name); $('tab-' + t).setAttribute('aria-selected', t === name); });
  applyFind();
  syncURL();
}

// ── Find a player ───────────────────────────────────────────────────────────
// A name filter over the board tables, mirrored into ?q= so the address bar is
// always a shareable link to exactly what is on screen.
//
// The filter is a DOM pass over already-rendered rows rather than a filter on
// the API payload. That way it works identically on all three boards (including
// the surf records table, which is rendered by a different function), and it
// re-applies after the 60s refresh by being called at the tail of each loader
// instead of being threaded through every render path.
//
// Charts are deliberately NOT filtered: they are labelled "top 10" and a chart
// of one bar says nothing.
const BOARDS = {
  rust: { tables: ['r-table'], content: 'r-content', error: 'r-error' },
  cs2:  { tables: ['c-table'], content: 'c-content', error: 'c-error' },
  surf: { tables: ['s-table', 's-records'], content: 's-content', error: 's-error' },
};
const boardLoaded = new Set();   // a board the visitor has not been shown yet is not "no match"
let findQ = '';
function applyFind() {
  const board = BOARDS[activeTab] || { tables: [] };
  const q = findQ.toLowerCase();
  let shown = 0, total = 0, last = null;
  board.tables.forEach(id => {
    const el = $(id), tb = el && el.querySelector('tbody');
    if (!tb) return;
    tb.querySelectorAll('tr').forEach(tr => {
      // Rows with no name cell are placeholders ("Nobody has finished their
      // placement games yet") — a filter must never hide the reason a board is
      // empty, so they are left alone and not counted.
      const cells = tr.querySelectorAll('td.lb-player');
      if (!cells.length) return;
      total++;
      const hit = !q || Array.from(cells).some(td => td.textContent.toLowerCase().includes(q));
      tr.hidden = !hit;
      tr.classList.toggle('lb-hit', !!q && hit);
      tr.classList.remove('lb-last');
      if (hit) { shown++; last = tr; }
    });
  });
  // `tr:last-child` keeps its border when the real last row is hidden, so mark
  // the last visible row instead.
  if (q && last) last.classList.add('lb-last');
  const out = $('lb-find-count');
  if (!out) return;
  // textContent, not innerHTML: findQ is whatever the visitor typed.
  if (!q) out.textContent = '';
  // Say nothing about a board that is not on screen. While it is still loading
  // there is no answer yet, and when its API has failed the board's own error
  // box already says so — repeating "no match" there would read as a claim
  // about the player rather than about the outage.
  else if (!boardLoaded.has(activeTab) || ($(board.error) && !$(board.error).hidden)) out.textContent = '';
  // A board with no rows at all is the live state of Rust (stats reset
  // every wipe). "No match for
  // you on this board" would be a claim about the player; the truth is that
  // there is nothing on the board to match against.
  else if (!total || ($(board.content) && $(board.content).hidden)) out.textContent = 'this board is empty — nothing to find yet';
  else if (shown) out.textContent = `${shown} of ${total} row${total === 1 ? '' : 's'} match "${findQ}"`;
  else out.textContent = `no match for "${findQ}" on this board — try the other tabs`;
}
function syncURL() {
  const path = location.pathname + (findQ ? '?q=' + encodeURIComponent(findQ) : '') + '#' + activeTab;
  history.replaceState(null, '', path);
  const btn = $('lb-share');
  if (btn) btn.dataset.copy = location.origin + path;
}
function renderChart(svgId, wrapId, rows, valueKey, label, tipFn) {
  const top = rows.slice(0, 10), svg = $(svgId);
  const wrapW = Math.max(560, ($(wrapId).clientWidth || 640));
  const nameW = 150, valW = 64, padT = 6, rowH = 34, barH = 20, W = wrapW, H = padT + top.length * rowH + 4, plotW = W - nameW - valW;
  const maxV = Math.max(...top.map(p => p[valueKey]), 1);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', '100%'); svg.setAttribute('height', H);
  let s = '';
  const tickStep = maxV <= 5 ? 1 : Math.ceil(maxV / 4);
  for (let t = tickStep; t <= maxV; t += tickStep) { const x = nameW + (t / maxV) * plotW; s += `<line x1="${x}" y1="${padT}" x2="${x}" y2="${H - 4}" stroke="#CFCFFF" stroke-width="1"/>`; }
  top.forEach((p, i) => {
    const y = padT + i * rowH + (rowH - barH) / 2, w = Math.max((p[valueKey] / maxV) * plotW, 3);
    const name = p.name.length > 16 ? p.name.slice(0, 15) + '…' : p.name;
    s += `<text x="${nameW - 10}" y="${y + barH / 2 + 4}" text-anchor="end" fill="#0000AA">${esc(name)}</text>`;
    s += `<rect class="bar" x="${nameW}" y="${y}" width="${w}" height="${barH}" fill="#0000AA" data-i="${i}"/>`;
    s += `<text x="${nameW + w + 8}" y="${y + barH / 2 + 4}" fill="#5A5AC8">${p[valueKey]}</text>`;
    s += `<rect class="bar-hit" x="0" y="${padT + i * rowH}" width="${W}" height="${rowH}" fill="transparent" data-i="${i}"/>`;
  });
  svg.innerHTML = s;
  const tt = $('lb-tooltip');
  svg.querySelectorAll('.bar-hit, .bar').forEach(el => {
    el.addEventListener('mousemove', e => { const p = top[+el.dataset.i]; if (!p) return;
      tt.innerHTML = tipFn ? tipFn(p) : `<strong>${esc(p.name)}</strong><br/>${p[valueKey]} ${label} <span class="tt-muted">· ${p.kills} K · ${p.deaths} D · ${p.kd} K/D</span>` + (p.rank_name ? `<br/><span class="tt-muted">rank</span> ${esc(p.rank_name)}` : p.top_weapon ? `<br/><span class="tt-muted">favors</span> ${esc(p.top_weapon)}` : '');
      tt.style.display = 'block'; tt.style.left = Math.min(e.clientX + 14, window.innerWidth - tt.offsetWidth - 8) + 'px'; tt.style.top = (e.clientY + 14) + 'px'; });
    el.addEventListener('mouseleave', () => { tt.style.display = 'none'; });
  });
}
let rustData = null, cs2Data = null, surfData = null;
async function loadRust() {
  try {
    const r = await fetch(RUST_API, { cache: 'no-store' }); const d = await r.json(); if (d.error) throw new Error(d.error);
    rustData = d; $('r-error').hidden = true;
    $('r-kills').textContent = d.total_kills; $('r-players').textContent = d.player_count; $('r-top').textContent = d.players[0] ? d.players[0].name : '—'; $('r-last').textContent = timeAgo(d.last_kill_at);
    const empty = !d.players.length; $('r-empty').hidden = !empty; $('r-content').hidden = empty;
    if (!empty) {
      renderChart('r-chart', 'r-chart-wrap', d.players, 'kills', 'kills');
      $('r-table').querySelector('tbody').innerHTML = d.players.map((p, i) => `<tr><td class="lb-rank ${i === 0 ? 'top' : ''}">${String(i + 1).padStart(2, '0')}</td><td class="lb-player">${esc(p.name)}</td><td class="num">${p.kills}</td><td class="num">${p.deaths}</td><td class="num">${(+p.kd).toFixed(2)}</td><td class="lb-weapon">${esc(p.top_weapon || '—')}</td></tr>`).join('');
      $('r-recent').innerHTML = (d.recent || []).map(k => `<div class="kill-row"><span class="kill-killer">${esc(k.killer)}</span><span>&gt;</span><span class="kill-victim">${esc(k.victim)}</span>${k.weapon ? `<span class="lb-weapon">[${esc(k.weapon)}]</span>` : ''}<span class="kill-time">${timeAgo(k.at)}</span></div>`).join('');
    }
    $('r-updated').textContent = `data cached 60s · fetched ${new Date().toLocaleTimeString()}`;
    boardLoaded.add('rust'); applyFind();
  } catch (e) { $('r-error').hidden = false; $('r-empty').hidden = true; $('r-content').hidden = true; boardLoaded.add('rust'); applyFind(); }
}
async function loadCS2() {
  try {
    const r = await fetch(CS2_API, { cache: 'no-store' }); const d = await r.json(); if (d.error) throw new Error(d.error);
    cs2Data = d; $('c-error').hidden = true;
    $('c-kills').textContent = d.total_kills; $('c-players').textContent = d.player_count; $('c-top').textContent = d.players[0] ? d.players[0].name : '—'; $('c-last').textContent = timeAgo(d.last_seen_at);
    const empty = !d.players.length; $('c-empty').hidden = !empty; $('c-content').hidden = empty;
    if (!empty) {
      renderChart('c-chart', 'c-chart-wrap', d.players, 'points', 'pts');
      $('c-table').querySelector('tbody').innerHTML = d.players.map((p, i) => `<tr><td class="lb-rank ${i === 0 ? 'top' : ''}">${String(i + 1).padStart(2, '0')}</td><td class="lb-player">${esc(p.name)}</td><td class="lb-tier">${esc(p.rank_name || '—')}</td><td class="num">${p.points}</td><td class="num">${p.kills}</td><td class="num">${p.deaths}</td><td class="num">${(+p.kd).toFixed(2)}</td><td class="num">${(+(p.headshot_pct || 0)).toFixed(1)}</td><td class="num">${fmtPlaytime(p.playtime_seconds)}</td></tr>`).join('');
      const wl = d.weapons || [];
      $('c-weapons-panel').hidden = !wl.length;
      $('c-weapons').innerHTML = wl.map(w => `<span>${esc(w.weapon)}<b>${w.kills}</b></span>`).join('');
    }
    $('c-updated').textContent = `data cached 60s · fetched ${new Date().toLocaleTimeString()}`;
    boardLoaded.add('cs2'); applyFind();
  } catch (e) { $('c-error').hidden = false; $('c-empty').hidden = true; $('c-content').hidden = true; boardLoaded.add('cs2'); applyFind(); }
}
// The surf map of the week is whatever the server is on: the map guard follows the rotation.
// SharpTimer stores records under the bare map name (surf_aquaflow) while the server reports the
// workshop name (surf_calycate_cs2), so compare the two with the _cs2 suffix and extension stripped.
const mapKey = m => String(m ?? '').trim().toLowerCase().replace(/\.(bsp|vpk)$/, '').replace(/_cs2$/, '');
let surfMap = null;      // current surf map from /api/status, null = unknown
let surfFailed = false;  // true only once /api/surf/leaderboard has actually failed, not while pending
async function loadSurfMap() {
  try {
    const r = await fetch(STATUS_API, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    surfMap = (d.cs2_surf && d.cs2_surf.map) || null;
  } catch (e) { surfMap = null; }
  renderMotw();
}
function renderMotw() {
  // No map name means we do not know which map is up — say nothing rather than guess. And the live
  // map is not always a surf map: surf has to boot on the stock map before it can switch (CS2 rejects
  // plugin convars on a workshop map), and after the 2026-09-30 crash it sat on de_dust2 for 40 days.
  // A panel titled "Map of the week" must not put de_dust2 under that heading, so hide it instead.
  if (!surfMap || !mapKey(surfMap).startsWith('surf_')) { $('s-motw').hidden = true; return; }
  $('s-motw').hidden = false;
  $('s-motw-map').textContent = surfMap;
  // The two loads race and the smaller /api/status payload usually wins, so "no records yet" is
  // normally just "not back yet". Only say the ranking API failed when it actually did: surfFailed
  // also covers the half-answer case (503 with a JSON body, truncated response), because loadSurf()
  // throws on those before it finishes. Claiming a failure we do not have is as wrong as inventing
  // a record, so the pending state says nothing at all.
  if (!surfData || !Array.isArray(surfData.records)) {
    $('s-motw-time').textContent = '—';
    $('s-motw-holder').innerHTML = surfFailed
      ? '<span class="motw-muted">Record unavailable &mdash; the ranking API did not answer.</span>'
      : '';
    return;
  }
  const rec = surfData.records.find(r => mapKey(r.map) === mapKey(surfMap));
  if (rec) {
    $('s-motw-time').textContent = rec.time;
    $('s-motw-holder').innerHTML = `held by <strong>${esc(rec.player)}</strong> <span class="motw-muted">&middot; set ${timeAgo(rec.set_at)} &middot; ${rec.finishes} finish${rec.finishes === 1 ? '' : 'es'}</span>`;
  } else if (surfFailed) {
    // We have a payload but it is the one from before the outage, and it says nothing about this
    // map. Absence of a record in stale data is not evidence the map is unclaimed: the map can
    // rotate while the ranking API is down, and then the pre-outage records never mentioned it.
    $('s-motw-time').textContent = '—';
    $('s-motw-holder').innerHTML = '<span class="motw-muted">Record unavailable &mdash; the ranking API did not answer.</span>';
  } else {
    $('s-motw-time').textContent = 'UNCLAIMED';
    $('s-motw-holder').innerHTML = '<span class="motw-muted">Nobody has finished this map yet. The first completion takes the record.</span>';
  }
}
const surfTip = p => `<strong>${esc(p.name)}</strong><br/>${p.points} pts <span class="tt-muted">· ${p.maps_completed} map${p.maps_completed === 1 ? '' : 's'} · ${p.total_finishes} finish${p.total_finishes === 1 ? '' : 'es'}</span>` + (p.rank_name ? `<br/><span class="tt-muted">rank</span> ${esc(p.rank_name)}` : '');
async function loadSurf() {
  try {
    const r = await fetch(SURF_API, { cache: 'no-store' }); const d = await r.json(); if (d.error) throw new Error(d.error);
    surfData = d; surfFailed = false; $('s-error').hidden = true;
    $('s-maps').textContent = d.maps_claimed; $('s-players').textContent = d.ranked_count;
    const ranked = d.players.filter(p => p.points > 0);
    $('s-top').textContent = ranked[0] ? ranked[0].name : '—'; $('s-last').textContent = timeAgo(d.last_finish_at);
    // A player who has connected but never finished a map is not "on the board":
    // the board is empty until somebody completes a run, not until somebody joins.
    const empty = !ranked.length && !d.records.length;
    $('s-empty').hidden = !empty; $('s-content').hidden = empty;
    if (!empty) {
      if (ranked.length) renderChart('s-chart', 's-chart-wrap', ranked, 'points', 'pts', surfTip);
      $('s-chart-wrap').hidden = !ranked.length;
      $('s-records').querySelector('tbody').innerHTML = d.records.map(r => `<tr><td class="lb-player">${esc(r.map)}</td><td class="num">${esc(r.time)}</td><td class="lb-player">${esc(r.player)}</td><td class="num">${r.finishes}</td><td class="num">${timeAgo(r.set_at)}</td></tr>`).join('');
      $('s-table').querySelector('tbody').innerHTML = d.players.map((p, i) => `<tr><td class="lb-rank ${i === 0 && p.points > 0 ? 'top' : ''}">${p.placement ? String(p.placement).padStart(2, '0') : '—'}</td><td class="lb-player">${esc(p.name)}</td><td class="lb-tier">${esc(p.rank_name)}</td><td class="num">${p.points}</td><td class="num">${p.maps_completed}</td><td class="num">${p.total_finishes}</td><td class="num">${timeAgo(p.last_finish_at)}</td></tr>`).join('');
      $('s-recent').innerHTML = (d.recent || []).map(k => `<div class="kill-row"><span class="kill-killer">${esc(k.player)}</span><span>&gt;</span><span class="kill-victim">${esc(k.map)}</span><span class="lb-weapon">[${esc(k.time)}]</span><span class="kill-time">${timeAgo(k.at)}</span></div>`).join('');
    }
    $('s-updated').textContent = `data cached 60s · fetched ${new Date().toLocaleTimeString()}`;
    boardLoaded.add('surf'); renderMotw(); applyFind();
  } catch (e) { surfFailed = true; $('s-error').hidden = false; $('s-empty').hidden = true; $('s-content').hidden = true; boardLoaded.add('surf'); renderMotw(); applyFind(); }
}
document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
const findInput = $('lb-find');
if (findInput) {
  findQ = new URLSearchParams(location.search).get('q') || '';
  findInput.value = findQ;
  const onFind = () => { findQ = findInput.value.trim(); applyFind(); syncURL(); };
  findInput.addEventListener('input', onFind);
  findInput.addEventListener('search', onFind);   // the native clear affordance on type=search
  findInput.addEventListener('keydown', e => { if (e.key === 'Escape') { findInput.value = ''; onFind(); } });
}
showTab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'rust');

loadRust(); loadCS2(); loadSurf(); loadSurfMap();
setInterval(() => { loadRust(); loadCS2(); loadSurf(); loadSurfMap(); }, REFRESH_MS);
window.addEventListener('resize', () => { if (rustData && rustData.players.length) renderChart('r-chart', 'r-chart-wrap', rustData.players, 'kills', 'kills'); if (cs2Data && cs2Data.players.length) renderChart('c-chart', 'c-chart-wrap', cs2Data.players, 'points', 'pts'); const sr = surfData ? surfData.players.filter(p => p.points > 0) : []; if (sr.length) renderChart('s-chart', 's-chart-wrap', sr, 'points', 'pts', surfTip); });
