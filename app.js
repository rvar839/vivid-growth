(() => {
  // Fixed goals the team chose. Change them here and every figure, line and sentence follows.
  const goalOf = (k, fallback) => { const g = (window.VG_GOALS || {})[k]; return g && g.target != null ? +g.target : fallback; };
  const GOAL_MEMBERS = () => goalOf('members', 150);
  const GOAL_CONV = () => goalOf('conversion', 40); // percent of new clients who join a membership or package

  const parseMonth = d3.utcParse('%Y-%m-%d');
  const mon = d3.utcFormat('%b');
  const monthYear = d3.utcFormat('%B %Y');
  const money = d3.format('$,.0f');
  const int = d3.format(',.0f');
  const thousands = (v) => (Math.abs(v) < 1000 ? money(v) : '$' + d3.format(',.1~f')(v / 1000) + 'k'); // $800, $1.2k, $40k
  const STREAMS = [
    ['revenue_services', 'Services'],
    ['revenue_products', 'Products'],
    ['revenue_memberships', 'Memberships'],
    ['revenue_packages', 'Packages'],
    ['revenue_giftcards', 'Gift cards'],
  ];
  const MUTED = 'var(--cds-chart-muted)';
  const NEW_PATIENTS_AXIS = 30; // the most new patients expected in a month; the chart's scale runs to here, and grows by itself if a month beats it
  const MIN_VISITS_TO_RANK = 30; // below this many tracked visits, lever values are noise and are not shown
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const ROOMS = { count: 3, open: 9, close: 18, days: [0, 1, 2, 3, 4, 5, 6] }; // treatment rooms and opening hours (9am to 6pm; days 0 = Sunday to 6 = Saturday): the room time that utilization is measured against
  const UTIL_FOCUS = { dow: 6, suggestion: 'Open up someone on Saturdays consistently, as these are popular rebook times.' }; // while set, Biggest Utilization Opportunities shows this one item only; set to null for the full ranked list
  const GOAL_UTILIZATION = () => goalOf('utilization', 70); // percent of open room time that should be booked; utilization should be above this
  const PROJECTION = { moderate: 10, conservative: 5 }; // percent a week: the two steadier cases drawn beside the current pace on the revenue projection
  const BANK_OWNER_MONEY = /schwab/i; // deposits from these senders are the owners moving their own money into the business, not client payments; the Mangomint vs Relay comparison leaves them out
  const BANK_PAYOUT = /vivid cent/i; // how Mangomint's card payouts are named when they arrive in Relay; any other deposit from outside is treated as cash or a check paid in

  // ---------- calculations (readers can open each one in Sources) ----------

  dash.calc('kpis', {
    title: 'Headline numbers',
    description: 'The latest month compared with the month before.',
    inputs: ['monthly'],
    fn: (monthly) => {
      if (!monthly.length) return [];
      const m = monthly[monthly.length - 1];
      const p = monthly[monthly.length - 2] || null; // no month before the first one
      const div = (a, b) => (b ? a / b : 0);
      const has = (r) => r && r.active_members != null;
      const joined = (r) => +r.new_to_membership + +r.new_to_package;
      const conv = (r) => div(joined(r), +r.new_clients) * 100;
      const rebook = (r) => div(+r.visits_rebooked, +r.visits) * 100;
      const revenue = (r) => +r.revenue_services + +r.revenue_products + +r.revenue_memberships + +r.revenue_packages + +r.revenue_giftcards;
      const g = window.VG_GOALS || {};
      const GOAL_MEMBERS = g.members && g.members.target != null ? +g.members.target : 150;
      const cancelled = +m.appts_cancelled || 0;
      return [{
        month_label: d3.utcFormat('%B %Y')(d3.utcParse('%Y-%m-%d')(m.month)),
        prev_month_label: p ? d3.utcFormat('%B')(d3.utcParse('%Y-%m-%d')(p.month)) : null,
        new_clients: +m.new_clients,
        new_clients_change: p ? +m.new_clients - +p.new_clients : null,
        joined: joined(m),
        conv_pct: Math.round(conv(m)),
        conv_change_pts: p ? Math.round(conv(m)) - Math.round(conv(p)) : null,
        members: has(m) ? +m.active_members : null,
        members_change: has(m) && has(p) ? +m.active_members - +p.active_members : null,
        members_to_goal: has(m) ? Math.max(0, GOAL_MEMBERS - +m.active_members) : null,
        rebook_pct: Math.round(rebook(m)),
        rebook_change_pts: p ? Math.round(rebook(m)) - Math.round(rebook(p)) : null,
        revenue: revenue(m),
        revenue_change_pct: p && revenue(p) ? Math.round((revenue(m) / revenue(p) - 1) * 100) : null,
        recurring_revenue: +m.revenue_memberships,
        avg_ticket: Math.round(div(+m.revenue_services + +m.revenue_products, +m.visits)),
        visits: +m.visits,
        membership_starts: +m.membership_starts,
        membership_cancels: +m.membership_cancels,
        cancel_pct: Math.round(div(cancelled, +m.visits + cancelled) * 100),
        online_pct: Math.round(div(+m.visits_booked_online || 0, +m.visits) * 100),
        discounts: Math.round(+m.discounts || 0),
      }];
    },
  });

  dash.calc('trend', {
    title: 'Monthly rates',
    description: 'New-client conversion and rebook rate for each month.',
    inputs: ['monthly'],
    fn: (monthly) => monthly.map((r) => ({
      month: r.month,
      conv_pct: +r.new_clients ? Math.round(((+r.new_to_membership + +r.new_to_package) / +r.new_clients) * 1000) / 10 : 0,
      rebook_pct: +r.visits ? Math.round((+r.visits_rebooked / +r.visits) * 1000) / 10 : 0,
    })),
  });

  dash.calc('provider_stats', {
    title: 'Provider scorecard',
    description: 'Rebook rate and new-client conversion for each provider over the last 90 days.',
    inputs: ['providers'],
    fn: (providers) => providers.map((p) => ({
      provider: p.provider,
      visits: +p.visits,
      revenue: +p.revenue,
      rebook_pct: +p.visits ? Math.round((+p.rebooked / +p.visits) * 100) : 0,
      new_clients: +p.new_clients,
      conv_pct: +p.new_clients ? Math.round((+p.new_converted / +p.new_clients) * 100) : 0,
    })).sort((a, b) => b.rebook_pct - a.rebook_pct),
  });

  dash.calc('pace', {
    title: 'Pace to the membership goal',
    description: 'When membership reaches 150 at the average net growth of the last three months, and at the 40% conversion goal.',
    inputs: ['monthly'],
    fn: (monthly) => {
      const m3 = monthly.slice(-3);
      if (!m3.length || m3[m3.length - 1].active_members == null) return [];
      const g = window.VG_GOALS || {};
      const GOAL_MEMBERS = g.members && g.members.target != null ? +g.members.target : 150;
      const GOAL_CONV = (g.conversion && g.conversion.target != null ? +g.conversion.target : 40) / 100;
      const sum = (k) => m3.reduce((a, r) => a + +r[k], 0);
      const last = m3[m3.length - 1];
      const net = (sum('membership_starts') - sum('membership_cancels')) / m3.length;
      const newPerMonth = sum('new_clients') / m3.length;
      const joined = sum('new_to_membership') + sum('new_to_package');
      const convRate = sum('new_clients') ? joined / sum('new_clients') : 0;
      const memberShare = joined ? sum('new_to_membership') / joined : 0; // share of joiners who pick a membership
      const netAtGoal = net + Math.max(0, newPerMonth * (GOAL_CONV - convRate)) * memberShare;
      const toGo = Math.max(0, GOAL_MEMBERS - +last.active_members);
      const eta = (perMonth) => {
        if (perMonth <= 0) return 'not at this pace';
        const d = d3.utcParse('%Y-%m-%d')(last.month);
        d.setUTCMonth(d.getUTCMonth() + Math.ceil(toGo / perMonth));
        return d3.utcFormat('%B %Y')(d);
      };
      const net1 = Math.round(net * 10) / 10;
      const sentence = toGo === 0 ? 'The membership goal has been reached.'
        : net <= 0
          ? `Membership is not growing yet (${net1 > 0 ? '+' : ''}${net1.toFixed(1)} net new members a month), so there is no arrival date for the goal.`
            + (netAtGoal > 0 ? ` Hitting the conversion goal would get there around ${eta(netAtGoal)}.` : ' The date appears once members start joining.')
          : `At ${net1.toFixed(1)} net new members a month, the goal arrives around ${eta(net)}.`
            + (netAtGoal > net ? ` At the conversion goal: ${eta(netAtGoal)}.` : '');
      return [{
        sentence,
        net_per_month: Math.round(net * 10) / 10,
        net_per_month_at_goal: Math.round(netAtGoal * 10) / 10,
        eta: eta(net),
        eta_at_goal: eta(netAtGoal),
      }];
    },
  });

  dash.calc('levers', {
    title: 'Growth levers, ranked',
    description: 'Estimated first-year revenue from each lever, using the last three months as the baseline. Estimates, not forecasts.',
    inputs: ['monthly', 'providers'],
    fn: (monthly, providers) => {
      const m3 = monthly.slice(-3);
      if (!m3.length || !providers.length) return [];
      const g = window.VG_GOALS || {};
      const GOAL_CONV = (g.conversion && g.conversion.target != null ? +g.conversion.target : 40) / 100; // conversion goal
      const ADD = 10;          // extra new patients a month in the "more new patients" lever
      const RAMP = 78;         // months of dues collected in year one when one member joins every month: 12+11+...+1
      const sum = (k) => m3.reduce((a, r) => a + +r[k], 0);
      const last = m3[m3.length - 1];
      const newPerMonth = sum('new_clients') / m3.length;
      const convRate = sum('new_clients') ? (sum('new_to_membership') + sum('new_to_package')) / sum('new_clients') : 0;
      const dues = +last.active_members ? +last.revenue_memberships / +last.active_members : 0;                             // average monthly dues per member
      const ticket = sum('visits') ? (sum('revenue_services') + sum('revenue_products')) / sum('visits') : 0;         // average spend per visit
      const extraJoiners = Math.max(0, newPerMonth * (GOAL_CONV - convRate));
      const pv = providers.map((p) => ({ name: p.provider, visits: +p.visits, rate: +p.visits ? +p.rebooked / +p.visits : 0 }));
      const top = pv.reduce((a, b) => (b.rate > a.rate ? b : a));
      const clinicRate = pv.reduce((a, p) => a + p.rate * p.visits, 0) / (pv.reduce((a, p) => a + p.visits, 0) || 1);
      // every provider closes half the gap to the best rebook rate; the providers source covers 90 days, so x4 for a year
      const extraVisits = pv.reduce((a, p) => a + (p.visits * (top.rate - p.rate)) / 2, 0) * 4;
      const cancels = sum('membership_cancels') / m3.length;
      const k = (v) => Math.round(v / 1000) * 1000;
      const d1 = (v) => Math.round(v * 10) / 10;
      const rows = [
        { lever: 'new_patients', name: 'Bring in more new patients', impact: k(ADD * 12 * ticket + ADD * convRate * dues * RAMP), add_per_month: ADD },
        { lever: 'rebook', name: 'Rebook before they leave', impact: k(extraVisits * ticket), extra_visits: Math.round(extraVisits), top_provider: top.name, top_pct: Math.round(top.rate * 100), clinic_pct: Math.round(clinicRate * 100) },
        { lever: 'conversion', name: 'Convert new clients to members', impact: dues ? k(extraJoiners * dues * RAMP) : null, extra_per_month: d1(extraJoiners), current_pct: Math.round(convRate * 100) },
        { lever: 'retention', name: 'Keep the members you have', impact: dues ? k((cancels / 2) * dues * RAMP) : null, cancels_per_month: d1(cancels), saved_per_month: d1(cancels / 2) },
      ].sort((a, b) => (b.impact ?? -1) - (a.impact ?? -1)); // a lever that cannot be valued yet (no member count) goes last
      const visits = sum('visits');
      return rows.map((r, i) => ({ ...r, rank: i + 1, visits, thin: visits < MIN_VISITS_TO_RANK }));
    },
  });

  dash.calc('scorecard', {
    title: 'Goal scorecard',
    description: 'Each goal against its target. Monthly totals are judged against the share of the month that has passed.',
    inputs: ['monthly'],
    fn: (monthly) => {
      const m = monthly[monthly.length - 1];
      if (!m) return [];
      const g = window.VG_GOALS || {};
      const t = (k) => (g[k] && g[k].target != null ? +g[k].target : null);
      const div = (a, b) => (b ? a / b : 0);
      const day = (s) => new Date(s + 'T00:00:00Z');
      const start = day(m.month), today = day(window.VG_TODAY || m.month);
      const daysInMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
      const elapsed = Math.min(1, Math.max(1, (today - start) / 864e5 + 1) / daysInMonth); // share of the month gone
      const grade = (ratio) => (ratio >= 1 ? 'on' : ratio >= 0.85 ? 'risk' : 'behind');
      const revenue = +m.revenue_services + +m.revenue_products + +m.revenue_memberships + +m.revenue_packages + +m.revenue_giftcards;
      const conv = div(+m.new_to_membership + +m.new_to_package, +m.new_clients) * 100;
      const rebook = div(+m.visits_rebooked, +m.visits) * 100;
      const cancelled = +m.appts_cancelled || 0;
      const cancelRate = div(cancelled, +m.visits + cancelled) * 100;
      // a running total (new patients, revenue) is on track when it keeps up with the share of the month gone
      const running = (key, label, actual, fmt) => {
        const target = t(key);
        return { key, label, fmt, actual, target, progress: target ? Math.min(1, actual / target) : null,
          status: target ? grade(actual / (target * elapsed)) : 'none' };
      };
      const rate = (key, label, actual, fmt, hasData) => {
        const target = t(key);
        return { key, label, fmt, actual: hasData ? actual : null, target, progress: target && hasData ? Math.min(1, actual / target) : null,
          status: !hasData ? 'wait' : target ? grade(actual / target) : 'none' };
      };
      // members: with a deadline, compare the recent net pace with the pace still needed
      const members = (() => {
        const target = t('members'), actual = m.active_members == null ? null : +m.active_members;
        const row = { key: 'members', label: 'Active members', fmt: 'int', actual, target, progress: target && actual != null ? Math.min(1, actual / target) : null, status: 'none' };
        if (actual == null) { row.status = 'wait'; return row; }
        if (target && actual >= target) { row.status = 'on'; return row; }
        const by = g.members && g.members.by ? day(g.members.by) : null;
        if (!target || !by) return row;
        const monthsLeft = Math.max(1, (by - today) / 864e5 / 30.4);
        const recent = monthly.slice(-3);
        const monthsSeen = recent.length - 1 + elapsed;
        const net = recent.reduce((a, r) => a + +r.membership_starts - +r.membership_cancels, 0) / monthsSeen;
        row.status = grade(net / ((target - actual) / monthsLeft));
        return row;
      })();
      // cancellations: lower is better
      const cancel = (() => {
        const target = t('cancel_rate'), seen = +m.visits + cancelled > 0;
        return { key: 'cancel_rate', label: 'Cancellations', fmt: 'pct', lower: true, actual: seen ? cancelRate : null, target,
          progress: null, status: !seen ? 'wait' : target == null ? 'none' : cancelRate <= target ? 'on' : cancelRate <= target * 1.15 ? 'risk' : 'behind' };
      })();
      return [
        running('new_patients', 'New patients', +m.new_clients, 'int'),
        rate('conversion', 'New clients who joined', conv, 'pct', +m.new_clients > 0),
        members,
        rate('rebook', 'Rebook rate', rebook, 'pct', +m.visits > 0),
        running('revenue', 'Revenue', revenue, 'money'),
        cancel,
      ];
    },
  });

  dash.calc('week', {
    title: 'This week against last week',
    description: 'The current week so far (Monday start) beside the full week before it.',
    inputs: ['weekly'],
    fn: (weekly) => {
      const w = weekly[weekly.length - 1];
      if (!w) return [];
      const p = weekly[weekly.length - 2] || null;
      const pct = (r) => (+r.visits ? Math.round((+r.visits_rebooked / +r.visits) * 100) : 0);
      return [{
        new_clients: +w.new_clients, last_new_clients: p ? +p.new_clients : null,
        joined: +w.joined, last_joined: p ? +p.joined : null,
        rebook_pct: pct(w), last_rebook_pct: p ? pct(p) : null,
        revenue: Math.round(+w.revenue), last_revenue: p ? Math.round(+p.revenue) : null,
        members_net: +w.membership_starts - +w.membership_cancels, last_members_net: p ? +p.membership_starts - +p.membership_cancels : null,
      }];
    },
  });

  dash.calc('rev_weeks', {
    title: 'Weekly revenue',
    description: 'Revenue for each week (Saturday to Friday) with its change from the week before.',
    inputs: ['weekly'],
    fn: (weekly) => weekly.map((w, i) => {
      const prev = i ? +weekly[i - 1].revenue : 0;
      return {
        report_date: w.report_date || w.week_end,
        revenue: +w.revenue,
        done: !!window.VG_TODAY && w.week_end < window.VG_TODAY,
        growth_pct: prev > 0 ? Math.round((+w.revenue / prev - 1) * 100) : null,
      };
    }),
  });
  dash.calc('rev_headline', {
    title: 'Weekly revenue headline',
    description: 'The last finished week, its change from the week before, and how many finished weeks reached the weekly revenue goal.',
    inputs: ['weekly'],
    fn: (weekly) => {
      const goal = +(((window.VG_GOALS || {}).weekly || {}).revenue ?? 20000);
      const done = weekly.filter((w) => !!window.VG_TODAY && w.week_end < window.VG_TODAY);
      const last = done[done.length - 1], prev = done[done.length - 2];
      if (!last) return [];
      return [{
        revenue: Math.round(+last.revenue),
        growth_pct: prev && +prev.revenue > 0 ? Math.round((+last.revenue / +prev.revenue - 1) * 100) : null,
        goal,
        weeks_at_goal: done.filter((w) => +w.revenue >= goal).length,
        weeks: done.length,
      }];
    },
  });

  // Mangomint against the bank: what was rung up each week beside the money that actually arrived in Relay.
  // Only weeks of live Mangomint data are compared; a week typed in by hand, or one tracking joined part-way through, is left out.
  const isClientDeposit = (r) => r.dir === 'in' && r.type !== 'card' && !BANK_OWNER_MONEY.test(r.name || ''); // a refund back onto a card is not revenue either
  dash.calc('rev_vs_bank', {
    title: 'Weekly revenue: Mangomint vs Relay',
    description: 'For each week (Saturday to Friday) since live Mangomint tracking began: the revenue Mangomint reported, and the deposits that reached the Relay accounts from outside the bank in the same seven days. Transfers from the owners and refunds onto cards are not counted as deposits.',
    inputs: ['weekly', 'relay_tx'],
    fn: (weekly, tx) => {
      const since = window.VG_SINCE || '';
      const cash = tx.filter(isClientDeposit);
      const round = (v) => Math.round(v * 100) / 100;
      return weekly.filter((w) => !w.entered_by_hand && w.week_start >= since).map((w) => {
        const got = cash.filter((r) => r.day >= w.week_start && r.day <= w.week_end);
        const mangomint = round(+w.revenue), bank = round(d3.sum(got, (r) => +r.amount));
        return {
          report_date: w.report_date || w.week_end, week_start: w.week_start, week_end: w.week_end,
          done: !!window.VG_TODAY && w.week_end < window.VG_TODAY,
          mangomint, bank, deposits: got.length, difference: round(bank - mangomint),
        };
      });
    },
  });

  // Why the two differ: each finished week's gap split into its causes, using the sale-by-sale check the server runs (bank_check).
  // gap = money that arrived for another week's sales (timing) - sales not paid by card + tips and tax - card fees + other deposits + whatever is left.
  dash.calc('rev_vs_bank_why', {
    title: 'Why Mangomint and Relay differ',
    description: 'Each finished week\'s gap between Mangomint revenue and Relay deposits, split into: sales rung up but not paid by card, card payouts that landed in a different week from the sale, tips and sales tax (deposited but not revenue), card processing fees (estimated), deposits that were not card payouts, and what is left unexplained.',
    inputs: ['rev_vs_bank', 'bank_check', 'relay_tx'],
    fn: (weeks, checks, tx) => {
      const byWeek = new Map(checks.map((c) => [c.week_start, c]));
      const paidIn = tx.filter((r) => isClientDeposit(r) && !BANK_PAYOUT.test(r.name || ''));
      return weeks.filter((w) => w.done && byWeek.has(w.week_start)).map((w) => {
        const c = byWeek.get(w.week_start);
        const landed = +c.card - +c.carry_out + +c.carry_in; // card sales whose payout fell inside this week, before fees
        const parts = {
          not_card: -(+c.not_card),
          timing: +c.carry_in - +c.carry_out,
          extras: +c.tips + +c.tax,
          fees: -(landed * +c.fee_pct) / 100,
          other_deposits: d3.sum(paidIn.filter((r) => r.day >= w.week_start && r.day <= w.week_end), (r) => +r.amount),
        };
        parts.unexplained = w.difference - d3.sum(Object.values(parts));
        return {
          report_date: w.report_date, week_start: w.week_start, week_end: w.week_end, mangomint: w.mangomint, bank: w.bank, difference: w.difference,
          ...parts, carry_in: +c.carry_in, carry_out: +c.carry_out, tips: +c.tips, tax: +c.tax, fee_pct: +c.fee_pct,
          sales: c.not_card_sales || [], methods_since: c.methods_since || null,
        };
      });
    },
  });

  // Where weekly revenue is heading: the typical week-over-week change so far, carried forward from the last finished week.
  function projection(weekly) {
    const goal = +(((window.VG_GOALS || {}).weekly || {}).revenue ?? 20000);
    const done = weekly.filter((w) => !!window.VG_TODAY && w.week_end < window.VG_TODAY);
    const last = done[done.length - 1];
    const changes = done.map((w, i) => (i && +done[i - 1].revenue > 0 ? +w.revenue / +done[i - 1].revenue - 1 : null)).filter((c) => c != null);
    if (!last || !(+last.revenue > 0) || !changes.length) return null;
    const base = +last.revenue, start = last.report_date || last.week_end;
    const cases = [
      { key: 'pace', label: 'Current pace', pct: d3.median(changes) * 100 },
      { key: 'moderate', label: 'Moderate', pct: PROJECTION.moderate },
      { key: 'conservative', label: 'Conservative', pct: PROJECTION.conservative },
    ];
    // weeks until revenue first reaches t when it grows pct percent every week (fractional), and the same in whole weeks
    const weeksExact = (t, pct) => (pct > 0 && t > base ? Math.log(t / base) / Math.log(1 + pct / 100) : null);
    const weeksTo = (t, pct) => { const n = weeksExact(t, pct); return n == null ? null : Math.ceil(n - 1e-9); };
    const dateIn = (n) => (n == null ? null : d3.utcDay.offset(parseMonth(start), n * 7));
    const targets = [0.25, 0.5, 0.75, 1].map((q) => goal * q).filter((t) => t > base); // each quarter of the weekly goal still ahead
    return { goal, base, start, done, changes, cases, weeksExact, weeksTo, dateIn, targets };
  }
  dash.calc('rev_projection', {
    title: 'Revenue growth rate',
    description: 'The typical week-over-week change in revenue: the median across finished weeks, with the smallest and largest change, beside the two steadier rates the projection also draws.',
    inputs: ['weekly'],
    fn: (weekly) => {
      const p = projection(weekly);
      if (!p) return [];
      const rate = (k) => p.cases.find((c) => c.key === k).pct;
      return [{
        revenue: Math.round(p.base),
        typical_pct: Math.round(rate('pace')),
        low_pct: Math.round(d3.min(p.changes) * 100),
        high_pct: Math.round(d3.max(p.changes) * 100),
        changes: p.changes.length,
        moderate_pct: rate('moderate'),
        conservative_pct: rate('conservative'),
        goal: p.goal,
      }];
    },
  });
  dash.calc('rev_milestones', {
    title: 'Revenue milestones',
    description: 'The week each weekly revenue benchmark would be reached if revenue kept growing at the current pace, at the moderate rate and at the conservative rate, compounding from the last finished week.',
    inputs: ['weekly'],
    fn: (weekly) => {
      const p = projection(weekly);
      if (!p) return [];
      const iso = d3.utcFormat('%Y-%m-%d');
      return p.targets.map((t) => {
        const row = { weekly_revenue: t };
        for (const c of p.cases) {
          const n = p.weeksTo(t, c.pct);
          row[c.key + '_weeks'] = n;
          row[c.key + '_week_reported'] = n == null ? null : iso(p.dateIn(n));
        }
        return row;
      });
    },
  });

  // Room utilization: booked visit time as a share of the time the rooms are open (ROOMS, at the top of this file).
  dash.calc('util_weeks', {
    title: 'Room utilization by week',
    description: 'For each week (Saturday to Friday), the hours of booked visits against the hours the treatment rooms are open. A visit whose length was not recorded is counted at the average length of the visits that have one.',
    inputs: ['weekly', 'util_days'],
    fn: (weekly, days) => {
      const today = window.VG_TODAY;
      const known = days.reduce((a, d) => ({ min: a.min + +d.minutes, n: a.n + (+d.visits - +d.untimed) }), { min: 0, n: 0 });
      const typical = known.n ? known.min / known.n : 60; // minutes for a visit of unknown length
      const perDay = ROOMS.count * (ROOMS.close - ROOMS.open) * 60;
      const iso = d3.utcFormat('%Y-%m-%d');
      return weekly.map((w) => {
        const done = !!today && w.week_end < today;
        const inWeek = days.filter((d) => d.day >= w.week_start && d.day <= w.week_end);
        // open days so far: the whole week once it is finished, up to today while it is running
        const open = d3.utcDay.range(parseMonth(w.week_start), d3.utcDay.offset(parseMonth(w.week_end), 1))
          .filter((d) => ROOMS.days.includes(d.getUTCDay()) && (!today || iso(d) <= today)).length;
        const minutes = d3.sum(inWeek, (d) => +d.minutes + +d.untimed * typical), openMinutes = open * perDay;
        return {
          report_date: w.report_date || w.week_end, done,
          visits: d3.sum(inWeek, (d) => +d.visits), estimated: d3.sum(inWeek, (d) => +d.untimed),
          booked_hours: Math.round(minutes / 6) / 10, open_hours: Math.round(openMinutes / 6) / 10,
          pct: openMinutes ? Math.round((minutes / openMinutes) * 1000) / 10 : null,
        };
      }).filter((r, i, all) => all.slice(0, i + 1).some((x) => x.visits > 0)); // start at the first week with a tracked visit
    },
  });
  dash.calc('util_opportunities', {
    title: 'Biggest utilization opportunities',
    description: 'Where the most room time goes unused, from finished days in the last 8 weeks (or since live tracking began): the emptiest days of the week, each provider’s lightest day among the weekdays they have seen clients on, and parts of a day with no visits at all. Provider schedules are not sent to the dashboard, so a provider’s days are inferred from their visits.',
    inputs: ['util_visits'],
    fn: (visits) => {
      const today = window.VG_TODAY;
      if (!today) return [];
      const iso = d3.utcFormat('%Y-%m-%d'), t = parseMonth(today);
      let start = d3.utcDay.offset(t, -56);
      if (window.VG_SINCE && window.VG_SINCE > iso(start)) start = parseMonth(window.VG_SINCE);
      const days = d3.utcDay.range(start, t).filter((d) => ROOMS.days.includes(d.getUTCDay())); // finished days only
      if (days.length < 7) return [];
      const rows = visits.filter((r) => r.day >= iso(start)).map((r) => ({ ...r, dow: parseMonth(r.day).getUTCDay() }));
      const occ = (dow) => days.filter((d) => d.getUTCDay() === dow).length;
      const timed = d3.sum(rows, (r) => +r.visits - +r.untimed), all = d3.sum(rows, (r) => +r.visits);
      const typical = timed ? d3.sum(rows, (r) => +r.minutes) / timed : 60;
      const hours = (list) => d3.sum(list, (r) => +r.minutes + +r.untimed * typical) / 60;
      const dayLen = ROOMS.close - ROOMS.open, one = (n, w) => `${d3.format(',.1~f')(n)} ${w}${n === 1 ? '' : 's'}`;
      const out = [];
      // the emptiest days of the week across all rooms
      const byDay = ROOMS.days.filter((dow) => occ(dow) > 0).map((dow) => {
        const list = rows.filter((r) => r.dow === dow), n = occ(dow);
        return { dow, n, booked: hours(list) / n, visits: d3.sum(list, (r) => +r.visits) / n };
      }).sort((a, b) => a.booked - b.booked || b.n - a.n);
      if (UTIL_FOCUS) { // one chosen focus for now, with that day's own numbers beside it
        const d = byDay.find((x) => x.dow === UTIL_FOCUS.dow);
        if (!d) return [];
        return [{ rank: 1, kind: 'day', where: DAY_NAMES[d.dow] + 's', open_hours: Math.round((ROOMS.count * dayLen - d.booked) * 10) / 10, of_hours: ROOMS.count * dayLen, unit: 'room-hours open a day',
          finding: `${one(Math.round(d.visits * 10) / 10, 'visit')} a day on average over the last ${one(d.n, DAY_NAMES[d.dow])}`, suggestion: UTIL_FOCUS.suggestion }];
      }
      for (const d of byDay.slice(0, 2)) {
        const open = ROOMS.count * dayLen - d.booked;
        out.push({ kind: 'day', where: DAY_NAMES[d.dow] + 's', open_hours: Math.round(open * 10) / 10, of_hours: ROOMS.count * dayLen, unit: 'room-hours open a day',
          finding: `${one(Math.round(d.visits * 10) / 10, 'visit')} a day on average over the last ${one(d.n, DAY_NAMES[d.dow])}`,
          suggestion: `Point new-client offers and rebooks at ${DAY_NAMES[d.dow]}s.` });
      }
      // each provider's lightest day, among the weekdays they have seen clients on
      const providers = [...new Set(rows.map((r) => r.provider).filter(Boolean))];
      const perProvider = providers.map((p) => {
        const mine = rows.filter((r) => r.provider === p);
        return [...new Set(mine.map((r) => r.dow))].filter((dow) => occ(dow) >= 2).map((dow) => {
          const list = mine.filter((r) => r.dow === dow), n = occ(dow);
          return { p, dow, n, worked: new Set(list.map((r) => r.day)).size, visits: d3.sum(list, (r) => +r.visits), booked: hours(list) / n };
        }).sort((a, b) => a.booked - b.booked)[0];
      }).filter(Boolean).sort((a, b) => a.booked - b.booked).slice(0, 3);
      for (const d of perProvider) {
        out.push({ kind: 'provider', where: `${d.p} on ${DAY_NAMES[d.dow]}s`, open_hours: Math.round((dayLen - d.booked) * 10) / 10, of_hours: dayLen, unit: 'hours open a day',
          finding: `Saw clients on ${d.worked} of the last ${one(d.n, DAY_NAMES[d.dow])}, ${one(d.visits, 'visit')} in all`,
          suggestion: `Fill ${d.p.split(' ')[0]}’s ${DAY_NAMES[d.dow]}s with rebooks and new-client slots.` });
      }
      // parts of a day with no visits at all; only once nearly every visit has a start time on record
      if (all && timed / all >= 0.9) {
        const parts = [['mornings', ROOMS.open, 12], ['middays', 12, 15], ['afternoons', 15, ROOMS.close]].filter((p) => p[2] > p[1]);
        const listed = new Set(byDay.slice(0, 2).map((d) => d.dow));
        const empty = [];
        for (const dow of ROOMS.days) for (const [name, from, to] of parts) {
          if (occ(dow) >= 2 && !listed.has(dow) && !rows.some((r) => r.dow === dow && r.hour != null && +r.hour >= from && +r.hour < to)) empty.push({ dow, name, len: to - from, n: occ(dow) });
        }
        for (const e of empty.sort((a, b) => b.n - a.n || b.len - a.len).slice(0, 2)) {
          out.push({ kind: 'part', where: `${DAY_NAMES[e.dow]} ${e.name}`, open_hours: ROOMS.count * e.len, of_hours: ROOMS.count * e.len, unit: 'room-hours open a day',
            finding: `No visits started then in the last ${one(e.n, DAY_NAMES[e.dow])}`,
            suggestion: `Open ${DAY_NAMES[e.dow]} ${e.name} to online booking and promote them.` });
        }
      }
      return out.map((r, i) => ({ rank: i + 1, ...r }));
    },
  });
  dash.calc('due_summary', {
    title: 'Clients due back',
    description: 'Clients seen in the last year, split by whether a next visit is booked and, if not, how long ago they were last in.',
    inputs: ['due_back'],
    fn: (rows) => {
      if (!rows.length) return [];
      const open = rows.filter((r) => !r.next_visit);
      return [{
        clients: rows.length, booked: rows.length - open.length, not_booked: open.length,
        last_7_days: open.filter((r) => +r.days_since <= 7).length,
        days_8_to_14: open.filter((r) => +r.days_since > 7 && +r.days_since <= 14).length,
        days_15_or_more: open.filter((r) => +r.days_since > 14).length,
      }];
    },
  });

  // ---------- small figures ----------

  const FORMATS = {
    int, money,
    pct: (v) => int(v) + '%',
    dec1: d3.format(',.1f'),
    text: (v) => String(v),
  };
  function cell(el) {
    const s = dash.data(el.dataset.source);
    if (s.status !== 'ok') return undefined;
    let row;
    if (el.dataset.where) {
      const i = el.dataset.where.indexOf('=');
      const key = el.dataset.where.slice(0, i), val = decodeURIComponent(el.dataset.where.slice(i + 1));
      row = s.data.find((r) => String(r[key]) === val);
    } else row = s.data[+el.dataset.row || 0];
    const v = row ? row[el.dataset.field] : undefined;
    return v === null ? undefined : v;
  }
  dash.draw('fig', (el) => {
    const v = cell(el);
    el.textContent = v === undefined ? '—' : (FORMATS[el.dataset.fmt] || FORMATS.int)(v);
  });
  dash.draw('delta', (el) => {
    const v = cell(el);
    el.classList.remove('vg-good', 'vg-bad');
    if (v === undefined) { el.textContent = '—'; return; }
    const unit = { pts: v === 1 || v === -1 ? ' pt' : ' pts', pct: '%' }[el.dataset.fmt] || '';
    el.textContent = (v > 0 ? '+' : v < 0 ? '−' : '') + int(Math.abs(v)) + unit;
    if (v) el.classList.add(v > 0 ? 'vg-good' : 'vg-bad'); // on this page every tracked number is better when higher
  });
  dash.draw('goal', (el) => {
    el.textContent = el.dataset.goal === 'members' ? int(GOAL_MEMBERS()) : GOAL_CONV() + '%';
  });
  dash.draw('member-goal-line', (el) => { // the headline goal at the top of the Members page
    const by = ((window.VG_GOALS || {}).members || {}).by_year;
    const b = (t) => { const n = document.createElement('b'); n.textContent = t; return n; };
    el.replaceChildren('Goal: ', b(int(GOAL_MEMBERS())), ' members', ...(by ? [' by ', b(String(by))] : []));
  });
  dash.draw('owner', (el) => { el.textContent = (window.VG_GOALS || {}).owner || 'Not assigned'; });

  const STATUS = { on: 'On track', risk: 'At risk', behind: 'Behind', none: 'No target set', wait: 'No data yet' };
  dash.draw('goal-rows', (el) => {
    const s = dash.data('scorecard');
    const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const show = (r, v) => (v == null ? '—' : r.fmt === 'pct' ? Math.round(v) + '%' : r.fmt === 'money' ? money(v) : int(v));
    // new patients, joining and revenue are judged weekly in the table above, so they are not repeated here
    const shown = (s.status === 'ok' ? s.data : []).filter((r) => ['members', 'rebook', 'cancel_rate'].includes(r.key));
    if (!shown.length) { el.textContent = s.status === 'ok' ? 'No data yet' : '—'; return; }
    el.replaceChildren(...shown.map((r) => {
      const row = node('div', 'vg-goal');
      row.dataset.status = r.status;
      row.append(node('div', 'vg-goal-name', r.label));
      row.append(node('div', 'vg-goal-now', show(r, r.actual)));
      row.append(node('div', 'vg-goal-target', r.target == null ? 'No target' : (r.lower ? 'Keep under ' : 'Goal ') + show(r, r.target)));
      const bar = node('div', 'vg-goal-bar');
      const fill = node('span');
      fill.style.width = (r.progress == null ? 0 : r.progress * 100) + '%';
      bar.append(fill);
      row.append(bar);
      row.append(node('div', 'vg-chip', STATUS[r.status]));
      return row;
    }));
  });

  // ---------- weekly KPI tables: one column per week (Saturday to Friday) ----------
  // Each KPI: how to work it out for a week, how to print it, and its benchmark.
  // how: 'above' = must be more than; 'min' = at least; 'max' = at most. Listed in order of impact.
  const pctOf = (a, b) => (+b ? (+a / +b) * 100 : null);
  const pctFmt = (v) => Math.round(v) + '%';
  const ALL_KPIS = [
    { key: 'revenue', label: 'Weekly Revenue', how: 'above', bench: 20000, basic: true, fmt: money, val: (w) => +w.revenue },
    { key: 'new_clients', label: 'New clients showed', how: 'min', bench: 3, basic: true, fmt: int, val: (w) => +w.new_clients },
    { key: 'onboarded', label: 'Memberships Onboarded', how: 'min', bench: 1, fmt: int, val: (w) => +w.membership_starts }, // every membership started that week, new client or not; packages are no longer counted here
    { key: 'rebook', label: 'Rebook rate', how: 'min', bench: 70, fmt: pctFmt, val: (w) => pctOf(w.visits_rebooked, w.visits) },
    { key: 'net_members', label: 'Net new members', how: 'min', bench: 3, fmt: (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + int(Math.abs(v)), val: (w) => +w.membership_starts - +w.membership_cancels },
    { key: 'visits', label: 'Completed visits', how: 'min', bench: 65, fmt: int, val: (w) => +w.visits },
    { key: 'avg_spend', label: 'Average spend per visit', how: 'min', bench: 300, fmt: money, val: (w) => (+w.visits ? +w.revenue_visits / +w.visits : null) },
    { key: 'next_week_booked', label: 'Next week\'s booked visits', how: 'min', bench: 55, fmt: int, val: (w) => +w.next_week_booked },
    { key: 'cancel_rate', label: 'Cancellations and no-shows', how: 'max', bench: 10, fmt: pctFmt, val: (w) => pctOf(w.appts_cancelled, +w.visits + +w.appts_cancelled) },
    { key: 'new_rebook', label: 'New-client rebook rate', how: 'min', bench: 50, fmt: pctFmt, val: (w) => pctOf(w.new_clients_rebooked, w.new_clients) },
    { key: 'member_cancels', label: 'Member cancellations', how: 'max', bench: 1, fmt: int, val: (w) => +w.membership_cancels },
    { key: 'growth', label: 'WoW Revenue Growth (%)', how: 'above', bench: 6, basic: true, benchFmt: (v) => v + '%', fmt: (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + (Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : int(Math.abs(v))) + '%', val: (w, prev) => (weekDone(w) && prev && +prev.revenue > 0 ? (+w.revenue / +prev.revenue - 1) * 100 : null) }, // only for finished weeks: a part-week against a full week would mislead
    { key: 'lowest_rebook', label: 'Lowest provider rebook rate', how: 'min', bench: 50, fmt: pctFmt, val: (w) => (w.lowest_provider_rebook == null ? null : +w.lowest_provider_rebook * 100) },
    { key: 'rev_per_provider', label: 'Revenue per provider', how: 'min', bench: null, fmt: money, val: (w) => (+w.providers_active ? +w.revenue_visits / +w.providers_active : null) },
    { key: 'product_attach', label: 'Visits with a product sold', how: 'min', bench: 10, fmt: pctFmt, val: (w) => pctOf(w.service_sales_with_product, w.service_sales) },
    { key: 'packages', label: 'Packages sold', how: 'min', bench: 2, fmt: int, val: (w) => +w.packages_sold },
    { key: 'discount_rate', label: 'Discounts as share of sales', how: 'max', bench: 8, fmt: pctFmt, val: (w) => pctOf(w.discounts, +w.revenue + +w.discounts) },
    { key: 'source_recorded', label: 'New clients with a source recorded', how: 'min', bench: 90, fmt: pctFmt, val: (w) => pctOf(w.new_clients_with_source, w.new_clients) },
    { key: 'online', label: 'Booked online', how: 'min', bench: 40, fmt: pctFmt, val: (w) => pctOf(w.visits_booked_online, w.visits) },
  ];
  // new-client conversion is no longer a weekly KPI row, but the New Clients page and the provider tables still use it
  const CONV_KPI = { key: 'conversion', label: 'New client membership/package sales %', how: 'above', bench: 40, basic: true, fmt: pctFmt, val: (w) => pctOf(w.joined, w.new_clients) ?? 0 }; // no new clients counts as 0%, as on the team's sheet
  const REPORT_KEYS = ['new_clients', 'onboarded', 'rebook', 'revenue', 'growth']; // the rows on the Scorecard, in the team's order
  const kpiBench = (k) => { const b = ((window.VG_GOALS || {}).weekly || {})[k.key]; return b != null ? +b : k.bench; }; // a saved benchmark wins over the default
  const benchFmt = (k, b) => (k.benchFmt || k.fmt)(b); // a benchmark is printed without the +/− sign a change carries
  const kpiText = (k, b) => (b == null ? '—' : k.how === 'above' ? 'Above ' + benchFmt(k, b) : benchFmt(k, b) + (k.how === 'max' ? ' or less' : ' or more'));
  const kpiHit = (k, v, b) => (k.how === 'above' ? v > b : k.how === 'max' ? v <= b : v >= b);
  // a week typed in from the old sheet only has revenue and new-client numbers; the rest is unknown, not zero
  const kpiVal = (k, w, prev) => { if (w.entered_by_hand && !k.basic) return null; const v = k.val(w, prev); return v == null || Number.isNaN(v) ? null : v; };
  const weekDone = (r) => !!window.VG_TODAY && r.week_end < window.VG_TODAY; // the week closed at midnight Friday
  const weekDay = (iso) => d3.utcFormat('%-m/%-d')(parseMonth(iso));

  function weekTable(el, kpis, ranked) {
    const s = dash.data('weekly');
    const narrow = el.clientWidth < 520; // a phone shows the last two finished weeks and this week, with the benchmark under each label
    const all = s.status === 'ok' ? s.data : [];
    const weeks = all.slice(narrow ? -3 : -6);
    if (!weeks.length) { el.textContent = s.status === 'ok' ? 'No weeks to show yet' : '—'; return; }
    const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const table = node('table', 'vg-wk' + (ranked ? ' vg-wk-ranked' : ''));
    // The metric and its benchmark are set in advance; the week columns are what was reported.
    // A gold box runs around the fixed columns and a band above the header names the two halves.
    const boxed = (cells, bottom) => { cells.forEach((c) => c.classList.add('vg-def')); cells[0].classList.add('vg-def-l'); cells[cells.length - 1].classList.add('vg-def-r'); if (bottom) cells.forEach((c) => c.classList.add('vg-def-b')); };
    const group = node('tr', 'vg-grp');
    const defGroup = node('th', 'vg-def vg-def-l vg-def-r vg-def-t', narrow ? 'Definitions' : 'Definitions · fixed');
    defGroup.colSpan = (ranked ? 1 : 0) + 1 + (narrow ? 0 : 1);
    const repGroup = node('th', 'vg-rep', narrow ? 'Reported' : 'Reported numbers · by week');
    repGroup.colSpan = weeks.length;
    group.append(defGroup, repGroup);
    const head = node('tr', 'vg-cols'), headDef = [];
    if (ranked) headDef.push(node('td', 'vg-rankcol', '#'));
    headDef.push(node('th', null, 'Metric'));
    if (!narrow) headDef.push(node('th', 'vg-bench-head', 'Benchmark'));
    boxed(headDef); head.append(...headDef);
    for (const w of weeks) head.append(node('th', weekDone(w) ? null : 'vg-now', weekDone(w) ? weekDay(w.report_date || w.week_end) : narrow ? 'Now' : 'This week'));
    const thead = node('thead'); thead.append(group, head);
    const tbody = node('tbody');
    kpis.forEach((k, i) => {
      const tr = node('tr'), bench = kpiBench(k), benchText = kpiText(k, bench), def = [];
      if (ranked) def.push(node('td', 'vg-rankcol', String(ALL_KPIS.indexOf(k) + 1)));
      const name = node('th', null, k.label.replace('/', '/\u200b').replace(' %', '\u00a0%')); // lets a long label wrap after the slash
      if (narrow) name.append(node('span', 'vg-bench-under', benchText));
      def.push(name);
      if (!narrow) def.push(node('td', 'vg-bench', benchText));
      boxed(def, i === kpis.length - 1); tr.append(...def);
      for (const w of weeks) {
        const v = kpiVal(k, w, all[all.indexOf(w) - 1]);
        const hit = v != null && bench != null && kpiHit(k, v, bench);
        // a finished week is a hit or a miss; the week in progress only turns green once it has already met a "more is better" benchmark
        const cls = v == null || bench == null ? '' : weekDone(w) ? (hit ? ' vg-hit' : ' vg-miss') : hit && k.how !== 'max' ? ' vg-hit' : '';
        tr.append(node('td', 'vg-val' + cls + (weekDone(w) ? '' : ' vg-now'), v == null ? '—' : k.fmt(v)));
      }
      tbody.append(tr);
    });
    table.append(thead, tbody);
    el.replaceChildren(table);
    // on the Scorecard the benchmark stays put beside the KPI name when the weeks scroll sideways
    if (!ranked && !narrow) {
      const first = table.querySelector('thead tr.vg-cols th:first-child').getBoundingClientRect().width;
      table.querySelectorAll('.vg-bench-head, td.vg-bench').forEach((c) => { c.classList.add('vg-frozen'); c.style.left = first + 'px'; });
    }
  }
  // The Scorecard's weekly view: one row per metric with its goal as a gold chip under the name.
  // Every finished week is a chip: green when the goal was met, red when it was missed, and last
  // week's chip is solid. The week in progress is a grey chip, so a part-week is never read as a result.
  function scoreRows(el, kpis) {
    const s = dash.data('weekly');
    const all = s.status === 'ok' ? s.data : [];
    if (!all.length) { el.textContent = s.status === 'ok' ? 'No weeks to show yet' : '—'; return; }
    const narrow = el.clientWidth < 640;
    const done = all.filter(weekDone).slice(-3); // last week plus the two before it
    const last = done[done.length - 1], now = all.find((w) => !weekDone(w));
    const prevOf = (w) => all[all.indexOf(w) - 1];
    const day = (w) => weekDay(w.report_date || w.week_end);
    const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    // the goal in plain words: "more than 4", "at least 70%", "at most 5%"
    const goalText = (k, b) => (k.how === 'above' ? 'More than ' : k.how === 'max' ? 'At most ' : 'At least ') + benchFmt(k, b);
    const chip = (k, w, b) => {
      const v = kpiVal(k, w, prevOf(w)), ok = v == null || b == null ? null : kpiHit(k, v, b);
      const c = node('span', 'vg-sc-chip' + (ok == null ? ' vg-sc-none' : ok ? ' vg-sc-ok' : ' vg-sc-bad') + (w === last ? ' vg-sc-solid' : ''), v == null ? '—' : k.fmt(v));
      c.title = `Week reported ${day(w)}: ${v == null ? 'not reported' : k.fmt(v) + (ok == null ? '' : ok ? ', benchmark met' : ', benchmark missed')}`;
      return c;
    };
    const nowChip = (k) => { const v = now ? kpiVal(k, now, prevOf(now)) : null; const c = node('span', 'vg-sc-chip vg-sc-grey', v == null ? '—' : k.fmt(v)); c.title = 'This week so far, not final'; return c; };
    const label = (w) => (w === last ? 'Last week · ' : '') + day(w);
    const nameCell = (tag, k) => {
      const c = node(tag, 'vg-sc-name'), b = kpiBench(k);
      c.append(node('strong', null, k.label));
      if (b != null) c.append(node('span', 'vg-sc-goal', goalText(k, b)));
      return c;
    };
    const key = node('p', 'vg-sc-legend');
    for (const [cls, word, text] of [['vg-sc-ok', 'green', 'benchmark met'], ['vg-sc-bad', 'red', 'benchmark missed'], ['vg-sc-grey', 'grey', 'week not finished']]) { const pair = node('span', 'vg-sc-pair'); pair.append(node('span', 'vg-sc-chip ' + cls, word), document.createTextNode(' ' + text)); key.append(pair); }

    if (narrow) {
      // on a phone each metric is a block: name, goal, then the same chips in one line with the dates above them
      const wrap = node('div', 'vg-sc-list');
      for (const k of kpis) {
        const b = kpiBench(k), item = nameCell('div', k);
        item.classList.add('vg-sc-item');
        const line = node('div', 'vg-sc-weeks');
        line.style.gridTemplateColumns = `repeat(${done.length + 1}, minmax(0, 1fr))`;
        for (const w of done) { const c = node('div', 'vg-sc-wk'); c.append(node('span', 'vg-sc-cap', w === last ? 'Last · ' + day(w) : day(w)), chip(k, w, b)); line.append(c); }
        const c = node('div', 'vg-sc-wk'); c.append(node('span', 'vg-sc-cap', 'So far'), nowChip(k)); line.append(c);
        item.append(line);
        wrap.append(item);
      }
      el.replaceChildren(wrap, key);
      return;
    }

    const table = node('table', 'vg-sc');
    const head = node('tr');
    head.append(node('th', null, 'Metric and benchmark'));
    for (const w of done) head.append(node('th', w === last ? 'vg-sc-lasthead' : null, label(w)));
    head.append(node('th', null, 'This week so far'));
    const thead = node('thead'); thead.append(head);
    const tbody = node('tbody');
    for (const k of kpis) {
      const b = kpiBench(k), tr = node('tr');
      tr.append(nameCell('th', k));
      for (const w of done) { const td = node('td'); td.append(chip(k, w, b)); tr.append(td); }
      const td = node('td'); td.append(nowChip(k)); tr.append(td);
      tbody.append(tr);
    }
    table.append(thead, tbody);
    el.replaceChildren(table, key);
  }
  function weekSummary(el, kpis) {
    const s = dash.data('weekly');
    const all = s.status === 'ok' ? s.data : [];
    const done = all.filter(weekDone);
    const last = done[done.length - 1];
    if (!last) { el.textContent = ''; return; }
    const judged = kpis.map((k) => ({ k, v: kpiVal(k, last, all[all.indexOf(last) - 1]), b: kpiBench(k) })).filter((x) => x.v != null && x.b != null);
    el.textContent = `Reported ${weekDay(last.report_date || last.week_end)}: ${judged.filter((x) => kpiHit(x.k, x.v, x.b)).length} of ${judged.length} benchmarks hit`;
  }
  // ---------- one table per provider: their own numbers, week by week ----------
  const benchFor = (key) => kpiBench(kpiOf(key)); // providers are held to the same benchmarks as the clinic
  const PROVIDER_KPIS = [
    { label: 'Rebook rate', how: 'min', bench: () => benchFor('rebook'), fmt: pctFmt, val: (w) => pctOf(w.rebooked, w.visits) },
    { label: 'Visits with a product sold', how: 'min', bench: () => benchFor('product_attach'), fmt: pctFmt, val: (w) => pctOf(w.service_sales_with_product, w.service_sales) },
    { label: 'Product sales', how: 'min', bench: () => null, fmt: money, val: (w) => +w.product_revenue },
    { label: 'Packages sold', how: 'min', bench: () => null, fmt: int, val: (w) => +w.packages_sold },
    { label: 'Memberships started', how: 'min', bench: () => null, fmt: int, val: (w) => (window.VG_MEMBER_EVENTS ? +w.memberships_started : null) },
    { label: 'New client membership/package sales %', how: 'above', bench: () => benchFor('conversion'), fmt: pctFmt, val: (w) => pctOf(w.new_joined, w.new_clients) },
    { label: 'Visits', how: 'min', bench: () => null, fmt: int, val: (w) => +w.visits },
    { label: 'Revenue', how: 'min', bench: () => null, fmt: money, val: (w) => +w.revenue },
  ];
  // What a provider and the operations lead should talk about, from the provider's last four weeks.
  function coaching(name, last4) {
    const sum = (k) => d3.sum(last4, (r) => +r[k] || 0);
    const visits = sum('visits'), rebooked = sum('rebooked'), newC = sum('new_clients'), joined = sum('new_joined');
    const packs = sum('packages_sold'), mems = sum('memberships_started'), rev = sum('revenue');
    const bRebook = benchFor('rebook'), bConv = benchFor('conversion');
    const rebookPct = visits ? (rebooked / visits) * 100 : null, convPct = newC ? (joined / newC) * 100 : null;
    const seen = !!window.VG_MEMBER_EVENTS;
    const tiles = mk('div', 'vg-tiles vg-tiles-coach');
    tiles.append(
      goalTile({ label: 'Rebook rate', value: rebookPct == null ? '—' : pctFmt(rebookPct), bench: `Benchmark: ${bRebook}% or more`, hit: rebookPct != null && rebookPct >= bRebook, share: rebookPct == null ? 0 : rebookPct / bRebook,
        detail: visits ? `${int(rebooked)} of ${plural(visits, 'visit', 'visits')} rebooked` : 'No visits yet' }),
      goalTile({ label: 'New clients who joined', value: convPct == null ? '—' : pctFmt(convPct), bench: `Benchmark: above ${bConv}%`, hit: convPct != null && convPct > bConv, share: convPct == null ? 0 : convPct / bConv,
        detail: newC ? `${int(joined)} of ${plural(newC, 'new client', 'new clients')} joined` : 'No new clients seen yet' }),
      goalTile({ label: 'Packages sold', value: int(packs), detail: packs ? 'Keep offering a series at checkout' : 'None yet' }),
      goalTile({ label: 'Memberships started', value: seen ? int(mems) : '—', detail: seen ? 'Credited to the provider seen that day' : 'Starts counting when Mangomint sends its first membership event' }),
      goalTile({ label: 'Revenue', value: money(rev), detail: visits ? `${money(rev / visits)} a visit` : '' }),
    );
    const points = [];
    if (!visits) points.push(['plain', 'No visits tracked in the last four weeks.']);
    else {
      if (visits < 5) points.push(['plain', `Only ${plural(visits, 'visit', 'visits')} tracked so far, so read the rates as early signals.`]);
      if (rebookPct < bRebook) points.push(['bad', `${int(visits - rebooked)} of ${plural(visits, 'client', 'clients')} left without a next visit (${pctFmt(rebookPct)} rebooked, benchmark ${bRebook}%). Book the next visit before they leave the room.`]);
      else points.push(['ok', `Rebooking is at ${pctFmt(rebookPct)}, at or above the ${bRebook}% benchmark. Keep it there.`]);
      if (newC && convPct <= bConv) points.push(['bad', `${int(newC - joined)} of ${plural(newC, 'new client', 'new clients')} did not buy a membership or package (${pctFmt(convPct)}, benchmark above ${bConv}%). Offer it at the first checkout.`]);
      else if (newC) points.push(['ok', `${int(joined)} of ${plural(newC, 'new client', 'new clients')} joined (${pctFmt(convPct)}), above the ${bConv}% benchmark.`]);
      if (!packs && visits >= 5) points.push(['bad', 'No packages sold in the last four weeks. Offer a series on any treatment that needs more than one visit.']);
      else if (packs) points.push(['ok', `${plural(packs, 'package', 'packages')} sold in the last four weeks.`]);
    }
    const wrap = mk('div', 'vg-coach');
    const head = mk('div', 'vg-row');
    head.append(mk('h3', 'vg-h3 vg-coach-name', name), mk('p', 'vg-meta', 'Last four weeks'));
    const talk = mk('div', 'vg-talk');
    talk.append(mk('span', 'vg-do', 'Talk about'));
    const ul = mk('ul');
    for (const [tone, text] of points) ul.append(mk('li', 'vg-talk-' + tone, text));
    talk.append(ul);
    wrap.append(head, tiles, talk);
    return wrap;
  }

  dash.draw('provider-weeks', (el) => {
    const s = dash.data('provider_weekly');
    const pm = dash.data('provider_memberships');
    const credit = new Map((pm.status === 'ok' ? pm.data : []).map((r) => [r.provider + '|' + r.week_start, +r.memberships_started]));
    const rows = (s.status === 'ok' ? s.data : []).map((r) => ({ ...r, memberships_started: credit.get(r.provider + '|' + r.week_start) || 0 }));
    if (!rows.length) { el.textContent = s.status === 'ok' ? 'No provider activity yet' : '—'; return; }
    const narrow = el.clientWidth < 520;
    const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const byProvider = d3.group(rows, (r) => r.provider);
    const cards = [...byProvider.keys()].sort().map((name) => {
      const weeks = byProvider.get(name).slice().sort((a, b) => d3.ascending(a.week_start, b.week_start)).slice(narrow ? -3 : -6);
      const card = node('div', 'vg-card');
      card.append(coaching(name, byProvider.get(name).slice().sort((a, b) => d3.ascending(a.week_start, b.week_start)).slice(-4)));
      card.append(node('h3', 'vg-h3 vg-coach-sub', 'Week by week'));
      const scroll = node('div', 'vg-scroll'), table = node('table', 'vg-wk vg-wk-compact');
      const head = node('tr');
      head.append(node('th', null, 'KPI'));
      if (!narrow) head.append(node('th', null, 'Benchmark'));
      for (const w of weeks) head.append(node('th', weekDone(w) ? null : 'vg-now', weekDone(w) ? weekDay(w.report_date) : narrow ? 'Now' : 'This week'));
      const thead = node('thead'); thead.append(head);
      const tbody = node('tbody');
      for (const k of PROVIDER_KPIS) {
        const tr = node('tr'), bench = k.bench(), benchText = kpiText(k, bench);
        const label = node('th', null, k.label.replace('/', '/\u200b').replace(' %', '\u00a0%')); // lets a long label wrap after the slash
        if (narrow && bench != null) label.append(node('span', 'vg-bench-under', benchText));
        tr.append(label);
        if (!narrow) tr.append(node('td', 'vg-bench', benchText));
        for (const w of weeks) {
          const v = k.val(w);
          const hit = v != null && bench != null && kpiHit(k, v, bench);
          const cls = v == null || bench == null ? '' : weekDone(w) ? (hit ? ' vg-hit' : ' vg-miss') : hit ? ' vg-hit' : '';
          tr.append(node('td', 'vg-val' + cls + (weekDone(w) ? '' : ' vg-now'), v == null ? '—' : k.fmt(v)));
        }
        tbody.append(tr);
      }
      table.append(thead, tbody);
      scroll.append(table);
      card.append(scroll);
      return card;
    });
    el.replaceChildren(...cards);
  });

  const REPORT_KPIS = REPORT_KEYS.map((key) => ALL_KPIS.find((k) => k.key === key));
  dash.draw('week-table', (el) => scoreRows(el, REPORT_KPIS));
  dash.draw('week-summary', (el) => weekSummary(el, REPORT_KPIS));
  dash.draw('misc-table', (el) => weekTable(el, ALL_KPIS, true));
  dash.draw('misc-summary', (el) => weekSummary(el, ALL_KPIS));
  dash.draw('week-note', (el) => {
    const s = dash.data('weekly');
    const byHand = s.status === 'ok' && s.data.slice(-6).some((w) => w.entered_by_hand);
    el.textContent = 'Each week runs Saturday to Friday and is labelled with the date of the Saturday meeting where it was reported.' + (byHand ? ' Weeks before live tracking come from your earlier sheet.' : '');
  });

  dash.draw('meter', (el) => {
    const v = cell(el);
    const goal = el.dataset.goal === 'members' ? GOAL_MEMBERS() : GOAL_CONV();
    el.textContent = '';
    const bar = document.createElement('span');
    bar.style.width = (v === undefined ? 0 : Math.min(100, (v / goal) * 100)) + '%';
    bar.style.background = dash.colors[0];
    el.append(bar);
  });

  // ---------- chart helpers ----------

  function rowsOf(el, ids) {
    const out = [];
    for (const id of ids) {
      const s = dash.data(id);
      if (s.status !== 'ok') { el.textContent = s.status === 'error' ? 'Failed to load' : '—'; return null; }
      out.push(s.data);
    }
    if (!out[0].length) { el.textContent = 'No data yet'; return null; }
    return out;
  }
  function frame(el, height) {
    el.textContent = '';
    const w = Math.max(240, el.clientWidth);
    const wrap = d3.select(el).append('div').attr('class', 'vg-frame');
    const svg = wrap.append('svg').attr('viewBox', `0 0 ${w} ${height}`).attr('width', '100%').attr('height', height)
      .attr('role', 'img').attr('aria-label', el.dataset.label || 'Chart');
    const tip = wrap.append('div').attr('class', 'vg-tip').attr('hidden', '');
    const show = (event, lines) => {
      tip.attr('hidden', null).selectAll('div').data(lines).join('div')
        .attr('class', (d, i) => (i ? 'vg-tip-line' : 'vg-tip-head')).text((d) => d);
      const [x, y] = d3.pointer(event, wrap.node());
      const tw = tip.node().offsetWidth, th = tip.node().offsetHeight, bw = wrap.node().clientWidth;
      tip.style('left', Math.max(0, Math.min(bw - tw, x + 12)) + 'px').style('top', Math.max(0, y - th - 10) + 'px');
    };
    const hide = () => tip.attr('hidden', '');
    return { svg, w, h: height, show, hide };
  }
  function widest(svg, strings, cls = 'vg-tick') {
    const t = svg.append('text').attr('class', cls);
    let max = 0;
    for (const s of strings) { t.text(s); max = Math.max(max, t.node().getComputedTextLength()); }
    t.remove();
    return max;
  }
  const hover = (sel, f, lines) => sel
    .on('pointerenter pointermove', (e, d) => f.show(e, lines(d)))
    .on('pointerleave', f.hide);
  const tickStep = (w, n) => (w / n < 34 ? (w / n < 20 ? 3 : 2) : 1);

  function yGrid(f, y, x0, x1, fmt) {
    const g = f.svg.append('g');
    const ticks = y.ticks(4).filter((t) => fmt !== int || Number.isInteger(t)); // counts get whole-number lines only
    g.selectAll('line').data(ticks).join('line').attr('x1', x0).attr('x2', x1)
      .attr('y1', (d) => y(d)).attr('y2', (d) => y(d)).style('stroke', 'var(--cds-chart-grid)');
    g.selectAll('text').data(ticks).join('text').attr('class', 'vg-tick').attr('x', x0 - 6)
      .attr('y', (d) => y(d)).attr('dy', '0.32em').attr('text-anchor', 'end').text(fmt);
  }
  function xMonths(f, x, months, yBase) {
    const step = tickStep(f.w, months.length);
    f.svg.append('g').selectAll('text').data(months.filter((d, i) => (months.length - 1 - i) % step === 0)).join('text')
      .attr('class', 'vg-tick').attr('text-anchor', 'middle').attr('y', yBase + 16)
      .attr('x', (d) => x(d) + (x.bandwidth ? x.bandwidth() / 2 : 0)).text((d) => mon(parseMonth(d)));
  }

  function stackedBars(el, rows, series, fmtAxis, fmtVal, axisTop = 0) { // axisTop: the scale reaches at least this far, and further if a bar is taller
    const f = frame(el, 260);
    const total = (r) => d3.sum(series, (s) => +r[s.key]);
    const y = d3.scaleLinear().domain([0, Math.max(d3.max(rows, total) || 1, axisTop)]).nice(4);
    const ml = widest(f.svg, y.ticks(4).map(fmtAxis)) + 12, top = 18, base = f.h - 26;
    y.range([base, top]);
    const months = rows.map((r) => r.month);
    const x = d3.scaleBand().domain(months).range([ml, f.w - 4]).padding(0.28);
    yGrid(f, y, ml, f.w - 4, fmtAxis);
    xMonths(f, x, months, base);
    const g = f.svg.append('g').selectAll('g').data(rows).join('g');
    g.each(function (r) {
      let acc = 0;
      for (const s of series) {
        const v = +r[s.key];
        d3.select(this).append('rect').attr('x', x(r.month)).attr('width', x.bandwidth())
          .attr('y', y(acc + v)).attr('height', Math.max(0, y(acc) - y(acc + v) - 1)).style('fill', s.color);
        acc += v;
      }
    });
    if (x.bandwidth() >= 24) {
      g.append('text').attr('class', 'vg-label').attr('text-anchor', 'middle')
        .attr('x', (r) => x(r.month) + x.bandwidth() / 2).attr('y', (r) => y(total(r)) - 5).text((r) => fmtAxis(total(r)));
    }
    hover(g.append('rect').attr('x', (r) => x(r.month) - x.step() * 0.14).attr('width', x.step())
      .attr('y', top).attr('height', base - top).style('fill', 'transparent'), f,
      (r) => [monthYear(parseMonth(r.month)), ...series.map((s) => `${s.label}: ${fmtVal(+r[s.key])}`), `Total: ${fmtVal(total(r))}`]);
  }

  function lineChart(el, rows, o) {
    const f = frame(el, 240);
    const lastRow = rows[rows.length - 1];
    const endLabel = o.fmt(+lastRow[o.key]);
    const y = d3.scaleLinear().domain([0, Math.max(d3.max(rows, (r) => +r[o.key]) || 1, o.goal || 0) * 1.12]).nice(4);
    const ml = widest(f.svg, y.ticks(4).map(o.fmt)) + 12, mr = widest(f.svg, [endLabel], 'vg-label') + 12, top = 14, base = f.h - 26;
    y.range([base, top]);
    const months = rows.map((r) => r.month);
    const x = d3.scalePoint().domain(months).range([ml + 8, f.w - mr]);
    yGrid(f, y, ml, f.w - mr, o.fmt);
    xMonths(f, x, months, base);
    if (o.goal) {
      f.svg.append('line').attr('x1', ml).attr('x2', f.w - mr).attr('y1', y(o.goal)).attr('y2', y(o.goal))
        .style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '5 4').style('stroke-width', 1.5);
      f.svg.append('text').attr('class', 'vg-tick').attr('x', ml + 6).attr('y', y(o.goal) - 6).text(`Goal ${o.fmt(o.goal)}`);
    }
    f.svg.append('path').datum(rows).attr('fill', 'none').style('stroke', dash.colors[0]).style('stroke-width', 2.5)
      .attr('d', d3.line().x((r) => x(r.month)).y((r) => y(+r[o.key])));
    f.svg.append('g').selectAll('circle').data(rows).join('circle').attr('r', 3.5)
      .attr('cx', (r) => x(r.month)).attr('cy', (r) => y(+r[o.key])).style('fill', dash.colors[0]);
    f.svg.append('text').attr('class', 'vg-label').attr('x', x(lastRow.month) + 8).attr('y', y(+lastRow[o.key])).attr('dy', '0.32em').text(endLabel);
    hover(f.svg.append('g').selectAll('circle').data(rows).join('circle').attr('r', 14)
      .attr('cx', (r) => x(r.month)).attr('cy', (r) => y(+r[o.key])).style('fill', 'transparent'), f,
      (r) => [monthYear(parseMonth(r.month)), `${o.name}: ${o.fmt(+r[o.key])}`, ...(o.goal ? [`Goal: ${o.fmt(o.goal)}`] : [])]);
  }

  // Road to the membership goal: month-end member counts typed in for the months before live tracking, then the live
  // months, then three empty months ahead. The goal line adds a set number of members a month from the first month.
  function memberRoadRows(known) {
    const g = (window.VG_GOALS || {}).members || {};
    const per = g.per_month != null && +g.per_month > 0 ? +g.per_month : null;
    const firstLive = known.length ? known[0].month : '9999-12-31';
    const typed = (Array.isArray(g.history) ? g.history : []).filter((r) => r && r.month < firstLive && r.count != null)
      .map((r) => ({ month: r.month, active_members: +r.count, typed: true })).sort((p, q) => d3.ascending(p.month, q.month));
    const actual = typed.concat(known);
    const months = actual.map((r) => r.month);
    if (months.length) for (let i = 1; i <= 3; i++) { const d = parseMonth(months[actual.length - 1]); d.setUTCMonth(d.getUTCMonth() + i); months.push(d3.utcFormat('%Y-%m-%d')(d)); }
    const start = actual.length ? +actual[0].active_members : 0;
    return { actual, months, per, pace: months.map((m, i) => start + (per || 0) * i) };
  }
  function memberRoad(el, road, goal) {
    const f = frame(el, 280);
    const { actual, months, pace, per } = road;
    const last = actual[actual.length - 1], li = actual.length - 1;
    const paceEnd = pace[pace.length - 1], paceText = `+${int(per)} a month: ${int(paceEnd)}`;
    const top0 = Math.max(d3.max(actual, (r) => +r.active_members) || 1, paceEnd);
    const showGoal = goal && goal <= top0 * 1.5; // the membership goal is drawn only once the chart reaches near it; until then it would flatten everything
    const y = d3.scaleLinear().domain([0, Math.max(top0, showGoal ? goal : 0) * 1.12]).nice(4);
    const ml = widest(f.svg, y.ticks(4).map(int)) + 12, mr = widest(f.svg, [paceText], 'vg-label') + 12, top = 22, base = f.h - 42;
    y.range([base, top]);
    const x = d3.scalePoint().domain(months).range([ml + 10, f.w - mr]);
    const ok = 'var(--color-ok)', brand = dash.colors[0];
    // the three months ahead sit on a faint band so it is clear nothing has been reported there yet
    const half = x.step() / 2, fx = x(months[li]) + half;
    f.svg.append('rect').attr('x', fx).attr('y', top - 8).attr('width', f.w - mr + 6 - fx).attr('height', base - top + 8).attr('rx', 4).style('fill', 'var(--color-bg)');
    f.svg.append('text').attr('class', 'vg-tick').attr('x', (fx + f.w - mr + 6) / 2).attr('y', top + 6).attr('text-anchor', 'middle').text(x.step() * 3 > 110 ? 'Next 3 months' : 'Ahead');
    yGrid(f, y, ml, f.w - mr, int);
    xMonths(f, x, months, base);
    // the year under January and under the first month, so a chart that crosses New Year reads correctly
    f.svg.append('g').selectAll('text').data(months.filter((m, i) => i === 0 || m.slice(5, 7) === '01')).join('text').attr('class', 'vg-tick')
      .attr('text-anchor', 'middle').attr('x', (m) => x(m)).attr('y', base + 32).text((m) => m.slice(0, 4));
    if (showGoal) {
      f.svg.append('line').attr('x1', ml).attr('x2', f.w - mr).attr('y1', y(goal)).attr('y2', y(goal)).style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '5 4').style('stroke-width', 1.5);
      f.svg.append('text').attr('class', 'vg-tick').attr('x', ml + 6).attr('y', y(goal) - 6).text(`Goal ${int(goal)}`);
    } else if (goal) {
      f.svg.append('text').attr('class', 'vg-tick').attr('x', ml + 6).attr('y', top - 10).text(`The ${int(goal)} goal is above this chart`);
    }
    // goal line: dashed green, labelled where it ends
    f.svg.append('path').datum(months).attr('fill', 'none').style('stroke', ok).style('stroke-width', 2).style('stroke-dasharray', '6 4')
      .attr('d', d3.line().x((m) => x(m)).y((m, i) => y(pace[i])));
    f.svg.append('text').attr('class', 'vg-label').attr('x', x(months[months.length - 1]) + 8).attr('y', y(paceEnd)).attr('dy', '0.32em').style('fill', ok).text(paceText);
    const mid = Math.min(2, li), ang = (Math.atan2(y(pace[1]) - y(pace[0]), x.step()) * 180) / Math.PI;
    if (x.step() >= 60) f.svg.append('text').attr('class', 'vg-tick').attr('text-anchor', 'middle').style('fill', ok) // a phone has no room for it beside the gap label
      .style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', 4).style('stroke-linejoin', 'round')
      .attr('transform', `translate(${(x(months[mid]) + x(months[mid + 1])) / 2},${(y(pace[mid]) + y(pace[mid + 1])) / 2 - 8}) rotate(${ang})`).text(`Goal: +${int(per)} a month`);
    // the gap this month between the goal line and the actual count
    const gap = Math.round(pace[li] - +last.active_members);
    if (gap !== 0 && Math.abs(y(pace[li]) - y(+last.active_members)) > 26) {
      const gx = x(last.month), y1 = y(pace[li]), y2 = y(+last.active_members);
      f.svg.append('line').attr('x1', gx).attr('x2', gx).attr('y1', y1 + (y2 > y1 ? 5 : -5)).attr('y2', y2 + (y2 > y1 ? -7 : 7)).style('stroke', 'var(--color-fg-muted)').style('stroke-width', 1);
      f.svg.append('text').attr('class', 'vg-label').attr('x', gx - 8).attr('y', (y1 + y2) / 2).attr('dy', '0.32em').attr('text-anchor', 'end')
        .style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', 4).style('stroke-linejoin', 'round')
        .style('fill', gap > 0 ? 'var(--color-bad)' : ok).text(gap > 0 ? `${int(gap)} behind` : `${int(-gap)} ahead`);
    }
    // actual members: solid line and dots
    f.svg.append('path').datum(actual).attr('fill', 'none').style('stroke', brand).style('stroke-width', 2.5)
      .attr('d', d3.line().x((r) => x(r.month)).y((r) => y(+r.active_members)));
    f.svg.append('g').selectAll('circle').data(actual).join('circle').attr('r', 3.5).attr('cx', (r) => x(r.month)).attr('cy', (r) => y(+r.active_members)).style('fill', brand);
    f.svg.append('text').attr('class', 'vg-label').attr('x', x(last.month) + 8).attr('y', y(+last.active_members)).attr('dy', '0.32em').text(`${int(+last.active_members)} members`);
    hover(f.svg.append('g').selectAll('rect').data(months).join('rect').attr('x', (m) => x(m) - half).attr('width', x.step()).attr('y', top - 8).attr('height', base - top + 8).style('fill', 'transparent'), f, (m) => {
      const i = months.indexOf(m), r = actual[i], want = pace[i];
      if (!r) return [monthYear(parseMonth(m)), 'Not reported yet', `Goal line: ${int(want)}`];
      const d = Math.round(want - +r.active_members);
      return [monthYear(parseMonth(m)), `Active members: ${int(+r.active_members)}${r.typed ? ' (entered by hand)' : ''}`, `Goal line: ${int(want)}`, d > 0 ? `${int(d)} behind` : d < 0 ? `${int(-d)} ahead` : 'On the goal line'];
    });
  }

  function hBars(el, rows, o) {
    const rowH = 30, top = o.ref || o.goal ? 20 : 4;
    const f = frame(el, rows.length * rowH + top + 6);
    const ml = Math.min(f.w * 0.46, widest(f.svg, rows.map((r) => r[o.label])) + 10);
    const val = (r) => (o.text ? o.text(r) : o.fmt(+r[o.key]));
    const mr = widest(f.svg, rows.map(val), 'vg-label') + 10;
    const x = d3.scaleLinear().domain([0, Math.max(d3.max(rows, (r) => +r[o.key]) || 1, o.ref || 0, o.goal || 0)]).range([ml, f.w - mr]);
    const g = f.svg.append('g').selectAll('g').data(rows).join('g').attr('transform', (r, i) => `translate(0,${top + i * rowH})`);
    g.append('text').attr('class', 'vg-tick').attr('x', ml - 8).attr('y', rowH / 2).attr('dy', '0.32em').attr('text-anchor', 'end').text((r) => r[o.label]);
    g.append('rect').attr('x', ml).attr('y', 5).attr('height', rowH - 10).attr('rx', 3)
      .attr('width', (r) => Math.max(1, x(+r[o.key]) - ml)).style('fill', (r) => o.color(r));
    g.append('text').attr('class', 'vg-label').attr('x', (r) => x(+r[o.key]) + 6).attr('y', rowH / 2).attr('dy', '0.32em').text(val);
    // the goal is a soft solid line in the brand colour; the dashed line is the actual rate
    const marks = [];
    if (o.goal) marks.push({ v: o.goal, text: `${o.goalLabel || 'Goal'} ${o.fmt(o.goal)}`, soft: true });
    if (o.ref) marks.push({ v: o.ref, text: `${o.refLabel} ${o.fmt(o.ref)}` });
    for (const m of marks) {
      const line = f.svg.append('line').attr('x1', x(m.v)).attr('x2', x(m.v)).attr('y1', top - 2).attr('y2', f.h - 4);
      if (m.soft) line.style('stroke', dash.colors[0]).style('stroke-opacity', 0.35).style('stroke-width', 2);
      else line.style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '5 4').style('stroke-width', 1.5);
    }
    // each label sits centred over its line, kept inside the chart, and the left one moves over if the two would touch
    let limit = f.w;
    for (const m of marks.sort((a, b) => b.v - a.v)) {
      const tw = widest(f.svg, [m.text]);
      const right = Math.min(x(m.v) + tw / 2, limit);
      f.svg.append('text').attr('class', 'vg-tick').attr('x', right).attr('y', 10).attr('text-anchor', 'end').text(m.text);
      limit = right - tw - 12;
    }
    hover(g.append('rect').attr('x', 0).attr('width', f.w).attr('height', rowH).style('fill', 'transparent'), f, o.tip);
  }

  // ---------- charts ----------

  dash.draw('chart-new', (el) => {
    const d = rowsOf(el, ['monthly']); if (!d) return;
    const rows = d[0].map((r) => ({ ...r, not_yet: +r.new_clients - +r.new_to_membership - +r.new_to_package }));
    stackedBars(el, rows, [
      { key: 'new_to_membership', label: 'Joined a membership', color: dash.colors[0] },
      { key: 'new_to_package', label: 'Bought a package', color: dash.colors[1] },
      { key: 'not_yet', label: 'Neither yet', color: MUTED },
    ], int, int, NEW_PATIENTS_AXIS);
  });
  dash.draw('chart-conv', (el) => {
    const d = rowsOf(el, ['trend']); if (!d) return;
    lineChart(el, d[0], { key: 'conv_pct', name: 'Joined a membership or package', fmt: (v) => d3.format('.0f')(v) + '%', goal: GOAL_CONV() });
  });
  // ---------- Members page: the road from the plan's first month to its last ----------
  // The plan is fixed: it starts from the member count in its first month and adds the same number every month.
  // A saved plan (goals.members.plan) wins over these defaults.
  function memberPlan() {
    const g = ((window.VG_GOALS || {}).members || {}).plan || {};
    const start = g.start_month || '2026-12-01', count = g.start_count != null ? +g.start_count : 7;
    const per = g.per_month != null ? +g.per_month : 4, n = g.months != null ? +g.months : 24;
    const months = d3.range(n + 1).map((i) => { const d = parseMonth(start); d.setUTCMonth(d.getUTCMonth() + i); return d3.utcFormat('%Y-%m-%d')(d); });
    return { months, per, target: months.map((m, i) => count + per * i) };
  }
  // what has actually happened so far, and the pace of the last six months carried forward
  function memberPlanState(known) {
    const plan = memberPlan(), all = memberRoadRows(known).actual;
    const actual = all.filter((r) => plan.months.includes(r.month));
    const last = actual[actual.length - 1] || null, li = last ? plan.months.indexOf(last.month) : -1;
    const ai = last ? all.indexOf(last) : -1, back = all[Math.max(0, ai - 6)];
    const pace = last && ai > 0 ? (+last.active_members - +back.active_members) / (ai - Math.max(0, ai - 6)) : null;
    const end = plan.months.length - 1;
    return { plan, actual, last, li, pace, end, paceEnd: pace == null ? null : Math.round(+last.active_members + pace * (end - li)) };
  }
  const memberKnown = (el) => { const d = rowsOf(el, ['monthly']); return d ? d[0].filter((r) => r.active_members != null) : null; };
  const paceWords = (p) => `about ${p >= 0 ? '+' : '−'}${Math.abs(p) < 10 ? d3.format('.1f')(Math.abs(p)).replace(/\.0$/, '') : int(Math.abs(p))} a month`;
  dash.draw('member-plan-end', (el) => { const p = memberPlan(); el.textContent = int(Math.round(p.target[p.target.length - 1] / 50) * 50 || p.target[p.target.length - 1]); });
  dash.draw('member-plan-span', (el) => { const p = memberPlan(); el.textContent = `${monthYear(parseMonth(p.months[0]))} to ${monthYear(parseMonth(p.months[p.months.length - 1]))} · plan: ${int(p.per)} new members a month`; });
  dash.draw('member-plan-line', (el) => { const p = memberPlan(); el.textContent = `Plan: ${int(p.per)} new members a month, from ${int(p.target[0])} in ${monthYear(parseMonth(p.months[0]))} to ${int(p.target[p.target.length - 1])} in ${monthYear(parseMonth(p.months[p.months.length - 1]))}.`; });
  dash.draw('member-tiles', (el) => {
    const known = memberKnown(el); if (!known) return;
    const st = memberPlanState(known), { plan, last, li, end } = st;
    if (!last) { el.replaceChildren(); return; }
    const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const tile = (k, v, sub) => { const t = node('div', 'vg-tile'); t.append(node('span', 'vg-k', k), node('b', null, v)); if (sub) t.append(node('span', 'vg-k', sub)); return t; };
    const now = +last.active_members, gap = Math.round(plan.target[li] - now);
    const next = Math.min(end, Math.max(1, li + (gap <= 0 ? 1 : 0))); // the month the team is working towards
    el.replaceChildren(
      tile('Members today', int(now), li === 0 ? 'The plan starts here' : gap > 0 ? `${int(gap)} behind the plan for ${d3.utcFormat('%B')(parseMonth(last.month))}` : gap < 0 ? `${int(-gap)} ahead of the plan` : 'On plan'),
      tile(`Target for end of ${d3.utcFormat('%B')(parseMonth(plan.months[next]))}`, int(plan.target[next]), plan.target[next] > now ? `${int(plan.target[next] - now)} more to get there` : 'Already there'),
      tile(`Target for ${d3.utcFormat('%b %Y')(parseMonth(plan.months[end]))}`, int(plan.target[end]), `+${int(plan.per)} a month for ${end} months`));
  });
  dash.draw('chart-member-plan', (el) => {
    const known = memberKnown(el); if (!known) return;
    const st = memberPlanState(known), { plan, actual, last, li, end, pace, paceEnd } = st;
    if (!last) { el.textContent = 'The member count appears once the plan’s first month is reported.'; return; }
    const f = frame(el, 340), months = plan.months, brand = dash.colors[0], ok = 'var(--color-ok)';
    el.closest('.vg-card').style.setProperty('--road-brand', brand);
    const narrow = f.w < 560, every = narrow ? 6 : 3;
    const planText = `Plan: ${int(plan.target[end])}`, paceText = paceEnd == null ? '' : `Today’s pace: ${int(paceEnd)}`, paceSub = pace == null ? '' : paceWords(pace);
    const y = d3.scaleLinear().domain([0, Math.max(plan.target[end], d3.max(actual, (r) => +r.active_members) || 0) * 1.12]).nice(4);
    const ml = widest(f.svg, y.ticks(4).map(int)) + 12, mr = narrow ? 14 : Math.max(widest(f.svg, [planText, paceText], 'vg-label'), widest(f.svg, [`+${int(plan.per)} a month`, paceSub])) + 14, top = 26, base = f.h - 40;
    y.range([base, top]);
    const x = d3.scalePoint().domain(months).range([ml + 8, f.w - mr]);
    const halo = (t) => t.style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', 4).style('stroke-linejoin', 'round');
    yGrid(f, y, ml, f.w - mr, int);
    // month names every three (six on a phone) months, with the year under the first month, each January and the last month
    const ticks = months.filter((m, i) => i % (narrow ? 12 : every) === 0);
    f.svg.append('g').selectAll('text').data(ticks).join('text').attr('class', 'vg-tick').attr('y', base + 16).attr('x', (m) => x(m))
      .attr('text-anchor', (m) => (m === months[0] ? 'start' : m === months[end] ? 'end' : 'middle'))
      .text((m) => mon(parseMonth(m)) + (m === months[0] || m === months[end] || m.slice(5, 7) === '12' ? ' ' + m.slice(0, 4) : ''));
    // today's pace carried forward: dotted grey from the latest count
    if (paceEnd != null && li < end) f.svg.append('line').attr('x1', x(last.month)).attr('y1', y(+last.active_members)).attr('x2', x(months[end])).attr('y2', y(Math.max(0, paceEnd)))
      .style('stroke', 'var(--color-fg-muted)').style('stroke-width', 2).style('stroke-dasharray', '2 4');
    // the plan: dashed green, with its target printed every three months
    f.svg.append('line').attr('x1', x(months[0])).attr('y1', y(plan.target[0])).attr('x2', x(months[end])).attr('y2', y(plan.target[end])).style('stroke', ok).style('stroke-width', 2).style('stroke-dasharray', '6 4');
    const marks = months.map((m, i) => ({ m, i })).filter((d) => d.i % every === 0 && d.i > 0 && d.i < end);
    f.svg.append('g').selectAll('circle').data(marks).join('circle').attr('r', 4.5).attr('cx', (d) => x(d.m)).attr('cy', (d) => y(plan.target[d.i])).style('fill', 'var(--color-panel)').style('stroke', ok).style('stroke-width', 2);
    halo(f.svg.append('g').selectAll('text').data(marks).join('text').attr('class', 'vg-label').attr('text-anchor', 'middle').attr('x', (d) => x(d.m)).attr('y', (d) => y(plan.target[d.i]) - 11).text((d) => int(plan.target[d.i])));
    f.svg.append('circle').attr('r', 5.5).attr('cx', x(months[end])).attr('cy', y(plan.target[end])).style('fill', ok).style('stroke', 'var(--color-panel)').style('stroke-width', 2);
    // end labels sit to the right of the chart, or above the line ends on a phone where there is no room beside it
    const lx = narrow ? x(months[end]) : x(months[end]) + 10, py = y(plan.target[end]), anchor = narrow ? 'end' : 'start';
    halo(f.svg.append('text').attr('class', 'vg-label').attr('text-anchor', anchor).attr('x', lx).attr('y', narrow ? py - 12 : py).attr('dy', narrow ? 0 : '0.32em').text(planText));
    if (!narrow) f.svg.append('text').attr('class', 'vg-tick').attr('x', lx).attr('y', py + 17).attr('dy', '0.32em').text(`+${int(plan.per)} a month`);
    if (paceEnd != null && li < end) {
      const ey = y(Math.max(0, paceEnd)), qy = narrow ? Math.max(ey - 10, py + 22) : Math.max(ey, py + 40); // kept clear of the plan label when the two land close together
      halo(f.svg.append('text').attr('class', 'vg-label').attr('text-anchor', anchor).attr('x', lx).attr('y', qy).attr('dy', narrow ? 0 : '0.32em').text(paceText));
      if (!narrow) f.svg.append('text').attr('class', 'vg-tick').attr('x', lx).attr('y', qy + 17).attr('dy', '0.32em').text(paceSub);
    }
    // actual members: solid line and a dot for every month reported
    f.svg.append('path').datum(actual).attr('fill', 'none').style('stroke', brand).style('stroke-width', 2.5).attr('d', d3.line().x((r) => x(r.month)).y((r) => y(+r.active_members)));
    f.svg.append('g').selectAll('circle').data(actual).join('circle').attr('r', (r) => (r === last ? 5.5 : 4)).attr('cx', (r) => x(r.month)).attr('cy', (r) => y(+r.active_members)).style('fill', brand).style('stroke', 'var(--color-panel)').style('stroke-width', 2);
    const above = +last.active_members > plan.target[li] || li > end - 3;
    halo(f.svg.append('text').attr('class', 'vg-label').attr('x', x(last.month) + (li > end - 3 ? -8 : 10)).attr('text-anchor', li > end - 3 ? 'end' : 'start')
      .attr('y', y(+last.active_members) + (above ? -14 : 18)).text(`Today: ${int(+last.active_members)} members`));
    const half = x.step() / 2;
    hover(f.svg.append('g').selectAll('rect').data(months).join('rect').attr('x', (m) => x(m) - half).attr('width', x.step()).attr('y', top - 8).attr('height', base - top + 8).style('fill', 'transparent'), f, (m) => {
      const i = months.indexOf(m), r = actual.find((a) => a.month === m), want = plan.target[i];
      if (!r) return [monthYear(parseMonth(m)), `Plan target: ${int(want)}`, 'Not reported yet'];
      const d = Math.round(want - +r.active_members);
      return [monthYear(parseMonth(m)), `Active members: ${int(+r.active_members)}`, `Plan target: ${int(want)}`, i === 0 ? 'The plan starts here' : d > 0 ? `${int(d)} behind plan` : d < 0 ? `${int(-d)} ahead of plan` : 'On plan'];
    });
  });
  dash.draw('chart-members', (el) => {
    const d = rowsOf(el, ['monthly']); if (!d) return;
    const known = d[0].filter((r) => r.active_members != null);
    if (!known.length) { el.textContent = 'The member count appears once the starting number is entered.'; return; }
    const road = memberRoadRows(known);
    if (!road.per) { lineChart(el, road.actual, { key: 'active_members', name: 'Active members', fmt: int, goal: GOAL_MEMBERS() }); return; }
    memberRoad(el, road, GOAL_MEMBERS());
  });
  dash.draw('member-pace-note', (el) => {
    const d = rowsOf(el, ['monthly']); if (!d) return;
    const known = d[0].filter((r) => r.active_members != null);
    const road = memberRoadRows(known);
    if (!known.length || !road.per) { el.style.display = 'none'; return; }
    const i = road.actual.length - 1, now = +road.actual[i].active_members, want = road.pace[i], gap = Math.round(want - now);
    el.style.display = '';
    el.textContent = `${int(now)} members in ${monthYear(parseMonth(road.actual[i].month))}. The goal line of ${int(road.per)} new members a month, counted from ${monthYear(parseMonth(road.actual[0].month))}, puts this month at ${int(want)}, so membership is ${gap > 0 ? int(gap) + ' behind the goal line' : gap < 0 ? int(-gap) + ' ahead of the goal line' : 'on the goal line'}.`;
  });
  // Revenue page headline: the last 30 days (today and the 29 before it) against the 30-day goals
  dash.draw('rev-rolling', (el) => {
    const r = window.VG_ROLLING30;
    if (!r) { el.textContent = dash.data('monthly').status === 'ok' ? 'The 30-day totals are not available yet.' : '—'; return; }
    const g = (window.VG_GOALS || {}).rolling30 || {};
    const goalRev = g.revenue != null ? +g.revenue : 40000, goalTicket = g.avg_ticket != null ? +g.avg_ticket : 150;
    const rev = +r.revenue, visits = +r.visits, ticket = visits ? +r.revenue_visits / visits : null;
    const span = `${shortDay(r.from)} to ${shortDay(r.to)}`;
    // until live tracking is 30 days old the window is only partly filled, so say how much of it has numbers
    const partial = r.first_sale && r.first_sale > r.from ? ` Live tracking began ${shortDay(r.first_sale)}, so only ${Math.round((parseMonth(r.to) - parseMonth(r.first_sale)) / 864e5) + 1} of the 30 days have numbers.` : '';
    el.replaceChildren(
      goalTile({ label: 'Total revenue, last 30 days', value: money(rev), bench: `Goal: ${money(goalRev)} in 30 days`, hit: rev >= goalRev, share: rev / goalRev, state: 'Below goal',
        detail: `${span}.${partial}` }),
      goalTile({ label: 'Average ticket, last 30 days', value: ticket == null ? '—' : money(ticket), bench: `Goal: above ${money(goalTicket)}`, hit: ticket != null && ticket > goalTicket, share: ticket == null ? 0 : ticket / goalTicket, state: ticket == null ? 'No visits yet' : 'Below goal',
        detail: visits ? `${money(+r.revenue_visits)} in services and products across ${int(visits)} visits.` : 'No completed visits in the last 30 days.' }),
    );
  });
  dash.draw('chart-revenue', (el) => {
    const d = rowsOf(el, ['monthly']); if (!d) return;
    stackedBars(el, d[0], STREAMS.map(([key, label], i) => ({ key, label, color: dash.colors[i] })), thousands, money);
  });
  dash.draw('chart-sellers', (el) => {
    const d = rowsOf(el, ['sellers']); if (!d) return;
    const rows = [...d[0]].sort((a, b) => +b.revenue - +a.revenue).slice(0, 10);
    hBars(el, rows, {
      label: 'item', key: 'revenue', fmt: money,
      color: (r) => (r.type === 'Product' ? dash.colors[1] : dash.colors[0]),
      tip: (r) => [r.item, `${r.type}`, `Revenue: ${money(+r.revenue)}`, `Sold: ${int(+r.units)}`],
    });
  });
  dash.draw('chart-rev-projection', (el) => {
    const d = rowsOf(el, ['weekly']); if (!d) return;
    const p = projection(d[0]);
    if (!p) { el.textContent = 'The projection appears once two full weeks are reported.'; return; }
    const { goal, base, start, done, cases, weeksExact, weeksTo, dateIn, targets } = p;
    const narrow = el.clientWidth < 560;
    const f = frame(el, narrow ? 300 : 340), brand = dash.colors[0], ok = 'var(--color-ok)';
    el.closest('.vg-card').style.setProperty('--road-brand', brand);
    const day = d3.utcFormat('%b %-d'), fullDay = d3.utcFormat('%b %-d, %Y');
    const halo = (t) => t.style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', 4).style('stroke-linejoin', 'round');
    const live = cases.filter((c) => c.pct > 0);
    // the chart runs until the slowest case reaches the goal, and never past a year and a half
    const reach = weeksTo(goal, d3.min(live, (c) => c.pct));
    const horizon = Math.min(78, (reach == null ? 26 : reach) + 3);
    const yMax = Math.max(goal, base) * 1.1;
    const y = d3.scaleLinear().domain([0, yMax]);
    const ml = widest(f.svg, y.ticks(4).map(thousands)) + 12, mr = narrow ? 10 : 24, top = 16, floor = f.h - 30;
    y.range([floor, top]);
    const x = d3.scaleLinear().domain([-(done.length - 1) - 0.7, horizon]).range([ml, f.w - mr]);
    yGrid(f, y, ml, f.w - mr, thousands);
    f.svg.append('line').attr('x1', ml).attr('x2', f.w - mr).attr('y1', y(goal)).attr('y2', y(goal))
      .style('stroke', ok).style('stroke-dasharray', '5 4').style('stroke-width', 1.5);
    halo(f.svg.append('text').attr('class', 'vg-tick').attr('x', ml + 6).attr('y', y(goal) - 6).style('fill', ok).text(`Goal ${money(goal)}`));
    // each case as a curve from last week's revenue, stopped where it leaves the top of the chart
    const value = (c, w) => base * Math.pow(1 + c.pct / 100, w);
    for (const c of live) {
      c.end = Math.min(horizon, weeksExact(yMax, c.pct) ?? horizon);
      c.pts = d3.range(0, c.end, 0.5).concat(c.end).map((w) => [x(w), y(Math.min(yMax, value(c, w)))]);
    }
    const byPace = [...live].sort((a, b) => b.pct - a.pct), fastest = byPace[0], slowest = byPace[byPace.length - 1];
    if (fastest !== slowest) {
      f.svg.append('path').attr('d', 'M' + [...fastest.pts, [x(slowest.end), y(yMax)], ...[...slowest.pts].reverse()].map((q) => q.join(' ')).join('L') + 'Z')
        .style('fill', brand).style('opacity', 0.09);
    }
    const stroke = { pace: [2.75, null, 1], moderate: [2, '7 6', 0.65], conservative: [2, '1 5', 1] };
    for (const c of [...live].reverse()) {
      const [sw, dash_, op] = stroke[c.key];
      f.svg.append('path').attr('d', d3.line()(c.pts)).attr('fill', 'none').style('stroke', brand).style('stroke-width', sw)
        .style('stroke-dasharray', dash_).style('stroke-linecap', 'round').style('opacity', op);
    }
    // the finished weeks, as bars at the left
    const weeks = done.map((w, i) => ({ w, i: i - (done.length - 1), prev: i ? +done[i - 1].revenue : 0 }));
    const step = x(1) - x(0), bw = Math.max(3, Math.min(14, step * 0.66));
    f.svg.append('g').selectAll('rect').data(weeks).join('rect').attr('x', (r) => x(r.i) - bw / 2).attr('width', bw).attr('rx', Math.min(3, bw / 3))
      .attr('y', (r) => y(+r.w.revenue)).attr('height', (r) => Math.max(1, floor - y(+r.w.revenue)))
      .style('fill', (r) => (+r.w.revenue >= goal ? ok : brand));
    // months along the bottom, the year under the first one and each January
    const t0 = parseMonth(start), weekOf = (dt) => (dt - t0) / 6048e5;
    const every = narrow ? 3 : f.w < 800 ? 2 : 1;
    const months = d3.utcMonth.range(d3.utcMonth.ceil(t0), d3.utcDay.offset(t0, horizon * 7 + 1))
      .filter((m) => x(weekOf(m)) - x(0) >= 44 && x(weekOf(m)) <= f.w - mr - 4).filter((m, i) => i % every === 0);
    f.svg.append('g').selectAll('text').data(months).join('text').attr('class', 'vg-tick').attr('text-anchor', 'middle').attr('y', floor + 16)
      .attr('x', (m) => x(weekOf(m))).text((m, i) => mon(m) + (i === 0 || m.getUTCMonth() === 0 ? ' ' + m.getUTCFullYear() : ''));
    f.svg.append('text').attr('class', 'vg-tick').attr('text-anchor', 'end').attr('y', floor + 16).attr('x', x(0) + bw / 2 + 2).text(weekDay(start));
    // a dot where each benchmark is reached: filled at the current pace, open in the conservative case
    const marks = (key) => { const c = live.find((k) => k.key === key); return !c ? [] : targets.map((t) => ({ t, at: weeksExact(t, c.pct), on: dateIn(weeksTo(t, c.pct)) })).filter((m) => m.at <= horizon); };
    const slow = marks('conservative'), fast = marks('pace');
    f.svg.append('g').selectAll('circle').data(slow).join('circle').attr('r', 4.5).attr('cx', (m) => x(m.at)).attr('cy', (m) => y(m.t))
      .style('fill', 'var(--color-panel)').style('stroke', brand).style('stroke-width', 2);
    if (!narrow) halo(f.svg.append('g').selectAll('text').data(slow).join('text').attr('class', 'vg-tick').attr('x', (m) => x(m.at) + 9).attr('y', (m) => y(m.t)).attr('dy', '0.32em').text((m) => day(m.on)));
    f.svg.append('g').selectAll('circle').data(fast).join('circle').attr('r', 5.5).attr('cx', (m) => x(m.at)).attr('cy', (m) => y(m.t))
      .style('fill', brand).style('stroke', 'var(--color-panel)').style('stroke-width', 2);
    // the labels sit left of their dots, clear of the curves, unless any of them would run into the axis or the goal's own label
    const labelOf = (m) => `${thousands(m.t)} · ${day(m.on)}`, room = widest(f.svg, fast.map(labelOf), 'vg-label') + 10;
    const goalText = ml + 6 + widest(f.svg, [`Goal ${money(goal)}`]) + 8;
    const left = fast.every((m) => x(m.at) - room >= (m.t === goal ? goalText : ml));
    halo(f.svg.append('g').selectAll('text').data(fast).join('text').attr('class', 'vg-label').attr('dy', '0.32em').attr('y', (m) => y(m.t))
      .attr('text-anchor', left ? 'end' : 'start').attr('x', (m) => x(m.at) + (left ? -10 : 10)).text(labelOf));
    // hover a benchmark's line for all three dates, or a bar for that week
    const when = (t, c) => { const n = weeksTo(t, c.pct); return `${c.label} (${d3.format('.0f')(c.pct)}% a week): ${n == null ? 'not reached' : `${fullDay(dateIn(n))}, in ${int(n)} ${n === 1 ? 'week' : 'weeks'}`}`; };
    hover(f.svg.append('g').selectAll('rect').data(targets).join('rect').attr('x', ml).attr('width', f.w - mr - ml)
      .attr('y', (t) => y(t) - 14).attr('height', 28).style('fill', 'transparent'), f,
      (t) => [`${money(t)} a week`, ...cases.map((c) => when(t, c))]);
    hover(f.svg.append('g').selectAll('rect').data(weeks).join('rect').attr('x', (r) => x(r.i) - step / 2).attr('width', step)
      .attr('y', y(Math.min(yMax, d3.max(weeks, (r) => +r.w.revenue) * 1.5))).attr('height', (r, i, n) => floor - +d3.select(n[i]).attr('y')).style('fill', 'transparent'), f,
      (r) => { const g = r.prev > 0 ? Math.round((+r.w.revenue / r.prev - 1) * 100) : null;
        return [`Week reported ${weekDay(r.w.report_date || r.w.week_end)}`, `Revenue: ${money(+r.w.revenue)}`,
          ...(g != null ? [`Week over week: ${g > 0 ? '+' : ''}${g}%`] : []), `Goal: ${money(goal)}`]; });
  });
  dash.draw('chart-week-revenue', (el) => {
    const d = rowsOf(el, ['rev_weeks', 'rev_headline']); if (!d) return;
    const rows = d[0], goal = d[1][0] ? d[1][0].goal : 20000;
    const f = frame(el, 300);
    const y = d3.scaleLinear().domain([0, Math.max(goal * 1.15, d3.max(rows, (r) => r.revenue) * 1.12)]).nice(4);
    const ml = widest(f.svg, y.ticks(4).map(thousands)) + 12, top = 16, base = f.h - 44;
    y.range([base, top]);
    const x = d3.scaleBand().domain(rows.map((r) => r.report_date)).range([ml, f.w - 4]).padding(0.3);
    yGrid(f, y, ml, f.w - 4, thousands);
    f.svg.append('line').attr('x1', ml).attr('x2', f.w - 4).attr('y1', y(goal)).attr('y2', y(goal))
      .style('stroke', 'var(--color-ok)').style('stroke-dasharray', '5 4').style('stroke-width', 1.5);
    const g = f.svg.append('g').selectAll('g').data(rows).join('g');
    g.append('rect').attr('x', (r) => x(r.report_date)).attr('width', x.bandwidth()).attr('rx', 3)
      .attr('y', (r) => y(r.revenue)).attr('height', (r) => Math.max(1, base - y(r.revenue)))
      .style('fill', (r) => (r.revenue >= goal ? 'var(--color-ok)' : dash.colors[0])).style('opacity', (r) => (r.done ? 1 : 0.45));
    f.svg.append('text').attr('class', 'vg-tick').attr('x', ml + 6).attr('y', y(goal) - 6).style('fill', 'var(--color-ok)')
      .style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', 4).style('stroke-linejoin', 'round').text(`Goal ${money(goal)}`);
    const roomy = x.bandwidth() >= 30;
    if (roomy) {
      g.append('text').attr('class', 'vg-label').attr('text-anchor', 'middle').attr('x', (r) => x(r.report_date) + x.bandwidth() / 2)
        .attr('y', (r) => y(r.revenue) - 6).text((r) => '$' + d3.format(',.1f')(r.revenue / 1000) + 'k');
    }
    const step = tickStep(f.w, rows.length);
    const ticked = rows.filter((r, i) => (rows.length - 1 - i) % step === 0);
    const tick = f.svg.append('g').selectAll('g').data(ticked).join('g')
      .attr('transform', (r) => `translate(${x(r.report_date) + x.bandwidth() / 2},${base})`);
    tick.append('text').attr('class', 'vg-tick').attr('text-anchor', 'middle').attr('y', 16).text((r) => (r.done ? weekDay(r.report_date) : 'This week'));
    // week-over-week change under each finished week
    tick.filter((r) => r.done && r.growth_pct != null).append('text').attr('class', 'vg-label').attr('text-anchor', 'middle').attr('y', 32)
      .style('fill', (r) => (r.growth_pct >= 0 ? 'var(--color-ok)' : 'var(--color-bad)'))
      .text((r) => (r.growth_pct > 0 ? '+' : r.growth_pct < 0 ? '−' : '') + int(Math.abs(r.growth_pct)) + '%');
    hover(g.append('rect').attr('x', (r) => x(r.report_date) - x.step() * 0.15).attr('width', x.step())
      .attr('y', top).attr('height', base - top).style('fill', 'transparent'), f,
      (r) => [r.done ? `Week reported ${weekDay(r.report_date)}` : 'This week so far', `Revenue: ${money(r.revenue)}`,
        ...(r.growth_pct != null ? [`Week over week: ${r.growth_pct > 0 ? '+' : ''}${r.growth_pct}%`] : []), `Goal: ${money(goal)}`]);
  });
  // ----- Weekly revenue: Mangomint vs Relay -----
  // The bank numbers load after the rest of the page, so each piece waits for them.
  const vsBank = () => { const s = dash.data('rev_vs_bank'); return s.status === 'ok' ? s.data : null; };
  const vsWait = (el, quiet) => { el.textContent = quiet ? '' : dash.data('weekly').status === 'ok' ? relayWait() : '—'; };
  const signedMoney = (v, fmt = money) => (Math.round(v) < 0 ? '−' : Math.round(v) > 0 ? '+' : '') + fmt(Math.abs(v));
  const VS_SERIES = [
    { key: 'mangomint', label: 'Mangomint', color: () => dash.colors[0] },
    { key: 'bank', label: 'Relay deposits', color: () => dash.colors[1] },
  ];
  dash.draw('vs-bank-meta', (el) => {
    const meta = (relayRows('relay_meta') || [])[0];
    el.textContent = meta && meta.synced_at ? `Bank copied from Relay ${stamp(new Date(meta.synced_at))}` : '';
  });
  // last week's two figures and the gap between them; the coloured squares are also the chart's key
  dash.draw('vs-bank-head', (el) => {
    const rows = vsBank(); if (!rows) return vsWait(el, true);
    const last = rows.filter((r) => r.done).pop();
    if (!last) { el.textContent = 'The comparison appears once a full week of live Mangomint data is in.'; return; }
    const stat = (label, value, color, cls) => {
      const box = mk('div'), k = mk('p', 'vg-k');
      if (color) { const sw = mk('i'); sw.style.background = color; k.append(sw); }
      k.append(label);
      box.append(k, mk('p', 'vg-big' + (cls ? ' ' + cls : ''), value));
      return box;
    };
    el.replaceChildren(
      ...VS_SERIES.map((s) => stat(`${s.label}, last week`, money(last[s.key]), s.color())),
      stat('Difference', signedMoney(last.difference), null, Math.round(last.difference) < 0 ? 'vg-vs-short' : ''),
    );
  });
  // every finished week added up: one week can be thrown by payout timing, the running total much less so
  dash.draw('vs-bank-total', (el) => {
    const rows = vsBank(); if (!rows) return vsWait(el, true);
    const done = rows.filter((r) => r.done);
    if (!done.length) { el.textContent = ''; return; }
    const mm = d3.sum(done, (r) => r.mangomint), bank = d3.sum(done, (r) => r.bank), gap = bank - mm;
    const pct = mm > 0 ? ` (${Math.round((Math.abs(gap) / mm) * 100)}%)` : '';
    const verdict = Math.round(gap) < 0 ? `${money(-gap)}${pct} less reached the bank than Mangomint reported`
      : Math.round(gap) > 0 ? `${money(gap)}${pct} more reached the bank than Mangomint reported` : 'the two match';
    el.textContent = `${done.length === 1 ? 'The one finished week' : `All ${int(done.length)} finished weeks`} since ${shortDay(done[0].week_start)}: Mangomint ${money(mm)}, Relay ${money(bank)}, so ${verdict}.`;
  });
  dash.draw('chart-vs-bank', (el) => {
    const rows = vsBank(); if (!rows) return vsWait(el);
    if (!rows.length) { el.textContent = 'The comparison appears once a full week of live Mangomint data is in.'; return; }
    const f = frame(el, 300);
    const kLabel = (v) => (v < 1000 ? money(v) : '$' + d3.format(',.1f')(v / 1000) + 'k');
    const y = d3.scaleLinear().domain([0, (d3.max(rows, (r) => Math.max(r.mangomint, r.bank)) || 1) * 1.15]).nice(4);
    const ml = widest(f.svg, y.ticks(4).map(thousands)) + 12, top = 16, base = f.h - 44;
    y.range([base, top]);
    const x = d3.scaleBand().domain(rows.map((r) => r.report_date)).range([ml, f.w - 4]).paddingInner(0.25).paddingOuter(0.15);
    // the two bars sit together in the middle of their week, and stop widening at 44px so a short history is not a row of slabs
    const between = 2, bw = Math.max(2, Math.min(44, (x.bandwidth() - between) / 2));
    const left = (r, i) => x(r.report_date) + (x.bandwidth() - (bw * 2 + between)) / 2 + i * (bw + between);
    yGrid(f, y, ml, f.w - 4, thousands);
    const g = f.svg.append('g').selectAll('g').data(rows).join('g');
    const roomy = bw + between >= widest(f.svg, rows.flatMap((r) => [kLabel(r.mangomint), kLabel(r.bank)]), 'vg-label') + 4;
    VS_SERIES.forEach((s, i) => {
      g.append('rect').attr('x', (r) => left(r, i)).attr('width', bw).attr('rx', Math.min(3, bw / 3))
        .attr('y', (r) => y(r[s.key])).attr('height', (r) => Math.max(1, base - y(r[s.key])))
        .style('fill', s.color()).style('opacity', (r) => (r.done ? 1 : 0.45));
      if (roomy) {
        g.append('text').attr('class', 'vg-label').attr('text-anchor', 'middle').attr('x', (r) => left(r, i) + bw / 2)
          .attr('y', (r) => y(r[s.key]) - 6).text((r) => kLabel(r[s.key]));
      }
    });
    const step = tickStep(f.w, rows.length);
    const ticked = rows.filter((r, i) => (rows.length - 1 - i) % step === 0);
    const tick = f.svg.append('g').selectAll('g').data(ticked).join('g')
      .attr('transform', (r) => `translate(${x(r.report_date) + x.bandwidth() / 2},${base})`);
    const tight = x.step() * step < 62;
    tick.append('text').attr('class', 'vg-tick').attr('text-anchor', 'middle').attr('y', 16).text((r) => (r.done ? weekDay(r.report_date) : tight ? 'Now' : 'This week'));
    // under each finished week: how far the bank is from Mangomint
    tick.filter((r) => r.done).append('text').attr('class', 'vg-label').attr('text-anchor', 'middle').attr('y', 32)
      .style('fill', (r) => (Math.round(r.difference) < 0 ? 'var(--color-bad)' : 'var(--color-ok)'))
      .text((r) => signedMoney(r.difference, tight ? thousands : money));
    hover(g.append('rect').attr('x', (r) => x(r.report_date) - (x.step() - x.bandwidth()) / 2).attr('width', x.step())
      .attr('y', top).attr('height', base - top).style('fill', 'transparent'), f,
      (r) => [`${r.done ? `Week reported ${weekDay(r.report_date)}` : 'This week so far'} · ${shortDay(r.week_start)} to ${shortDay(r.week_end)}`,
        `Mangomint: ${cents(r.mangomint)}`,
        `Relay deposits: ${cents(r.bank)} (${plural(r.deposits, 'deposit', 'deposits')})`,
        `Difference: ${signedMoney(r.difference, cents)}${r.mangomint > 0 ? ` (${signedMoney((r.difference / r.mangomint) * 100, (v) => int(v) + '%')})` : ''}`,
        ...(r.done ? [] : ['Both sides are still filling in'])]);
  });
  // the three biggest reasons behind each finished week's gap, newest week first, under one block for all the weeks together
  const WHY_KEYS = ['not_card', 'timing', 'extras', 'fees', 'other_deposits', 'unexplained'];
  const WHY_TITLE = {
    not_card: 'Rung up, but not paid by card', timing: 'Payout timing', extras: 'Tips and sales tax',
    fees: 'Card processing fees', other_deposits: 'Deposits that were not card payouts', unexplained: 'Not explained',
  };
  const clip = (t, n) => (t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t);
  function whyDetail(key, r, all) {
    if (key === 'not_card') {
      const lead = `${plural(r.sales.length, 'sale', 'sales')} with no card payout: `;
      if (all) { // across all the weeks, the same service keeps coming up, so group by service
        const groups = tally(r.sales.map((x) => ({ ...x, amount: +x.amount })), (x) => x.item || 'Sale').slice(0, 5);
        const rest = r.sales.length - d3.sum(groups, (g) => g.count);
        return lead + groups.map((g) => `${clip(g.label, 38)}${g.count > 1 ? ` ×${int(g.count)}` : ''} ${money(g.amount)}`).join(' · ') + (rest > 0 ? ` · and ${int(rest)} more` : '');
      }
      const one = (x) => `${shortDay(x.day)} ${clip(x.item || 'Sale', 38)} ${money(+x.amount)}${x.method ? ` (${x.method.toLowerCase()})` : ''}`;
      const shown = r.sales.slice(0, 4), more = r.sales.length - shown.length;
      return lead + shown.map(one).join(' · ') + (more > 0 ? ` · and ${int(more)} more` : '');
    }
    if (key === 'timing') {
      if (all) return 'Card sales are paid out the next business day, so the first week received money for sales made before it and the last week is still owed its final sales.';
      const bits = [];
      if (r.carry_in >= 1) bits.push(`${money(r.carry_in)} of card sales from the week before was paid out in this week`);
      if (r.carry_out >= 1) bits.push(`${money(r.carry_out)} of this week's card sales was paid out the week after`);
      return bits.join('; ') + '.';
    }
    if (key === 'extras') return `Deposited with the card payouts but not counted as revenue: ${money(r.tips)} in tips${r.tax >= 0.5 ? ` and ${money(r.tax)} in sales tax` : ''}.`;
    if (key === 'fees') return `About ${r.fee_pct}% of each card payout, kept by the card processor.`;
    if (key === 'other_deposits') return 'Money paid into the bank that did not come from Mangomint, such as cash or a check.';
    return 'What is left once the other reasons are counted.';
  }
  dash.draw('vs-bank-why', (el) => {
    const s = dash.data('rev_vs_bank_why');
    if (s.status !== 'ok') return vsWait(el);
    const weeks = s.data.filter((r) => Math.abs(r.difference) >= 1);
    if (!weeks.length) { el.textContent = s.data.length ? 'Mangomint and Relay match in every finished week.' : 'The reasons appear once a full week of live Mangomint data is in.'; return; }
    const sum = (k) => d3.sum(s.data, (r) => r[k]);
    const total = {
      all: true, difference: sum('difference'), tips: sum('tips'), tax: sum('tax'), fee_pct: s.data[0].fee_pct,
      sales: s.data.flatMap((r) => r.sales).sort((a, b) => +b.amount - +a.amount),
      ...Object.fromEntries(WHY_KEYS.map((k) => [k, sum(k)])),
    };
    const tone = (v) => (Math.round(v) < 0 ? 'vg-why-less' : Math.round(v) > 0 ? 'vg-why-more' : '');
    const block = (r, name, span) => {
      const box = mk('div', 'vg-why-week'), head = mk('div', 'vg-why-head');
      head.append(mk('b', null, name), mk('span', 'vg-note', span), mk('span', 'vg-why-gap ' + tone(r.difference), signedMoney(r.difference)));
      const list = mk('ol', 'vg-why-list');
      const top = WHY_KEYS.map((k) => ({ k, v: r[k] })).filter((x) => Math.abs(x.v) >= 1).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 3);
      for (const x of top) {
        const li = mk('li'), text = mk('div');
        text.append(mk('b', null, WHY_TITLE[x.k]), mk('span', 'vg-note', whyDetail(x.k, r, !!r.all)));
        li.append(mk('span', 'vg-why-amt ' + tone(x.v), signedMoney(x.v)), text);
        list.append(li);
      }
      box.append(head, list);
      return box;
    };
    const first = s.data[0], last = s.data[s.data.length - 1];
    el.replaceChildren(
      ...(s.data.length > 1 ? [block(total, `All ${int(s.data.length)} finished weeks`, `${shortDay(first.week_start)} to ${shortDay(last.week_end)}`)] : []),
      ...[...weeks].reverse().map((r) => block(r, `Week reported ${weekDay(r.report_date)}`, `${shortDay(r.week_start)} to ${shortDay(r.week_end)}`)),
    );
  });
  dash.draw('vs-bank-why-note', (el) => {
    const s = dash.data('rev_vs_bank_why');
    if (s.status !== 'ok' || !s.data.length) { el.textContent = ''; return; }
    const since = s.data[0].methods_since, guessed = s.data.some((r) => r.sales.some((x) => !x.method));
    const notCard = d3.sum(s.data, (r) => -r.not_card), paidIn = d3.sum(s.data, (r) => r.other_deposits);
    el.textContent = [
      'Each amount is its effect on the bank: a minus is money Mangomint counted that the bank did not get, a plus is money the bank got on top.',
      guessed ? `Mangomint has only sent the payment type since ${since ? shortDay(since) : 'late December'}; for earlier sales, "no card payout" means no Relay payout matches the sale by amount and date, so read those as likely rather than certain.` : '',
      notCard >= 1 && paidIn < 1 ? 'No cash or check deposits reached Relay in these weeks.' : '',
      'Card fees are an estimate.',
    ].filter(Boolean).join(' ');
  });
  dash.draw('chart-sources', (el) => {
    const d = rowsOf(el, ['sources']); if (!d) return;
    hBars(el, d[0].slice(0, 8), {
      label: 'source', key: 'new_clients', fmt: int, color: () => dash.colors[0],
      tip: (r) => [r.source, `New patients: ${int(+r.new_clients)}`, `Joined: ${int(+r.joined)}`],
    });
  });
  dash.draw('chart-rebook', (el) => {
    const d = rowsOf(el, ['provider_stats', 'levers']); if (!d) return;
    const clinic = (d[1].find((r) => r.lever === 'rebook') || {}).clinic_pct;
    hBars(el, d[0], {
      label: 'provider', key: 'rebook_pct', fmt: (v) => int(v) + '%', ref: clinic, refLabel: 'Clinic', goal: benchFor('rebook'), goalLabel: 'Clinic goal',
      color: (r) => (clinic && r.rebook_pct < clinic ? MUTED : dash.colors[0]),
      tip: (r) => [r.provider, `Rebook rate: ${r.rebook_pct}%`, `Visits: ${int(r.visits)}`, `Revenue: ${money(r.revenue)}`],
    });
  });
  dash.draw('provider-rows', (tbody) => {
    const s = dash.data('provider_stats');
    const cols = [['provider', String], ['visits', int], ['revenue', money], ['rebook_pct', (v) => v + '%'], ['new_clients', int], ['conv_pct', (v) => v + '%']];
    tbody.replaceChildren(...(s.status === 'ok' ? s.data : []).map((r) => {
      const tr = document.createElement('tr');
      for (const [k, f] of cols) { const td = document.createElement('td'); td.textContent = f(r[k]); tr.append(td); }
      return tr;
    }));
  });

  dash.draw('lever-rows', (tbody) => {
    const s = dash.data('levers');
    const cols = [['rank', int], ['name', String], ['impact', money]];
    tbody.replaceChildren(...(s.status === 'ok' ? s.data : []).map((r) => {
      const tr = document.createElement('tr');
      tr.dataset.key = r.lever;
      for (const [k, f] of cols) { const td = document.createElement('td'); td.textContent = r[k] == null ? '—' : f(r[k]); tr.append(td); }
      return tr;
    }));
  });

  // ---------- the levers the team is asked to pull: weekly scoreboard, new clients, provider coaching ----------

  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const shortDay = (iso) => d3.utcFormat('%b %-d')(parseMonth(iso));
  const kpiOf = (key) => [...ALL_KPIS, CONV_KPI].find((k) => k.key === key);
  const plural = (n, one, many) => `${int(n)} ${n === 1 ? one : many}`;
  function meter(share, hit) {
    const m = mk('span', 'vg-meter vg-meter-' + (hit ? 'hit' : 'go')), fill = mk('span');
    fill.style.width = Math.max(0, Math.min(100, (share || 0) * 100)) + '%';
    m.append(fill);
    return m;
  }
  // one goal tile: label, big number, benchmark, progress bar and a plain line saying what is left
  function goalTile({ label, value, bench, hit, share, detail, state }) {
    const t = mk('div', 'vg-tile' + (hit ? ' vg-tile-hit' : ''));
    const top = mk('div', 'vg-tile-top');
    top.append(mk('p', 'vg-k', label));
    if (state) top.append(mk('span', 'vg-chip vg-chip-' + (hit ? 'ok' : state === 'Missed' ? 'bad' : 'plain'), hit ? 'Hit' : state));
    t.append(top, mk('p', 'vg-tile-big', value));
    if (bench) t.append(mk('p', 'vg-note', bench));
    if (share != null) t.append(meter(share, hit));
    if (detail) t.append(mk('p', 'vg-note', detail));
    return t;
  }
  const latestWeek = () => {
    const s = dash.data('weekly');
    const all = s.status === 'ok' ? s.data : [];
    return { status: s.status, all, w: all[all.length - 1], done: all.filter(weekDone) };
  };

  // the card at the top of the Scorecard: this week's total revenue and nothing else
  dash.draw('scoreboard', (box) => {
    const { status, w } = latestWeek();
    if (!w) { box.textContent = status === 'ok' ? 'Waiting for the first week of numbers.' : '—'; return; }
    const live = !weekDone(w);
    const head = mk('div', 'vg-row');
    head.append(mk('h3', 'vg-h3', live ? 'This week' : 'Latest week'), mk('p', 'vg-meta', `${shortDay(w.week_start)} to ${shortDay(w.week_end)}`));
    const big = mk('p', 'vg-big vg-sb-big');
    big.append(mk('span', null, money(+w.revenue)), mk('small', null, ' total revenue'));
    box.replaceChildren(head, big);
  });

  // ---------- actions: the three benchmarks missed last week that matter most, and one thing to do about each ----------

  // one short instruction per KPI; revenue and its growth are results of the others, so they are never a flag
  // who: 'lead' = the operations lead (named in the goals), otherwise the group that does it
  const PLAYS = {
    new_clients: { who: 'lead', text: 'Ask every happy client for a review and a referral.' },
    onboarded: { who: 'Providers and front desk', text: 'Offer a membership at every checkout.' },
    rebook: { who: 'Providers and front desk', text: 'Rebook every client before they walk out the door.' },
    net_members: { who: 'lead', text: 'Personally invite five regulars to join this week.' },
    visits: { who: 'lead', text: 'Text clients not seen in 60 days to fill open slots.' },
    avg_spend: { who: 'Providers', text: 'Recommend one add-on at every visit.' },
    next_week_booked: { who: 'Front desk', text: 'Call overdue clients on Thursday to fill next week.' },
    cancel_rate: { who: 'Front desk', text: 'Confirm every appointment two days ahead.' },
    new_rebook: { who: 'Providers and front desk', text: 'Book every new client\'s second visit before they pay.' },
    member_cancels: { who: 'lead', text: 'Call each cancelling member the same day and offer a pause.' },
    product_attach: { who: 'Providers', text: 'Recommend one take-home product at every visit.' },
    packages: { who: 'Providers', text: 'Quote a series price for any multi-visit treatment.' },
    discount_rate: { who: 'lead', text: 'Discount only on approved offers.' },
    source_recorded: { who: 'Front desk', text: 'Ask every new client how they found us, and record it.' },
    online: { who: 'lead', text: 'Put the booking link in every text, email and profile.' },
  };
  const playOwner = (p) => (p.who === 'lead' ? (window.VG_GOALS || {}).owner || 'Operations lead' : p.who);
  const goalWords = (k, b) => (k.how === 'above' ? 'more than ' + benchFmt(k, b) : benchFmt(k, b) + (k.how === 'max' ? ' or less' : ' or more'));
  const redFlags = () => {
    const { status, all, done } = latestWeek();
    const last = done[done.length - 1];
    if (!last) return { status, last: null, flags: [] };
    const prev = all[all.indexOf(last) - 1];
    const flags = ALL_KPIS.filter((k) => PLAYS[k.key]) // already in ranked order
      .map((k) => ({ k, v: kpiVal(k, last, prev), b: kpiBench(k) }))
      .filter((x) => x.v != null && x.b != null && !kpiHit(x.k, x.v, x.b))
      .slice(0, 3);
    return { status, last, flags };
  };
  dash.draw('act-meta', (el) => {
    const { last, flags } = redFlags();
    const wk = last ? weekDay(last.report_date || last.week_end) : '';
    el.textContent = !last ? '' : flags.length ? `Top ${flags.length === 1 ? 'miss' : flags.length + ' misses'} from the week reported ${wk}, with one fix each.` : `From the week reported ${wk}`;
  });
  // one tight row per red flag: what was missed, the goal, and the single action to take
  dash.draw('act-flags', (box) => {
    const { status, last, flags } = redFlags();
    const none = (text) => { box.replaceChildren(mk('p', 'vg-act-none', text)); };
    if (!last) return none(status === 'ok' ? 'Waiting for the first finished week.' : '—');
    if (!flags.length) return none('No red flags. Every benchmark was hit last week, so keep doing what worked.');
    box.replaceChildren(...flags.map((f, i) => {
      const p = PLAYS[f.k.key];
      const row = mk('article', 'vg-flag');
      const num = mk('p', 'vg-flag-num');
      num.append(mk('b', null, f.k.fmt(f.v)), mk('span', null, 'goal ' + goalWords(f.k, f.b)));
      const act = mk('p', 'vg-flag-do');
      act.append(mk('b', null, p.text), mk('span', null, playOwner(p)));
      row.append(mk('span', 'vg-act-n', String(i + 1)), mk('h3', 'vg-flag-name', f.k.label), num, act);
      return row;
    }));
  });

  // ---------- new clients: who they are and whether they joined ----------

  const OUTCOMES = {
    membership: ['Member', 'ok'], package: ['Package', 'ok'], open: ['Not yet', 'warn'],
    not_joined: ['Did not join', 'plain'], upcoming: ['First visit booked', 'plain'], cancelled: ['Cancelled', 'bad'],
  };
  dash.draw('nc-tiles', (box) => {
    const { status, all, w, done } = latestWeek();
    const list = dash.data('new_client_list');
    if (!w) { box.textContent = status === 'ok' ? 'Waiting for the first week of numbers.' : '—'; return; }
    const people = list.status === 'ok' ? list.data : [];
    const kNew = kpiOf('new_clients'), kConv = kpiOf('conversion'), bNew = kpiBench(kNew), bConv = kpiBench(kConv);
    const live = !weekDone(w), state = live ? 'In progress' : 'Missed';
    const upcoming = people.filter((p) => p.outcome === 'upcoming').length;
    const open = people.filter((p) => p.outcome === 'open');
    const totalNew = d3.sum(all, (x) => +x.new_clients), totalJoined = d3.sum(all, (x) => +x.joined);
    const running = totalNew ? (totalJoined / totalNew) * 100 : null;
    const weekPct = +w.new_clients ? (+w.joined / +w.new_clients) * 100 : null;
    const soonest = open.length ? d3.min(open, (p) => +p.days_left) : null;
    box.replaceChildren(
      goalTile({ label: 'New clients this week', value: int(+w.new_clients), bench: 'Goal: ' + kpiText(kNew, bNew).toLowerCase(), hit: kpiHit(kNew, +w.new_clients, bNew), share: +w.new_clients / bNew, state,
        detail: upcoming ? `${plural(upcoming, 'more first visit is', 'more first visits are')} already booked.` : 'No first visits on the books yet.' }),
      goalTile({ label: 'Joined this week', value: weekPct == null ? '—' : pctFmt(weekPct), bench: 'Goal: ' + kpiText(kConv, bConv).toLowerCase(), hit: weekPct != null && kpiHit(kConv, weekPct, bConv), share: weekPct == null ? 0 : weekPct / bConv, state: weekPct == null ? null : state,
        detail: +w.new_clients ? `${int(+w.joined)} of ${plural(+w.new_clients, 'new client', 'new clients')} bought a membership or package.` : 'No new clients have come in yet this week.' }),
      goalTile({ label: 'Running conversion', value: running == null ? '—' : pctFmt(running), bench: 'Goal: ' + kpiText(kConv, bConv).toLowerCase(), hit: running != null && kpiHit(kConv, running, bConv), share: running == null ? 0 : running / bConv,
        detail: totalNew ? `${int(totalJoined)} of ${plural(totalNew, 'new client', 'new clients')} joined over the last ${plural(all.length, 'week', 'weeks')}.` : 'Starts counting with the first new client.' }),
      goalTile({ label: 'Still deciding', value: int(open.length), bench: 'New clients inside their first 30 days who have not joined',
        detail: open.length ? `Follow up now: the nearest window closes in ${plural(soonest, 'day', 'days')}.` : 'Nobody is waiting on a follow-up.' }),
    );
  });

  dash.draw('nc-list', (tbody) => {
    const s = dash.data('new_client_list');
    const note = (text) => { const tr = mk('tr'), td = mk('td', 'vg-hook-empty', text); td.colSpan = 7; tr.append(td); return tr; };
    if (s.status !== 'ok') { tbody.replaceChildren(note(s.status === 'loading' ? 'Loading…' : 'The client list could not be loaded. Press Refresh to try again.')); return; }
    if (!s.data.length) { tbody.replaceChildren(note('No new clients have been recorded since live tracking began. Each one appears here as soon as their first visit is booked.')); return; }
    tbody.replaceChildren(...s.data.map((p) => {
      const tr = mk('tr');
      tr.dataset.key = p.client_key;
      const cell = (label, text, sub) => {
        const td = mk('td', null, text == null || text === '' ? '—' : text);
        td.dataset.label = label;
        if (sub) td.append(mk('span', 'vg-hook-sub', sub));
        tr.append(td);
        return td;
      };
      const [name, tone] = OUTCOMES[p.outcome] || [sentence(p.outcome), 'plain'];
      cell('Client', p.client || 'Name not recorded');
      cell('First visit', shortDay(p.first_date), p.service);
      cell('Provider', p.provider);
      cell('Source', p.source);
      const td = cell('Result', '');
      td.textContent = '';
      td.append(mk('span', 'vg-chip vg-chip-' + tone, name));
      const sub = p.outcome === 'membership' || p.outcome === 'package' ? [p.joined_item, p.joined_on && 'on ' + shortDay(p.joined_on)].filter(Boolean).join(' ')
        : p.outcome === 'open' ? `${plural(+p.days_left, 'day', 'days')} left to count`
        : p.outcome === 'upcoming' ? 'Counts once they come in' : '';
      if (sub) td.append(mk('span', 'vg-hook-sub', sub));
      cell('Next visit', p.next_visit ? shortDay(p.next_visit) : p.outcome === 'upcoming' || p.outcome === 'cancelled' ? '—' : 'None booked');
      cell('Spent', money(+p.spend || 0));
      return tr;
    }));
  });
  dash.draw('nc-list-summary', (elm) => {
    const s = dash.data('new_client_list');
    if (s.status !== 'ok' || !s.data.length) { elm.textContent = ''; return; }
    const joined = s.data.filter((p) => p.outcome === 'membership' || p.outcome === 'package').length;
    const came = s.data.filter((p) => p.outcome !== 'upcoming' && p.outcome !== 'cancelled').length;
    elm.textContent = `${plural(s.data.length, 'new client', 'new clients')} · ${int(came)} came in · ${int(joined)} joined`;
  });

  dash.draw('nc-record', (tbody) => {
    const { status, all } = latestWeek();
    if (!all.length) { const tr = mk('tr'), td = mk('td', 'vg-hook-empty', status === 'ok' ? 'No weeks to show yet.' : '—'); td.colSpan = 5; tr.append(td); tbody.replaceChildren(tr); return; }
    const bench = kpiBench(kpiOf('conversion'));
    let cumNew = 0, cumJoined = 0;
    const rows = all.map((w) => {
      cumNew += +w.new_clients; cumJoined += +w.joined;
      return { w, pct: +w.new_clients ? (+w.joined / +w.new_clients) * 100 : null, run: cumNew ? (cumJoined / cumNew) * 100 : null, cumNew, cumJoined };
    }).reverse();
    tbody.replaceChildren(...rows.map((r) => {
      const tr = mk('tr');
      const done = weekDone(r.w);
      const narrow = (tbody.closest('.vg-scroll') || tbody).clientWidth < 520;
      tr.append(mk('td', null, done ? (narrow ? '' : 'Week reported ') + weekDay(r.w.report_date || r.w.week_end) : narrow ? 'Now' : 'This week so far'));
      tr.append(mk('td', null, int(+r.w.new_clients)), mk('td', null, int(+r.w.joined)));
      tr.append(mk('td', r.pct == null ? null : r.pct > bench ? 'vg-good' : done ? 'vg-bad' : null, r.pct == null ? '—' : pctFmt(r.pct)));
      const run = mk('td', r.run == null ? null : r.run > bench ? 'vg-good' : null, r.run == null ? '—' : pctFmt(r.run));
      if (r.run != null) run.append(mk('span', 'vg-hook-sub', `${int(r.cumJoined)} of ${int(r.cumNew)}`));
      tr.append(run);
      return tr;
    }));
  });

  // ---------- webhooks: the latest events Mangomint sent ----------

  const HOOK_NAMES = {
    AppointmentCreated: 'Appointment booked', AppointmentUpdated: 'Appointment changed', AppointmentDeleted: 'Appointment deleted',
    SaleCompleted: 'Sale completed', SaleReopened: 'Sale reopened', SaleVoided: 'Sale voided', ping: 'Connection test',
  };
  const spaced = (t) => String(t || '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  const sentence = (t) => { const x = spaced(t).toLowerCase(); return x ? x[0].toUpperCase() + x.slice(1) : ''; };
  const hookName = (r) => (r.kind === 'AppointmentDeleted' && r.cancellation ? 'Appointment cancelled' : HOOK_NAMES[r.kind] || sentence(r.kind) || 'Unknown event');
  const cents = d3.format('$,.2f');
  const stamp = (d) => (isNaN(d) ? '—' : d.toLocaleString([], {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  }));
  // appointment times arrive as clinic clock time with no zone, so they are shown exactly as written
  const clinicTime = (t) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(t || ''); return m ? stamp(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])) : null; };

  dash.draw('hook-rows', (tbody) => {
    const s = dash.data('webhooks');
    const note = (text) => {
      const tr = document.createElement('tr'), td = document.createElement('td');
      td.colSpan = 6; td.className = 'vg-hook-empty'; td.textContent = text; tr.append(td);
      return tr;
    };
    if (s.status !== 'ok') { tbody.replaceChildren(note(s.status === 'loading' ? 'Loading…' : 'The event list could not be loaded. Press Refresh to try again.')); return; }
    if (!s.data.length) { tbody.replaceChildren(note('No events have arrived from Mangomint yet.')); return; }
    tbody.replaceChildren(...s.data.map((r) => {
      const tr = document.createElement('tr');
      tr.dataset.key = r.id;
      const cell = (text, sub) => {
        const td = document.createElement('td');
        td.textContent = text == null || text === '' ? '—' : text;
        if (sub) { const sp = document.createElement('span'); sp.className = 'vg-hook-sub'; sp.textContent = sub; td.append(sp); }
        tr.append(td);
        return td;
      };
      const when = clinicTime(r.appt_at);
      const sub = [when && 'Appointment on ' + when, r.first_visit && 'First visit', r.cancellation && sentence(r.cancellation), r.note || (r.failed && 'Saved, but could not be added to the numbers')]
        .filter(Boolean).join(' · ');
      cell(stamp(new Date(r.received_at)));
      cell(hookName(r));
      cell(r.client);
      cell(r.items, sub);
      cell(r.provider);
      cell(r.amount == null || isNaN(+r.amount) ? null : cents(+r.amount));
      return tr;
    }));
  });
  dash.draw('hook-summary', (el) => {
    const s = dash.data('webhooks');
    const n = s.status === 'ok' ? s.data.length : 0;
    el.textContent = n ? `Showing ${n} · latest ${stamp(new Date(s.data[0].received_at))}` : '';
  });

  // ---------- Relay Banking: balances, spending and the flow of money through the accounts ----------
  // relay_tx is every payment into or out of the bank; relay_moves is transfers between the clinic's own accounts.

  const isoDay = d3.utcFormat('%Y-%m-%d');
  const dayLabel = (iso) => d3.utcFormat('%b %-d')(parseMonth(iso));
  const addDays = (iso, n) => isoDay(d3.utcDay.offset(parseMonth(iso), n));
  const daysFrom = (a, b) => d3.utcDay.range(parseMonth(a), d3.utcDay.offset(parseMonth(b), 1)).map(isoDay);
  const tidyName = (t) => {
    const s = String(t || 'Unknown').replace(/\s*\|\s*/g, ' · ').replace(/\s+/g, ' ').trim();
    return s.length > 3 && s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : s; // SCHWAB BANK reads better as Schwab Bank
  };
  const OTHER_CAT = 'Uncategorized';
  const STILL = 'Still in the bank', BEFORE = 'Already in the bank';
  let relayPeriod = '30'; // the Relay pages open on the last 30 days

  const relayRows = (id) => { const s = dash.data(id); return s.status === 'ok' ? s.data : null; };
  const relayReady = () => !!(relayRows('relay_tx') && relayRows('relay_moves') && relayRows('relay_accounts') && relayRows('relay_meta'));
  const relayWait = () => (window.VG_RELAY === 'error' ? 'The bank numbers could not be loaded. Use Refresh to try again.' : 'Loading the bank numbers…');
  function relayGuard(el) { if (relayReady()) return true; el.textContent = relayWait(); return false; }

  // the dates the chosen period covers, and the stretch just before it to compare against
  function relayRange() {
    const meta = relayRows('relay_meta')[0] || {};
    const today = meta.today, first = meta.first_day || today;
    if (relayPeriod === '30') return { from: addDays(today, -29), to: today, prevFrom: addDays(today, -59), prevTo: addDays(today, -30), name: 'the last 30 days', prevName: 'the 30 days before' };
    if (relayPeriod === 'all') return { from: first, to: today, name: 'all time' };
    const start = today.slice(0, 8) + '01', d = parseMonth(today);
    const prevStart = isoDay(d3.utcMonth.offset(parseMonth(start), -1));
    const prevLast = addDays(start, -1);
    const sameDay = prevStart.slice(0, 8) + today.slice(8);
    return { from: start, to: today, prevFrom: prevStart, prevTo: sameDay < prevLast ? sameDay : prevLast, name: monthYear(d) + ' so far', prevName: 'this point in ' + d3.utcFormat('%B')(parseMonth(prevStart)) };
  }
  const inRange = (r, a, b) => r.day >= a && r.day <= b;
  function relayTx() {
    const g = relayRange();
    const all = relayRows('relay_tx').map((r) => ({ ...r, amount: +r.amount, name: tidyName(r.name), category: r.category || OTHER_CAT }));
    const now = all.filter((r) => inRange(r, g.from, g.to));
    const prev = g.prevFrom ? all.filter((r) => inRange(r, g.prevFrom, g.prevTo)) : [];
    const out = now.filter((r) => r.dir === 'out'), inn = now.filter((r) => r.dir === 'in');
    return { g, now, out, inn, prevOut: prev.filter((r) => r.dir === 'out'), prevIn: prev.filter((r) => r.dir === 'in'), hasPrev: !!g.prevFrom };
  }
  const total = (rows) => d3.sum(rows, (r) => r.amount);
  // add rows up under a key, largest first; the label is the spelling seen most recently
  function tally(rows, keyOf, labelOf) {
    const m = new Map();
    for (const r of rows) {
      const k = keyOf(r);
      const e = m.get(k) || m.set(k, { key: k, label: (labelOf || keyOf)(r), amount: 0, count: 0, row: r }).get(k);
      e.amount += r.amount; e.count += 1;
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  }
  // one colour per category, biggest first; anything past the five series colours is grey
  function catColors(out) {
    const cats = tally(out, (r) => r.category);
    const color = new Map(cats.map((c, i) => [c.key, i < dash.colors.length ? dash.colors[i] : MUTED]));
    return { cats, of: (c) => color.get(c) || MUTED };
  }
  const dollars = (v) => (Math.abs(v) < 10 ? cents(v) : money(v));
  const share = (v, t) => (t ? Math.round((v / t) * 100) + '%' : '—');
  const card = (k, big, note, cls) => {
    const c = mk('div', 'vg-card');
    c.append(mk('p', 'vg-k', k), mk('p', 'vg-big' + (cls ? ' ' + cls : ''), big));
    if (note) c.append(mk('p', 'vg-note', note));
    return c;
  };
  const empty = (el, text) => { el.textContent = text; };

  dash.draw('relay-meta', (el) => {
    if (!relayReady()) { el.textContent = ''; return; }
    const g = relayRange(), meta = relayRows('relay_meta')[0] || {};
    const span = relayPeriod === 'all' ? `Since ${dayLabel(g.from)}` : relayPeriod === '30' ? `${dayLabel(g.from)} to ${dayLabel(g.to)}` : g.name[0].toUpperCase() + g.name.slice(1);
    el.textContent = span + (meta.synced_at ? ` · copied from Relay ${stamp(new Date(meta.synced_at))}` : '');
  });
  dash.draw('relay-status', (el) => {
    el.hidden = relayReady();
    el.textContent = relayReady() ? '' : relayWait();
  });

  // ----- Banking -----
  dash.draw('relay-tiles-cash', (box) => {
    if (!relayGuard(box)) return;
    const acc = relayRows('relay_accounts'), t = relayTx();
    const cash = d3.sum(acc, (a) => +a.balance), pend = d3.sum(acc, (a) => +a.pending);
    const inn = total(t.inn), out = total(t.out), net = inn - out;
    box.replaceChildren(
      card('Cash in the bank right now', cents(cash), pend ? `${cents(pend)} of it is held for pending card charges` : `Across ${plural(acc.filter((a) => +a.balance > 0).length, 'account', 'accounts')}`),
      card('Money in', cents(inn), t.inn.length ? plural(t.inn.length, 'deposit', 'deposits') + (t.hasPrev ? ` · ${cents(total(t.prevIn))} by ${t.g.prevName}` : '') : 'No deposits in this period'),
      card('Money out', cents(out), t.out.length ? plural(t.out.length, 'payment', 'payments') + (t.hasPrev ? ` · ${cents(total(t.prevOut))} by ${t.g.prevName}` : '') : 'Nothing spent in this period'),
      card(net >= 0 ? 'Kept' : 'Spent more than came in', (net < 0 ? '−' : '+') + cents(Math.abs(net)), 'Money in minus money out', net >= 0 ? 'vg-pos' : 'vg-neg'),
    );
  });

  dash.draw('relay-chart-inout', (el) => {
    if (!relayGuard(el)) return;
    const t = relayTx();
    if (!t.now.length) return empty(el, 'Nothing came in or went out in this period.');
    const firstDay = d3.min(t.now, (r) => r.day);
    let days = daysFrom(relayPeriod === 'all' ? firstDay : t.g.from, t.g.to);
    if (days.length > 92) days = days.slice(-92);
    const by = new Map(days.map((d) => [d, { day: d, inn: 0, out: 0, ins: [], outs: [] }]));
    for (const r of t.now) { const e = by.get(r.day); if (!e) continue; if (r.dir === 'in') { e.inn += r.amount; e.ins.push(r); } else { e.out += r.amount; e.outs.push(r); } }
    const rows = [...by.values()];
    const f = frame(el, 280);
    const up = d3.max(rows, (r) => r.inn) || 0, down = d3.max(rows, (r) => r.out) || 0;
    const y = d3.scaleLinear().domain([-down * 1.1 || -1, up * 1.1 || 1]).nice(5);
    const fmt = (v) => thousands(Math.abs(v));
    const ml = widest(f.svg, y.ticks(5).map(fmt)) + 12, top = 10, base = f.h - 24;
    y.range([base, top]);
    const x = d3.scaleBand().domain(days).range([ml, f.w - 4]).padding(days.length > 45 ? 0.15 : 0.25);
    yGrid(f, y, ml, f.w - 4, fmt);
    f.svg.append('line').attr('x1', ml).attr('x2', f.w - 4).attr('y1', y(0)).attr('y2', y(0)).style('stroke', 'var(--cds-chart-reference)');
    const g = f.svg.append('g').selectAll('g').data(rows).join('g');
    g.filter((r) => r.inn > 0).append('rect').attr('x', (r) => x(r.day)).attr('width', x.bandwidth()).attr('rx', Math.min(3, x.bandwidth() / 2))
      .attr('y', (r) => y(r.inn)).attr('height', (r) => Math.max(1, y(0) - y(r.inn) - 1)).style('fill', dash.colors[1]);
    g.filter((r) => r.out > 0).append('rect').attr('x', (r) => x(r.day)).attr('width', x.bandwidth()).attr('rx', Math.min(3, x.bandwidth() / 2))
      .attr('y', y(0) + 1).attr('height', (r) => Math.max(1, y(-r.out) - y(0) - 1)).style('fill', dash.colors[2]);
    const every = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor((f.w - ml) / 62))));
    f.svg.append('g').selectAll('text').data(days.filter((d, i) => (days.length - 1 - i) % every === 0)).join('text').attr('class', 'vg-tick')
      .attr('text-anchor', 'middle').attr('x', (d) => x(d) + x.bandwidth() / 2).attr('y', base + 16).text(dayLabel);
    const top3 = (list) => tally(list, (r) => r.name.toLowerCase(), (r) => r.name).slice(0, 3).map((m) => `  ${m.label}: ${cents(m.amount)}`);
    hover(g.append('rect').attr('x', (r) => x(r.day) - x.step() * x.padding() / 2).attr('width', x.step()).attr('y', top).attr('height', base - top).style('fill', 'transparent'), f,
      (r) => [d3.utcFormat('%A, %b %-d')(parseMonth(r.day)), `In: ${cents(r.inn)}`, ...top3(r.ins), `Out: ${cents(r.out)}`, ...top3(r.outs)]);
  });

  dash.draw('relay-chart-accounts', (el) => {
    if (!relayGuard(el)) return;
    const rows = relayRows('relay_accounts').filter((a) => +a.balance > 0);
    if (!rows.length) return empty(el, 'Every account is at zero.');
    hBars(el, rows, {
      label: 'name', key: 'balance', fmt: money, text: (r) => cents(+r.balance), color: () => dash.colors[0],
      tip: (r) => [`${r.name} ··${r.last4}`, `Balance: ${cents(+r.balance)}`, `Free to spend: ${cents(+r.available)}`, ...(+r.pending ? [`Held for pending charges: ${cents(+r.pending)}`] : [])],
    });
  });
  dash.draw('relay-accounts-note', (el) => {
    if (!relayReady()) { el.textContent = ''; return; }
    const zero = relayRows('relay_accounts').filter((a) => !(+a.balance > 0)).map((a) => a.name);
    el.textContent = zero.length ? `At zero: ${zero.join(', ')}.` : '';
  });
  dash.draw('relay-chart-sources', (el) => {
    if (!relayGuard(el)) return;
    const t = relayTx();
    const rows = tally(t.inn, (r) => r.name.toLowerCase(), (r) => r.name).slice(0, 8);
    if (!rows.length) return empty(el, 'No deposits in this period.');
    const sum = total(t.inn);
    hBars(el, rows, {
      label: 'label', key: 'amount', fmt: money, text: (r) => `${dollars(r.amount)} · ${share(r.amount, sum)}`, color: () => dash.colors[1],
      tip: (r) => [r.label, `Received: ${cents(r.amount)}`, plural(r.count, 'deposit', 'deposits'), `Into ${r.row.account}`],
    });
  });

  // ----- Spending -----
  dash.draw('relay-tiles-spend', (box) => {
    if (!relayGuard(box)) return;
    const t = relayTx(), spent = total(t.out);
    const firstDay = relayPeriod === 'all' ? (d3.min(t.out, (r) => r.day) || t.g.to) : t.g.from;
    const days = daysFrom(firstDay, t.g.to).length;
    const big = t.out.reduce((a, r) => (!a || r.amount > a.amount ? r : a), null);
    const prev = total(t.prevOut), diff = spent - prev;
    box.replaceChildren(
      card('Spent', cents(spent), t.hasPrev ? (prev ? `${diff >= 0 ? cents(diff) + ' more' : cents(-diff) + ' less'} than by ${t.g.prevName}` : `Nothing was spent by ${t.g.prevName}`) : `Since ${dayLabel(firstDay)}`),
      card('Average per day', cents(days ? spent / days : 0), `Over ${plural(days, 'day', 'days')}`),
      card('Payments', int(t.out.length), t.out.length ? `${cents(spent / t.out.length)} each on average` : 'None in this period'),
      card('Largest single payment', big ? cents(big.amount) : '—', big ? `${big.name} · ${dayLabel(big.day)}` : ''),
    );
  });

  dash.draw('relay-burn-note', (el) => {
    if (!relayReady()) { el.textContent = ''; return; }
    const t = relayTx();
    el.textContent = t.hasPrev && t.prevOut.length ? `Dashed line: ${t.g.prevName.replace('this point in ', '')}` : '';
  });
  dash.draw('relay-chart-burn', (el) => {
    if (!relayGuard(el)) return;
    const t = relayTx();
    if (!t.out.length) return empty(el, 'Nothing was spent in this period.');
    const start = relayPeriod === 'all' ? d3.min(t.out, (r) => r.day) : t.g.from;
    const days = daysFrom(start, t.g.to);
    const perDay = d3.rollup(t.out, total, (r) => r.day);
    let run = 0;
    const rows = days.map((d) => { const v = perDay.get(d) || 0; run += v; return { day: d, spent: v, run }; });
    // the stretch before, laid over the same day numbers
    let prevRows = [];
    if (t.hasPrev && t.prevOut.length) {
      const pd = d3.rollup(t.prevOut, total, (r) => r.day); let pr = 0;
      prevRows = daysFrom(t.g.prevFrom, t.g.prevTo).slice(0, days.length).map((d, i) => { pr += pd.get(d) || 0; return { i, run: pr }; });
    }
    const f = frame(el, 300);
    const last = rows[rows.length - 1], endLabel = money(last.run);
    const y = d3.scaleLinear().domain([0, Math.max(last.run, d3.max(prevRows, (r) => r.run) || 0) * 1.1 || 1]).nice(4);
    const ml = widest(f.svg, y.ticks(4).map(thousands)) + 12, mr = widest(f.svg, [endLabel], 'vg-label') + 14, top = 14, base = f.h - 24;
    y.range([base, top]);
    const x = d3.scaleBand().domain(days).range([ml, f.w - mr]).padding(0.25);
    const cx = (d) => x(d) + x.bandwidth() / 2;
    yGrid(f, y, ml, f.w - mr, thousands);
    f.svg.append('g').selectAll('rect').data(rows.filter((r) => r.spent > 0)).join('rect').attr('x', (r) => x(r.day)).attr('width', x.bandwidth())
      .attr('y', (r) => y(r.spent)).attr('height', (r) => Math.max(1, base - y(r.spent))).attr('rx', Math.min(3, x.bandwidth() / 2)).style('fill', dash.colors[2]).style('opacity', 0.45);
    if (prevRows.length > 1) {
      f.svg.append('path').datum(prevRows).attr('fill', 'none').style('stroke', 'var(--cds-chart-reference)').style('stroke-width', 1.5).style('stroke-dasharray', '5 4')
        .attr('d', d3.line().curve(d3.curveStepAfter).x((r) => cx(days[r.i])).y((r) => y(r.run)));
    }
    f.svg.append('path').datum(rows).attr('fill', 'none').style('stroke', dash.colors[2]).style('stroke-width', 2.5).style('stroke-linejoin', 'round')
      .attr('d', d3.line().curve(d3.curveStepAfter).x((r) => cx(r.day)).y((r) => y(r.run)));
    f.svg.append('circle').attr('r', 4).attr('cx', cx(last.day)).attr('cy', y(last.run)).style('fill', dash.colors[2]);
    f.svg.append('text').attr('class', 'vg-label').attr('x', cx(last.day) + 8).attr('y', y(last.run)).attr('dy', '0.32em').text(endLabel);
    const every = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor((f.w - ml - mr) / 62))));
    f.svg.append('g').selectAll('text').data(days.filter((d, i) => i % every === 0)).join('text').attr('class', 'vg-tick')
      .attr('text-anchor', 'middle').attr('x', cx).attr('y', base + 16).text(dayLabel);
    const byDay = d3.group(t.out, (r) => r.day);
    hover(f.svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (r) => x(r.day) - x.step() * x.padding() / 2).attr('width', x.step())
      .attr('y', top).attr('height', base - top).style('fill', 'transparent'), f,
      (r) => [d3.utcFormat('%A, %b %-d')(parseMonth(r.day)), `Spent that day: ${cents(r.spent)}`,
        ...tally(byDay.get(r.day) || [], (q) => q.name.toLowerCase(), (q) => q.name).slice(0, 4).map((m) => `  ${m.label}: ${cents(m.amount)}`), `Total so far: ${cents(r.run)}`]);
  });

  dash.draw('relay-cat-legend', (ul) => {
    if (!relayReady()) { ul.replaceChildren(); return; }
    const c = catColors(relayTx().out);
    const shown = c.cats.slice(0, dash.colors.length), rest = c.cats.length - shown.length;
    ul.replaceChildren(...shown.map((k) => { const li = mk('li', null, k.key), i = mk('i'); i.style.background = c.of(k.key); li.prepend(i); return li; }),
      ...(rest > 0 ? [(() => { const li = mk('li', null, 'Everything else'), i = mk('i'); i.style.background = MUTED; li.prepend(i); return li; })()] : []));
  });
  dash.draw('relay-chart-treemap', (el) => {
    if (!relayGuard(el)) return;
    const t = relayTx();
    if (!t.out.length) return empty(el, 'Nothing was spent in this period.');
    const c = catColors(t.out), sum = total(t.out);
    const f = frame(el, f0(el));
    const root = d3.hierarchy({ children: c.cats.map((k) => ({ cat: k.key, children: tally(t.out.filter((r) => r.category === k.key), (r) => r.name.toLowerCase(), (r) => r.name).map((m) => ({ ...m, cat: k.key })) })) })
      .sum((d) => d.amount || 0).sort((a, b) => b.value - a.value);
    d3.treemap().size([f.w, f.h]).paddingInner(3).paddingTop(0).round(true)(root);
    const g = f.svg.append('g').selectAll('g').data(root.leaves()).join('g').attr('transform', (d) => `translate(${d.x0},${d.y0})`);
    const w = (d) => Math.max(0, d.x1 - d.x0), h = (d) => Math.max(0, d.y1 - d.y0);
    g.append('rect').attr('width', w).attr('height', h).attr('rx', 4).style('fill', (d) => c.of(d.data.cat)).style('fill-opacity', 0.2)
      .style('stroke', (d) => c.of(d.data.cat)).style('stroke-width', 1.5);
    const fit = (s, px) => { const n = Math.floor((px - 16) / 6.9); return n < 3 ? '' : s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…'; };
    g.filter((d) => h(d) >= 24).append('text').attr('class', 'vg-tree-name').attr('x', 8).attr('y', 17).text((d) => fit(d.data.label, w(d)));
    g.filter((d) => h(d) >= 42 && w(d) >= 60).append('text').attr('class', 'vg-tree-amt').attr('x', 8).attr('y', 34).text((d) => `${money(d.value)} · ${share(d.value, sum)}`);
    hover(g, f, (d) => [d.data.label, d.data.cat, `Spent: ${cents(d.value)} (${share(d.value, sum)} of all spending)`, plural(d.data.count, 'payment', 'payments')]);
  });
  function f0(el) { return el.clientWidth < 520 ? 320 : 360; }

  dash.draw('relay-chart-cats', (el) => {
    if (!relayGuard(el)) return;
    const t = relayTx(), c = catColors(t.out), sum = total(t.out);
    if (!c.cats.length) return empty(el, 'Nothing was spent in this period.');
    hBars(el, c.cats.slice(0, 9), {
      label: 'key', key: 'amount', fmt: money, text: (r) => `${dollars(r.amount)} · ${share(r.amount, sum)}`, color: (r) => c.of(r.key),
      tip: (r) => [r.key, `Spent: ${cents(r.amount)}`, plural(r.count, 'payment', 'payments'), `${share(r.amount, sum)} of all spending`],
    });
  });
  dash.draw('relay-chart-merchants', (el) => {
    if (!relayGuard(el)) return;
    const t = relayTx(), c = catColors(t.out);
    const rows = tally(t.out, (r) => r.name.toLowerCase(), (r) => r.name).slice(0, 9);
    if (!rows.length) return empty(el, 'Nothing was spent in this period.');
    hBars(el, rows, {
      label: 'label', key: 'amount', fmt: dollars, color: (r) => c.of(r.row.category),
      tip: (r) => [r.label, r.row.category, `Spent: ${cents(r.amount)}`, `${plural(r.count, 'payment', 'payments')} · ${cents(r.amount / r.count)} each`],
    });
  });
  dash.draw('relay-chart-cards', (el) => {
    if (!relayGuard(el)) return;
    const t = relayTx(), sum = total(t.out);
    const rows = tally(t.out, (r) => r.card || 'No card · ' + r.account, (r) => r.card || r.account + ' (no card)');
    if (!rows.length) return empty(el, 'Nothing was spent in this period.');
    hBars(el, rows.slice(0, 9), {
      label: 'label', key: 'amount', fmt: money, text: (r) => `${dollars(r.amount)} · ${share(r.amount, sum)}`, color: () => dash.colors[0],
      tip: (r) => [r.label, ...(r.row.holder && r.row.card ? [`Cardholder: ${r.row.holder}`] : []), `Paid from ${r.row.account}`, `Spent: ${cents(r.amount)}`, plural(r.count, 'payment', 'payments')],
    });
  });
  dash.draw('relay-chart-weekdays', (el) => {
    if (!relayGuard(el)) return;
    const t = relayTx();
    if (!t.out.length) return empty(el, 'Nothing was spent in this period.');
    const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const rows = names.map((n) => ({ label: n, amount: 0, count: 0 }));
    for (const r of t.out) { const e = rows[(parseMonth(r.day).getUTCDay() + 6) % 7]; e.amount += r.amount; e.count += 1; }
    const peak = d3.max(rows, (r) => r.amount);
    hBars(el, rows, {
      label: 'label', key: 'amount', fmt: money, color: (r) => (r.amount === peak ? dash.colors[2] : MUTED),
      tip: (r) => [r.label, `Spent: ${cents(r.amount)}`, plural(r.count, 'payment', 'payments')],
    });
  });

  // ----- Money flow -----
  function relayMoves() { const g = relayRange(); return relayRows('relay_moves').map((r) => ({ ...r, amount: +r.amount })).filter((r) => inRange(r, g.from, g.to)); }
  const HUB = 'Business Checking';

  dash.draw('relay-split-note', (el) => {
    if (!relayReady()) { el.textContent = ''; return; }
    const sum = total(relayMoves().filter((m) => m.from === HUB));
    el.textContent = sum ? `${cents(sum)} moved out of ${HUB}` : '';
  });
  dash.draw('relay-split', (box) => {
    if (!relayGuard(box)) return;
    const rows = tally(relayMoves().filter((m) => m.from === HUB), (m) => m.to);
    if (!rows.length) return empty(box, `Nothing was moved out of ${HUB} in this period.`);
    const sum = total(rows), col = (i) => (i < dash.colors.length ? dash.colors[i] : MUTED);
    const bar = mk('div', 'vg-split'); bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', rows.map((r) => `${r.key} ${share(r.amount, sum)}`).join(', '));
    const list = mk('ul', 'vg-split-list');
    rows.forEach((r, i) => {
      const seg = mk('span'); seg.style.flex = `${r.amount} 0 0`; seg.style.background = col(i); seg.title = `${r.key}: ${cents(r.amount)} (${share(r.amount, sum)})`; bar.append(seg);
      const li = mk('li'), sw = mk('i'); sw.style.background = col(i);
      li.append(sw, mk('b', null, d3.format('.1~f')((r.amount / sum) * 100) + '%'), mk('small', null, `${r.key} · ${cents(r.amount)}`));
      list.append(li);
    });
    box.replaceChildren(bar, list);
  });

  // what each account received, spent and passed on in the period
  function relayBuckets() {
    const t = relayTx(), moves = relayMoves(), m = new Map();
    const of = (n) => m.get(n) || m.set(n, { name: n, inn: 0, spent: 0, moved: 0 }).get(n);
    for (const a of relayRows('relay_accounts')) of(a.name).balance = +a.balance;
    for (const r of t.inn) of(r.account).inn += r.amount;
    for (const r of t.out) of(r.account).spent += r.amount;
    for (const v of moves) { of(v.from).moved += v.amount; of(v.to).inn += v.amount; }
    return [...m.values()].filter((b) => b.inn || b.spent || b.moved || b.balance).sort((a, b) => b.inn - a.inn || (b.balance || 0) - (a.balance || 0));
  }
  dash.draw('relay-bucket-rows', (tbody) => {
    const note = (text) => { const tr = mk('tr'), td = mk('td', 'vg-hook-empty', text); td.colSpan = 5; tr.append(td); return tr; };
    if (!relayReady()) { tbody.replaceChildren(note(relayWait())); return; }
    const rows = relayBuckets();
    if (!rows.length) { tbody.replaceChildren(note('No account activity in this period.')); return; }
    tbody.replaceChildren(...rows.map((b) => {
      const tr = mk('tr');
      const used = b.inn ? Math.min(1, (b.spent + b.moved) / b.inn) : 0;
      const last = mk('td', null, b.balance == null ? 'Closed' : cents(b.balance));
      if (b.inn) { const bar = mk('span', 'vg-meter'), fill = mk('span'); fill.style.width = Math.round(used * 100) + '%'; fill.style.background = 'var(--s2)'; bar.title = `${Math.round(used * 100)}% of what came in has gone out again`; bar.append(fill); last.append(bar); }
      tr.append(mk('td', null, b.name), mk('td', null, b.inn ? cents(b.inn) : '—'), mk('td', null, b.spent ? cents(b.spent) : '—'), mk('td', null, b.moved ? cents(b.moved) : '—'), last);
      return tr;
    }));
  });

  // Flow diagram: outside money on the left, the accounts it passes through, and where it ended up on the right.
  dash.draw('relay-sankey', (el) => {
    if (!relayGuard(el)) return;
    const t = relayTx(), moves = relayMoves();
    const raw = new Map();
    const add = (s, tt, v) => { const k = s + '>' + tt; raw.set(k, (raw.get(k) || 0) + v); };
    for (const r of t.inn) add('s:' + r.name, 'a:' + r.account, r.amount);
    for (const r of t.out) add('a:' + r.account, 'o:' + r.category, r.amount);
    for (const v of moves) add('a:' + v.from, 'a:' + v.to, v.amount);
    // two accounts that sent money both ways show only the difference
    for (const [k, v] of [...raw]) {
      const [s, tt] = k.split('>'), back = tt + '>' + s;
      if (s < tt && raw.has(back)) { const d = v - raw.get(back); raw.delete(k); raw.delete(back); if (d > 0) raw.set(k, d); else if (d < 0) raw.set(back, -d); }
    }
    const pairs = () => [...raw].map(([k, v]) => { const [s, tt] = k.split('>'); return { s, t: tt, v }; }).filter((l) => l.v >= 1);
    if (!pairs().length) return empty(el, 'No money moved in this period.');
    const flow = (id, side) => d3.sum(links.filter((l) => l[side] === id), (l) => l.v);
    const accounts = () => [...new Set(links.flatMap((l) => [l.s, l.t]).filter((n) => n[0] === 'a'))];
    let links = pairs();
    // an account that took nothing in and only passed an earlier balance to another account is not worth a stop of its own
    for (const id of accounts()) {
      const outs = links.filter((l) => l.s === id);
      if (flow(id, 't') === 0 && outs.length && outs.every((l) => l.t[0] === 'a')) for (const l of outs) { raw.delete(l.s + '>' + l.t); add('b:' + BEFORE, l.t, l.v); }
    }
    links = pairs();
    // every account balances: what it still holds goes right, what it already had comes from the left
    for (const id of accounts()) {
      const d = flow(id, 't') - flow(id, 's');
      if (d >= 1) add(id, 'o:' + STILL, d); else if (d <= -1) add('b:' + BEFORE, id, -d);
    }
    links = pairs();
    const ids = [...new Set(links.flatMap((l) => [l.s, l.t]))];
    const node = new Map(ids.map((id) => [id, { id, kind: id[0], label: id.slice(2), col: 0 }]));
    // columns: an account sits one step right of whichever account feeds it
    const acct = ids.filter((i) => i[0] === 'a');
    for (let pass = 0; pass < acct.length; pass++) for (const l of links) if (l.s[0] === 'a' && l.t[0] === 'a') node.get(l.t).col = Math.max(node.get(l.t).col, node.get(l.s).col + 1);
    for (const id of acct) node.get(id).col += 1;
    const lastCol = d3.max(acct, (i) => node.get(i).col) + 1;
    for (const n of node.values()) {
      if (n.kind === 'o') n.col = lastCol;
      else if (n.kind !== 'a') n.col = d3.min(links.filter((l) => l.s === n.id), (l) => node.get(l.t).col) - 1;
      n.value = Math.max(flow(n.id, 's'), flow(n.id, 't'));
    }
    const cols = d3.range(lastCol + 1).map((c) => [...node.values()].filter((n) => n.col === c));
    const pad = 16, nodeW = 12;
    const H = Math.max(380, d3.max(cols, (c) => c.length) * 40);
    const f = frame(el, H);
    const labelW = 205;
    const k = d3.min(cols.filter((c) => c.length), (c) => (H - 8 - pad * (c.length - 1)) / d3.sum(c, (n) => n.value));
    const x = d3.scalePoint().domain(d3.range(lastCol + 1)).range([2, f.w - nodeW - labelW]);
    const place = (c) => { let y0 = (H - (d3.sum(c, (n) => n.value) * k + pad * (c.length - 1))) / 2; for (const n of c) { n.y = y0; n.h = Math.max(2, n.value * k); y0 += n.h + pad; } };
    cols.forEach((c) => { c.sort((a, b) => b.value - a.value); place(c); });
    // untangle: order each column by where its neighbours sit, a few sweeps each way
    const mid = (n) => n.y + n.h / 2;
    const pull = (n, side, other) => { const ls = links.filter((l) => l[side] === n.id); return ls.length ? d3.sum(ls, (l) => mid(node.get(l[other])) * l.v) / d3.sum(ls, (l) => l.v) : mid(n); };
    for (let sweep = 0; sweep < 4; sweep++) {
      for (let c = 1; c < cols.length; c++) { cols[c].forEach((n) => { n.w = pull(n, 't', 's'); }); cols[c].sort((a, b) => a.w - b.w); place(cols[c]); }
      for (let c = cols.length - 2; c >= 0; c--) { cols[c].forEach((n) => { n.w = pull(n, 's', 't'); }); cols[c].sort((a, b) => a.w - b.w); place(cols[c]); }
    }
    const stillNode = node.get('o:' + STILL);
    if (stillNode) { const c = cols[lastCol]; c.splice(c.indexOf(stillNode), 1); c.push(stillNode); place(c); } // what is left always sits at the bottom
    // stack the bands on each side of a node in the order of where they go
    for (const n of node.values()) {
      let a = n.y; links.filter((l) => l.s === n.id).sort((p, q) => mid(node.get(p.t)) - mid(node.get(q.t))).forEach((l) => { l.y0 = a + (l.v * k) / 2; a += l.v * k; });
      let b = n.y; links.filter((l) => l.t === n.id).sort((p, q) => mid(node.get(p.s)) - mid(node.get(q.s))).forEach((l) => { l.y1 = b + (l.v * k) / 2; b += l.v * k; });
    }
    const colorOf = (n) => (n.kind === 'a' ? dash.colors[0] : n.kind === 'o' ? (n.label === STILL ? 'var(--color-ok)' : dash.colors[2]) : n.kind === 'b' ? MUTED : dash.colors[1]);
    const band = f.svg.append('g').attr('fill', 'none').selectAll('path').data(links.sort((a, b) => b.v - a.v)).join('path')
      .attr('d', (l) => { const x0 = x(node.get(l.s).col) + nodeW, x1 = x(node.get(l.t).col), xm = (x0 + x1) / 2; return `M${x0},${l.y0}C${xm},${l.y0} ${xm},${l.y1} ${x1},${l.y1}`; })
      .style('stroke', (l) => colorOf(node.get(l.t).kind === 'o' ? node.get(l.t) : node.get(l.s))).style('stroke-width', (l) => Math.max(1, l.v * k)).style('stroke-opacity', 0.28);
    band.on('pointerenter pointermove', function (e, l) { d3.select(this).style('stroke-opacity', 0.55); f.show(e, [`${node.get(l.s).label} → ${node.get(l.t).label}`, cents(l.v)]); })
      .on('pointerleave', function () { d3.select(this).style('stroke-opacity', 0.28); f.hide(); });
    const g = f.svg.append('g').selectAll('g').data([...node.values()]).join('g').attr('transform', (n) => `translate(${x(n.col)},${n.y})`);
    g.append('rect').attr('width', nodeW).attr('height', (n) => n.h).attr('rx', 2).style('fill', colorOf);
    const text = g.append('text').attr('class', 'vg-flow-node').attr('x', nodeW + 6).attr('y', (n) => n.h / 2).attr('dy', '0.32em');
    text.append('tspan').text((n) => n.label);
    text.append('tspan').attr('class', 'vg-flow-amt').attr('dx', 6).text((n) => money(n.value));
    // shorten any name that would run into the next column
    const gap = x.step() - nodeW - 10;
    text.each(function (n) {
      const name = d3.select(this).select('tspan'), room = n.col === lastCol ? labelW - 8 : gap;
      let s = n.label;
      while (s.length > 4 && this.getComputedTextLength() > room) { s = s.slice(0, -1); name.text(s.trimEnd() + '…'); }
    });
    hover(g, f, (n) => [n.label, n.kind === 'a' ? `Passed through: ${cents(n.value)}` : n.kind === 'o' ? (n.label === STILL ? `Not spent: ${cents(n.value)}` : `Spent: ${cents(n.value)}`) : n.kind === 'b' ? `Spent from an earlier balance: ${cents(n.value)}` : `Sent in: ${cents(n.value)}`]);
  });

  // ----- Transactions -----
  const TX_SHOWN = 150;
  dash.draw('relay-tx-rows', (tbody) => {
    const note = (text) => { const tr = mk('tr'), td = mk('td', 'vg-hook-empty', text); td.colSpan = 4; tr.append(td); return tr; };
    if (!relayReady()) { tbody.replaceChildren(note(relayWait())); return; }
    const rows = relayTx().now;
    if (!rows.length) { tbody.replaceChildren(note('Nothing came in or went out in this period.')); return; }
    tbody.replaceChildren(...rows.slice(0, TX_SHOWN).map((r) => {
      const tr = mk('tr');
      const who = mk('td', null, r.name);
      if (r.pending) who.append(mk('span', 'vg-chip vg-chip-warn', 'Pending'));
      who.append(mk('span', 'vg-hook-sub', r.dir === 'in' ? 'Deposit' : r.category === OTHER_CAT ? sentence(r.type) + ' payment' : r.category));
      const where = mk('td', null, r.account);
      if (r.card) where.append(mk('span', 'vg-hook-sub', r.card + (r.holder ? ' · ' + r.holder : '')));
      const amt = mk('td', r.dir === 'in' ? 'vg-pos' : null, (r.dir === 'in' ? '+' : '−') + cents(r.amount));
      tr.append(mk('td', null, stamp(new Date(r.at))), who, where, amt);
      return tr;
    }));
  });
  dash.draw('relay-tx-summary', (el) => {
    if (!relayReady()) { el.textContent = ''; return; }
    const n = relayTx().now.length;
    el.textContent = n > TX_SHOWN ? `Showing the latest ${TX_SHOWN} of ${int(n)}` : n ? plural(n, 'transaction', 'transactions') : '';
  });

  // the period buttons on every Relay page move together
  const RELAY_DRAWS = ['relay-meta', 'relay-status', 'relay-tiles-cash', 'relay-chart-inout', 'relay-chart-accounts', 'relay-accounts-note', 'relay-chart-sources',
    'relay-tiles-spend', 'relay-burn-note', 'relay-chart-burn', 'relay-cat-legend', 'relay-chart-treemap', 'relay-chart-cats', 'relay-chart-merchants', 'relay-chart-cards', 'relay-chart-weekdays',
    'relay-split-note', 'relay-split', 'relay-sankey', 'relay-bucket-rows', 'relay-tx-rows', 'relay-tx-summary'];
  document.querySelectorAll('[data-relay-period]').forEach((b) => {
    b.addEventListener('click', () => {
      relayPeriod = b.dataset.relayPeriod;
      document.querySelectorAll('[data-relay-period]').forEach((o) => o.setAttribute('aria-pressed', String(o.dataset.relayPeriod === relayPeriod)));
      RELAY_DRAWS.forEach((name) => dash.draw(name));
    });
  });

  // ---------- Team: one compact 90-day scorecard, a row per provider and a clinic total ----------
  function providerScore() {
    const s = dash.data('provider_stats'), raw = dash.data('providers'), ex = dash.data('provider_extras');
    if (s.status !== 'ok' || raw.status !== 'ok') return null;
    const extra = new Map((ex.status === 'ok' ? ex.data : []).map((r) => [r.provider, r]));
    const rebooked = new Map(raw.data.map((p) => [p.provider, +p.rebooked]));
    const rows = s.data.map((p) => {
      const e = extra.get(p.provider) || {};
      const mem = +e.memberships_started || 0, pack = +e.packages_sold || 0, sales = +e.service_sales || 0, withP = +e.service_sales_with_product || 0;
      return { provider: p.provider, visits: p.visits, new_clients: p.new_clients, revenue: p.revenue, rebooked: rebooked.get(p.provider) || 0, mem, pack, sales, withP };
    });
    return { rows, hasExtras: ex.status === 'ok' };
  }
  // bad(v): the number misses its benchmark and is shown in red. Visits, new clients and revenue have no per-provider benchmark.
  const PS_COLS = [
    { label: 'Total visits', val: (r) => r.visits, fmt: int },
    { label: 'New clients', val: (r) => r.new_clients, fmt: int },
    { label: 'Revenue', val: (r) => r.revenue, fmt: money },
    { label: 'Rebook rate', val: (r) => (r.visits ? (r.rebooked / r.visits) * 100 : null), fmt: pctFmt, bad: (v) => v < benchFor('rebook') },
    { label: 'M/P sales', val: (r) => r.mem + r.pack, fmt: int, extra: true, bad: (v) => v === 0 },
    { label: 'Visits with product sales', val: (r) => (r.sales ? (r.withP / r.sales) * 100 : null), fmt: pctFmt, extra: true, bad: (v) => v < benchFor('product_attach') },
  ];
  dash.draw('provider-scorecard', (el) => {
    const d = providerScore();
    if (!d) { el.textContent = '—'; return; }
    if (!d.rows.length) { el.textContent = 'No provider visits in the last 90 days yet.'; return; }
    const sum = (k) => d3.sum(d.rows, (r) => r[k]);
    const clinic = { provider: 'Clinic', visits: sum('visits'), new_clients: sum('new_clients'), revenue: sum('revenue'), rebooked: sum('rebooked'), mem: sum('mem'), pack: sum('pack'), sales: sum('sales'), withP: sum('withP') };
    const table = mk('table', 'vg-ps'), thead = mk('thead'), hr = mk('tr'), tbody = mk('tbody'), tfoot = mk('tfoot');
    hr.append(mk('th', null, 'Provider'), ...PS_COLS.map((c) => mk('th', null, c.label)));
    thead.append(hr);
    const line = (r) => {
      const tr = mk('tr');
      tr.append(mk('th', null, r.provider), ...PS_COLS.map((c) => {
        const v = c.extra && !d.hasExtras ? null : c.val(r);
        const td = mk('td', v != null && c.bad && c.bad(v) ? 'vg-ps-bad' : null, v == null ? '—' : c.fmt(v));
        td.dataset.label = c.label;
        return td;
      }));
      return tr;
    };
    tbody.append(...d.rows.map(line));
    tfoot.append(line(clinic));
    table.append(thead, tbody, tfoot);
    el.replaceChildren(table);
  });
  dash.draw('provider-score-key', (el) => {
    el.textContent = `Red means below industry benchmarks: rebook rate under ${pctFmt(benchFor('rebook'))}, no membership or package sales, or fewer than ${pctFmt(benchFor('product_attach'))} of visits with a product sold.`;
  });

  // ---------- Room Utilization page ----------

  const hourLabel = (h) => (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
  const listOf = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const utilLast = () => { const s = dash.data('util_weeks'); if (s.status !== 'ok') return null; const done = s.data.filter((r) => r.done); return done[done.length - 1] || null; };
  dash.draw('util-meta', (el) => {
    el.textContent = `${ROOMS.count} treatment ${ROOMS.count === 1 ? 'room' : 'rooms'}, open ${hourLabel(ROOMS.open)} to ${hourLabel(ROOMS.close)}${ROOMS.days.length === 7 ? ' every day' : ', ' + ROOMS.days.length + ' days a week'}`;
  });
  dash.draw('util-pct', (el) => {
    const r = utilLast();
    el.classList.remove('vg-good', 'vg-bad');
    if (!r || r.pct == null) { el.textContent = '—'; return; }
    el.textContent = (r.pct < 10 ? d3.format('.1~f')(r.pct) : int(r.pct)) + '%';
    el.classList.add(r.pct > GOAL_UTILIZATION() ? 'vg-good' : 'vg-bad');
  });
  dash.draw('util-note', (el) => {
    const r = utilLast(), goal = GOAL_UTILIZATION();
    el.textContent = `Benchmark: above ${goal}%` + (r ? ` · ${d3.format(',.1~f')(r.booked_hours)} of ${int(r.open_hours)} room-hours booked · ${int(r.visits)} ${r.visits === 1 ? 'visit' : 'visits'}` : '');
  });
  dash.draw('util-foot', (el) => {
    const r = utilLast();
    el.textContent = 'Room utilization is the time booked for visits divided by the time the rooms are open. Each week runs Saturday to Friday.'
      + (r && r.estimated ? ` ${int(r.estimated)} of last week’s ${int(r.visits)} visits had no length recorded and are counted at the average visit length.` : '');
  });
  dash.draw('chart-util', (el) => {
    const d = rowsOf(el, ['util_weeks']); if (!d) return;
    const rows = d[0], goal = GOAL_UTILIZATION(), pctText = (v) => (v < 10 ? d3.format('.1~f')(v) : int(v)) + '%';
    const f = frame(el, 260), ok = 'var(--color-ok)';
    const y = d3.scaleLinear().domain([0, Math.max(100, d3.max(rows, (r) => r.pct || 0))]);
    const ml = widest(f.svg, ['100%']) + 12, top = 16, base = f.h - 28;
    y.range([base, top]);
    const x = d3.scaleBand().domain(rows.map((r) => r.report_date)).range([ml, f.w - 4]).padding(0.3);
    yGrid(f, y, ml, f.w - 4, (v) => v + '%');
    f.svg.append('line').attr('x1', ml).attr('x2', f.w - 4).attr('y1', y(goal)).attr('y2', y(goal))
      .style('stroke', ok).style('stroke-dasharray', '5 4').style('stroke-width', 1.5);
    f.svg.append('text').attr('class', 'vg-tick').attr('x', ml + 6).attr('y', y(goal) - 6).style('fill', ok)
      .style('paint-order', 'stroke').style('stroke', 'var(--color-panel)').style('stroke-width', 4).style('stroke-linejoin', 'round').text(`Benchmark ${goal}%`);
    const bw = Math.min(x.bandwidth(), 72), off = (x.bandwidth() - bw) / 2;
    const g = f.svg.append('g').selectAll('g').data(rows).join('g');
    g.append('rect').attr('x', (r) => x(r.report_date) + off).attr('width', bw).attr('rx', 3)
      .attr('y', (r) => y(r.pct || 0)).attr('height', (r) => Math.max(1, base - y(r.pct || 0)))
      .style('fill', (r) => (r.pct > goal ? ok : dash.colors[0])).style('opacity', (r) => (r.done ? 1 : 0.45));
    g.append('text').attr('class', 'vg-label').attr('text-anchor', 'middle').attr('x', (r) => x(r.report_date) + x.bandwidth() / 2)
      .attr('y', (r) => y(r.pct || 0) - 6).text((r) => (r.pct == null ? '' : pctText(r.pct)));
    g.append('text').attr('class', 'vg-tick').attr('text-anchor', 'middle').attr('x', (r) => x(r.report_date) + x.bandwidth() / 2).attr('y', base + 16)
      .text((r) => (r.done ? weekDay(r.report_date) : 'This week'));
    hover(g.append('rect').attr('x', (r) => x(r.report_date) - x.step() * 0.15).attr('width', x.step())
      .attr('y', top).attr('height', base - top).style('fill', 'transparent'), f,
      (r) => [r.done ? `Week reported ${weekDay(r.report_date)}` : 'This week so far', `Room utilization: ${r.pct == null ? '—' : pctText(r.pct)}`,
        `Booked: ${d3.format(',.1~f')(r.booked_hours)} of ${int(r.open_hours)} room-hours`, `Visits: ${int(r.visits)}`, `Benchmark: above ${goal}%`]);
  });
  const busyDays = () => {
    const s = dash.data('util_slots');
    if (s.status !== 'ok' || !s.data.length) return null;
    return ROOMS.days.map((dow) => ({ dow, visits: d3.sum(s.data.filter((r) => +r.dow === dow), (r) => +r.visits) }));
  };
  dash.draw('busy-day', (el) => {
    const days = busyDays();
    el.textContent = days ? DAY_NAMES[[...days].sort((a, b) => b.visits - a.visits)[0].dow] : '—';
  });
  dash.draw('busy-note', (el) => {
    const days = busyDays();
    if (!days) { el.textContent = ''; return; }
    const most = d3.max(days, (d) => d.visits);
    const quiet = days.filter((d) => d.visits <= most * 0.4).sort((a, b) => a.visits - b.visits).slice(0, 3).sort((a, b) => a.dow - b.dow);
    el.textContent = quiet.length ? `${listOf(quiet.map((d) => DAY_NAMES[d.dow]))} ${quiet.length === 1 ? 'has' : 'have'} the most open time to fill` : 'Visits are spread evenly across the week';
  });
  dash.draw('busy-grid', (el) => {
    const s = dash.data('util_slots');
    if (s.status !== 'ok') { el.textContent = s.status === 'error' ? 'Failed to load' : '—'; return; }
    if (!s.data.length) { el.textContent = 'No visits with a start time yet'; return; }
    const from = Math.min(ROOMS.open, d3.min(s.data, (r) => +r.hour)), to = Math.max(ROOMS.close - 1, d3.max(s.data, (r) => +r.hour));
    const hours = d3.range(from, to + 1), most = d3.max(s.data, (r) => +r.visits);
    const at = (dow, h) => { const r = s.data.find((x) => +x.dow === dow && +x.hour === h); return r ? +r.visits : 0; };
    const table = mk('table', 'vg-busy'), head = mk('tr');
    table.setAttribute('aria-label', el.dataset.label || 'Visits by day and hour');
    head.append(mk('th'));
    for (const h of hours) { const th = mk('th', null, hourLabel(h)); th.scope = 'col'; head.append(th); }
    head.append(mk('th'));
    const thead = mk('thead'), tbody = mk('tbody');
    thead.append(head);
    for (const dow of ROOMS.days) {
      const tr = mk('tr'), th = mk('th', null, DAY_NAMES[dow].slice(0, 3));
      th.scope = 'row'; tr.append(th);
      let total = 0;
      for (const h of hours) {
        const v = at(dow, h), td = mk('td', null, v ? int(v) : '');
        total += v;
        td.dataset.level = v ? Math.max(1, Math.ceil((v / most) * 3)) : 0;
        td.title = `${DAY_NAMES[dow]} ${hourLabel(h)}: ${v} ${v === 1 ? 'visit' : 'visits'}`;
        tr.append(td);
      }
      tr.append(mk('td', 'vg-busy-total', `${int(total)} ${total === 1 ? 'visit' : 'visits'}`));
      tbody.append(tr);
    }
    table.append(thead, tbody);
    el.replaceChildren(table);
  });

  dash.draw('util-opps-meta', (el) => {
    const since = window.VG_SINCE, today = window.VG_TODAY;
    if (!today) { el.textContent = ''; return; }
    const from = d3.utcDay.offset(parseMonth(today), -56), start = since && parseMonth(since) > from ? parseMonth(since) : from;
    el.textContent = `From finished days since ${d3.utcFormat('%b %-d')(start)}`;
  });
  dash.draw('util-opps-note', (el) => {
    el.textContent = UTIL_FOCUS ? 'One focus for now. The number is how much room time sits unused on that day.'
      : 'Ranked by unused time: the emptiest days first, then each provider’s lightest day, then stretches of a day with no visits. Provider schedules are not sent to the dashboard, so a provider’s days are the weekdays they have seen clients on.';
  });
  dash.draw('util-opps', (box) => {
    const s = dash.data('util_opportunities');
    const none = (text) => { box.replaceChildren(mk('p', 'vg-act-none', text)); };
    if (s.status !== 'ok') return none(s.status === 'error' ? 'Failed to load' : '—');
    if (!s.data.length) return none('Opportunities appear after the first full week of tracked visits.');
    box.replaceChildren(...s.data.map((r) => {
      const row = mk('article', 'vg-flag');
      const num = mk('p', 'vg-flag-num');
      num.append(mk('b', null, d3.format(',.1~f')(r.open_hours)), mk('span', null, `of ${int(r.of_hours)} ${r.unit}`));
      const act = mk('p', 'vg-flag-do');
      act.append(mk('b', null, r.suggestion), mk('span', null, r.finding));
      row.append(mk('span', 'vg-act-n', String(r.rank)), mk('h3', 'vg-flag-name', r.where), num, act);
      return row;
    }));
  });

  // ---------- Actions page: clients due back ----------

  const dueDay = d3.utcFormat('%b %-d');
  dash.draw('due-count', (el) => {
    const s = dash.data('due_summary'), r = s.status === 'ok' ? s.data[0] : null;
    el.textContent = r ? `${int(r.not_booked)} of ${int(r.clients)}` : '—';
  });
  dash.draw('due-bar', (el) => {
    const s = dash.data('due_summary'), r = s.status === 'ok' ? s.data[0] : null;
    if (!r) { el.textContent = ''; return; }
    const parts = [['booked', r.booked, 'Next visit booked'], ['week', r.last_7_days, 'Seen in the last 7 days'], ['fortnight', r.days_8_to_14, '8 to 14 days ago'], ['late', r.days_15_or_more, '15 days or more']];
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', parts.map((p) => `${p[2]}: ${p[1]}`).join(', '));
    el.replaceChildren(...parts.filter((p) => p[1] > 0).map(([key, n, label]) => {
      const seg = mk('span', 'vg-due-seg', int(n));
      seg.dataset.kind = key; seg.style.flexGrow = n; seg.title = `${label}: ${n}`;
      return seg;
    }));
  });
  dash.draw('due-rows', (tbody) => {
    const s = dash.data('due_back');
    const note = (text) => { const tr = mk('tr'), td = mk('td', 'vg-hook-empty', text); td.colSpan = 5; tr.append(td); return tr; };
    if (s.status !== 'ok') { tbody.replaceChildren(note(s.status === 'loading' ? 'Loading…' : 'The client list could not be loaded. Press Refresh to try again.')); return; }
    const rows = s.data.filter((r) => !r.next_visit).sort((a, b) => +b.days_since - +a.days_since || String(a.client).localeCompare(String(b.client)));
    if (!rows.length) { tbody.replaceChildren(note(s.data.length ? 'Every client seen has a next visit booked.' : 'No visits recorded yet.')); return; }
    tbody.replaceChildren(...rows.map((r) => {
      const tr = mk('tr');
      const cell = (label, text, cls) => { const td = mk('td', cls, text == null || text === '' ? '—' : text); td.dataset.label = label; tr.append(td); };
      const n = +r.days_since;
      cell('Client', r.client);
      cell('Last visit', dueDay(parseMonth(r.last_visit)));
      cell('Last service', r.last_service);
      cell('Provider', r.provider);
      cell('Waiting', n === 0 ? 'Today' : `${int(n)} ${n === 1 ? 'day' : 'days'}`, n > 14 ? 'vg-bad' : n > 7 ? 'vg-due-warn' : null);
      return tr;
    }));
  });

  // ---------- sidebar navigation: one page shows at a time ----------

  const pages = () => [...document.querySelectorAll('.vg-page')];
  let current = 'scorecard';
  // the limited access code opens the Mangomint pages only; a link to any other page lands on the Scorecard
  const closed = (p) => window.VG_ACCESS === 'limited' && p.hasAttribute('data-full');
  function go(id, link) {
    const all = pages();
    if (!all.length) return;
    if (!all.some((p) => p.id === id && !closed(p))) id = all[0].id;
    current = id;
    for (const p of all) p.hidden = p.id !== id;
    document.querySelectorAll('[data-page]').forEach((b) => {
      if (b.dataset.page === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    const shown = all.find((p) => p.id === id);
    new Set([...shown.querySelectorAll('[data-draw]')].map((e) => e.dataset.draw)).forEach((name) => dash.draw(name));
    // on a phone the sections are a row of pills that scrolls sideways: keep the chosen one in view
    const nav = document.querySelector('.vg-nav'), act = nav && nav.querySelector('[aria-current]');
    if (act && nav.scrollWidth > nav.clientWidth) {
      const n = nav.getBoundingClientRect(), a = act.getBoundingClientRect();
      nav.scrollLeft += a.left - n.left - (n.width - a.width) / 2;
    }
    if (link) dash.setLink(id);
  }
  document.querySelectorAll('[data-page], [data-go]').forEach((b) => {
    b.addEventListener('click', () => {
      go(b.dataset.page || b.dataset.go, true);
      if (b.dataset.page && window.matchMedia('(max-width: 760px)').matches) window.scrollTo(0, 0); // a new section starts at its top
      const top = document.querySelector('.vg-main');
      if (top && b.dataset.go) top.scrollIntoView({ block: 'start' });
    });
  });
  if (location.hash.length > 1) go(decodeURIComponent(location.hash.slice(1)), false);
  // the kind of access is only known once the numbers arrive: leave a page this code cannot open
  dash.onData(() => { const p = document.getElementById(current); if (p && closed(p)) go('scorecard', true); });
  // printing lays every page out, one after another
  window.addEventListener('beforeprint', () => { for (const p of pages()) p.hidden = false; });
  window.addEventListener('afterprint', () => go(current, false));

  // ---------- layout that follows the data: lever order and legend colours ----------

  dash.onData(() => {
    // hide comparisons and sentences that have nothing to say yet
    const kp = dash.data('kpis');
    const row = kp.status === 'ok' ? kp.data[0] : null;
    document.querySelectorAll('.vg-cmp').forEach((e) => { e.hidden = !(row && row.prev_month_label); });
    document.querySelectorAll('.vg-need-members').forEach((e) => { e.hidden = !(row && row.members != null); });
    document.querySelectorAll('.vg-live').forEach((e) => { e.hidden = !row; });
    document.querySelectorAll('[data-swatch]').forEach((e) => {
      e.style.background = e.dataset.swatch === 'muted' ? MUTED : dash.colors[+e.dataset.swatch];
    });
    // live tracking start: month and week totals only count from that day
    const since = window.VG_SINCE ? parseMonth(window.VG_SINCE) : null;
    const today = window.VG_TODAY ? parseMonth(window.VG_TODAY) : null;
    const recent = since && today && (today - since) / 864e5 < 62;
    const sinceText = since ? d3.utcFormat('%b %-d')(since) : '';
    document.querySelectorAll('.vg-since').forEach((e) => {
      e.hidden = !recent;
      e.textContent = recent ? ` · counted from ${sinceText}, when live tracking began` : '';
    });
  });
})();
