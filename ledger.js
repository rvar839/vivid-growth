// Payment Ledger: provider pay worked out sale by sale, and the COGS and commission settings behind it.
// The numbers come from the pay-ledger endpoint, which checks the site code and a separate owner code on every request.
// All the arithmetic is in rowsFor() and summarise() below, so an edit shows its effect straight away.
(() => {
  const API = 'https://nwslmzkmpunwvgfqffqs.supabase.co/functions/v1/pay-ledger';
  const OWNER_KEY = 'vivid-ledger-code';
  const HOUSE = 'Vivid (house)';
  const STALE_MS = 4 * 60 * 1000;

  // how a sale line turns into the net revenue a provider's commission is taken from
  const METHODS = {
    card: 'Card or cash',
    classpass: 'ClassPass',
    membership: 'Member visit',
    package: 'Package visit',
    groupon: 'Groupon',
    complimentary: 'Complimentary',
    retail: 'Retail product',
    package_sale: 'Package purchase',
    membership_sale: 'Membership dues',
    giftcard: 'Gift card',
    exclude: 'Not counted',
  };
  const SERVICE_METHODS = ['card', 'classpass', 'membership', 'package', 'groupon', 'complimentary', 'retail', 'package_sale', 'membership_sale', 'giftcard', 'exclude'];
  const USES_COGS = new Set(['card', 'classpass', 'retail']);
  const TO_HOUSE = new Set(['membership_sale', 'giftcard']);

  const st = { status: 'idle', data: null, error: '', month: null, who: 'all', editing: null, loadedAt: 0, busy: false, saveNote: '', lockError: '' };
  let ownerInMemory = null;
  const owner = () => { try { return sessionStorage.getItem(OWNER_KEY) || ownerInMemory; } catch (e) { return ownerInMemory; } };
  const keepOwner = (c) => { ownerInMemory = c; try { sessionStorage.setItem(OWNER_KEY, c); } catch (e) { /* stays in memory */ } };
  const forgetOwner = () => { ownerInMemory = null; try { sessionStorage.removeItem(OWNER_KEY); } catch (e) { /* ignore */ } };

  // ---------- small helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r2 = (v) => Math.round((+v + Number.EPSILON) * 100) / 100;
  const usd = (v) => (v < -0.004 ? '−' : '') + '$' + Math.abs(r2(v)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usdOrDash = (v) => (v == null || Math.abs(v) < 0.005 ? '<span class="vg-pl-zero">—</span>' : usd(v));
  const pct = (v) => (Math.round(v * 10) / 10) + '%';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthName = (m, short) => { const [y, mo] = m.split('-'); const n = MONTHS[+mo - 1]; return (short ? n.slice(0, 3) : n) + ' ' + y; };
  const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
  const dayLabel = (iso) => { const [, mo, d] = iso.split('-'); return MONTHS[+mo - 1].slice(0, 3) + ' ' + +d; };
  const stamp = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  const numOrNull = (v) => { if (v == null || String(v).trim() === '') return null; const n = Number(String(v).replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : null; };
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

  // ---------- the calculation ----------
  const cfg = () => {
    const c = (st.data && st.data.config) || {};
    c.credits = Object.assign({ membership_visit: 180, package_visit: 140, groupon: 50, package_purchase_pct: 10, product_cogs_pct: 50 }, c.credits || {});
    c.commissions = c.commissions || {};
    c.services = c.services || {};
    return c;
  };
  // the commission rate in force for a provider in a month: the latest change dated on or before it
  function rateFor(provider, month) {
    const list = (cfg().commissions[provider] || []).filter((r) => r && r.from && r.from <= month).sort((a, b) => (a.from < b.from ? -1 : 1));
    return list.length ? +list[list.length - 1].pct : null;
  }
  function guessMethod(line, paid) {
    const name = line.name || '';
    if (/^\s*test\b/i.test(name)) return 'exclude';
    if (line.type === 'membership') return 'membership_sale';
    if (line.type === 'package') return 'package_sale';
    if (line.type === 'giftcard' || line.type === 'gift_card') return 'giftcard';
    if (line.type === 'product') return 'retail';
    if (/\bmember/i.test(name)) return 'membership';
    if (paid < 0.005 && +line.final > 0) return 'package'; // priced, but nothing was charged: taken from a package or credit
    if (paid < 0.005) return 'complimentary';
    return 'card';
  }

  function allRows() {
    const d = st.data, c = cfg(), cr = c.credits, edits = d.edits || {}, out = [];
    // months copied from the team's own workbooks: the net revenue is theirs, unless a row has been corrected by hand
    for (const h of d.history || []) {
      const key = 'H:' + h.id, e = edits[key] || {};
      const cogs = e.cogs != null ? +e.cogs : h.cogs;
      const net = e.net != null ? +e.net : e.cogs != null ? +h.net + (+h.cogs || 0) - +e.cogs : +h.net;
      const provider = e.provider || h.provider;
      out.push({
        key, source: 'sheet', month: h.pay_month, num: h.sale_number, date: h.sale_date, client: h.client_name || '', provider, house: provider === HOUSE,
        service: h.service || '—', method: e.method || null, methodLabel: e.method ? METHODS[e.method] : (h.method || '—'), paid: +h.paid, tip: +h.tip, tax: +h.tax,
        cogs: cogs == null ? null : +cogs, cogsNote: h.cogs_note, net: h.pending && e.net == null ? 0 : net, flat: false, excluded: e.method === 'exclude',
        flags: h.pending ? ['Not closed in Mangomint'] : [], edited: !!Object.keys(e).length, note: e.note || '', pending: !!h.pending, how: 'Net revenue as calculated on your sheet',
      });
    }
    // live Mangomint sales: one row per line on the sale
    for (const s of d.live || []) {
      const status = String(s.status || '').toLowerCase();
      if (/void|delet|cancel|refund/.test(status)) continue;
      const lines = s.lines && s.lines.length ? s.lines : [{ type: 'service', name: '(no items on this sale)', final: 0, tax: 0, staff: null }];
      const charged = Math.max(0, +s.total - +s.tip - +s.tax); // what the client paid for the items themselves
      const sumFinal = lines.reduce((a, l) => a + Math.max(0, +l.final || 0), 0);
      const paidOf = lines.map((l) => (sumFinal > 0 ? charged * Math.max(0, +l.final || 0) / sumFinal : charged / lines.length));
      // a tip belongs to the people who did the services, in proportion to what was charged for each
      const tipLines = lines.map((l, i) => (l.type === 'service' ? i : -1)).filter((i) => i >= 0);
      const tipOn = tipLines.length ? tipLines : lines.map((_, i) => i);
      const tipBase = tipOn.reduce((a, i) => a + paidOf[i], 0);
      const taxSum = lines.reduce((a, l) => a + (+l.tax || 0), 0);
      lines.forEach((l, i) => {
        const key = 'L:' + s.sale_number + '#' + i, e = edits[key] || {};
        const paidEx = paidOf[i];
        const tip = tipOn.includes(i) ? (tipBase > 0 ? +s.tip * paidEx / tipBase : +s.tip / tipOn.length) : 0;
        const tax = taxSum > 0 ? +s.tax * (+l.tax || 0) / taxSum : +s.tax / lines.length;
        const auto = guessMethod(l, paidEx), method = e.method || auto;
        const svc = c.services[l.name] || {};
        const flags = [];
        let cogs = e.cogs != null ? +e.cogs : svc.cogs != null ? +svc.cogs : null;
        let net = 0, flat = false, how = '';
        if (method === 'exclude') { net = 0; how = 'Left out of pay'; }
        else if (method === 'complimentary') { net = 0; how = 'Complimentary: no credit'; }
        else if (method === 'membership_sale') { net = paidEx; how = 'Membership dues stay with Vivid'; }
        else if (method === 'giftcard') { net = paidEx; how = 'Gift card money stays with Vivid until it is used'; }
        else if (method === 'package_sale') { net = paidEx * (+cr.package_purchase_pct || 0) / 100; flat = true; how = `${pct(+cr.package_purchase_pct || 0)} of the package price`; }
        else if (svc.flat != null && svc.flat !== '') { net = +svc.flat; flat = true; how = `Flat credit for this service`; }
        else if (method === 'membership') { net = +cr.membership_visit; flat = true; how = 'Flat credit for a member visit'; }
        else if (method === 'package') { net = +cr.package_visit; flat = true; how = 'Flat credit for a package visit'; }
        else if (method === 'groupon') { net = +cr.groupon; flat = true; how = 'Flat credit for a Groupon visit'; }
        else {
          if (cogs == null && method === 'retail') { cogs = paidEx * (+cr.product_cogs_pct || 0) / 100; if (paidEx > 0.005) flags.push(`COGS estimated at ${pct(+cr.product_cogs_pct || 0)} of price`); }
          else if (cogs == null && paidEx > 0.005) flags.push('COGS not set');
          net = paidEx - (cogs || 0);
          how = 'Paid − tip − tax − COGS';
        }
        if (e.net != null) { net = +e.net; flat = true; how = 'Credit typed in by hand'; }
        if (!e.method && auto === 'package') flags.push('Method is a guess');
        const closed = status === 'completed' || status === 'closed' || status === '';
        if (!closed) { net = 0; flags.push('Not closed in Mangomint'); }
        let provider = e.provider || (TO_HOUSE.has(method) ? HOUSE : l.staff || null);
        if (!provider) { provider = 'Unassigned'; if (method !== 'exclude') flags.push('No provider on the sale'); }
        out.push({
          key, source: 'live', month: String(s.sale_date).slice(0, 7), num: s.sale_number, date: s.sale_date, client: s.client_name || '', provider, house: provider === HOUSE,
          service: l.name || '—', type: l.type, method, auto, methodLabel: METHODS[method] || method, paid: paidEx + tip + tax, tip, tax,
          cogs, net, flat, excluded: method === 'exclude', flags: method === 'exclude' || e.net != null ? flags.filter((f) => /closed/.test(f)) : flags,
          edited: !!Object.keys(e).length, note: e.note || '', pending: !closed, how, edit: e,
        });
      });
    }
    return out;
  }

  // one line per provider for a month: net revenue x commission + tips + adjustments
  function summarise(rows, month) {
    const d = st.data, by = new Map();
    const get = (p) => { if (!by.has(p)) by.set(p, { provider: p, rows: 0, net: 0, tips: 0, adj: 0, adjs: [], flags: 0, paid: 0 }); return by.get(p); };
    for (const r of rows) {
      if (r.month !== month || r.excluded || r.house) continue;
      const g = get(r.provider);
      g.rows++; g.net += r.net; g.tips += r.tip; g.paid += r.paid; if (r.flags.length) g.flags++;
    }
    for (const a of d.adjustments || []) if (a.pay_month === month) { const g = get(a.provider); g.adj += +a.amount; g.adjs.push(a); }
    const list = [...by.values()].map((g) => {
      const rate = rateFor(g.provider, month);
      const commission = g.net * (rate || 0) / 100; // rounded once, at the end, the way the sheets do it
      const payout = (d.payouts || []).find((p) => p.pay_month === month && p.provider === g.provider) || null;
      return Object.assign(g, { rate, commission: r2(commission), net: r2(g.net), tips: r2(g.tips), adj: r2(g.adj), pay: r2(commission + g.tips + g.adj), payout });
    });
    return list.sort((a, b) => b.pay - a.pay || a.provider.localeCompare(b.provider));
  }
  const monthsWithData = (rows) => [...new Set([...rows.map((r) => r.month), ...(st.data.adjustments || []).map((a) => a.pay_month)])].sort();
  function shownMonths() { const now = String(st.data.today).slice(0, 7); return [addMonths(now, -2), addMonths(now, -1), now]; }

  // ---------- talking to the server ----------
  async function call(body) {
    const code = window.dash && dash.code ? dash.code() : null;
    const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': code || '', 'x-owner-code': owner() || '' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }
  async function load(quiet) {
    if (st.busy) return;
    if (!owner()) { st.status = 'locked'; draw(); return; }
    st.busy = true;
    if (!quiet || !st.data) { st.status = st.data ? 'ok' : 'loading'; draw(); }
    let r;
    try { r = await call({ action: 'load' }); } catch (e) { r = { status: 0, json: {} }; }
    st.busy = false;
    if (r.status === 200) { st.data = r.json; st.status = 'ok'; st.loadedAt = Date.now(); st.error = ''; if (!st.month || !shownMonths().includes(st.month)) st.month = shownMonths()[2]; }
    else if (r.status === 403) { forgetOwner(); st.status = 'locked'; st.lockError = st.lockTried ? (r.json.error || 'That owner code is not right.') : ''; }
    else if (r.status === 429) { st.status = 'locked'; st.lockError = r.json.error || 'Too many attempts. Try again in 15 minutes.'; }
    else if (r.status === 401) { st.status = 'error'; st.error = 'Your session has ended. Sign out and enter the site code again.'; }
    else if (!st.data) { st.status = 'error'; st.error = r.status ? (r.json.error || 'Could not load the Payment Ledger. Try again in a minute.') : 'Could not reach the server. Check your connection and try again.'; }
    st.lockTried = false;
    draw(quiet);
  }
  // save one change, then show the fresh numbers the server sends back
  async function save(body, opts = {}) {
    st.saveNote = 'Saving…'; noteOnly();
    let r;
    try { r = await call(body); } catch (e) { r = { status: 0, json: {} }; }
    if (r.status === 200) {
      st.data = r.json; st.loadedAt = Date.now();
      st.saveNote = 'Saved ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      if (opts.close) st.editing = null;
      if (opts.redraw === false) noteOnly(); else draw();
      return true;
    }
    if (r.status === 403) { forgetOwner(); st.status = 'locked'; st.lockError = 'Enter the owner code again to keep editing.'; draw(); return false; }
    st.saveNote = (r.json && r.json.error) || 'That change could not be saved. Check your connection and try again.';
    noteOnly(true);
    return false;
  }
  function noteOnly(bad) {
    document.querySelectorAll('[data-pl-save]').forEach((el) => { el.textContent = st.saveNote; el.classList.toggle('vg-neg', !!bad); });
  }

  // ---------- drawing ----------
  const hosts = () => [...document.querySelectorAll('[data-draw="ledger-pay"], [data-draw="ledger-cogs"]')];
  function draw(quiet) {
    for (const el of hosts()) {
      if (el.closest('[hidden]')) continue;
      // a background refresh never pulls the page out from under someone who is typing
      if (quiet && el.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) continue;
      if (quiet && st.editing && el.dataset.draw === 'ledger-pay') continue;
      const y = window.scrollY;
      el.innerHTML = st.status === 'ok' ? (el.dataset.draw === 'ledger-pay' ? payPage() : cogsPage()) : gate();
      if (st.status === 'ok') window.scrollTo(0, y);
      const f = el.querySelector('[data-pl-autofocus]'); if (f && !quiet) f.focus();
    }
    document.querySelectorAll('[data-draw="ledger-meta"]').forEach((el) => {
      el.textContent = st.status === 'ok' ? 'Sales from Mangomint as they close · updated ' + new Date(st.loadedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
    });
    document.querySelectorAll('[data-pl-months]').forEach((el) => {
      el.hidden = st.status !== 'ok';
      if (st.status !== 'ok') return;
      const narrow = window.innerWidth < 720;
      el.innerHTML = shownMonths().map((m) => `<button type="button" data-pl-month="${m}" aria-pressed="${m === st.month}">${esc(monthName(m, narrow))}</button>`).join('');
    });
  }
  function gate() {
    if (st.status === 'loading' || st.status === 'idle') return '<p class="vg-note">Loading the ledger…</p>';
    if (st.status === 'error') return `<div class="vg-card vg-pl-gate"><h3 class="vg-h3">The ledger did not load</h3><p class="vg-note">${esc(st.error)}</p><button type="button" class="vg-link" data-pl-act="reload">Try again</button></div>`;
    return `<form class="vg-card vg-pl-gate" data-pl-form="unlock" autocomplete="off">
      <h3 class="vg-h3">Owner code needed</h3>
      <p class="vg-note">Provider pay, commission rates and COGS are kept behind a second code. It is asked for once per browser session.</p>
      <label class="vg-pl-field"><span>Owner code</span><input type="password" name="code" autocomplete="off" autocapitalize="off" spellcheck="false" required data-pl-autofocus></label>
      ${st.lockError ? `<p class="vg-note vg-neg" role="alert">${esc(st.lockError)}</p>` : ''}
      <button type="submit" class="vg-btn">Open the ledger</button>
    </form>`;
  }

  // ----- Pay Calculations -----
  function payPage() {
    const d = st.data, rows = allRows(), month = st.month;
    const mine = rows.filter((r) => r.month === month).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (+b.num || 0) - (+a.num || 0)));
    const sums = summarise(rows, month);
    const isNow = month === String(d.today).slice(0, 7);
    const counted = mine.filter((r) => !r.excluded);
    const flagged = counted.filter((r) => r.flags.length);

    // what is still owed across every month, for the Relay check
    const owed = [];
    for (const m of monthsWithData(rows)) for (const g of summarise(rows, m)) if (!g.payout && Math.abs(g.pay) > 0.004) owed.push({ month: m, provider: g.provider, pay: g.pay });
    const owedTotal = r2(owed.reduce((a, o) => a + o.pay, 0));
    const acct = d.providers_account;

    let html = '';
    // a month that starts part-way through, because live tracking began mid-month
    const liveDates = (d.live || []).map((s) => String(s.sale_date)).sort();
    if (liveDates.length && liveDates[0].slice(0, 7) === month && +liveDates[0].slice(8) > 1 && !mine.some((r) => r.source === 'sheet')) {
      html += `<p class="vg-status">Live tracking from Mangomint started ${esc(dayLabel(liveDates[0]))}. Sales from ${esc(MONTHS[+month.slice(5) - 1].slice(0, 3))} 1 to ${esc(dayLabel(liveDates[0].slice(0, 8) + String(+liveDates[0].slice(8) - 1).padStart(2, '0')))} are not in this month yet, so the pay shown here is short by those days.</p>`;
    }
    if (flagged.length) {
      const kinds = [...new Set(flagged.flatMap((r) => r.flags))];
      html += `<p class="vg-status vg-pl-review"><b>${plural(flagged.length, 'sale needs', 'sales need')} a look.</b> ${esc(kinds.join(', '))}. They are marked in the ledger below; use Edit on the row, or set the service's COGS on the COGS page.</p>`;
    }

    // provider pay slips
    html += '<div class="vg-pl-slips">';
    if (!sums.length) html += `<div class="vg-card"><p class="vg-note">No sales for ${esc(monthName(month))} yet. Sales appear here as they close in Mangomint.</p></div>`;
    for (const g of sums) {
      const noRate = g.rate == null;
      const chip = g.payout
        ? `<span class="vg-chip vg-chip-ok">${g.payout.note ? 'Paid' : 'Paid ' + esc(stamp(g.payout.paid_at).split(',')[0])}</span>`
        : `<span class="vg-chip${isNow ? '' : ' vg-chip-warn'}">${isNow ? 'So far this month' : 'Not paid yet'}</span>`;
      const drift = g.payout && Math.abs(+g.payout.amount - g.pay) > 0.005;
      html += `<article class="vg-card vg-pl-slip">
        <div class="vg-pl-slip-top"><h3 class="vg-h3">${esc(g.provider)}</h3>${chip}</div>
        <p class="vg-big">${usd(g.pay)}</p>
        <p class="vg-k">Estimated pay for ${esc(monthName(month))}</p>
        <dl class="vg-pl-sum">
          <div><dt>Net revenue</dt><dd>${usd(g.net)}</dd></div>
          <div><dt>${noRate ? '<span class="vg-neg">No commission rate set</span>' : '× ' + pct(g.rate) + ' commission'}</dt><dd>${usd(g.commission)}</dd></div>
          <div><dt>+ Tips</dt><dd>${usd(g.tips)}</dd></div>
          ${g.adjs.map((a) => `<div><dt>${a.amount < 0 ? '−' : '+'} ${esc(a.label)}</dt><dd>${usd(Math.abs(a.amount))}</dd></div>`).join('')}
          <div class="vg-pl-sum-total"><dt>Pay</dt><dd>${usd(g.pay)}</dd></div>
        </dl>
        <p class="vg-note">${plural(g.rows, 'sale', 'sales')}${g.flags ? ` · <span class="vg-pl-warn">${g.flags} to check</span>` : ''}${g.payout && g.payout.note ? ' · ' + esc(g.payout.note) : ''}</p>
        ${drift ? `<p class="vg-note vg-pl-warn">Marked paid at ${usd(+g.payout.amount)}. The calculation now says ${usd(g.pay)}.</p>` : ''}
        ${g.payout
          ? `<button type="button" class="vg-link" data-pl-act="unpaid" data-provider="${esc(g.provider)}">Mark as not paid</button>`
          : `<button type="button" class="vg-link vg-pl-primary" data-pl-act="paid" data-provider="${esc(g.provider)}" data-amount="${g.pay}">Mark ${usd(g.pay)} as paid</button>`}
      </article>`;
    }
    html += '</div>';

    // Relay check and where the month's money went
    const house = counted.filter((r) => r.house);
    const collected = r2(counted.reduce((a, r) => a + r.paid, 0)), tips = r2(counted.reduce((a, r) => a + r.tip, 0)), tax = r2(counted.reduce((a, r) => a + r.tax, 0));
    const cogs = r2(counted.reduce((a, r) => a + (r.cogs || 0), 0));
    const commission = r2(sums.reduce((a, g) => a + g.commission, 0)), adj = r2(sums.reduce((a, g) => a + g.adj, 0));
    const left = r2(collected - tips - tax - cogs - commission - adj);
    const cover = acct ? r2(+acct.available - owedTotal) : null;
    const share = acct && owedTotal > 0 ? Math.min(1, +acct.available / owedTotal) : 1;
    html += `<div class="vg-two">
      <section class="vg-card vg-pl-relay">
        <h3 class="vg-h3">Is there enough in the Providers account?</h3>
        ${acct ? `
          <div class="vg-pl-pair">
            <div><p class="vg-k">In the Relay Providers account</p><p class="vg-big">${usd(+acct.available)}</p></div>
            <div><p class="vg-k">Still to pay providers</p><p class="vg-big">${usd(owedTotal)}</p></div>
          </div>
          <span class="vg-meter ${cover >= 0 ? 'vg-meter-hit' : 'vg-pl-meter-short'}" role="img" aria-label="${Math.round(share * 100)}% of what is owed is covered"><span style="width:${Math.round(share * 100)}%"></span></span>
          <p class="vg-pl-verdict ${cover >= 0 ? 'vg-pos' : 'vg-neg'}">${owedTotal <= 0 ? 'Nothing is owed right now.' : cover >= 0 ? `Covered, with ${usd(cover)} to spare.` : `Short by ${usd(-cover)}. Move money into Providers before paying.`}</p>
          ${owed.length ? `<ul class="vg-pl-owed">${owed.map((o) => `<li><span>${esc(o.provider)} <small>${esc(monthName(o.month))}</small></span><b>${usd(o.pay)}</b></li>`).join('')}</ul>` : ''}
          <p class="vg-note">Balance copied from Relay ${esc(stamp(acct.synced_at))}. "Still to pay" is every provider and month not marked as paid, including this month so far.</p>`
        : '<p class="vg-note">The Relay Providers account was not found in the bank copy. Check the Relay Banking pages.</p>'}
      </section>
      <section class="vg-card">
        <h3 class="vg-h3">Where ${esc(monthName(month))}'s money goes</h3>
        <dl class="vg-pl-sum vg-pl-flow">
          <div><dt>Collected from clients</dt><dd>${usd(collected)}</dd></div>
          <div><dt>− Tips, passed to providers</dt><dd>${usd(tips)}</dd></div>
          <div><dt>− Sales tax</dt><dd>${usd(tax)}</dd></div>
          <div><dt>− Estimated COGS</dt><dd>${usd(cogs)}</dd></div>
          <div><dt>− Provider commission</dt><dd>${usd(commission)}</dd></div>
          ${Math.abs(adj) > 0.004 ? `<div><dt>− Adjustments</dt><dd>${usd(adj)}</dd></div>` : ''}
          <div class="vg-pl-sum-total"><dt>Left for Vivid</dt><dd>${usd(left)}</dd></div>
        </dl>
        <p class="vg-note">${plural(counted.length, 'sale line', 'sale lines')}${house.length ? `, ${house.length} of them membership dues or other money that stays with Vivid` : ''}. COGS is only as complete as the COGS page.</p>
      </section>
    </div>`;

    // the ledger itself
    const people = [...new Set(mine.map((r) => r.provider))].sort((a, b) => (a === HOUSE) - (b === HOUSE) || a.localeCompare(b));
    if (st.who !== 'all' && !people.includes(st.who)) st.who = 'all';
    const list = mine.filter((r) => st.who === 'all' || r.provider === st.who);
    const T = (f) => r2(list.filter((r) => !r.excluded).reduce((a, r) => a + f(r), 0));
    const payOf = (r) => (r.house || r.excluded ? null : r.net * (rateFor(r.provider, month) || 0) / 100 + r.tip);
    html += `<section class="vg-card">
      <div class="vg-row"><h3 class="vg-h3">Every sale in ${esc(monthName(month))}</h3><p class="vg-meta" data-pl-save>${esc(st.saveNote)}</p></div>
      <div class="vg-pl-filter" role="group" aria-label="Provider">
        <button type="button" data-pl-who="all" aria-pressed="${st.who === 'all'}">Everyone <small>${mine.length}</small></button>
        ${people.map((p) => `<button type="button" data-pl-who="${esc(p)}" aria-pressed="${st.who === p}">${esc(p)} <small>${mine.filter((r) => r.provider === p).length}</small></button>`).join('')}
      </div>
      <div class="vg-scroll vg-pl-scroll"><table class="vg-table vg-pl-table">
        <thead><tr><th>Sale</th><th>Client</th><th>Provider</th><th>Service and method</th><th>Paid</th><th>Tip</th><th>Tax</th><th>COGS</th><th>Net<br>revenue</th><th>Provider<br>pay</th><th><span class="vg-pl-sr">Edit</span></th></tr></thead>
        <tbody>${list.length ? list.map((r) => ledgerRow(r, payOf(r))).join('') : `<tr><td colspan="11" class="vg-pl-empty">No sales to show.</td></tr>`}</tbody>
        ${list.length ? `<tfoot><tr><th colspan="4">Total${st.who === 'all' ? '' : ' for ' + esc(st.who)}</th><td>${usd(T((r) => r.paid))}</td><td>${usd(T((r) => r.tip))}</td><td>${usd(T((r) => r.tax))}</td><td>${usd(T((r) => r.cogs || 0))}</td><td>${usd(T((r) => r.net))}</td><td>${usd(T((r) => payOf(r) || 0))}</td><td></td></tr></tfoot>` : ''}
      </table></div>
      <p class="vg-note vg-wk-note">Net revenue is what was paid, minus tip, tax and COGS. Member, package and Groupon visits earn a flat credit instead. Provider pay is net revenue times the commission rate, plus the tip. Mangomint does not send the payment method, so it is guessed from the sale; use Edit to set it.</p>
    </section>`;

    // adjustments
    const adjs = (d.adjustments || []).filter((a) => a.pay_month === month);
    const names = [...new Set([...(d.staff || []), ...sums.map((g) => g.provider)])].filter((p) => p !== HOUSE && p !== 'Unassigned').sort();
    html += `<section class="vg-card">
      <h3 class="vg-h3">Adjustments for ${esc(monthName(month))}</h3>
      <p class="vg-note">Pay outside the sales, such as an event fee or a correction. Use a minus sign to take money off.</p>
      ${adjs.length ? `<ul class="vg-pl-owed vg-pl-adjs">${adjs.map((a) => `<li><span>${esc(a.provider)} <small>${esc(a.label)}</small></span><b>${usd(+a.amount)}</b><button type="button" class="vg-pl-x" data-pl-act="del-adj" data-id="${a.id}" aria-label="Remove ${esc(a.label)}">Remove</button></li>`).join('')}</ul>` : ''}
      <form class="vg-pl-inline" data-pl-form="adj">
        <label class="vg-pl-field"><span>Provider</span><select name="provider" required>${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>
        <label class="vg-pl-field vg-pl-grow"><span>What it is for</span><input name="label" maxlength="120" required placeholder="Event fee"></label>
        <label class="vg-pl-field"><span>Amount</span><input name="amount" inputmode="decimal" required placeholder="0.00" class="vg-pl-num"></label>
        <button type="submit" class="vg-link">Add adjustment</button>
      </form>
    </section>`;
    return html;
  }

  function ledgerRow(r, pay) {
    const tags = (r.source === 'sheet' ? '<span class="vg-pl-tag">From your sheet</span>' : '') + (r.edited ? '<span class="vg-pl-tag vg-pl-tag-edit">Edited</span>' : '')
      + r.flags.map((f) => `<span class="vg-pl-tag vg-pl-tag-warn">${esc(f)}</span>`).join('');
    const main = `<tr class="${r.excluded ? 'vg-pl-out' : ''}${r.flags.length ? ' vg-pl-flagged' : ''}">
      <td><b>#${esc(r.num)}</b><small>${esc(dayLabel(r.date))}</small></td>
      <td>${esc(r.client) || '—'}</td>
      <td>${esc(r.provider)}</td>
      <td class="vg-pl-svc"><span>${esc(r.service)}</span><small>${esc(r.methodLabel)}${r.note ? ' · ' + esc(r.note) : ''}</small>${tags ? `<div class="vg-pl-tags">${tags}</div>` : ''}</td>
      <td>${usdOrDash(r.paid)}</td><td>${usdOrDash(r.tip)}</td><td>${usdOrDash(r.tax)}</td>
      <td>${r.cogs == null ? '<span class="vg-pl-zero">—</span>' : usd(r.cogs)}${r.cogsNote && r.cogsNote !== '?' ? `<small>${esc(r.cogsNote)}</small>` : ''}</td>
      <td title="${esc(r.how)}"><b>${r.excluded ? '—' : usd(r.net)}</b>${r.flat && !r.excluded ? '<small>flat credit</small>' : ''}</td>
      <td>${pay == null ? `<small>${r.excluded ? 'not counted' : 'stays with Vivid'}</small>` : usd(pay)}</td>
      <td><button type="button" class="vg-pl-edit" data-pl-act="edit" data-key="${esc(r.key)}" aria-expanded="${st.editing === r.key}">${st.editing === r.key ? 'Close' : 'Edit'}</button></td>
    </tr>`;
    if (st.editing !== r.key) return main;
    const e = (st.data.edits || {})[r.key] || {};
    const names = [...new Set([...(st.data.staff || []), r.provider, HOUSE])].filter((n) => n !== 'Unassigned').sort((a, b) => (a === HOUSE) - (b === HOUSE) || a.localeCompare(b));
    return main + `<tr class="vg-pl-editor"><td colspan="11"><form data-pl-form="edit" data-key="${esc(r.key)}">
      <p class="vg-note"><b>Sale #${esc(r.num)}, ${esc(r.service)}.</b> ${esc(r.how)}. Leave a box empty to use the automatic value.</p>
      <div class="vg-pl-inline">
        ${r.source === 'live' ? `<label class="vg-pl-field"><span>Method</span><select name="method"><option value="">Automatic (${esc(METHODS[r.auto])})</option>${SERVICE_METHODS.map((m) => `<option value="${m}"${e.method === m ? ' selected' : ''}>${esc(METHODS[m])}</option>`).join('')}</select></label>` : ''}
        <label class="vg-pl-field"><span>COGS for this sale</span><input name="cogs" inputmode="decimal" class="vg-pl-num" value="${e.cogs != null ? esc(e.cogs) : ''}" placeholder="${r.cogs == null || e.cogs != null ? 'not set' : r2(r.cogs)}"></label>
        <label class="vg-pl-field"><span>Net revenue, typed by hand</span><input name="net" inputmode="decimal" class="vg-pl-num" value="${e.net != null ? esc(e.net) : ''}" placeholder="automatic"></label>
        <label class="vg-pl-field"><span>Provider</span><select name="provider"><option value="">As on the sale</option>${names.map((n) => `<option${e.provider === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <label class="vg-pl-field vg-pl-grow"><span>Note</span><input name="note" maxlength="300" value="${esc(e.note || '')}" placeholder="Why it was changed"></label>
      </div>
      <div class="vg-pl-actions">
        <button type="submit" class="vg-link vg-pl-primary">Save changes</button>
        ${r.edited ? '<button type="button" class="vg-link" data-pl-act="reset" data-key="' + esc(r.key) + '">Back to automatic</button>' : ''}
        <button type="button" class="vg-link" data-pl-act="edit" data-key="${esc(r.key)}">Cancel</button>
      </div>
    </form></td></tr>`;
  }

  // ----- COGS and commissions -----
  function cogsPage() {
    const d = st.data, c = cfg(), now = String(d.today).slice(0, 7);
    // every service or product seen on a sale or on the books, plus any already given a cost
    const seen = new Map();
    for (const s of d.live || []) for (const l of s.lines || []) {
      if (!l.name || l.type === 'membership' || /gift/.test(l.type || '')) continue;
      const x = seen.get(l.name) || { name: l.name, type: l.type === 'product' ? 'Product' : l.type === 'package' ? 'Package' : 'Service', n: 0 };
      x.n++; seen.set(l.name, x);
    }
    for (const n of d.booked_services || []) if (!seen.has(n)) seen.set(n, { name: n, type: 'Service', n: 0, booked: true });
    for (const n of Object.keys(c.services)) if (!seen.has(n)) seen.set(n, { name: n, type: 'Service', n: 0 });
    const needs = (x) => { const s = c.services[x.name] || {}; return s.cogs == null && s.flat == null; };
    const svcs = [...seen.values()].sort((a, b) => needs(b) - needs(a) || b.n - a.n || a.name.localeCompare(b.name));
    const missing = svcs.filter(needs).length;

    const provs = [...new Set([...Object.keys(c.commissions), ...(d.staff || [])])].sort((a, b) => ((d.staff || []).includes(b) - (d.staff || []).includes(a)) || a.localeCompare(b));
    const monthOpts = (sel) => { const out = []; for (let i = -6; i <= 18; i++) { const m = addMonths(now, i); out.push(`<option value="${m}"${m === sel ? ' selected' : ''}>${esc(monthName(m, true))}</option>`); } if (sel && !out.some((o) => o.includes(`"${sel}"`))) out.unshift(`<option value="${sel}" selected>${esc(monthName(sel, true))}</option>`); return out.join(''); };

    let html = `<p class="vg-meta vg-pl-savebar" data-pl-save>${esc(st.saveNote || 'Changes save as you make them and apply to every month not typed in from a sheet.')}</p>`;

    html += `<section class="vg-card">
      <h3 class="vg-h3">Commission rates</h3>
      <p class="vg-note">The share of net revenue each provider is paid, after COGS, tax and tips come off. A change applies from the first of its month onward, so past months keep the rate they were paid at.</p>
      <div class="vg-pl-rates">`;
    for (const p of provs) {
      const list = (c.commissions[p] || []).slice().sort((a, b) => (a.from < b.from ? -1 : 1));
      const cur = rateFor(p, now);
      html += `<article class="vg-pl-rate">
        <div class="vg-pl-slip-top"><h4 class="vg-h3">${esc(p)}</h4><span class="vg-chip${cur == null ? ' vg-chip-warn' : ''}">${cur == null ? 'No rate yet' : pct(cur) + ' now'}</span></div>
        <table class="vg-pl-ratelist"><tbody>
          ${list.map((r, i) => `<tr><td><label><span class="vg-pl-sr">Starting month</span><select data-pl-rate="from" data-provider="${esc(p)}" data-i="${i}">${monthOpts(r.from)}</select></label></td>
            <td><label class="vg-pl-pct"><span class="vg-pl-sr">Commission percent</span><input data-pl-rate="pct" data-provider="${esc(p)}" data-i="${i}" inputmode="decimal" class="vg-pl-num" value="${esc(r.pct)}"><i>%</i></label></td>
            <td><button type="button" class="vg-pl-x" data-pl-act="del-rate" data-provider="${esc(p)}" data-i="${i}" aria-label="Remove this rate">Remove</button></td></tr>`).join('')}
        </tbody></table>
        <button type="button" class="vg-link" data-pl-act="add-rate" data-provider="${esc(p)}">${list.length ? 'Add a rate change' : 'Set a rate'}</button>
      </article>`;
    }
    html += `</div>
      <form class="vg-pl-inline" data-pl-form="provider">
        <label class="vg-pl-field vg-pl-grow"><span>Add a provider not listed</span><input name="name" maxlength="80" placeholder="Name exactly as it appears in Mangomint" required></label>
        <button type="submit" class="vg-link">Add provider</button>
      </form>
    </section>`;

    const cr = c.credits;
    const credit = (key, label, help, unit) => `<label class="vg-pl-credit"><span>${label}</span><span class="vg-pl-unit ${unit === '%' ? 'vg-pl-unit-after' : ''}"><i>${unit}</i><input data-pl-credit="${key}" inputmode="decimal" class="vg-pl-num" value="${esc(cr[key])}"></span><small>${help}</small></label>`;
    html += `<section class="vg-card">
      <h3 class="vg-h3">Flat credits</h3>
      <p class="vg-note">Some visits are not paid for at the visit, or are paid through someone else. For these the provider's net revenue is a set amount instead of what was collected.</p>
      <div class="vg-pl-credits">
        ${credit('membership_visit', 'Member visit', 'A Glow visit by a member, whatever was charged that day.', '$')}
        ${credit('package_visit', 'Package visit', 'A visit taken from a package bought earlier.', '$')}
        ${credit('groupon', 'Groupon visit', 'Set on the sale with Edit, since Mangomint does not say it was Groupon.', '$')}
        ${credit('package_purchase_pct', 'Package purchase', 'Share of the package price credited when a package is sold.', '%')}
        ${credit('product_cogs_pct', 'Retail product COGS', 'Used for a product with no COGS set below.', '%')}
      </div>
    </section>`;

    html += `<section class="vg-card">
      <div class="vg-row"><h3 class="vg-h3">COGS by service</h3><p class="vg-meta">${missing ? `<span class="vg-pl-warn">${plural(missing, 'service has', 'services have')} no COGS yet</span>` : 'Every service has a COGS'}</p></div>
      <p class="vg-note">COGS is the cost of product used in one treatment. It comes off a card or cash sale before commission. A flat credit, if you set one, replaces the calculation for that service: the provider's net revenue is that amount every time.</p>
      <div class="vg-scroll"><table class="vg-table vg-pl-cogs">
        <thead><tr><th>Service</th><th>Type</th><th>Sold</th><th>COGS</th><th>Flat credit</th></tr></thead>
        <tbody>${svcs.map((x) => { const s = c.services[x.name] || {}; return `<tr class="${needs(x) ? 'vg-pl-flagged' : ''}">
          <td class="vg-pl-svc"><span>${esc(x.name)}</span>${needs(x) ? '<div class="vg-pl-tags"><span class="vg-pl-tag vg-pl-tag-warn">COGS not set</span></div>' : ''}</td>
          <td>${x.type}</td><td>${x.n || '<span class="vg-pl-zero">—</span>'}</td>
          <td><label class="vg-pl-unit"><span class="vg-pl-sr">COGS for ${esc(x.name)}</span><i>$</i><input data-pl-svc="cogs" data-name="${esc(x.name)}" inputmode="decimal" class="vg-pl-num" value="${s.cogs != null ? esc(s.cogs) : ''}" placeholder="not set"></label></td>
          <td><label class="vg-pl-unit"><span class="vg-pl-sr">Flat credit for ${esc(x.name)}</span><i>$</i><input data-pl-svc="flat" data-name="${esc(x.name)}" inputmode="decimal" class="vg-pl-num" value="${s.flat != null ? esc(s.flat) : ''}" placeholder="none"></label></td>
        </tr>`; }).join('')}</tbody>
      </table></div>
      <form class="vg-pl-inline" data-pl-form="service">
        <label class="vg-pl-field vg-pl-grow"><span>Add a service before it is sold</span><input name="name" maxlength="120" placeholder="Name exactly as it appears in Mangomint" required></label>
        <label class="vg-pl-field"><span>COGS</span><input name="cogs" inputmode="decimal" class="vg-pl-num" placeholder="0.00" required></label>
        <button type="submit" class="vg-link">Add service</button>
      </form>
      <p class="vg-note vg-wk-note">New services appear here the first time they are booked or sold. To change the COGS of one sale only, use Edit on that sale in Pay Calculations.</p>
    </section>`;
    return html;
  }

  let saveTimer = null;
  function saveConfigSoon(redraw) {
    clearTimeout(saveTimer);
    st.saveNote = 'Saving…'; noteOnly();
    saveTimer = setTimeout(() => save({ action: 'save_config', config: cfg() }, { redraw: !!redraw }), redraw ? 0 : 700);
  }

  // ---------- events ----------
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-pl-month], [data-pl-who], [data-pl-act]');
    if (!b || !st.data && !b.dataset.plAct) return;
    if (b.dataset.plMonth) { st.month = b.dataset.plMonth; st.editing = null; st.who = 'all'; draw(); return; }
    if (b.dataset.plWho) { st.who = b.dataset.plWho; st.editing = null; draw(); return; }
    const a = b.dataset.plAct, c = st.data ? cfg() : null, p = b.dataset.provider;
    if (a === 'reload') load();
    else if (a === 'edit') { st.editing = st.editing === b.dataset.key ? null : b.dataset.key; draw(); }
    else if (a === 'reset') save({ action: 'clear_edit', key: b.dataset.key }, { close: true });
    else if (a === 'paid') { if (window.confirm(`Mark ${p} as paid ${usd(+b.dataset.amount)} for ${monthName(st.month)}?`)) save({ action: 'set_paid', pay_month: st.month, provider: p, amount: +b.dataset.amount }); }
    else if (a === 'unpaid') save({ action: 'unset_paid', pay_month: st.month, provider: p });
    else if (a === 'del-adj') save({ action: 'delete_adjustment', id: +b.dataset.id });
    else if (a === 'add-rate') {
      const list = (c.commissions[p] = c.commissions[p] || []);
      const last = list.slice().sort((x, y) => (x.from < y.from ? -1 : 1)).pop();
      const now = String(st.data.today).slice(0, 7);
      list.push({ from: last && last.from >= now ? addMonths(last.from, 1) : now, pct: last ? +last.pct : 40 });
      saveConfigSoon(true);
    } else if (a === 'del-rate') {
      const list = (c.commissions[p] || []).slice().sort((x, y) => (x.from < y.from ? -1 : 1));
      list.splice(+b.dataset.i, 1); c.commissions[p] = list;
      saveConfigSoon(true);
    }
  });
  document.addEventListener('change', (ev) => {
    const t = ev.target;
    if (!st.data || !t.dataset) return;
    const c = cfg();
    if (t.dataset.plRate) {
      const p = t.dataset.provider, list = (c.commissions[p] || []).slice().sort((x, y) => (x.from < y.from ? -1 : 1)), row = list[+t.dataset.i];
      if (!row) return;
      if (t.dataset.plRate === 'from') row.from = t.value;
      else { const v = numOrNull(t.value); if (v == null || v < 0 || v > 100) { t.classList.add('vg-pl-bad'); return; } t.classList.remove('vg-pl-bad'); row.pct = v; }
      c.commissions[p] = list;
      saveConfigSoon(t.dataset.plRate === 'from');
    } else if (t.dataset.plCredit) {
      const v = numOrNull(t.value);
      if (v == null || v < 0) { t.classList.add('vg-pl-bad'); return; }
      t.classList.remove('vg-pl-bad'); c.credits[t.dataset.plCredit] = v; saveConfigSoon(false);
    } else if (t.dataset.plSvc) {
      const v = numOrNull(t.value), name = t.dataset.name;
      if (t.value.trim() !== '' && (v == null || v < 0)) { t.classList.add('vg-pl-bad'); return; }
      t.classList.remove('vg-pl-bad');
      const s = (c.services[name] = c.services[name] || {});
      if (v == null) delete s[t.dataset.plSvc]; else s[t.dataset.plSvc] = v;
      saveConfigSoon(false);
    }
  });
  document.addEventListener('submit', (ev) => {
    const f = ev.target.closest('[data-pl-form]');
    if (!f) return;
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(f).entries()), kind = f.dataset.plForm;
    if (kind === 'unlock') { const code = String(v.code || '').trim(); if (!code) return; keepOwner(code); st.lockTried = true; st.lockError = ''; st.status = 'loading'; load(); }
    else if (kind === 'adj') { const amount = numOrNull(v.amount); if (amount == null || amount === 0) { f.elements.amount.classList.add('vg-pl-bad'); return; } save({ action: 'add_adjustment', pay_month: st.month, provider: v.provider, label: v.label, amount }); }
    else if (kind === 'edit') {
      const cogs = numOrNull(v.cogs), net = numOrNull(v.net);
      let bad = false;
      for (const [k, n] of [['cogs', cogs], ['net', net]]) { const wrong = String(v[k] || '').trim() !== '' && n == null; f.elements[k].classList.toggle('vg-pl-bad', wrong); bad = bad || wrong; }
      if (bad) return;
      save({ action: 'save_edit', key: f.dataset.key, method: v.method || null, cogs, net, provider: v.provider || null, note: v.note || null }, { close: true });
    } else if (kind === 'provider') { const c = cfg(), n = String(v.name).trim(); if (!n) return; c.commissions[n] = c.commissions[n] || []; saveConfigSoon(true); }
    else if (kind === 'service') { const c = cfg(), n = String(v.name).trim(), cogs = numOrNull(v.cogs); if (!n || cogs == null || cogs < 0) { f.elements.cogs.classList.add('vg-pl-bad'); return; } c.services[n] = Object.assign(c.services[n] || {}, { cogs }); saveConfigSoon(true); }
  });

  // the site calls these whenever one of the two pages is shown, the window is resized, or its own five-minute refresh runs
  function onShow() {
    if (st.status === 'idle' || st.status === 'error') { load(); return; }
    if (st.status === 'ok' && Date.now() - st.loadedAt > STALE_MS && !st.editing) { draw(true); load(true); return; }
    draw(st.status === 'ok');
  }
  if (window.dash) { dash.draw('ledger-pay', onShow); dash.draw('ledger-cogs', onShow); }
  // signing out of the site also locks the ledger
  document.addEventListener('DOMContentLoaded', () => {
    const out = document.getElementById('signout');
    if (out) out.addEventListener('click', () => { forgetOwner(); Object.assign(st, { status: 'idle', data: null, editing: null, saveNote: '', lockError: '' }); });
  });
  window.VG_LEDGER = { rows: () => allRows(), summarise, state: st }; // for checking the numbers from the console
})();
