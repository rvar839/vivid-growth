// Loads the numbers from the Vivid Centre data endpoint and hands them to app.js.
// The access code is checked by the server on every request; this file never decides who gets in.
// The server also says which kind of code it was: the team code opens everything, the limited code opens the Mangomint pages only
// (the server sends that code no bank numbers, so hiding the pages here is tidiness, not the lock).
(() => {
  const API = 'https://nwslmzkmpunwvgfqffqs.supabase.co/functions/v1/growth-data';
  const RELAY_API = 'https://nwslmzkmpunwvgfqffqs.supabase.co/functions/v1/relay-data';
  const KEY = 'vivid-growth-code';
  const REFRESH_MS = 5 * 60 * 1000;

  const state = { status: 'loading', raw: {} };
  const calcs = {}, draws = {}, ons = [];
  let memo = {};
  let codeInMemory = null;
  let relayRaw = null; // the Relay Banking numbers, kept between refreshes so those pages do not blank out
  window.VG_RELAY = 'loading';
  window.VG_ACCESS = null; // 'full' or 'limited', as the server reports it
  const limited = () => window.VG_ACCESS === 'limited';
  function setAccess(kind) {
    window.VG_ACCESS = kind;
    document.body.classList.toggle('vg-limited', kind === 'limited');
    // anything a full sign-in drew earlier in this tab is wiped from the pages a limited code cannot open
    if (kind === 'limited') document.querySelectorAll('[data-full][data-draw], [data-full] [data-draw]').forEach((el) => { el.textContent = ''; });
  }

  window.dash = {
    colors: ['var(--s0)', 'var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'],
    data(id) {
      if (calcs[id]) {
        if (!(id in memo)) {
          const ins = calcs[id].inputs.map((i) => dash.data(i));
          const bad = ins.find((s) => s.status !== 'ok');
          if (bad) memo[id] = { status: bad.status, data: [] };
          else {
            try { memo[id] = { status: 'ok', data: calcs[id].fn(...ins.map((s) => s.data)) }; }
            catch (e) { console.error(id, e); memo[id] = { status: 'error', data: [] }; }
          }
        }
        return memo[id];
      }
      if (state.status !== 'ok') return { status: state.status, data: [] };
      return Array.isArray(state.raw[id]) ? { status: 'ok', data: state.raw[id] } : { status: 'missing', data: [] };
    },
    calc(id, o) { calcs[id] = o; },
    onData(fn) { ons.push(fn); },
    draw(name, fn) { if (fn) draws[name] = fn; else runDraw(name); },
    setLink(id) { try { history.replaceState(null, '', '#' + encodeURIComponent(id)); } catch (e) { /* ignore */ } },
    params() { return {}; },
    code() { return savedCode(); }, // the Payment Ledger sends the same code to its own endpoint
  };

  function runDraw(name) {
    if (!draws[name]) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
      if (el.closest('[hidden]')) return;
      if (limited() && el.closest('[data-full]')) return;
      try { draws[name](el); } catch (e) { console.error(name, e); el.textContent = '—'; }
    });
  }
  function render() {
    memo = {};
    ons.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
    Object.keys(draws).forEach(runDraw);
    notes();
  }

  const $ = (id) => document.getElementById(id);
  const show = (id, on) => { const el = $(id); if (el) el.hidden = !on; };
  function notes() {
    const ok = state.status === 'ok';
    const months = ok && Array.isArray(state.raw.monthly) ? state.raw.monthly.length : 0;
    show('note-error', state.status === 'error');
    show('note-empty', ok && months === 0);
    show('note-baseline', ok && months > 0 && !state.raw.member_baseline_set);
    const u = $('updated');
    if (u && ok) u.textContent = 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function savedCode() { try { return sessionStorage.getItem(KEY) || codeInMemory; } catch (e) { return codeInMemory; } }
  function keepCode(code) { codeInMemory = code; try { sessionStorage.setItem(KEY, code); } catch (e) { /* stays in memory */ } }
  function forgetCode() { codeInMemory = null; try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ } }

  function showLogin(message) {
    show('app', false); show('login', true);
    const err = $('login-error');
    err.textContent = message || '';
    err.hidden = !message;
    $('login-button').disabled = false;
    $('login-code').value = '';
    $('login-code').focus();
  }
  function showApp() { show('login', false); show('app', true); }

  async function load(code, fromLogin) {
    let res;
    try {
      res = await fetch(API, { method: 'POST', headers: { 'x-access-code': code } });
    } catch (e) {
      if (fromLogin) showLogin('Could not reach the server. Check your connection and try again.');
      else { state.status = 'error'; render(); }
      return;
    }
    if (res.status === 401 || res.status === 429 || res.status === 503) {
      const body = await res.json().catch(() => ({}));
      forgetCode();
      showLogin(body.error || 'That code is not right.');
      return;
    }
    if (!res.ok) {
      if (fromLogin) showLogin('Something went wrong loading the numbers. Try again in a minute.');
      else { state.status = 'error'; render(); }
      return;
    }
    const body = await res.json();
    const kind = body.access === 'limited' ? 'limited' : 'full';
    if (kind === 'limited') relayRaw = null;
    state.raw = Object.assign(body, relayRaw || {});
    window.VG_GOALS = state.raw.goals || {};
    window.VG_TODAY = state.raw.today || null;
    window.VG_SINCE = state.raw.tracking_since || null;
    window.VG_ROLLING30 = state.raw.rolling30 || null; // revenue and visits for today and the 29 days before it
    window.VG_MEMBER_EVENTS = !!state.raw.membership_events_seen;
    state.status = 'ok';
    keepCode(code);
    setAccess(kind);
    showApp();
    render();
    if (kind === 'limited') window.VG_RELAY = 'off'; // no bank pages on this code, so the bank endpoint is never asked
    else loadRelay(code);
  }

  // The bank numbers come from their own endpoint, after the code has been accepted, so a slow or failed bank load never holds up the rest.
  async function loadRelay(code) {
    let body = null;
    try {
      const res = await fetch(RELAY_API, { method: 'POST', headers: { 'x-access-code': code } });
      if (res.ok) body = await res.json();
    } catch (e) { /* handled below */ }
    if (savedCode() !== code) return; // signed out while it was loading
    if (body) { relayRaw = body; Object.assign(state.raw, body); window.VG_RELAY = 'ok'; }
    else if (!relayRaw) window.VG_RELAY = 'error';
    render();
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = $('login-code').value.trim();
      if (!code) return;
      $('login-button').disabled = true;
      load(code, true);
    });
    $('signout').addEventListener('click', () => { forgetCode(); state.status = 'loading'; state.raw = {}; relayRaw = null; window.VG_RELAY = 'loading'; setAccess(null); showLogin(''); });
    $('refresh').addEventListener('click', () => { const c = savedCode(); if (c) load(c, false); });

    let t;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (!$('app').hidden) render(); }, 150); });
    setInterval(() => { const c = savedCode(); if (c && !document.hidden && !$('app').hidden) load(c, false); }, REFRESH_MS);

    const code = savedCode();
    if (code) load(code, true); else showLogin('');
  });
})();
