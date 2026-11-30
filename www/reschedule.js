/* Zain Life — smart rescheduling. Meetings come from the phone's calendar (work.js, read-only).
   When a meeting overlaps something in the plan that isn't work (training, family time, a course,
   Quran...), the Dashboard and Today screens show the clash with a free slot later the same day and
   a one-tap Move. Prayers, suhoor and iftar can't move, so they get a one-line heads-up instead (only shown
   when there is also something to move, so the card isn't there every working day). With
   settings.autoMove on, clashes are moved as soon as the meetings load, and a toast says so.
   Moves are one-off edits of that date (state.overrides), like Plan → Today only. */
(function () {
  'use strict';
  var L = window.LP;
  if (!L) return;
  var H = L.HOOKS, A = L.ACTIONS, esc = L.esc, toMin = L.toMin, minToT = L.minToT, fmt12 = L.fmt12;
  var dateKey = L.dateKey, fromKey = L.fromKey, addDays = L.addDays, today = L.today, todayKey = L.todayKey;
  var MIN_OVERLAP = 10;       // minutes; a meeting that just touches a block is not a clash
  var dismissed = {};         // date|block|meeting → true, for this session

  function isSleep(b) { return b.cat === 'sleep' && /^Sleep/.test(b.title); }
  function span(b) { var s = toMin(b.start), e = toMin(b.end); if (e === 1439) e = 1440; if (e <= s) e = 1440; return [s, e]; }
  // A meeting as minutes on date k (clipped to that day).
  function mSpan(e, k) {
    var base = fromKey(k).getTime();
    return [Math.max(0, Math.round((e.begin - base) / 60000)), Math.min(1440, Math.round((e.end - base) / 60000))];
  }
  function movable(b) { return !b.prayer && !b.overlay && b.cat !== 'work' && !isSleep(b) && b.cat !== 'free' && b.title !== 'Free time' && L.accountable(b); }
  function fixed(b) { return b.prayer || (b.overlay && b.remind); }

  // The first free slot of the block's length on date k from minute `from`, avoiding other blocks and
  // meetings, before the night's sleep. Free time and the scroll window count as free.
  function findSlot(k, block, from, meets) {
    var len = span(block)[1] - span(block)[0], limit = 1440;
    var busy = L.blocksForDate(fromKey(k)).filter(function (x) { return x.id !== block.id && x.title !== 'Free time' && x.cat !== 'free'; });
    busy.forEach(function (x) { if (isSleep(x) && toMin(x.start) >= from) limit = Math.min(limit, toMin(x.start)); });
    var spans = busy.filter(function (x) { return !isSleep(x); }).map(span).concat(meets);
    for (var t = Math.ceil(from / 15) * 15; t + len <= limit; t += 15) {
      if (!spans.some(function (x) { return x[0] < t + len && x[1] > t; })) return t;
    }
    return null;
  }
  function clashes(k) {
    if (!L.meetings || !L.meetings.ready()) return [];
    var ms = L.meetings.on(k);
    if (!ms.length) return [];
    var d = fromKey(k), rec = L.peekDay(k), isToday = k === todayKey(), now = L.nowMin();
    var spans = ms.map(function (e) { return mSpan(e, k); }), out = [];
    L.blocksForDate(d).forEach(function (b) {
      if (rec.done[b.id] || (!movable(b) && !fixed(b))) return;
      var bs = span(b);
      if (isToday && bs[1] <= now) return;
      ms.forEach(function (e, i) {
        var m = spans[i], ov = Math.min(bs[1], m[1]) - Math.max(bs[0], m[0]);
        if (ov < MIN_OVERLAP) return;
        var key = k + '|' + b.id + '|' + e.begin;
        if (dismissed[key]) return;
        var c = { k: k, b: b, e: e, m: m, key: key, fixed: !movable(b) };
        if (!c.fixed) {
          // A meeting that only eats the start or the end: keep the rest of the block where it is.
          var len = bs[1] - bs[0], keep = null;
          if (m[0] <= bs[0] && m[1] < bs[1]) keep = [m[1], bs[1]];
          else if (m[0] > bs[0] && m[1] >= bs[1]) keep = [bs[0], m[0]];
          if (keep && keep[1] - keep[0] >= Math.max(30, len / 2) && !(isToday && keep[0] < now)) c.trim = keep;
          else c.to = findSlot(k, b, Math.max(m[1], isToday ? now + 5 : 0), spans);
        }
        out.push(c);
      });
    });
    // One line per block: the first meeting it clashes with.
    var seen = {};
    return out.filter(function (c) { if (seen[c.b.id]) return false; seen[c.b.id] = true; return true; });
  }
  L.clashes = clashes;

  function move(c) {
    var st = L.st(), k = c.k;
    if (!st.overrides[k]) st.overrides[k] = L.clone(L.baseList(k));
    var b = st.overrides[k].filter(function (x) { return x.id === c.b.id; })[0];
    if (!b || (c.to == null && !c.trim)) return false;
    if (c.trim) { b.start = minToT(c.trim[0]); b.end = minToT(Math.min(c.trim[1], 1439)); return true; }
    var len = span(c.b)[1] - span(c.b)[0];
    b.start = minToT(c.to); b.end = minToT(Math.min(c.to + len, 1439)); b.remind = true;
    return true;
  }

  /* ---------------- the clash card (Dashboard and Today) ---------------- */
  function meetName(e) { return e.title ? '<span class="notr">' + esc(e.title) + '</span>' : 'a meeting'; }
  function row(c) {
    var when = fmt12(minToT(c.m[0])) + ' – ' + fmt12(minToT(Math.min(c.m[1], 1439)));
    var head = '<b>' + esc(c.b.title) + '</b> <span class="muted small">' + fmt12(c.b.start) + '</span>';
    return '<li class="rs-row"><span class="ln">' + head + '<span class="small"><span>clashes with</span> ' + meetName(c.e) + ' (' + when + ').</span>' +
      (c.to == null && !c.trim ? '<span class="muted small">No free slot left that day. Skip it or move something else.</span>' : '') + '</span>' +
      (canMove(c) ? '<button class="btn sm" data-act="rs-move" data-k="' + c.k + '" data-id="' + esc(c.b.id) + '">' + esc(label(c)) + '</button>' : '') +
      '<button class="x" data-act="rs-skip" data-key="' + esc(c.key) + '" aria-label="Dismiss">×</button></li>';
  }
  function canMove(c) { return !c.fixed && (c.to != null || !!c.trim); }
  function label(c) {
    if (!c.trim) return 'Move to ' + fmt12(minToT(c.to));
    return c.trim[0] !== span(c.b)[0] ? 'Start at ' + fmt12(minToT(c.trim[0])) : 'End at ' + fmt12(minToT(Math.min(c.trim[1], 1439)));
  }
  function card() {
    var t = todayKey(), tm = dateKey(addDays(today(), 1)), a = clashes(t), b = clashes(tm);
    if (!a.length && !b.length) return '';
    var n = a.concat(b).filter(canMove).length;
    // Prayers and iftar can't move: one short line per day instead of a row each.
    function day(list) {
      var mv = list.filter(function (c) { return !c.fixed; }), fx = list.filter(function (c) { return c.fixed; });
      return (mv.length ? '<ul class="loglist">' + mv.map(row).join('') + '</ul>' : '') +
        (fx.length ? '<p class="muted small rs-fixed"><span>During a meeting:</span> ' + fx.map(function (c) { return esc(c.b.title.replace(/ prayer$/, '')) + ' ' + fmt12(c.b.start); }).join(', ') +
          '. <span>Pray just before it starts or right after it ends.</span></p>' : '');
    }
    if (!a.concat(b).some(function (c) { return !c.fixed; })) return '';
    return '<div class="card rs-card"><span class="lbl">Meeting clash</span>' + (a.length ? day(a) : '') +
      (b.length ? '<p class="flabel" style="margin-top:12px">Tomorrow</p>' + day(b) : '') +
      (n > 1 ? '<div class="row-btns"><button class="btn" data-act="rs-all">Move all</button></div>' : '') + '</div>';
  }
  H.todayTop.push(function () { return card(); });

  function find(k, id) { return clashes(k).filter(function (c) { return c.b.id === id && !c.fixed; })[0]; }
  A['rs-move'] = function (el) {
    var c = find(el.getAttribute('data-k'), el.getAttribute('data-id'));
    if (!c || !move(c)) { L.toast('Couldn’t move it. Try Plan → Today only.'); return; }
    L.save(); L.queueReschedule(); L.render();
    L.toast('Moved: ' + c.b.title + ' · ' + label(c).replace(/^\S+ \S+ /, ''));
  };
  A['rs-skip'] = function (el) { dismissed[el.getAttribute('data-key')] = true; L.render(); };
  function moveAll(silent) {
    var n = 0;
    [todayKey(), dateKey(addDays(today(), 1))].forEach(function (k) {
      // One at a time: each move changes the free slots for the next.
      for (var guard = 0; guard < 10; guard++) {
        var c = clashes(k).filter(canMove)[0];
        if (!c || !move(c)) break;
        n++;
      }
    });
    if (n) { L.save(); L.queueReschedule(); }
    if (n || !silent) L.toast(n ? 'Moved around your meetings: ' + n : 'Nothing to move');
    return n;
  }
  A['rs-all'] = function () { moveAll(false); L.render(); };

  // Meetings loaded (app opened, came back, or the Work tab refreshed them).
  L.onMeetings = function () {
    if (L.st().settings.autoMove && !L.inSetup() && moveAll(true)) { if (!L.sheetOpen() && !L.isTyping()) L.render(); return; }
    var tab = L.tab();
    if ((tab === 'dashboard' || tab === 'today') && !L.sheetOpen() && !L.isTyping()) L.render();
  };
  function refresh() { if (L.meetings && L.st().profile) L.meetings.load(false); }
  H.resume.push(refresh);
  document.addEventListener('DOMContentLoaded', function () { setTimeout(refresh, 1500); });

  /* ---------------- setting (Settings > Work) ---------------- */
  H.settings.push(function (group) {
    if (group !== 'work' || !L.st().profile) return '';
    return '<section><div class="card"><label class="setrow"><span><span class="st">Move plans around meetings</span><br><span class="sd">When a meeting in your calendar clashes with training, family time or a course, move it to the next free slot automatically. Off: you get a suggestion to tap.</span></span>' +
      '<span class="switch"><input type="checkbox" id="set-automove"' + (L.st().settings.autoMove ? ' checked' : '') + '><span></span></span></label></div></section>';
  });
  document.addEventListener('change', function (e) {
    if (e.target.id !== 'set-automove') return;
    L.st().settings.autoMove = e.target.checked; L.save();
    if (e.target.checked) moveAll(true);
    L.toast(e.target.checked ? 'Clashes will move on their own' : 'You’ll get suggestions instead');
  });

  /* ---------------- Arabic ---------------- */
  var AR = {
    'Meeting clash': 'تعارض مع اجتماع', 'clashes with': 'يتعارض مع', 'a meeting': 'اجتماع',
    'Pray just before it starts or right after it ends.': 'صلِّ قبل أن يبدأ مباشرة أو بعد انتهائه.', 'During a meeting:': 'أثناء اجتماع:',
    'No free slot left that day. Skip it or move something else.': 'لا يوجد وقت فارغ في ذلك اليوم. تخطَّه أو انقل شيئًا آخر.',
    'Move to': 'انقل إلى', 'Start at': 'ابدأ الساعة', 'End at': 'أنهِ الساعة', 'Move all': 'انقل الكل', 'Dismiss': 'تجاهل', 'Tomorrow': 'غدًا',
    'Couldn’t move it. Try Plan → Today only.': 'تعذر نقله. جرّب الخطة ← اليوم فقط.', 'Moved:': 'تم النقل:',
    'Moved around your meetings:': 'تم النقل حول اجتماعاتك:', 'Nothing to move': 'لا شيء لنقله',
    'Move plans around meetings': 'انقل الخطط حول الاجتماعات',
    'When a meeting in your calendar clashes with training, family time or a course, move it to the next free slot automatically. Off: you get a suggestion to tap.': 'عندما يتعارض اجتماع في تقويمك مع التمرين أو وقت العائلة أو دورة، انقله تلقائيًا إلى أقرب وقت فارغ. عند الإيقاف: تصلك اقتراحات بلمسة واحدة.',
    'Clashes will move on their own': 'ستُنقل التعارضات تلقائيًا', 'You’ll get suggestions instead': 'ستصلك اقتراحات بدلًا من ذلك'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
