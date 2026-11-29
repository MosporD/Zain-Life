/* Life wheel: once a month, rate how satisfied you are with each part of life (1 to 10). The weekly
   review draws it as a wheel next to last month's, and puts the lowest-rated parts next to the time the
   plan actually gave them over the last four weeks, so a low score with few hours reads as a clear
   next step. Data: state.wheel = {'YYYY-MM': {career: 7, health: 5, ...}}. */
(function () {
  'use strict';
  var L = window.LP;
  if (!L) return;
  var esc = L.esc, H = L.HOOKS, A = L.ACTIONS;
  // [id, label, plan category whose hours count for it]
  var AREAS = [['career', 'Career', 'work'], ['money', 'Money', null], ['health', 'Health', 'health'], ['family', 'Family', 'family'],
    ['social', 'Friends', 'social'], ['growth', 'Growth', 'growth'], ['spirit', 'Faith and peace', 'faith'], ['fun', 'Fun and rest', 'rest']];

  function store() { var s = L.st(); if (!s.wheel || typeof s.wheel !== 'object') s.wheel = {}; return s.wheel; }
  function monthKey(d) { return d.getFullYear() + '-' + L.pad(d.getMonth() + 1); }
  function prevMonth(k) { var p = k.split('-'), d = new Date(+p[0], +p[1] - 2, 1); return monthKey(d); }
  function monthName(k) { var p = k.split('-'); return L.MONTHS[+p[1] - 1] + ' ' + p[0]; }
  function rated(r) { return r && AREAS.some(function (a) { return r[a[0]] > 0; }); }
  function latest() {
    var w = store(), keys = Object.keys(w).filter(function (k) { return rated(w[k]); }).sort();
    return keys.length ? keys[keys.length - 1] : null;
  }

  // Minutes of finished plan blocks per category over the last 28 days.
  function hours28() {
    var out = {}, t = L.today();
    for (var i = 1; i <= 28; i++) {
      var d = L.addDays(t, -i), rec = L.peekDay(L.dateKey(d));
      L.blocksForDate(d).forEach(function (b) {
        if (!b.prayer && rec.done[b.id] && L.blockMin) out[b.cat] = (out[b.cat] || 0) + L.blockMin(b);
      });
    }
    return out;
  }

  /* ---------------- the wheel (SVG radar) ---------------- */
  function wheelSvg(cur, prev) {
    var N = AREAS.length, C = 150, R = 100;
    function pt(i, v) { var a = -Math.PI / 2 + i * 2 * Math.PI / N, r = R * v / 10; return [C + r * Math.cos(a), C + r * Math.sin(a)]; }
    function poly(r) { return AREAS.map(function (a, i) { var p = pt(i, Math.max(0, +r[a[0]] || 0)); return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); }
    var rings = [2, 4, 6, 8, 10].map(function (v) { return '<polygon class="lw-ring" points="' + AREAS.map(function (a, i) { var p = pt(i, v); return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>'; }).join('');
    var spokes = AREAS.map(function (a, i) { var p = pt(i, 10); return '<line class="lw-spoke" x1="' + C + '" y1="' + C + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '"/>'; }).join('');
    var labels = AREAS.map(function (a, i) {
      var p = pt(i, 12.6), anchor = Math.abs(p[0] - C) < 8 ? 'middle' : p[0] > C ? 'start' : 'end';
      var v = cur[a[0]];
      return '<text class="lw-lbl" x="' + p[0].toFixed(1) + '" y="' + (p[1] + 4).toFixed(1) + '" text-anchor="' + anchor + '">' + a[1] + '</text>' +
        (v ? '<text class="lw-val" x="' + p[0].toFixed(1) + '" y="' + (p[1] + 20).toFixed(1) + '" text-anchor="' + anchor + '">' + v + '</text>' : '');
    }).join('');
    var dots = AREAS.map(function (a, i) { var p = pt(i, +cur[a[0]] || 0); return '<circle class="lw-dot" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.5"/>'; }).join('');
    return '<svg class="lw-svg" viewBox="-40 -10 380 330" role="img" aria-label="Life wheel">' + rings + spokes +
      (prev ? '<polygon class="lw-prev" points="' + poly(prev) + '"/>' : '') + '<polygon class="lw-cur" points="' + poly(cur) + '"/>' + dots + labels + '</svg>';
  }

  function card() {
    var now = monthKey(L.today()), k = latest(), w = store();
    if (!k) {
      return '<section><div class="sec-h"><h2>Life wheel</h2></div><div class="card"><p class="small" style="margin:0">How happy are you with each part of your life right now? Rate eight areas from 1 to 10, once a month. It takes a minute and shows the parts you’ve been neglecting.</p>' +
        '<div class="row-btns"><button class="btn" data-act="lw-rate">Rate my life wheel</button></div></div></section>';
    }
    var cur = w[k], pk = prevMonth(k), prev = rated(w[pk]) ? w[pk] : null, hrs = hours28();
    var low = AREAS.filter(function (a) { return cur[a[0]] > 0; }).sort(function (a, b) { return cur[a[0]] - cur[b[0]]; }).slice(0, 2)
      .filter(function (a) { return cur[a[0]] <= 6; });
    var tips = low.map(function (a) {
      var h = a[2] ? Math.round((hrs[a[2]] || 0) / 60) : null;
      var line = a[2] == null ? 'Your money check-in and savings goals are in the Money tab.' :
        h < 2 ? 'Almost no planned time for it in the last 4 weeks. One block a week is a start.' : h + 'h of planned time in the last 4 weeks.';
      return '<li><b>' + a[1] + '</b> <span class="lw-score">' + cur[a[0]] + '/10</span><br><span class="muted small">' + line + '</span></li>';
    }).join('');
    var trend = prev ? AREAS.filter(function (a) { return cur[a[0]] && prev[a[0]] && cur[a[0]] !== prev[a[0]]; }).map(function (a) {
      var d = cur[a[0]] - prev[a[0]];
      return '<span class="lw-chg ' + (d > 0 ? 'up' : 'down') + '">' + a[1] + ' ' + (d > 0 ? '▲' : '▼') + Math.abs(d) + '</span>';
    }).join('') : '';
    return '<section><div class="sec-h"><h2>Life wheel</h2><span class="muted small">' + esc(monthName(k)) + '</span></div><div class="card">' +
      wheelSvg(cur, prev) + (prev ? '<p class="muted small lw-key"><span class="lw-k cur"></span>' + esc(monthName(k)) + ' <span class="lw-k prev"></span>' + esc(monthName(pk)) + '</p>' : '') +
      (trend ? '<div class="lw-trend">' + trend + '</div>' : '') +
      (tips ? '<p class="flabel" style="margin-top:12px">Needs attention</p><ul class="lw-low">' + tips + '</ul>' : '<p class="muted small" style="margin-top:10px">No area below 7. Keep the balance.</p>') +
      '<div class="row-btns"><button class="btn' + (k === now ? ' ghost' : '') + '" data-act="lw-rate">' + (k === now ? 'Change this month’s scores' : 'Rate this month') + '</button></div></div></section>';
  }
  H.weeklyAreas.push(card);

  /* ---------------- rating sheet ---------------- */
  A['lw-rate'] = function () {
    var w = store(), now = monthKey(L.today()), base = w[now] || (latest() ? w[latest()] : {}) || {};
    L.openSheet('<h3>Life wheel · ' + esc(monthName(now)) + '</h3><p class="muted small">1 = very unhappy, 10 = couldn’t be better. Go with your first answer.</p>' +
      AREAS.map(function (a) {
        var v = +base[a[0]] || 5;
        return '<label class="lw-row"><span class="lw-name">' + a[1] + '</span><input type="range" min="1" max="10" step="1" id="lw-' + a[0] + '" value="' + v + '">' +
          '<b class="lw-v" id="lw-v-' + a[0] + '">' + v + '</b></label>';
      }).join('') +
      '<div class="row-btns"><button class="btn" data-act="lw-save">Save</button><button class="btn ghost" data-act="close-sheet">Cancel</button></div>');
  };
  document.addEventListener('input', function (e) {
    var id = e.target && e.target.id;
    if (!id || id.indexOf('lw-') !== 0 || id.indexOf('lw-v-') === 0) return;
    var out = document.getElementById('lw-v-' + id.slice(3));
    if (out) out.textContent = e.target.value;
  });
  A['lw-save'] = function () {
    var r = {};
    AREAS.forEach(function (a) { var i = document.getElementById('lw-' + a[0]); if (i) r[a[0]] = Math.max(1, Math.min(10, +i.value || 5)); });
    store()[monthKey(L.today())] = r;
    L.save(); L.closeSheet(); L.render(); L.toast('Life wheel saved');
  };

  // A nudge on the Dashboard in the first week of a month without a rating (only once some weeks are logged).
  H.dashTop.push(function () {
    var t = L.today(), now = monthKey(t), w = store();
    if (t.getDate() > 7 || rated(w[now]) || !latest()) return '';
    return '<button class="card dcard" data-act="lw-rate"><span class="lbl">New month</span><b>Rate your life wheel for ' + esc(L.MONTHS[t.getMonth()]) + '</b></button>';
  });

  var AR = {
    'Career': 'المسيرة المهنية', 'Money': 'المال', 'Health': 'الصحة', 'Family': 'العائلة', 'Friends': 'الأصدقاء', 'Growth': 'التطوّر',
    'Faith and peace': 'الإيمان والسكينة', 'Fun and rest': 'المتعة والراحة', 'Life wheel': 'عجلة الحياة',
    'How happy are you with each part of your life right now? Rate eight areas from 1 to 10, once a month. It takes a minute and shows the parts you’ve been neglecting.':
      'ما مدى رضاك عن كل جانب من حياتك الآن؟ قيّم ثمانية جوانب من 1 إلى 10 مرة كل شهر. يستغرق دقيقة ويُظهر الجوانب التي أهملتها.',
    'Rate my life wheel': 'قيّم عجلة حياتي', 'Your money check-in and savings goals are in the Money tab.': 'مراجعة المال وأهداف الادخار في صفحة المال.',
    'Almost no planned time for it in the last 4 weeks. One block a week is a start.': 'لا وقت مخطط له تقريبًا في آخر 4 أسابيع. فترة واحدة أسبوعيًا بداية جيدة.',
    'of planned time in the last 4 weeks.': 'من الوقت المخطط في آخر 4 أسابيع.', 'Needs attention': 'يحتاج اهتمامًا',
    'No area below 7. Keep the balance.': 'لا جانب أقل من 7. حافظ على التوازن.', 'Change this month’s scores': 'غيّر تقييم هذا الشهر',
    'Rate this month': 'قيّم هذا الشهر', '1 = very unhappy, 10 = couldn’t be better. Go with your first answer.': '1 = غير راضٍ أبدًا، 10 = لا يمكن أفضل. اختر أول إجابة تخطر لك.',
    'Life wheel saved': 'تم حفظ عجلة الحياة', 'New month': 'شهر جديد', 'Rate your life wheel for': 'قيّم عجلة حياتك لشهر'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
