/* Zain Life — shift rotations for people who don't work the same days every week (control rooms, nurses, field teams).
   A rotation is a repeating cycle of day, evening and night shifts and days off, like
   "2 days, 2 nights, 4 off". Each date's plan comes from the cycle instead of the weekday: the
   planner builds a plan for each kind of day from the person's own goals and ideal days, with the
   shift painted into the workday grid. Night shifts hand their after-midnight part to the next day
   (finish the shift, then sleep), the same way the planner already does for weekly night work.
   Stored in state.shifts: { on, pattern: 'DDNNOOOO', anchor: date of the cycle's first day,
   hours: { D: {s, e}, E: {s, e}, N: {s, e} } } in minutes from midnight (e > 1440 = ends next morning).
   Holidays don't change a rotation day: shifts run on public holidays too. */
(function () {
  'use strict';
  var L = window.LP;
  if (!L) return;
  var H = L.HOOKS, A = L.ACTIONS, esc = L.esc, fmt12 = L.fmt12, minToT = L.minToT, toMin = L.toMin;
  var dateKey = L.dateKey, fromKey = L.fromKey, addDays = L.addDays, today = L.today, todayKey = L.todayKey;

  var KINDS = { D: 'Day shift', E: 'Evening shift', N: 'Night shift', O: 'Day off' };
  var SHORT = { D: 'Day', E: 'Evening', N: 'Night', O: 'Off' };
  var DEF_HOURS = { D: { s: 420, e: 1140 }, E: { s: 900, e: 1380 }, N: { s: 1140, e: 1860 } };
  var PRESETS = [
    { id: '2d2n4o', name: '2 days, 2 nights, 4 off', sub: '12-hour shifts', pattern: 'DDNNOOOO', hours: { D: { s: 420, e: 1140 }, N: { s: 1140, e: 1860 } } },
    { id: '4on4off', name: '4 days on, 4 off', sub: '12-hour day shifts', pattern: 'DDDDOOOO', hours: { D: { s: 420, e: 1140 } } },
    { id: '3x8', name: 'Morning, evening, night', sub: '8-hour shifts, 2 of each, then 2 off', pattern: 'DDEENNOO', hours: { D: { s: 420, e: 900 }, E: { s: 900, e: 1380 }, N: { s: 1380, e: 1860 } } },
    { id: 'wk', name: 'A week of days, a week of nights', sub: '5 on, 2 off, switching each week', pattern: 'DDDDDOONNNNNOO', hours: { D: { s: 480, e: 1020 }, N: { s: 1260, e: 1740 } } }
  ];

  /* ---------------- data ---------------- */
  // Everything here shows only for people who said they work in shifts (setup or Settings > Work).
  function worker() { var p = L.st().profile; return !!(p && p.shiftWorker); }
  function cfg() { var s = L.st().shifts; return worker() && s && s.on && s.pattern && s.anchor ? s : null; }
  function hoursOf(c, k) { return (c.hours && c.hours[k]) || DEF_HOURS[k]; }
  function overnight(c, k) { return k !== 'O' && hoursOf(c, k).e > 1440; }
  function dayIdx(c, k) { return Math.round((fromKey(k) - fromKey(c.anchor)) / 86400000); }
  function kindOf(c, k) { var n = c.pattern.length, i = ((dayIdx(c, k) % n) + n) % n; return c.pattern.charAt(i); }
  L.shiftOn = function () { return !!cfg(); };
  L.shiftKind = function (k) { var c = cfg(); return c ? kindOf(c, k) : null; };

  /* ---------------- plans for each kind of day ---------------- */
  // Built with the normal planner from a copy of the profile whose workday grid has the shift painted in.
  var cache = null;
  H.saved.push(function () { cache = null; });
  function build(c, kind, workDays) {
    var st = L.st(), p = L.clone(st.profile), G = p.grids;
    if (!G || !(G.idealWork || G.curWork)) return null;
    if (!G.idealWork) G.idealWork = L.clone(G.curWork);
    if (!G.idealWeekend && G.curWeekend) G.idealWeekend = L.clone(G.curWeekend);
    if (kind !== 'O' && L.paintWork) { var h = hoursOf(c, kind); L.paintWork(G.idealWork, h.s, h.e); }
    p.workDays = workDays;
    return window.Planner.buildTemplates(p, st.settings.limit).templates;
  }
  var ALL = [0, 1, 2, 3, 4, 5, 6], SPLITS = [[0, 2, 4], [1, 3, 5], [6]];
  function plans(c) {
    var key = JSON.stringify([c.pattern, c.hours || null]);
    if (cache && cache.key === key) return cache;
    var out = { key: key, off: build(c, 'O', []), all: {}, first: {}, after: {} };
    'DEN'.split('').forEach(function (k) {
      if (c.pattern.indexOf(k) < 0) return;
      out.all[k] = build(c, k, ALL);
      if (overnight(c, k)) {
        // The first night of a run has no shift tail in its morning; the day after the last one does.
        out.first[k] = {}; out.after[k] = {};
        SPLITS.forEach(function (set) {
          var t = build(c, k, set);
          ALL.forEach(function (w) {
            var inSet = set.indexOf(w) >= 0, prevIn = set.indexOf((w + 6) % 7) >= 0;
            if (inSet && !prevIn) out.first[k][w] = t[w];
            if (!inSet && prevIn) out.after[k][w] = t[w];
          });
        });
      }
    });
    cache = out;
    return out;
  }
  // Stable block ids, so ticks survive a rebuild: kind + start + title.
  function withIds(list, tag) {
    var seen = {};
    return (list || []).map(function (b) {
      var id = 'sh' + tag + '-' + b.start.replace(':', '') + '-' + String(b.title).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16);
      while (seen[id]) id += 'x';
      seen[id] = true;
      return Object.assign({}, b, { id: id });
    });
  }
  function listFor(k) {
    var c = cfg(); if (!c || !L.st().profile) return null;
    var P = plans(c); if (!P.off) return null;
    var w = fromKey(k).getDay(), cur = kindOf(c, k), prev = kindOf(c, dateKey(addDays(fromKey(k), -1)));
    if (cur === 'O') {
      if (prev !== 'O' && overnight(c, prev) && P.after[prev]) return withIds(P.after[prev][w], 'a' + prev);
      return withIds(P.off[w], 'O');
    }
    if (overnight(c, cur) && prev !== cur && P.first[cur]) return withIds(firstNight(P.first[cur][w], hoursOf(c, cur).s), 'f' + cur);
    return withIds(P.all[cur][w], cur);
  }
  H.dayList.push(listFor);
  // Before the first night of a run the planner sleeps from midnight until the afternoon. Wake at the
  // usual time instead, keep the morning free and nap in the afternoon before the shift.
  function firstNight(list, shiftStart) {
    list = (list || []).slice().sort(L.byStart);
    var b0 = list[0], g = (L.st().profile.grids || {}), gw = g.idealWork || g.curWork || {};
    var wake = (gw.wake >= 4 && gw.wake <= 11 ? gw.wake : 7) * 60, napEnd = Math.min(shiftStart - 120, toMin(b0 ? b0.end : '00:00')), napStart = napEnd - 150;
    if (!b0 || b0.cat !== 'sleep' || toMin(b0.start) !== 0 || toMin(b0.end) <= wake + 60 || napStart <= wake) return list;
    var rest = list.slice(1), out = [Object.assign({}, b0, { end: minToT(wake) })];
    out.push({ start: minToT(wake), end: minToT(napStart), title: 'Free time', cat: 'free', remind: false });
    out.push({ start: minToT(napStart), end: minToT(napEnd), title: 'Nap before your shift', cat: 'rest', remind: true });
    if (napEnd < toMin(b0.end)) out.push({ start: minToT(napEnd), end: b0.end, title: 'Free time', cat: 'free', remind: false });
    return out.concat(rest);
  }

  /* ---------------- text ---------------- */
  function hoursText(h) { return fmt12(minToT(h.s % 1440)) + ' – ' + fmt12(minToT(h.e % 1440)); }
  function letter(k) { return window.I18N && I18N.lang() === 'ar' ? { D: 'ن', E: 'م', N: 'ل', O: 'ر' }[k] : k; }
  function shortName(k) { return window.I18N && I18N.lang() === 'ar' ? { D: 'نهاري', E: 'مسائي', N: 'ليلي', O: 'راحة' }[k] : SHORT[k]; }
  function presetOf(c) { return PRESETS.filter(function (p) { return p.pattern === c.pattern; })[0]; }
  function strip(c, from, n) {
    var out = '';
    for (var i = 0; i < n; i++) {
      var d = addDays(from, i), k = kindOf(c, dateKey(d));
      out += '<span class="sh-d' + (i === 0 ? ' sh-now' : '') + '"><span class="sh-k sh-' + k + ' notr">' + letter(k) + '</span><span class="sh-w">' + L.dayIni(d.getDay()) + '</span></span>';
    }
    return '<div class="sh-strip">' + out + '</div>';
  }
  function legend(c) {
    return '<p class="muted small sh-legend">' + 'DENO'.split('').filter(function (k) { return c.pattern.indexOf(k) >= 0; }).map(function (k) {
      return '<span><span class="sh-k sh-' + k + ' notr">' + letter(k) + '</span> <span class="notr">' + shortName(k) + '</span>' + (k === 'O' ? '' : ' <span class="sh-h">' + esc(hoursText(hoursOf(c, k))) + '</span>') + '</span>';
    }).join('') + '</p>';
  }

  /* ---------------- Work tab + Settings ---------------- */
  function shiftCard() {
    var c = cfg();
    if (!worker()) return '';
    if (!c) {
      return '<section><div class="card"><span class="lbl">Shift rotation</span><p class="small" style="margin-top:6px">Work in shifts? Set your rotation, like 2 days, 2 nights, 4 off, and your plan follows it day by day.</p>' +
        '<div class="row-btns"><button class="btn ghost" data-act="sh-open">Set up a rotation</button></div></div></section>';
    }
    var k = todayKey(), cur = kindOf(c, k), nxt = kindOf(c, dateKey(addDays(today(), 1)));
    var pr = presetOf(c);
    return '<section><div class="card sh-card"><div class="sec-h" style="margin:0"><span class="lbl">Shift rotation</span><span class="muted small">' + (pr ? esc(pr.name) : 'Your own rotation') + '</span></div>' +
      '<p class="sh-today"><b>' + KINDS[cur] + '</b>' + (cur === 'O' ? '' : ' <span class="sh-h">' + esc(hoursText(hoursOf(c, cur))) + '</span>') + '</p>' +
      '<p class="muted small">Tomorrow: ' + KINDS[nxt] + (nxt === 'O' ? '' : ' · ' + esc(hoursText(hoursOf(c, nxt)))) + '</p>' +
      strip(c, today(), 14) + legend(c) +
      '<div class="row-btns"><button class="btn ghost" data-act="sh-open">Change rotation</button></div></div></section>';
  }
  L.shiftCard = shiftCard;
  // "7 pm – 7 am" for a date with a shift, '' for a day off.
  L.shiftHoursText = function (k) { var c = cfg(), x = c && kindOf(c, k); return x && x !== 'O' ? hoursText(hoursOf(c, x)) : ''; };
  H.settings.push(function (group) {
    if (group !== 'work' || !L.st().profile) return '';
    var c = cfg(), w = worker();
    var LIKE = 'Days, nights and days off that repeat, like nurses or security teams';
    // @brand zain
    LIKE = 'Days, nights and days off that repeat, like NOC or field teams';
    // @brand end
    return '<section><h2>Shifts</h2><div class="card"><label class="setrow"><span><span class="st">I work in shifts</span><br><span class="sd">' + LIKE + '</span></span>' +
      '<span class="switch"><input type="checkbox" id="sh-worker"' + (w ? ' checked' : '') + '><span></span></span></label>' +
      (w ? '<div class="setrow"><span><span class="st">Shift rotation</span><br><span class="sd">' +
        (c ? esc((presetOf(c) || { name: 'Your own rotation' }).name) + ' · ' + 'Today: ' + KINDS[kindOf(c, todayKey())] : 'Not set yet') + '</span></span>' +
        '<button class="btn ghost" data-act="sh-open">' + (c ? 'Change' : 'Set up') + '</button></div>' : '') + '</div></section>';
  });
  document.addEventListener('change', function (e) {
    if (e.target.id !== 'sh-worker') return;
    var st = L.st(), on = e.target.checked;
    st.profile.shiftWorker = on;
    if (!on && st.shifts) st.shifts.on = false;
    cache = null;
    L.save(); L.queueReschedule(); L.render();
    if (on) A['sh-open']();
    else L.toast('Rotation off. Your plan follows your work days again.');
  });
  // Said yes in setup but no rotation yet: a nudge on the Dashboard until it's set.
  H.dashTop.push(function () {
    if (!worker() || cfg()) return '';
    return '<button class="card dcard dreport" data-act="sh-open"><span class="lbl">Shifts</span><b>Set up your shift rotation</b></button>';
  });
  H.planTop.push(function () {
    if (!cfg()) return '';
    return '<p class="muted small sh-plan-note">Your days follow your shift rotation (Work tab). To change one day, pick Today only. Changes to the weekdays here apply only when the rotation is off.</p>';
  });
  H.dashTiles.push(function (k) {
    var c = cfg(); if (!c) return '';
    var cur = kindOf(c, k);
    return L.dashTile('Shift', '<span class="notr">' + shortName(cur) + '</span>', cur === 'O' ? 'day off' : hoursText(hoursOf(c, cur)), 'work');
  });

  /* ---------------- setup sheet ---------------- */
  var D = null;     // draft while the sheet is open
  function draft() {
    var c = L.st().shifts || {};
    var pattern = c.pattern || PRESETS[0].pattern;
    var pos = c.pattern && c.anchor ? ((dayIdx(c, todayKey()) % pattern.length) + pattern.length) % pattern.length : 0;
    var hours = {};
    'DEN'.split('').forEach(function (k) { hours[k] = L.clone((c.hours && c.hours[k]) || (presetOf({ pattern: pattern }) || PRESETS[0]).hours[k] || DEF_HOURS[k]); });
    return { pattern: pattern, pos: pos, hours: hours, on: !!c.on };
  }
  function sheetHtml() {
    var pr = presetOf(D);
    var presets = '<div class="choice sh-presets">' + PRESETS.map(function (p) {
      return '<button type="button" class="chip' + (pr && pr.id === p.id ? ' on' : '') + '" data-act="sh-preset" data-v="' + p.id + '">' + esc(p.name) + '<small>' + esc(p.sub) + '</small></button>';
    }).join('') + '</div>';
    var cyc = '<div class="sh-cycle">' + D.pattern.split('').map(function (k, i) {
      return '<button type="button" class="sh-k sh-' + k + ' notr" data-act="sh-cyc" data-i="' + i + '" aria-label="' + KINDS[k] + '">' + letter(k) + '</button>';
    }).join('') + '<button type="button" class="sh-pm" data-act="sh-len" data-v="1" aria-label="Add a day">+</button>' +
      (D.pattern.length > 2 ? '<button type="button" class="sh-pm" data-act="sh-len" data-v="-1" aria-label="Remove a day">−</button>' : '') + '</div>';
    var pos = '<select id="sh-pos">' + D.pattern.split('').map(function (k, i) {
      return '<option value="' + i + '"' + (i === D.pos ? ' selected' : '') + '>' + (i + 1) + ' · ' + KINDS[k] + '</option>';
    }).join('') + '</select>';
    var hrs = 'DEN'.split('').filter(function (k) { return D.pattern.indexOf(k) >= 0; }).map(function (k) {
      var h = D.hours[k];
      return '<p class="flabel" style="margin-top:14px">' + KINDS[k] + '</p><div class="two">' +
        '<label class="field" style="margin-top:4px"><span>Starts</span>' + L.timeSelect('class="sh-s" data-k="' + k + '"', minToT(h.s % 1440)) + '</label>' +
        '<label class="field" style="margin-top:4px"><span>Ends</span>' + L.timeSelect('class="sh-e" data-k="' + k + '"', minToT(h.e % 1440)) + '</label></div>';
    }).join('');
    return '<h3>Shift rotation</h3><p class="muted small">Pick your pattern, then tell us where you are in it today. Your plan, reminders and prayer-time quiet hours follow it.</p>' +
      '<p class="flabel" style="margin-top:14px">Pattern</p>' + presets +
      '<p class="flabel" style="margin-top:14px">Your cycle</p><p class="muted small" style="margin:0 0 6px">Tap a day to change it: Day, Evening, Night, Off.</p>' + cyc +
      '<label class="field"><span>Today is day</span>' + pos + '</label>' + hrs +
      '<p class="muted small" style="margin-top:12px">A shift that ends earlier than it starts runs overnight. Holidays don’t change your rotation. One-off changes to a day go in Plan → Today only.</p>' +
      '<div class="row-btns"><button class="btn" data-act="sh-save">Save rotation</button>' + (D.on ? '<button class="btn ghost" data-act="sh-off">Turn off</button>' : '<button class="btn ghost" data-act="close-sheet">Cancel</button>') + '</div>';
  }
  // Keep the times typed so far when the sheet redraws.
  function readTimes() {
    var root = document.getElementById('sheet-root'); if (!root) return;
    [].forEach.call(root.querySelectorAll('.sh-s'), function (el) { var v = toMin(el.value || ''); if (!isNaN(v)) D.hours[el.getAttribute('data-k')].s = v; });
    [].forEach.call(root.querySelectorAll('.sh-e'), function (el) { var v = toMin(el.value || ''); if (!isNaN(v)) D.hours[el.getAttribute('data-k')].e = v; });
    var p = document.getElementById('sh-pos'); if (p) D.pos = +p.value;
  }
  function redraw() { L.openSheet(sheetHtml()); }
  A['sh-open'] = function () {
    var p = L.st().profile;
    if (!p || !p.grids || !(p.grids.idealWork || p.grids.curWork)) { L.toast('Redo setup in Settings first, then set your rotation.'); return; }
    D = draft(); redraw();
  };
  A['sh-preset'] = function (el) {
    readTimes();
    var p = PRESETS.filter(function (x) { return x.id === el.getAttribute('data-v'); })[0]; if (!p) return;
    D.pattern = p.pattern; D.pos = Math.min(D.pos, p.pattern.length - 1);
    'DEN'.split('').forEach(function (k) { if (p.hours[k]) D.hours[k] = L.clone(p.hours[k]); });
    redraw();
  };
  A['sh-cyc'] = function (el) {
    readTimes();
    var i = +el.getAttribute('data-i'), order = 'DENO', k = D.pattern.charAt(i);
    D.pattern = D.pattern.slice(0, i) + order.charAt((order.indexOf(k) + 1) % 4) + D.pattern.slice(i + 1);
    redraw();
  };
  A['sh-len'] = function (el) {
    readTimes();
    var v = +el.getAttribute('data-v');
    if (v > 0 && D.pattern.length < 28) D.pattern += 'O';
    if (v < 0 && D.pattern.length > 2) D.pattern = D.pattern.slice(0, -1);
    D.pos = Math.min(D.pos, D.pattern.length - 1);
    redraw();
  };
  A['sh-save'] = function () {
    readTimes();
    if (!/[DEN]/.test(D.pattern)) { L.toast('Add at least one work shift to the cycle.'); return; }
    var hours = {}, bad = false;
    'DEN'.split('').forEach(function (k) {
      if (D.pattern.indexOf(k) < 0) return;
      var s = Math.round(D.hours[k].s / 15) * 15 % 1440, e = Math.round(D.hours[k].e / 15) * 15 % 1440;
      if (e <= s) e += 1440;
      if (e - s > 16 * 60) bad = true;
      hours[k] = { s: s, e: e };
    });
    if (bad) { L.toast('A shift is longer than 16 hours. Check the times.'); return; }
    var st = L.st();
    st.shifts = { on: true, pattern: D.pattern, anchor: dateKey(addDays(today(), -D.pos)), hours: hours };
    cache = null;
    L.save(); L.closeSheet(); L.queueReschedule(); L.render();
    L.toast('Rotation saved. Your plan follows it now.');
  };
  A['sh-off'] = function (el) {
    if (!L.armed(el, 'Tap again to turn off')) return;
    var st = L.st(); if (st.shifts) st.shifts.on = false;
    cache = null;
    L.save(); L.closeSheet(); L.queueReschedule(); L.render();
    L.toast('Rotation off. Your plan follows your work days again.');
  };

  /* ---------------- Arabic ---------------- */
  var AR = {
    'Day shift': 'وردية نهارية', 'Evening shift': 'وردية مسائية', 'Night shift': 'وردية ليلية', 'Day off': 'يوم راحة',
    'Nap before your shift': 'قيلولة قبل ورديتك', 'I work in shifts': 'أعمل بنظام الورديات', 'Not set yet': 'لم يُحدَّد بعد',
    // @brand zain
    'Days, nights and days off that repeat, like NOC or field teams': 'أيام وليالٍ وأيام راحة تتكرر، مثل فرق مركز الشبكة أو الفرق الميدانية',
    'Like NOC or field teams: days, nights and days off that repeat. You set the rotation in the Work tab after setup.': 'مثل فرق مركز الشبكة أو الفرق الميدانية: أيام وليالٍ وأيام راحة تتكرر. تحدّد التناوب من تبويب العمل بعد الإعداد.',
    // @brand end
    'Days, nights and days off that repeat, like nurses or security teams': 'أيام وليالٍ وأيام راحة تتكرر، مثل فرق التمريض أو الأمن',
    'Like nurses or security teams: days, nights and days off that repeat. You set the rotation in the Work tab after setup.': 'مثل فرق التمريض أو الأمن: أيام وليالٍ وأيام راحة تتكرر. تحدّد التناوب من تبويب العمل بعد الإعداد.',
    'Set up your shift rotation': 'أعدّ تناوب ورديّاتك', 'Do you work in shifts?': 'هل تعمل بنظام الورديات؟', 'Yes, on a rotation': 'نعم، بنظام تناوب',
    'day off': 'يوم راحة', 'Shift': 'الوردية',
    'Shift rotation': 'تناوب الورديات', 'Shifts': 'الورديات', 'Your own rotation': 'تناوبك الخاص', 'Tomorrow:': 'غدًا:', 'Today:': 'اليوم:',
    'Work in shifts? Set your rotation, like 2 days, 2 nights, 4 off, and your plan follows it day by day.': 'تعمل بنظام الورديات؟ حدّد تناوبك، مثل يومين نهارًا ويومين ليلًا و4 أيام راحة، وستتبعه خطتك يومًا بيوم.',
    'Set up a rotation': 'أعدّ التناوب', 'Change rotation': 'غيّر التناوب', 'Set up': 'إعداد',
    'Off. Your plan follows your work days.': 'متوقف. خطتك تتبع أيام عملك.',
    'Your days follow your shift rotation (Work tab). To change one day, pick Today only. Changes to the weekdays here apply only when the rotation is off.': 'أيامك تتبع تناوب الورديات (تبويب العمل). لتغيير يوم واحد اختر اليوم فقط. تعديل أيام الأسبوع هنا يُطبّق فقط عند إيقاف التناوب.',
    '2 days, 2 nights, 4 off': 'يومان نهارًا، يومان ليلًا، 4 راحة', '12-hour shifts': 'ورديات 12 ساعة',
    '4 days on, 4 off': '4 أيام عمل، 4 راحة', '12-hour day shifts': 'ورديات نهارية 12 ساعة',
    'Morning, evening, night': 'صباحي، مسائي، ليلي', '8-hour shifts, 2 of each, then 2 off': 'ورديات 8 ساعات، يومان لكل منها، ثم يوما راحة',
    'A week of days, a week of nights': 'أسبوع نهاري، وأسبوع ليلي', '5 on, 2 off, switching each week': '5 عمل، 2 راحة، بالتبديل كل أسبوع',
    'Pick your pattern, then tell us where you are in it today. Your plan, reminders and prayer-time quiet hours follow it.': 'اختر نمطك، ثم حدّد أين أنت منه اليوم. خطتك وتذكيراتك وأوقات الهدوء تتبعه.',
    'Pattern': 'النمط', 'Your cycle': 'دورتك', 'Tap a day to change it: Day, Evening, Night, Off.': 'اضغط على يوم لتغييره: نهار، مساء، ليل، راحة.',
    'Today is day': 'اليوم هو اليوم رقم', 'Add a day': 'أضف يومًا', 'Remove a day': 'احذف يومًا',
    'A shift that ends earlier than it starts runs overnight. Holidays don’t change your rotation. One-off changes to a day go in Plan → Today only.': 'الوردية التي تنتهي قبل وقت بدايتها تمتد لليوم التالي. العطل لا تغيّر تناوبك. التغييرات لمرة واحدة تكون من الخطة ← اليوم فقط.',
    'Save rotation': 'احفظ التناوب', 'Turn off': 'إيقاف', 'Tap again to turn off': 'اضغط مجددًا للإيقاف',
    'Redo setup in Settings first, then set your rotation.': 'أعد الإعداد من الإعدادات أولًا، ثم حدّد تناوبك.',
    'Add at least one work shift to the cycle.': 'أضف وردية عمل واحدة على الأقل إلى الدورة.',
    'A shift is longer than 16 hours. Check the times.': 'هناك وردية أطول من 16 ساعة. راجع الأوقات.',
    'Rotation saved. Your plan follows it now.': 'تم حفظ التناوب. خطتك تتبعه الآن.',
    'Rotation off. Your plan follows your work days again.': 'تم إيقاف التناوب. خطتك تتبع أيام عملك مجددًا.'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
