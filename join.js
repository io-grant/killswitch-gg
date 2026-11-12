// KILLSWITCH.GG — /join: live status beside each connect button.
//
// This polls the status API itself rather than reading the ids app.js already paints
// (st-rust-badge, st-rust-players, …): those belong to the homepage status table, and
// renaming them there must never silently blank this page.
//
// The connect buttons are plain markup and never depend on this file. If the API is
// slow, unreachable or returns junk, the badges stay on CHECKING and every button and
// copy line still works — joining must not be gated on a status fetch.
const JOIN_API = 'https://status.superfucked.xyz/api/status';

// key = the element-id suffix on the page · src = the field in /api/status
// max = slot count to fall back on if the API omits max_players
// line = the one-line detail under the player count; null keeps the static HTML copy
//        (Minecraft's `map` field carries the version "26.2", not a map, so it is static;
//         Rust's is "Procedural 3500 (seed …)", which belongs on /status, not on a join
//         button - the wipe day is what a player needs here)
const JOIN_CARDS = [
  { key: 'rust', src: 'rust', max: 69, line: null },
  { key: 'cs2', src: 'cs2', max: 16, line: s => (s.map ? `Now playing ${s.map}` : null) },
  { key: 'mc', src: 'minecraft_blockhead', max: 20, line: null },
  { key: 'surf', src: 'cs2_surf', max: 32, line: s => (s.map ? `Now playing ${s.map}` : null) },
];

const el = id => document.getElementById(id);

function paintCard(card, s) {
  const online = !!(s && s.online);
  const max = (s && s.max_players) || card.max;
  const players = (s && s.players) || 0;

  el('jn-card-' + card.key)?.classList.toggle('offline', !online);

  const badge = el('jn-badge-' + card.key);
  if (badge) {
    badge.textContent = online ? 'ONLINE' : 'OFFLINE';
    badge.className = 'status-badge ' + (online ? 'online' : 'offline');
  }

  const count = el('jn-players-' + card.key);
  // Just "Offline". Why it is offline is not something this page can know.
  if (count) count.textContent = online ? `${players} / ${max} players` : 'Offline';

  const meta = el('jn-meta-' + card.key);
  if (meta && online && card.line) {
    const text = card.line(s);
    if (text) meta.textContent = text;
  }
}

async function loadJoinStatus() {
  const note = el('jn-updated');
  try {
    const r = await fetch(JOIN_API, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    JOIN_CARDS.forEach(c => paintCard(c, d[c.src]));
    const online = JOIN_CARDS.filter(c => d[c.src] && d[c.src].online).length;
    if (note) note.textContent = `> ${online}/${JOIN_CARDS.length} online · checked ${new Date().toLocaleTimeString()}`;
  } catch (e) {
    if (note) note.textContent = '> status API unreachable — the connect lines below still work.';
  }
}

loadJoinStatus();
setInterval(loadJoinStatus, 30000);
