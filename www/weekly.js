/* Zain Life — the Weekly review page (Saturday to Friday).
   A score for the week, time given to each part of life, wins, what the week says (patterns from
   the nightly reports), an 8-week trend, a short look back and up to three focus points for the
   next week. The focus points show on the Dashboard all next week. Everything is worked out on the
   phone from data the app already keeps; reflections live in state.weekly keyed by the week's
   Saturday: { well, change, goals: [{ id, t, done }] }. Arabic for the new text is merged into
   AR_DICT at the end of this file. */
(function () {
  'use strict';
  var L = window.LP;
  if (!L) return;
  var H = L.HOOKS, A = L.ACTIONS, esc = L.esc, toMin = L.toMin, num1 = L.num1;
  var dateKey = L.dateKey, fromKey = L.fromKey, addDays = L.addDays, today = L.today, todayKey = L.todayKey;
  var MAX_GOALS = 3;
  var weekOff = 0;            // 0 = this week, -1 = last week...

  /* ---------------- data ---------------- */
  function life() { return L.lifeData ? L.lifeData() : { workouts: {} }; }
  function store() { var s = L.st(); if (!s.weekly || typeof s.weekly !== 'object') s.weekly = {}; return s.weekly; }
  function wkRec(k) { var w = store(), r = w[k] = w[k] || {}; if (!Array.isArray(r.goals)) r.goals = []; return r; }
  function peekWk(k) { var r = (L.st().weekly || {})[k] || {}; return { well: r.well || '', change: r.change || '', goals: Array.isArray(r.goals) ? r.goals : [] }; }
  function waterMl(rec) { return L.waterMl ? L.waterMl(rec) : 0; }
  function stepGoal() { var g = +L.st().settings.stepGoal; return g >= 1000 ? Math.round(g) : 8000; }
  function fmtSleep(m) { return Math.floor(m / 60) + 'h ' + L.pad(m % 60) + 'm'; }
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
  function pctTxt(x) { return Math.round(x * 100) + '%'; }
  function hrs(min) { return min >= 60 ? num1(min / 60) + 'h' : Math.round(min) + 'm'; }
  function sec(title, body, right) { return '<section><div class="sec-h"><h2>' + title + '</h2>' + (right || '') + '</div>' + body + '</section>'; }

  L.blockMin = blockMin;
  function weekStart(d) { return addDays(d, -((d.getDay() + 1) % 7)); }
  function blockMin(b) { var s = toMin(b.start), e = toMin(b.end); return e > s ? e - s : e < s ? e + 1440 - s : 0; }
  function dayStats(d) {
    var k = dateKey(d), rec = L.peekDay(k), isToday = k === todayKey(), m = L.nowMin();
    var blocks = L.blocksForDate(d).filter(L.accountable), done = 0, counted = 0;
    blocks.forEach(function (b) {
      if (rec.done[b.id]) { done++; counted++; } else if (!(isToday && toMin(b.end) > m)) counted++;
    });
    return { k: k, d: d, rec: rec, blocks: blocks, done: done, counted: counted, pct: counted ? done / counted : null };
  }
  function weekData(off) {
    var start = addDays(weekStart(today()), off * 7), days = [];
    for (var i = 0; i < 7; i++) { var d = addDays(start, i); if (d <= today()) days.push(dayStats(d)); }
    return { start: start, days: days };
  }
  function weekPct(W) { var d = 0, c = 0; W.days.forEach(function (s) { d += s.done; c += s.counted; }); return c ? d / c : null; }
  function inWeek(k, W) { return k >= dateKey(W.start) && k <= dateKey(addDays(W.start, 6)); }

  // Planned and done time for each part of life (work, health, family...), from the blocks that are due.
  function areas(W) {
    var out = {}, m = L.nowMin();
    W.days.forEach(function (s) {
      var isToday = s.k === todayKey();
      s.blocks.forEach(function (b) {
        if (!L.CATS[b.cat] || b.cat === 'sleep' || b.cat === 'free') return;
        var isDone = !!s.rec.done[b.id];
        if (!isDone && isToday && toMin(b.end) > m) return;
        var a = out[b.cat] = out[b.cat] || { cat: b.cat, plan: 0, done: 0 }, len = blockMin(b);
        a.plan += len; if (isDone) a.done += len;
      });
    });
    return Object.keys(out).map(function (c) { return out[c]; }).filter(function (a) { return a.plan > 0; }).sort(function (a, b) { return b.plan - a.plan; });
  }

  /* ---------------- sections ---------------- */
  function nav(W) {
    return '<div class="daynav"><button class="nav" data-act="wr-prev" aria-label="Previous week">‹</button><button class="dl" data-act="wr-now">' +
      (weekOff ? esc(L.shortDate(dateKey(W.start))) + ' – ' + esc(L.shortDate(dateKey(addDays(W.start, 6)))) : 'This week') +
      '</button><button class="nav" data-act="wr-next" aria-label="Next week"' + (weekOff ? '' : ' disabled') + '>›</button></div>';
  }
  function verdict(p) {
    return p >= 0.8 ? 'A strong week. Keep the same rhythm.' : p >= 0.6 ? 'A solid week. A few things slipped.' :
      p >= 0.4 ? 'A mixed week. Pick one thing to protect next week.' : 'A hard week. Plan less next week and protect what matters most.';
  }
  function ring(p) {
    var R = 52, C = 2 * Math.PI * R, f = Math.max(0, Math.min(1, p));
    return '<svg class="ring" viewBox="0 0 128 128" role="img" aria-label="' + pctTxt(p) + '">' +
      '<circle class="ring-bg" cx="64" cy="64" r="' + R + '"/>' +
      '<circle class="ring-fg' + (f >= 0.8 ? ' full' : '') + '" cx="64" cy="64" r="' + R + '" stroke-dasharray="' + (C * f).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 64 64)"/>' +
      '<text x="64" y="66" class="ring-v">' + pctTxt(p) + '</text><text x="64" y="86" class="ring-l">done</text></svg>';
  }
  function hero(W, done, counted) {
    var p = done / counted, prev = weekPct(weekData(weekOff - 1));
    var cmp = prev == null ? '' : Math.round((p - prev) * 100);
    var delta = cmp === '' ? '' : '<span class="wr-delta ' + (cmp >= 0 ? 'up' : 'down') + '">' + (cmp >= 0 ? '▲ ' : '▼ ') + Math.abs(cmp) + ' pts</span> <span class="muted small">vs last week</span>';
    var strip = '<div class="wr-strip">' + [0, 1, 2, 3, 4, 5, 6].map(function (i) {
      var d = addDays(W.start, i), s = W.days[i], q = s && s.pct != null ? s.pct : null;
      return '<button class="wr-day" data-act="wr-open" data-date="' + dateKey(d) + '"' + (s ? '' : ' disabled') + '><span class="wr-bar"><span style="height:' + (q == null ? 0 : Math.max(4, q * 100)) + '%"></span></span><span>' + L.dayIni(d.getDay()) + '</span></button>';
    }).join('') + '</div>';
    return '<div class="card wr-hero"><div class="ring-row">' + ring(p) + '<div class="ring-side"><span class="lbl">Week score</span>' +
      '<b class="wr-count">' + done + '/' + counted + '</b><span class="muted small">tasks done</span>' +
      (delta ? '<span class="small" style="margin-top:6px">' + delta + '</span>' : '') + '</div></div>' +
      '<p class="wr-verdict">' + verdict(p) + '</p>' + strip + '</div>';
  }
  function areasCard(W) {
    var list = areas(W);
    if (!list.length) return '';
    var rows = list.map(function (a) {
      var q = a.done / a.plan;
      return '<div class="wr-area"><div class="wr-area-h"><span class="wr-dot" style="background:' + L.catColor(a.cat) + '"></span><b>' + esc(L.CATS[a.cat]) + '</b>' +
        '<span class="wr-area-n">' + hrs(a.done) + ' / ' + hrs(a.plan) + '</span></div>' +
        '<div class="track"><span style="width:' + (q * 100).toFixed(1) + '%;background:' + L.catColor(a.cat) + '"></span></div></div>';
    }).join('');
    var hard = list.filter(function (a) { return a.plan >= 60; }).sort(function (a, b) { return a.done / a.plan - b.done / b.plan; })[0];
    var note = hard && hard.done / hard.plan < 0.6 ? '<p class="muted small" style="margin-top:12px"><b>' + esc(L.CATS[hard.cat]) + '</b> <span>was the hardest to keep this week</span> (' + pctTxt(hard.done / hard.plan) + ').</p>' : '';
    return sec('Time for each part of life', '<div class="card"><p class="muted small" style="margin:0 0 4px">Done / planned</p>' + rows + note + '</div>');
  }
  function tilesCard(W) {
    var days = W.days, lim = +L.st().settings.limit, F = life();
    var scr = [], over = 0, sleep = [], steps = [], water = [], mood = [], energy = [], focus = 0, wk = 0;
    days.forEach(function (s) {
      if (s.rec.screen != null) { scr.push(+s.rec.screen); if (+s.rec.screen > lim) over++; }
      if (s.rec.sleepMin) sleep.push(s.rec.sleepMin);
      if (s.rec.steps != null) steps.push(s.rec.steps);
      if (waterMl(s.rec)) water.push(waterMl(s.rec));
      if (s.rec.mood && s.rec.mood.m) mood.push(s.rec.mood.m);
      if (s.rec.mood && s.rec.mood.e) energy.push(s.rec.mood.e);
      focus += s.rec.focus || 0;
      if (F.workouts && F.workouts[s.k]) wk++;
    });
    var work = L.st().work || {}, logged = 0, tasks = 0;
    (work.log || []).forEach(function (e) { if (inWeek(e.date, W)) logged += +e.min || 0; });
    (work.tasks || []).forEach(function (t) { if (t.done && t.doneAt && inWeek(t.doneAt, W)) tasks++; });
    var tiles = L.statTile('Workouts', wk) + (focus ? L.statTile('Focused', L.fmtDur(focus)) : '') +
      (logged ? L.statTile('Work logged', L.fmtDur(logged)) : '') + (tasks ? L.statTile('Work tasks done', tasks) : '') +
      (scr.length ? L.statTile('Social media', Math.round(avg(scr)) + ' min/day', over + ' day' + (over === 1 ? '' : 's') + ' over') : '') +
      (sleep.length ? L.statTile('Sleep', fmtSleep(Math.round(avg(sleep))), 'average') : '') +
      (steps.length ? L.statTile('Steps', Math.round(avg(steps)).toLocaleString(), 'a day') : '') +
      (water.length ? L.statTile('Water', num1(avg(water) / 1000) + ' L', 'a day') : '') +
      (mood.length ? L.statTile('Mood', num1(avg(mood)) + '/5', energy.length ? 'energy ' + num1(avg(energy)) + '/5' : '') : '') +
      (L.weekTiles ? L.weekTiles(days) : '');
    var ws = L.st().weights.filter(function (w) { return inWeek(w.date, W); }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var lastBefore = L.st().weights.filter(function (w) { return w.date < dateKey(W.start); }).sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0];
    if (ws.length && lastBefore) { var ch = ws[ws.length - 1].kg - lastBefore.kg; tiles += L.statTile('Weight', (ch > 0 ? '+' : ch < 0 ? '−' : '') + num1(Math.abs(ch)) + ' kg', 'vs last weigh-in'); }
    return sec('The week in numbers', '<div class="card"><div class="rs-grid" style="margin-top:0">' + tiles + '</div></div>');
  }
  function winsCard(W) {
    var days = W.days, wins = [], F = life();
    function win(n, text) { wins.push('<li><span class="wr-tick" aria-hidden="true">✓</span><span><b>' + n + '</b> <span>' + text + '</span></span></li>'); }
    if (L.hasGoal('pray') && L.isMuslim()) {
      var all5 = days.filter(function (s) { return L.PRAYERS.every(function (p) { return s.rec.done['p-' + p[0]]; }); }).length;
      if (all5) win(all5, all5 === 1 ? 'day with all five prayers' : 'days with all five prayers');
    }
    var wk = days.filter(function (s) { return F.workouts && F.workouts[s.k]; }).length;
    if (wk) win(wk, wk === 1 ? 'workout done' : 'workouts done');
    var g = stepGoal(), sd = days.filter(function (s) { return s.rec.steps >= g; }).length;
    if (sd) win(sd, sd === 1 ? 'day you hit your step goal' : 'days you hit your step goal');
    var wg = L.waterGoal ? L.waterGoal() : 2000, wd = days.filter(function (s) { return waterMl(s.rec) >= wg; }).length;
    if (wd) win(wd, wd === 1 ? 'day you drank enough water' : 'days you drank enough water');
    var lim = +L.st().settings.limit, under = days.filter(function (s) { return s.rec.screen != null && +s.rec.screen <= lim; }).length;
    if (under) win(under, under === 1 ? 'day under your social media limit' : 'days under your social media limit');
    var urges = 0; days.forEach(function (s) { urges += +s.rec.urges || 0; });
    if (urges) win(urges, urges === 1 ? 'urge to scroll beaten' : 'urges to scroll beaten');
    var tasks = ((L.st().work || {}).tasks || []).filter(function (t) { return t.done && t.doneAt && inWeek(t.doneAt, W); }).length;
    if (tasks) win(tasks, tasks === 1 ? 'work task finished' : 'work tasks finished');
    var best = days.filter(function (s) { return s.pct != null && s.counted >= 3; }).sort(function (a, b) { return b.pct - a.pct; })[0];
    if (best && best.pct >= 0.5) wins.push('<li><span class="wr-tick" aria-hidden="true">★</span><span>Best day: <b>' + L.DAYS_FULL[best.d.getDay()] + '</b>, ' + pctTxt(best.pct) + ' done. What made it work?</span></li>');
    if (!wins.length) return '';
    return sec('Wins this week', '<div class="card"><ul class="wr-wins">' + wins.join('') + '</ul></div>');
  }
  // Patterns from the nightly reports: what was missed and why, the hardest prayer, sleep and scrolling.
  function insightsCard(W) {
    var days = W.days, lim = +L.st().settings.limit, F = life();
    var missed = {}, pr = {}, bad = 0, ins = [], RN = {};
    L.REASONS.forEach(function (r) { RN[r[0]] = r[1]; });
    days.forEach(function (s) {
      var rv = (s.rec.review && s.rec.review.items) || {};
      s.blocks.forEach(function (b) {
        if (b.prayer) { pr[b.id] = pr[b.id] || [0, 0]; pr[b.id][1]++; if (s.rec.done[b.id]) pr[b.id][0]++; }
        if (!b.prayer && !s.rec.done[b.id] && !(s.k === todayKey() && toMin(b.end) > L.nowMin())) {
          var t = b.title.replace(/ · .*/, '');
          missed[t] = missed[t] || { n: 0, why: {} }; missed[t].n++;
          var it = rv[b.id]; if (it && it.reason) missed[t].why[it.reason] = (missed[t].why[it.reason] || 0) + 1;
          if (it && it.verdict === 'bad') bad++;
        }
      });
    });
    var top = Object.keys(missed).sort(function (a, b) { return missed[b].n - missed[a].n; })[0];
    if (top && missed[top].n >= 2) {
      var why = Object.keys(missed[top].why).sort(function (a, b) { return missed[top].why[b] - missed[top].why[a]; })[0];
      ins.push('<b>' + esc(top) + '</b> was missed ' + missed[top].n + ' times' + (why ? ', mostly “' + esc(RN[why]) + '”.' : '. Note why in the nightly report to see a pattern.'));
    }
    var worstP = Object.keys(pr).sort(function (a, b) { return pr[a][0] / pr[a][1] - pr[b][0] / pr[b][1]; })[0];
    if (worstP && pr[worstP][0] < pr[worstP][1]) {
      var pn = worstP.replace('p-', ''); pn = pn.charAt(0).toUpperCase() + pn.slice(1);
      ins.push('<b>' + esc(pn) + '</b> was your hardest prayer: ' + pr[worstP][0] + ' of ' + pr[worstP][1] + ' ticked.');
    }
    function splitBy(test, label1, label2) {
      var a = [], b = [];
      days.forEach(function (s) { if (s.pct == null) return; var t = test(s); if (t === true) a.push(s.pct); else if (t === false) b.push(s.pct); });
      if (a.length >= 2 && b.length >= 2 && Math.abs(avg(a) - avg(b)) >= 0.15) ins.push(label1 + ' you finished <b>' + pctTxt(avg(a)) + '</b> of your plan, vs <b>' + pctTxt(avg(b)) + '</b> ' + label2 + '.');
    }
    splitBy(function (s) { return s.rec.screen == null ? null : +s.rec.screen > lim; }, 'On days you scrolled past your limit', 'on the others');
    splitBy(function (s) { return s.rec.sleepMin ? s.rec.sleepMin < 420 : null; }, 'After short nights (under 7 hours)', 'after full ones');
    var mw = [], mn = [];
    days.forEach(function (s) { if (s.rec.mood && s.rec.mood.m) (F.workouts && F.workouts[s.k] ? mw : mn).push(s.rec.mood.m); });
    if (mw.length >= 2 && mn.length >= 2 && Math.abs(avg(mw) - avg(mn)) >= 0.5) ins.push('Your mood averaged <b>' + num1(avg(mw)) + '</b> on workout days and <b>' + num1(avg(mn)) + '</b> on the rest.');
    if (bad) ins.push('You marked ' + bad + ' missed task' + (bad === 1 ? '' : 's') + ' as “should have done”. Those are the ones to protect next week.');
    if (!ins.length) return '';
    return sec('What the week says', '<div class="card"><ul class="ins" style="margin-top:0">' + ins.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>');
  }
  // The last 8 weeks' scores, ending with the week on screen.
  function trendCard() {
    var bars = [], any = 0;
    for (var i = 7; i >= 0; i--) {
      var W = weekData(weekOff - i), p = weekPct(W);
      if (p != null) any++;
      bars.push('<div class="wr-tw' + (i === 0 ? ' on' : '') + '"><span class="wr-tv">' + (p == null ? '' : Math.round(p * 100)) + '</span><span class="wr-bar"><span style="height:' + (p == null ? 0 : Math.max(4, p * 100)) + '%"></span></span>' +
        '<span class="wr-tl">' + W.start.getDate() + '/' + (W.start.getMonth() + 1) + '</span></div>');
    }
    if (any < 2) return '';
    return sec('Last 8 weeks', '<div class="card"><div class="wr-trend">' + bars.join('') + '</div><p class="muted small" style="margin-top:8px">Share of the plan done each week, in %.</p></div>');
  }
  function goalsList(k, editable) {
    var r = peekWk(k);
    return '<ul class="wr-goals">' + r.goals.map(function (g) {
      return '<li><button class="wr-gtick' + (g.done ? ' on' : '') + '" data-act="wr-gtick" data-week="' + k + '" data-id="' + esc(g.id) + '" aria-label="Done">' + (g.done ? '✓' : '') + '</button>' +
        '<span class="notr' + (g.done ? ' done' : '') + '">' + esc(g.t) + '</span>' +
        (editable ? '<button class="wr-gdel" data-act="wr-gdel" data-week="' + k + '" data-id="' + esc(g.id) + '" aria-label="Remove">×</button>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  function thisFocusCard(W) {
    var k = dateKey(W.start), r = peekWk(k);
    if (!r.goals.length) return '';
    var n = r.goals.filter(function (g) { return g.done; }).length;
    return sec('Your focus this week', '<div class="card"><p class="muted small" style="margin:0 0 6px"><b>' + n + '/' + r.goals.length + '</b> <span>kept</span></p>' + goalsList(k, false) + '</div>');
  }
  function lookBackCard(W) {
    var k = dateKey(W.start), r = peekWk(k), nk = dateKey(addDays(W.start, 7)), nr = peekWk(nk);
    var add = nr.goals.length < MAX_GOALS ? '<div class="wr-gadd"><input type="text" id="wr-goal" maxlength="80" placeholder="e.g. Gym 3 times, call my parents"><button class="btn" data-act="wr-gadd">Add</button></div>' : '';
    return sec('Look back, plan ahead', '<div class="card">' +
      '<label class="field" style="margin-top:0"><span>What went well?</span><textarea id="wr-well" data-week="' + k + '" maxlength="400" placeholder="A win, big or small">' + esc(r.well) + '</textarea></label>' +
      '<label class="field"><span>What will you do differently?</span><textarea id="wr-change" data-week="' + k + '" maxlength="400" placeholder="One change for next week">' + esc(r.change) + '</textarea></label>' +
      '<p class="flabel" style="margin-top:16px">Focus for next week</p><p class="muted small" style="margin:0 0 6px">Up to 3. They show on your Dashboard all week.</p>' +
      goalsList(nk, true) + add + '</div>');
  }
  function renderWeekly() {
    var W = weekData(weekOff), done = 0, counted = 0;
    W.days.forEach(function (s) { done += s.done; counted += s.counted; });
    var head = nav(W);
    if (!counted) return head + '<div class="card"><p class="muted">Nothing to review for this week yet.</p></div>' + thisFocusCard(W) + lookBackCard(W) + L.runHooks('weeklyExtra', W);
    return head + hero(W, done, counted) + thisFocusCard(W) + winsCard(W) + areasCard(W) + L.runHooks('weeklyAreas', W) + insightsCard(W) + tilesCard(W) + trendCard() + lookBackCard(W) + L.runHooks('weeklyExtra', W) +
      '<div class="card" style="margin-top:12px"><label class="setrow"><span><span class="st">Remind me on Friday evening</span><br><span class="sd">A notification at 8 pm to look back at the week</span></span>' +
      '<span class="switch"><input type="checkbox" id="weekly-on"' + (life().weekly ? ' checked' : '') + '><span></span></span></label></div>';
  }
  L.TABS.weekly = ['Weekly review', renderWeekly];
  L.openWeekly = function (off) { weekOff = off || 0; L.setTab('weekly'); };
  // Adds a point to this week's focus (Someday list "Move to"). False when the week already has 3.
  L.addWeekFocus = function (t) {
    var r = wkRec(dateKey(weekStart(today())));
    if (r.goals.length >= MAX_GOALS) return false;
    r.goals.push({ id: L.uid(), t: t, done: false }); L.save(); return true;
  };

  /* ---------------- actions ---------------- */
  A['wr-prev'] = function () { weekOff--; L.render(); };
  A['wr-next'] = function () { if (weekOff < 0) { weekOff++; L.render(); } };
  A['wr-now'] = function () { weekOff = 0; L.render(); };
  A['wr-open'] = function (el) { L.openReport(el.getAttribute('data-date')); };
  A['wr-last'] = function () { L.openWeekly(-1); };
  A['wr-gadd'] = function () {
    var inp = document.getElementById('wr-goal'), t = inp && inp.value.trim();
    if (!t) { L.toast('Write a focus point first'); return; }
    var k = dateKey(addDays(addDays(weekStart(today()), weekOff * 7), 7)), r = wkRec(k);
    if (r.goals.length >= MAX_GOALS) return;
    r.goals.push({ id: L.uid(), t: t, done: false });
    L.save(); L.render();
  };
  A['wr-gdel'] = function (el) {
    var r = wkRec(el.getAttribute('data-week')), id = el.getAttribute('data-id');
    r.goals = r.goals.filter(function (g) { return g.id !== id; });
    L.save(); L.render();
  };
  A['wr-gtick'] = function (el) {
    var r = wkRec(el.getAttribute('data-week')), id = el.getAttribute('data-id');
    r.goals.forEach(function (g) { if (g.id === id) g.done = !g.done; });
    L.save(); L.render();
  };
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id !== 'wr-well' && t.id !== 'wr-change') return;
    var r = wkRec(t.getAttribute('data-week')), v = t.value.trim();
    r[t.id === 'wr-well' ? 'well' : 'change'] = v;
    L.save(); L.toast('Saved');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'wr-goal') { e.preventDefault(); A['wr-gadd'](); }
  });

  /* ---------------- Dashboard ---------------- */
  // This week's focus points, and a nudge to review the week on Friday evening (or on Saturday for last week).
  H.dashTop.push(function () {
    var t = today(), k = dateKey(weekStart(t)), r = peekWk(k), out = '';
    var lastK = dateKey(addDays(weekStart(t), -7)), last = peekWk(lastK);
    if (t.getDay() === 5 && L.nowMin() >= 16 * 60 && !r.well && !r.change) {
      out += '<button class="card dcard dreport" data-tab="weekly"><span class="lbl">This week</span><b>Your weekly review is ready</b></button>';
    } else if (t.getDay() === 6 && !last.well && !last.change && !r.goals.length && weekPct(weekData(-1)) != null) {
      out += '<button class="card dcard dreport" data-act="wr-last"><span class="lbl">New week</span><b>Look back at last week and set this week’s focus</b></button>';
    }
    if (r.goals.length) {
      var n = r.goals.filter(function (g) { return g.done; }).length;
      out += '<div class="card wr-dash"><div class="sec-h" style="margin:0"><span class="lbl">This week’s focus</span><span class="muted small">' + n + '/' + r.goals.length + '</span></div>' + goalsList(k, false) + '</div>';
    }
    return out;
  });

  /* ---------------- Arabic ---------------- */
  var AR = {
    'Week score': 'نتيجة الأسبوع', 'tasks done': 'مهام منجزة', 'vs last week': 'مقارنة بالأسبوع الماضي', 'done': 'منجز',
    'A strong week. Keep the same rhythm.': 'أسبوع قوي. حافظ على نفس الإيقاع.',
    'A solid week. A few things slipped.': 'أسبوع جيد. فاتتك بعض الأشياء.',
    'A mixed week. Pick one thing to protect next week.': 'أسبوع متفاوت. اختر شيئًا واحدًا تحميه الأسبوع القادم.',
    'A hard week. Plan less next week and protect what matters most.': 'أسبوع صعب. خطّط لأقل الأسبوع القادم واحمِ الأهم.',
    'Time for each part of life': 'الوقت لكل جانب من حياتك', 'Done / planned': 'المنجز / المخطط', 'was the hardest to keep this week': 'كان الأصعب في الالتزام هذا الأسبوع',
    'The week in numbers': 'الأسبوع بالأرقام', 'Work logged': 'وقت العمل المسجل', 'Work tasks done': 'مهام عمل منجزة',
    'Wins this week': 'إنجازات هذا الأسبوع',
    'day with all five prayers': 'يوم بالصلوات الخمس كاملة', 'days with all five prayers': 'أيام بالصلوات الخمس كاملة',
    'workout done': 'تمرين منجز', 'workouts done': 'تمارين منجزة',
    'day you hit your step goal': 'يوم حققت فيه هدف الخطوات', 'days you hit your step goal': 'أيام حققت فيها هدف الخطوات',
    'day you drank enough water': 'يوم شربت فيه ماءً كافيًا', 'days you drank enough water': 'أيام شربت فيها ماءً كافيًا',
    'day under your social media limit': 'يوم ضمن حدّ التواصل الاجتماعي', 'days under your social media limit': 'أيام ضمن حدّ التواصل الاجتماعي',
    'urge to scroll beaten': 'رغبة في التصفح تغلبت عليها', 'urges to scroll beaten': 'رغبات في التصفح تغلبت عليها',
    'work task finished': 'مهمة عمل أنهيتها', 'work tasks finished': 'مهام عمل أنهيتها',
    'Last 8 weeks': 'آخر 8 أسابيع', 'Share of the plan done each week, in %.': 'نسبة المنجز من الخطة كل أسبوع، بالمئة.',
    'Your focus this week': 'تركيزك هذا الأسبوع', 'kept': 'تم الالتزام بها',
    'Look back, plan ahead': 'انظر للخلف، وخطّط للأمام', 'What went well?': 'ما الذي سار جيدًا؟', 'A win, big or small': 'إنجاز، كبير أو صغير',
    'What will you do differently?': 'ماذا ستفعل بشكل مختلف؟', 'One change for next week': 'تغيير واحد للأسبوع القادم',
    'Focus for next week': 'تركيز الأسبوع القادم', 'Up to 3. They show on your Dashboard all week.': 'حتى 3. تظهر في لوحتك طوال الأسبوع.',
    'e.g. Gym 3 times, call my parents': 'مثلًا: النادي 3 مرات، الاتصال بوالديّ', 'Write a focus point first': 'اكتب نقطة تركيز أولًا',
    'Remind me on Friday evening': 'ذكّرني مساء الجمعة', 'A notification at 8 pm to look back at the week': 'إشعار الساعة 8 مساءً لمراجعة الأسبوع',
    'Your weekly review is ready': 'مراجعتك الأسبوعية جاهزة', 'New week': 'أسبوع جديد',
    'Look back at last week and set this week’s focus': 'راجع الأسبوع الماضي وحدّد تركيز هذا الأسبوع', 'This week’s focus': 'تركيز هذا الأسبوع',
    'See what worked, then set next week’s focus.': 'شاهد ما نجح، ثم حدّد تركيز الأسبوع القادم.', 'Open weekly review': 'افتح المراجعة الأسبوعية', 'energy': 'الطاقة'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
