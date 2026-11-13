// KILLSWITCH.GG - homepage surf board.
//
// The board says only what /api/surf/leaderboard says, and says how old it is. With
// five finishers and the newest months old, a ranked table would read as a live
// ladder on a server that is quiet, so below LIVE_MIN_RANKED ranked players, or when
// the newest finish is older than LIVE_MAX_AGE_DAYS, it shows the per-map records
// with their own dates and a plain "not a live ladder" line instead. No row, name or
// count is ever written here; everything comes from the response.
(function () {
  const SURF_API = 'https://status.superfucked.xyz/api/surf/leaderboard';
  const LIVE_MIN_RANKED = 10, LIVE_MAX_AGE_DAYS = 14;
  const FETCH_TIMEOUT_MS = 6000, RETRY_DELAY_MS = 1500;

  const fmtDate = ts => new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
  const ago = (ts, nowSec) => { const s = Math.max(0, nowSec - ts); return s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
  const num = v => typeof v === 'number' && isFinite(v);
  const rankedOf = d => d.players.filter(p => p && p.points > 0);

  function boardState(d, nowSec) {
    if (!d || typeof d !== 'object' || d.error || !Array.isArray(d.players) || !Array.isArray(d.records)) return 'error';
    const ranked = rankedOf(d);
    if (!ranked.length && !d.records.length) return 'empty';
    const fresh = num(d.last_finish_at) && nowSec - d.last_finish_at <= LIVE_MAX_AGE_DAYS * 86400;
    return ranked.length >= LIVE_MIN_RANKED && fresh ? 'live' : 'thin';
  }

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function msg(text) { return el('p', 'sb-msg', text); }

  function render(d, nowSec) {
    const title = document.getElementById('sb-title'), stamp = document.getElementById('sb-stamp');
    const body = document.getElementById('sb-body'), foot = document.getElementById('sb-foot');
    if (!title || !stamp || !body || !foot) return 'missing';
    const state = boardState(d, nowSec);
    body.replaceChildren(); foot.replaceChildren(); stamp.textContent = '';
    if (state === 'error') {
      title.textContent = 'SURF BOARD';
      body.append(msg('> the ranking API did not answer. No numbers shown rather than old ones.'));
      foot.append(el('a', '', 'Try the full surf board')); foot.firstChild.href = '/leaderboard#surf';
      return state;
    }
    if (state === 'empty') {
      title.textContent = 'SURF BOARD';
      body.append(msg('> no finishes recorded yet. Finish any map and its record is yours.'));
      return state;
    }
    const ranked = rankedOf(d);
    const last = num(d.last_finish_at) ? d.last_finish_at : null;
    if (state === 'live') {
      title.textContent = 'SURF LEADERBOARD';
      stamp.textContent = last ? `LAST RECORDED FINISH ${ago(last, nowSec).toUpperCase()}` : '';
      ranked.slice(0, 5).forEach((p, i) => {
        const row = el('div', 'sb-row sb-rank');
        row.append(el('span', '', String(i + 1).padStart(2, '0')), el('span', 'sb-holder', String(p.name ?? '')), el('span', 'sb-pts', `${p.points} pts`));
        body.append(row);
      });
      foot.append(document.createTextNode(`${ranked.length} players ranked. `));
      const a = el('a', '', 'Full board'); a.href = '/leaderboard#surf'; foot.append(a);
      return state;
    }
    title.textContent = 'SURF RECORDS';
    stamp.textContent = last ? `LAST RECORDED FINISH ${fmtDate(last).toUpperCase()}` : '';
    d.records.forEach(r => {
      if (!r) return;
      const row = el('div', 'sb-row');
      row.append(el('span', 'sb-map', String(r.map ?? '')), el('span', 'sb-time', String(r.time ?? '')), el('span', 'sb-holder', String(r.player ?? '')), el('span', 'sb-when', num(r.set_at) ? fmtDate(r.set_at) : ''));
      body.append(row);
    });
    const n = ranked.length;
    foot.append(document.createTextNode(`${n} player${n === 1 ? '' : 's'} ranked${last ? `; the newest recorded finish is ${fmtDate(last)}` : ''}. Not a live ladder: every record above is open. `));
    const a = el('a', '', 'Join surf'); a.href = '/join'; foot.append(a);
    return state;
  }

  async function fetchOnce() {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
    try { const r = await fetch(SURF_API, { cache: 'no-store', signal: ctl.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    finally { clearTimeout(t); }
  }
  async function load() {
    let d = null;
    for (let i = 0; i < 2 && !d; i++) {
      try { d = await fetchOnce(); } catch (e) { if (i === 0) await new Promise(r => setTimeout(r, RETRY_DELAY_MS)); }
    }
    render(d, Math.floor(Date.now() / 1000));
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { boardState, render };
  if (document.getElementById('surf-board')) load();
})();
