/* Zain Life — the day plan during Ramadan. life.js already adds suhoor, iftar and Taraweeh, hides
   daytime meals and sends the suhoor/iftar reminders. This file reshapes the rest of the day around
   the fast (settings in state.life.ramadan):
   - sleep is split so the person wakes for suhoor and Fajr, then sleeps again;
   - one workout a day, moved from the fast or Taraweeh to a free slot after it (moveWorkouts, default on);
   - a light meal after Taraweeh, and water reminders between iftar and suhoor (water, default on);
   - shorter work hours on workdays when set (work: { s, e } in minutes, null = usual hours);
     shift rotations keep their own hours;
   - qiyam before suhoor on the odd nights of the last ten;
   - a preview of a Ramadan day before it starts. */
(function () {
  'use strict';
  var L = window.LP;
  if (!L || !L.ramadanDay) return;
  var H = L.HOOKS, A = L.ACTIONS, esc = L.esc, toMin = L.toMin, minToT = L.minToT, fmt12 = L.fmt12;
  var addDays = L.addDays, today = L.today, fromKey = L.fromKey;

  function R() { return L.lifeData().ramadan; }
  function on(R, k) { return R[k] !== false; }
  function clampT(m) { return minToT(Math.max(0, Math.min(1439, Math.round(m)))); }
  function isWorkout(b) { return b.cat === 'health' && /^(Training|Walk|Exercise|Workout|Cardio|Mobility)/i.test(b.title); }
  // When Taraweeh (or, without it, the evening after iftar) is over.
  function eveningFree(t) { return L.hasGoal('pray') ? toMin(t.isha) + 80 : toMin(t.maghrib) + 90; }

  /* ---------------- the day's own plan ---------------- */
  H.filter.push(function (d, list) {
    if (!L.ramadanDay(d)) return list;
    var r = R(), t = L.ptimes(d), fj = toMin(t.fajr), mg = toMin(t.maghrib), out = [];
    var wake0 = fj - 50, wake1 = fj + 25;          // up for suhoor, back to sleep after Fajr
    var free = eveningFree(t), taken = [];
    // A free slot for a moved workout: a Free time block after Taraweeh first, else straight after it.
    function slotFor(len) {
      var gaps = list.filter(function (b) { return b.title === 'Free time'; }).map(function (b) { return [Math.max(toMin(b.start), free + 25), toMin(b.end)]; });
      for (var i = 0; i < gaps.length; i++) {
        var g = gaps[i], st = g[0];
        taken.forEach(function (x) { if (st < x[1] && st + len > x[0]) st = x[1]; });
        if (st + len <= g[1]) { taken.push([st, st + len]); return st; }
      }
      var f = free + 25; taken.forEach(function (x) { if (f < x[1]) f = x[1]; });
      taken.push([f, f + len]); return f;
    }
    var workS = null, workE = null;
    if (r.work && !(L.shiftOn && L.shiftOn()) && list.some(function (b) { return b.cat === 'work'; })) { workS = r.work.s; workE = r.work.e; }
    // One workout a day while fasting: the longest one planned between Fajr and the end of Taraweeh.
    var keepW = null;
    if (on(r, 'moveWorkouts')) list.forEach(function (b) {
      var s = toMin(b.start);
      if (isWorkout(b) && s >= fj && s < free && (!keepW || toMin(b.end) - s > toMin(keepW.end) - toMin(keepW.start) || (toMin(b.end) - s === toMin(keepW.end) - toMin(keepW.start) && /^Training/.test(b.title)))) keepW = b;
    });
    list.forEach(function (b) {
      var s = toMin(b.start), e = toMin(b.end);
      // Split a sleep block that covers suhoor and Fajr.
      if (b.cat === 'sleep' && /^Sleep/.test(b.title) && s < wake0 && e > wake1) {
        out.push(Object.assign({}, b, { end: minToT(wake0) }));
        if (e - wake1 >= 30) out.push(Object.assign({}, b, { id: b.id + '-r2', start: minToT(wake1) }));
        return;
      }
      if (b.cat === 'sleep' && /^Sleep/.test(b.title) && s < wake0 && e > wake0) { out.push(Object.assign({}, b, { end: minToT(wake0) })); return; }
      // Ramadan work hours: the usual work blocks give way to one block at the shorter hours.
      if (workS != null && b.cat === 'work') return;
      if (workS != null && b.cat !== 'sleep' && s < workE && e > workS) return;
      // Workouts during the fast move to after Taraweeh.
      // Workouts during the fast, iftar or Taraweeh move to the late evening.
      if (on(r, 'moveWorkouts') && isWorkout(b) && s >= fj && s < free) {
        if (b !== keepW) return;
        var len = Math.max(15, e - s), at = slotFor(len);
        out.push(Object.assign({}, b, { start: clampT(at), end: clampT(at + len), moved: true }));
        return;
      }
      // Iftar is the evening meal: drop other meal blocks between it and the end of Taraweeh.
      if (/^(meal|breakfast|lunch|snack|dinner)\b/i.test(b.title) && s >= mg - 30 && s < free) return;
      out.push(b);
    });
    if (workS != null) out.push({ id: 'r-work', start: minToT(workS), end: minToT(workE), title: 'Work', cat: 'work', remind: false });
    return out;
  });
  // Extra blocks: a light meal right after Taraweeh and qiyam on the odd last nights.
  H.overlay.push(function (d) {
    var n = L.ramadanDay(d);
    if (!n) return [];
    var t = L.ptimes(d), fj = toMin(t.fajr), free = eveningFree(t), out = [];
    var meal = free + 5;
    if (meal + 20 < 1439) out.push({ id: 'r-light', start: clampT(meal), end: clampT(meal + 20), title: 'Light meal · protein and water', cat: 'health', overlay: true, remind: false });
    if (L.hasGoal('pray') && n >= 21 && n % 2 === 1) out.push({ id: 'r-qiyam', start: clampT(fj - 100), end: clampT(fj - 50), title: 'Qiyam · last ten nights', cat: 'faith', overlay: true, remind: true });
    return out;
  });

  /* ---------------- reminders: water between iftar and suhoor (IDs 6800+) ---------------- */
  H.notifs.push(function (list, t0, now) {
    var r = R();
    if (!on(r, 'water')) return;
    for (var off = 0; off < 7; off++) {
      var d = addDays(t0, off);
      if (!L.ramadanDay(d)) continue;
      var t = L.ptimes(d);
      [[toMin(t.maghrib) + 60, 'A glass of water now. Aim for 2 litres before suhoor.'], [eveningFree(t) + 30, 'Another glass of water before you sleep.']].forEach(function (x, i) {
        var at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(x[0] / 60), x[0] % 60);
        if (at.getTime() > now + 30000 && x[0] < 1440) list.push({ id: 6800 + off * 2 + i, channelId: 'tasks', title: 'Water', body: x[1], extra: { type: 'ramadan' }, schedule: { at: at, allowWhileIdle: true } });
      });
    }
  });

  /* ---------------- settings, inside the Ramadan card (Spiritual health) ---------------- */
  L.ramadanExtra = function () {
    var r = R(), w = r.work;
    return '<p class="flabel" style="margin-top:16px">Your day in Ramadan</p>' +
      '<label class="setrow"><span><span class="st">Work out after Taraweeh</span><br><span class="sd">Workouts planned during the fast move to the evening</span></span><span class="switch"><input type="checkbox" id="ram-move"' + (on(r, 'moveWorkouts') ? ' checked' : '') + '><span></span></span></label>' +
      '<label class="setrow"><span><span class="st">Water reminders</span><br><span class="sd">Two reminders between iftar and suhoor</span></span><span class="switch"><input type="checkbox" id="ram-water"' + (on(r, 'water') ? ' checked' : '') + '><span></span></span></label>' +
      '<label class="setrow"><span><span class="st">Shorter work hours</span><br><span class="sd">' + (w ? esc(fmt12(minToT(w.s)) + ' – ' + fmt12(minToT(w.e))) + ' on workdays' : 'Off. Usual hours.') + '</span></span><span class="switch"><input type="checkbox" id="ram-work"' + (w ? ' checked' : '') + '><span></span></span></label>' +
      (w ? '<div class="two ram-hrs"><label class="field" style="margin-top:4px"><span>Starts</span>' + L.timeSelect('id="ram-ws"', minToT(w.s)) + '</label>' +
        '<label class="field" style="margin-top:4px"><span>Ends</span>' + L.timeSelect('id="ram-we"', minToT(w.e)) + '</label></div>' : '') +
      '<div class="row-btns"><button class="btn ghost" data-act="ram-preview">Preview a Ramadan day</button></div>';
  };
  document.addEventListener('change', function (e) {
    var t = e.target, r = R();
    if (t.id === 'ram-move') r.moveWorkouts = t.checked;
    else if (t.id === 'ram-water') {
      var want = t.checked;
      (want ? L.enableReminders() : Promise.resolve(true)).then(function () { r.water = want; L.save(); L.reschedule(); });
      return;
    } else if (t.id === 'ram-work') r.work = t.checked ? { s: 600, e: 900 } : null;      // 10 am – 3 pm to start with
    else if (t.id === 'ram-ws' || t.id === 'ram-we') {
      var s = toMin((document.getElementById('ram-ws') || {}).value || ''), en = toMin((document.getElementById('ram-we') || {}).value || '');
      if (isNaN(s) || isNaN(en) || en <= s) { L.toast('The end must be after the start.'); return; }
      r.work = { s: s, e: en };
    } else return;
    L.save(); L.queueReschedule(); L.render();
  });
  // The first day of Ramadan (or today, during it), as a list.
  A['ram-preview'] = function () {
    var d = L.ramadanDay(today()) ? today() : fromKey(R().start);
    if (!L.ramadanDay(d)) { L.toast('Turn on Ramadan mode and set its first day.'); return; }
    var rows = L.blocksForDate(d).filter(function (b) { return b.cat !== 'free'; }).map(function (b) {
      return '<li class="bl"><span class="bar" style="background:' + L.catColor(b.cat) + '"></span><span><span class="t">' + fmt12(b.start) + ' – ' + fmt12(b.end) + '</span><br><span class="n">' + esc(b.title) + '</span></span><span></span></li>';
    }).join('');
    L.openSheet('<h3>A Ramadan day</h3><p class="muted small">' + esc(L.shortDate(L.dateKey(d))) + ' · day ' + L.ramadanDay(d) + '</p>' +
      '<ol class="blocklist" style="margin-top:12px">' + rows + '</ol><div class="row-btns"><button class="btn ghost" data-act="close-sheet">Close</button></div>');
  };

  /* ---------------- Arabic ---------------- */
  var AR = {
    'Light meal · protein and water': 'وجبة خفيفة · بروتين وماء', 'Qiyam · last ten nights': 'قيام · العشر الأواخر',
    'A glass of water now. Aim for 2 litres before suhoor.': 'كوب ماء الآن. استهدف لترين قبل السحور.', 'Another glass of water before you sleep.': 'كوب ماء آخر قبل أن تنام.',
    'Your day in Ramadan': 'يومك في رمضان', 'Work out after Taraweeh': 'التمرين بعد التراويح', 'Workouts planned during the fast move to the evening': 'التمارين المخطط لها أثناء الصيام تنتقل إلى المساء',
    'Water reminders': 'تذكيرات الماء', 'Two reminders between iftar and suhoor': 'تذكيران بين الإفطار والسحور',
    'Shorter work hours': 'ساعات عمل أقصر', 'on workdays': 'في أيام العمل', 'Off. Usual hours.': 'متوقف. الساعات المعتادة.',
    'Preview a Ramadan day': 'معاينة يوم في رمضان', 'A Ramadan day': 'يوم في رمضان', 'Close': 'إغلاق',
    'The end must be after the start.': 'يجب أن تكون النهاية بعد البداية.', 'Turn on Ramadan mode and set its first day.': 'فعّل وضع رمضان وحدّد أول يوم فيه.'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
