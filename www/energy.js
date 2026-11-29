/* Energy and real hours.
   - Energy: in the nightly report, one tap per finished block and per logged Work entry: gave energy,
     neutral, or drained. Stored as days[k].energy[blockId] and log entry .energy ('up' | 'flat' | 'down').
   - Real hours: a missed block can say what the time went to instead (review item .instead = a category).
     The weekly review then shows hours as they were really spent (done blocks + "instead" time) next to
     the plan, and which kinds of time give or drain energy.
   Nothing here runs a timer: it is filled in at review time, in a few taps. */
(function () {
  'use strict';
  var L = window.LP;
  if (!L) return;
  var esc = L.esc, H = L.HOOKS, A = L.ACTIONS, toMin = L.toMin;
  var LEVELS = [['up', '▲', 'Gave energy'], ['flat', '●', 'Neutral'], ['down', '▼', 'Drained me']];
  var INSTEAD = ['work', 'family', 'social', 'rest', 'health', 'growth', 'free'];
  var INSTEAD_LABEL = { free: 'Phone / scrolling' };

  function blockMin(b) { var s = toMin(b.start), e = toMin(b.end); return e > s ? e - s : e < s ? e + 1440 - s : 0; }
  function catName(c) { return INSTEAD_LABEL[c] || L.CATS[c] || c; }
  function energyOf(k) { return L.peekDay(k).energy || {}; }
  function logFor(k) { return (L.workLog ? L.workLog() : []).filter(function (e) { return e.date === k; }); }
  function chips(act, k, id, cur) {
    return '<div class="en-chips">' + LEVELS.map(function (l) {
      var on = cur === l[0];
      return '<button type="button" class="en-chip en-' + l[0] + (on ? ' on' : '') + '" data-act="' + act + '" data-k="' + k + '" data-id="' + esc(id) + '" data-v="' + l[0] + '" aria-pressed="' + on + '" aria-label="' + l[2] + '" title="' + l[2] + '">' + l[1] + '</button>';
    }).join('') + '</div>';
  }
  function tagged(k) {
    var rec = L.peekDay(k), d = L.fromKey(k), en = energyOf(k);
    return L.blocksForDate(d).filter(function (b) { return L.accountable(b) && !b.prayer && b.cat !== 'sleep' && rec.done[b.id]; })
      .map(function (b) { return { id: b.id, t: b.title, sub: L.fmt12(b.start), cat: b.cat, v: en[b.id], min: blockMin(b), user: false }; });
  }

  /* ---------------- nightly report: energy check ---------------- */
  H.reportEnd.unshift(function (k) {
    var blocks = tagged(k), logs = logFor(k);
    if (!blocks.length && !logs.length) return '';
    var row = function (t, sub, html, user) { return '<li><span class="ln"><b' + (user ? ' class="notr"' : '') + '>' + esc(t) + '</b><span>' + sub + '</span></span>' + html + '</li>'; };
    var list = blocks.map(function (b) { return row(b.t, esc(b.sub), chips('en-set', k, b.id, b.v), false); }).join('') +
      logs.map(function (e) { return row(e.note || 'Work time', esc(L.fmtDur(e.min)) + ' · Work log', chips('en-log', k, e.id, e.energy), !!e.note); }).join('');
    var n = blocks.filter(function (b) { return b.v; }).length + logs.filter(function (e) { return e.energy; }).length;
    return '<section><h2>Energy check</h2><div class="card"><div class="sec-h" style="margin:0"><span class="lbl">How did it feel?</span><span class="muted small">' + n + '/' + (blocks.length + logs.length) + '</span></div>' +
      '<p class="muted small" style="margin:6px 0 4px">▲ gave you energy · ● neutral · ▼ drained you. Your weekly review shows the pattern.</p>' +
      '<ul class="loglist en-list">' + list + '</ul></div></section>';
  });
  A['en-set'] = function (el) {
    var r = L.dayRec(el.getAttribute('data-k')), id = el.getAttribute('data-id'), v = el.getAttribute('data-v');
    r.energy = r.energy || {};
    if (r.energy[id] === v) delete r.energy[id]; else r.energy[id] = v;
    L.save(); L.render();
  };
  A['en-log'] = function (el) {
    var id = el.getAttribute('data-id'), v = el.getAttribute('data-v');
    (L.workLog ? L.workLog() : []).forEach(function (e) { if (e.id === id) e.energy = e.energy === v ? undefined : v; });
    L.save(); L.render();
  };

  /* ---------------- missed blocks: where did the time go? ---------------- */
  H.reportMissed.push(function (k, b) {
    if (b.prayer || b.overlay) return '';
    var it = (L.peekDay(k).review || { items: {} }).items[b.id] || {};
    return '<p class="flabel" style="margin-top:12px">The time went to</p><div class="chips wrap">' + INSTEAD.filter(function (c) { return c !== b.cat; }).map(function (c) {
      var on = it.instead === c;
      return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-act="en-instead" data-k="' + k + '" data-id="' + esc(b.id) + '" data-v="' + c + '" aria-pressed="' + on + '">' + catName(c) + '</button>';
    }).join('') + '</div>';
  });
  A['en-instead'] = function (el) {
    var rv = L.reviewOf(el.getAttribute('data-k')), id = el.getAttribute('data-id'), v = el.getAttribute('data-v');
    var it = rv.items[id] = rv.items[id] || {};
    it.instead = it.instead === v ? '' : v;
    L.save(); L.render();
  };

  /* ---------------- weekly review ---------------- */
  // Real hours per part of life: done blocks count where they were planned; missed blocks count where the time went.
  function realHours(W) {
    var out = {}, lost = 0, m = L.nowMin(), any = false;
    function get(c) { return out[c] = out[c] || { cat: c, plan: 0, real: 0 }; }
    W.days.forEach(function (s) {
      var isToday = s.k === L.todayKey(), items = (s.rec.review && s.rec.review.items) || {};
      s.blocks.forEach(function (b) {
        if (b.prayer || b.cat === 'sleep' || !L.CATS[b.cat]) return;
        var len = blockMin(b), done = !!s.rec.done[b.id];
        if (!done && isToday && toMin(b.end) > m) return;
        if (b.cat !== 'free') get(b.cat).plan += len;
        if (done) { get(b.cat).real += len; return; }
        var ins = items[b.id] && items[b.id].instead;
        if (ins) { get(ins).real += len; any = true; } else lost += len;
      });
    });
    var list = Object.keys(out).map(function (c) { return out[c]; }).filter(function (a) { return a.plan || a.real; })
      .sort(function (a, b) { return Math.max(b.plan, b.real) - Math.max(a.plan, a.real); });
    return { list: list, lost: lost, any: any };
  }
  function hrs(min) { return min >= 60 ? L.num1(min / 60) + 'h' : Math.round(min) + 'm'; }
  function realCard(W) {
    var R = realHours(W);
    if (!R.any) return '';
    var max = 1; R.list.forEach(function (a) { max = Math.max(max, a.plan, a.real); });
    var rows = R.list.map(function (a) {
      var diff = a.real - a.plan, tag = !a.plan ? 'not planned' : Math.abs(diff) < 30 ? 'as planned' : (diff > 0 ? '+' : '−') + hrs(Math.abs(diff));
      return '<div class="wr-area"><div class="wr-area-h"><span class="wr-dot" style="background:' + L.catColor(a.cat) + '"></span><b>' + esc(catName(a.cat)) + '</b>' +
        '<span class="wr-area-n">' + hrs(a.real) + ' · ' + tag + '</span></div>' +
        '<div class="en-bars"><span class="en-plan" style="width:' + (a.plan / max * 100).toFixed(1) + '%"></span><span class="en-real" style="width:' + (a.real / max * 100).toFixed(1) + '%;background:' + L.catColor(a.cat) + '"></span></div></div>';
    }).join('');
    return '<section><div class="sec-h"><h2>Where the hours really went</h2></div><div class="card"><p class="muted small" style="margin:0 0 8px">Solid bar: real time. Outline: the plan. From finished blocks and what missed blocks turned into.</p>' + rows +
      (R.lost >= 60 ? '<p class="muted small" style="margin-top:10px">' + hrs(R.lost) + ' <span>of missed time has no answer yet. Fill it in on the nightly report.</span></p>' : '') + '</div></section>';
  }
  function energyCard(W) {
    var per = {}, items = [];
    W.days.forEach(function (s) {
      var en = s.rec.energy || {};
      s.blocks.forEach(function (b) { if (en[b.id]) items.push({ t: b.title, cat: b.cat, v: en[b.id], user: false }); });
      logFor(s.k).forEach(function (e) { if (e.energy) items.push({ t: e.note || 'Work time', cat: 'work', v: e.energy, user: !!e.note }); });
    });
    if (items.length < 3) return '';
    items.forEach(function (x) { var p = per[x.cat] = per[x.cat] || { up: 0, flat: 0, down: 0, n: 0 }; p[x.v]++; p.n++; });
    var rows = Object.keys(per).sort(function (a, b) { return per[b].n - per[a].n; }).map(function (c) {
      var p = per[c];
      return '<div class="wr-area"><div class="wr-area-h"><span class="wr-dot" style="background:' + L.catColor(c) + '"></span><b>' + esc(catName(c)) + '</b>' +
        '<span class="wr-area-n">▲ ' + p.up + ' · ▼ ' + p.down + '</span></div><div class="en-split">' +
        '<span class="en-s-up" style="width:' + (p.up / p.n * 100).toFixed(1) + '%"></span><span class="en-flat" style="width:' + (p.flat / p.n * 100).toFixed(1) + '%"></span><span class="en-down" style="width:' + (p.down / p.n * 100).toFixed(1) + '%"></span></div></div>';
    }).join('');
    function top(v) {
      var c = {}; items.forEach(function (x) { if (x.v === v) { var key = x.t; c[key] = c[key] || { t: x.t, n: 0, user: x.user }; c[key].n++; } });
      return Object.keys(c).map(function (k) { return c[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 3);
    }
    var lst = function (arr) { return arr.map(function (x) { return '<li><b' + (x.user ? ' class="notr"' : '') + '>' + esc(x.t) + '</b>' + (x.n > 1 ? ' <span class="muted small">×' + x.n + '</span>' : '') + '</li>'; }).join(''); };
    var up = top('up'), down = top('down');
    return '<section><div class="sec-h"><h2>What gives and drains energy</h2></div><div class="card">' + rows +
      '<div class="en-tops">' + (up.length ? '<div><p class="flabel">Gave energy</p><ul>' + lst(up) + '</ul></div>' : '') +
      (down.length ? '<div><p class="flabel">Drained you</p><ul>' + lst(down) + '</ul></div>' : '') + '</div>' +
      (down.length ? '<p class="muted small" style="margin-top:10px">Put draining things where your energy is highest, or follow them with something that gives it back.</p>' : '') + '</div></section>';
  }
  H.weeklyAreas.push(function (W) { return realCard(W) + energyCard(W); });

  var AR = {
    'Gave energy': 'منحني طاقة', 'Neutral': 'محايد', 'Drained me': 'استنزفني', 'Phone / scrolling': 'الهاتف / التصفح',
    'Work time': 'وقت عمل', 'Work log': 'سجل العمل', 'Energy check': 'فحص الطاقة', 'How did it feel?': 'كيف كان شعورك؟',
    '▲ gave you energy · ● neutral · ▼ drained you. Your weekly review shows the pattern.': '▲ منحك طاقة · ● محايد · ▼ استنزفك. مراجعتك الأسبوعية تُظهر النمط.',
    'The time went to': 'ذهب الوقت إلى', 'not planned': 'غير مخطط', 'as planned': 'كما خُطط',
    'Where the hours really went': 'أين ذهبت الساعات فعلًا',
    'Solid bar: real time. Outline: the plan. From finished blocks and what missed blocks turned into.': 'الشريط الممتلئ: الوقت الفعلي. الإطار: الخطة. من المهام المنجزة وما تحوّلت إليه المهام الفائتة.',
    'of missed time has no answer yet. Fill it in on the nightly report.': 'من الوقت الفائت بلا إجابة بعد. أكمله في التقرير الليلي.',
    'What gives and drains energy': 'ما يمنح الطاقة وما يستنزفها', 'Drained you': 'استنزفك',
    'Put draining things where your energy is highest, or follow them with something that gives it back.': 'ضع الأمور المستنزفة حين تكون طاقتك في أعلاها، أو أتبعها بشيء يعيدها إليك.'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
