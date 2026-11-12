// External on purpose: the site CSP (script-src 'self') blocks inline script. A Turnstile sitekey also needs
// https://challenges.cloudflare.com in script-src and frame-src in _headers, or its loader is blocked too.
(function () {
// Turnstile activates the moment a real sitekey is put in data-sitekey above
// AND TURNSTILE_SECRET is set on the Pages project. Until then the widget is
// inert and the form still submits - the server treats a missing secret as
// "not configured" rather than failing every appeal closed.
(function () {
  const el = document.getElementById('ap-turnstile');
  if (!el || !el.dataset.sitekey) { el && (el.hidden = true); return; }
  const sc = document.createElement('script');
  sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
  sc.async = true; sc.defer = true;
  document.head.appendChild(sc);
})();
const f = document.getElementById('ap-form');
const btn = document.getElementById('ap-submit');
const msg = document.getElementById('ap-msg');
function say(text, isErr) {
  msg.textContent = text; msg.className = 'ap-msg' + (isErr ? ' err' : ''); msg.hidden = false;
}
f.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f));
  const ts = f.querySelector('[name="cf-turnstile-response"]');
  if (ts) data['cf-turnstile-response'] = ts.value;
  if (!data.handle || !data.handle.trim()) return say('> we need the name you played under.', true);
  if ((data.appeal || '').trim().length < 30) return say('> give us at least a couple of sentences.', true);
  btn.disabled = true; say('> sending...', false);
  try {
    const r = await fetch('/api/appeal', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.ok) {
      f.querySelectorAll('input, textarea, select').forEach(el => el.value = '');
      say('> appeal sent. Staff will see it in Discord. There is no reply here — check the server.', false);
    } else {
      say('> ' + (d.error || 'could not send that. Try again shortly.'), true);
      btn.disabled = false;
    }
  } catch {
    say('> network error. Try again shortly.', true); btn.disabled = false;
  }
});
})();
