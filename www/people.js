/* People: the ones you don't want to drift from. Each person has a check-in rhythm ("Talked" resets it),
   and optionally a relation, a birthday, gift ideas and dated life updates (new job, a new baby, surgery
   next month) so you remember what to ask about. Birthdays get a reminder 3 days before (time to find a
   gift) and on the day, and show on the Dashboard two weeks ahead.
   Data: life.people = [{id, name, every, last, rel, bday 'MM-DD', byear, gifts: [{id, t}], notes: [{id, date, t}]}].
   Everything stays on the phone; nothing is read from the phone's contacts. */
(function () {
  'use strict';
  var L = window.LP;
  if (!L) return;
  var esc = L.esc, H = L.HOOKS, A = L.ACTIONS, toast = L.toast, todayKey = L.todayKey;
  var RELS = [['family', 'Family'], ['friend', 'Friend'], ['mentor', 'Mentor'], ['colleague', 'Colleague'], ['other', 'Other']];
  var EVERY = [7, 14, 30, 90];
  var openId = null;

  function list() { return L.lifeData().people; }
  function byId(id) { return list().filter(function (p) { return p.id === id; })[0]; }
  function fix(p) { p.gifts = Array.isArray(p.gifts) ? p.gifts : []; p.notes = Array.isArray(p.notes) ? p.notes : []; return p; }
  function daysAgo(k) { return Math.round((L.today() - L.fromKey(k)) / 86400000); }
  function relName(r) { for (var i = 0; i < RELS.length; i++) if (RELS[i][0] === r) return RELS[i][1]; return ''; }
  // Next birthday on or after today: {date, days, turns}. 29 Feb falls on 28 Feb in other years.
  function nextBday(p) {
    if (!p.bday) return null;
    var m = +p.bday.slice(0, 2), d = +p.bday.slice(3, 5), t = L.today(), y = t.getFullYear();
    function on(yr) { var x = new Date(yr, m - 1, d); if (x.getMonth() !== m - 1) x = new Date(yr, m - 1, 28); return x; }
    var dt = on(y); if (dt < t) dt = on(y + 1);
    var days = Math.round((dt - t) / 86400000);
    return { date: dt, days: days, turns: p.byear ? dt.getFullYear() - p.byear : null };
  }
  function whenTxt(n) { return n.days === 0 ? 'Birthday today' : n.days === 1 ? 'Birthday tomorrow' : 'Birthday in ' + n.days + ' days'; }
  function overdue() {
    return list().filter(function (p) { return !p.last || daysAgo(p.last) >= p.every; })
      .sort(function (a, b) { return (b.last ? daysAgo(b.last) - b.every : 999) - (a.last ? daysAgo(a.last) - a.every : 999); });
  }
  function upcoming(within) {
    return list().map(function (p) { return { p: p, n: nextBday(p) }; }).filter(function (x) { return x.n && x.n.days <= within; })
      .sort(function (a, b) { return a.n.days - b.n.days; });
  }

  /* ---------------- Life tab list ---------------- */
  function section() {
    var P = list().slice().sort(function (a, b) { return (a.last ? a.every - daysAgo(a.last) : -999) - (b.last ? b.every - daysAgo(b.last) : -999); });
    var rows = P.map(function (p) {
      var ago = p.last ? daysAgo(p.last) : null, due = ago == null || ago >= p.every, n = nextBday(p);
      var bits = [ago == null ? 'Not logged yet' : ago === 0 ? 'Talked today' : ago + ' days ago'];
      if (n && n.days <= 30) bits.unshift('🎂 ' + whenTxt(n));
      else if (p.rel) bits.unshift(relName(p.rel));
      return '<li><button class="pp-open" data-act="pp-open" data-id="' + esc(p.id) + '"><b class="notr">' + esc(p.name) + '</b><span class="muted small">' + bits.join(' · ') + '</span></button>' +
        (ago === 0 ? '' : '<button class="btn ' + (due ? '' : 'ghost') + '" data-act="p-talk" data-id="' + esc(p.id) + '">Talked</button>') + '</li>';
    }).join('');
    return '<section><div class="sec-h"><h2>People</h2></div><div class="card">' + (rows ? '<ul class="loglist pp-list">' + rows + '</ul>' :
      '<p class="muted small">The people you don’t want to drift from: family, old friends, mentors. Add birthdays, gift ideas and what’s going on in their lives. You’ll get a nudge when it’s been a while.</p>') +
      '<div class="row-btns"><button class="btn ghost" data-act="p-new">Add a person</button></div></div></section>';
  }
  H.life.push(section);

  /* ---------------- person sheet ---------------- */
  function sheet(p) {
    fix(p);
    var n = nextBday(p), ago = p.last ? daysAgo(p.last) : null;
    var m = p.bday ? +p.bday.slice(0, 2) : 0, d = p.bday ? +p.bday.slice(3, 5) : 0;
    var monthSel = '<select id="pp-bm" aria-label="Month"><option value="0">Month</option>' + L.MONTHS.map(function (x, i) { return '<option value="' + (i + 1) + '"' + (m === i + 1 ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>';
    var daySel = '<select id="pp-bd" aria-label="Day"><option value="0">Day</option>' + Array.apply(null, Array(31)).map(function (_, i) { return '<option value="' + (i + 1) + '"' + (d === i + 1 ? ' selected' : '') + '>' + (i + 1) + '</option>'; }).join('') + '</select>';
    var gifts = p.gifts.map(function (g) { return '<li><span class="ln notr">' + esc(g.t) + '</span><button class="x" data-act="pp-gift-del" data-id="' + esc(g.id) + '" aria-label="Remove">×</button></li>'; }).join('');
    var notes = p.notes.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).map(function (x) {
      return '<li><span class="ln"><b class="notr">' + esc(x.t) + '</b><span>' + esc(L.shortDate(x.date)) + '</span></span><button class="x" data-act="pp-note-del" data-id="' + esc(x.id) + '" aria-label="Remove">×</button></li>';
    }).join('');
    L.openSheet('<h3 class="notr">' + esc(p.name) + '</h3>' +
      '<p class="muted small">' + (ago == null ? 'Not logged yet' : ago === 0 ? 'Talked today' : ago + ' days since you talked') + (n ? ' · ' + whenTxt(n) + (n.turns ? ' (turns ' + n.turns + ')' : '') : '') + '</p>' +
      (ago === 0 ? '' : '<div class="row-btns" style="margin-top:8px"><button class="btn" data-act="p-talk" data-id="' + esc(p.id) + '">Talked today</button></div>') +
      '<p class="flabel" style="margin-top:16px">Relation</p><div class="chips wrap">' + RELS.map(function (r) {
        return '<button type="button" class="chip' + (p.rel === r[0] ? ' on' : '') + '" data-act="pp-rel" data-v="' + r[0] + '">' + r[1] + '</button>';
      }).join('') + '</div>' +
      '<p class="flabel" style="margin-top:14px">Check in every</p><div class="chips wrap">' + EVERY.map(function (e) {
        return '<button type="button" class="chip' + (p.every === e ? ' on' : '') + '" data-act="pp-every" data-v="' + e + '">' + e + ' days</button>';
      }).join('') + '</div>' +
      '<p class="flabel" style="margin-top:14px">Birthday</p><div class="pp-bday">' + daySel + monthSel +
      '<input type="number" id="pp-by" inputmode="numeric" min="1900" max="' + L.today().getFullYear() + '" placeholder="Year (optional)" value="' + esc(p.byear || '') + '"></div>' +
      '<p class="flabel" style="margin-top:16px">Gift ideas</p>' + (gifts ? '<ul class="loglist">' + gifts + '</ul>' : '') +
      '<div class="sd-q"><input type="text" id="pp-gift" placeholder="Something they mentioned wanting" maxlength="120"><button class="btn ghost" data-act="pp-gift-add">Add</button></div>' +
      '<p class="flabel" style="margin-top:16px">Life updates</p>' + (notes ? '<ul class="loglist pp-notes">' + notes + '</ul>' : '<p class="muted small" style="margin:0 0 6px">New job, a move, an exam, a new baby: what to ask about next time.</p>') +
      '<div class="sd-q"><input type="text" id="pp-note" placeholder="What’s new with them" maxlength="200"><button class="btn ghost" data-act="pp-note-add">Add</button></div>' +
      '<div class="row-btns" style="margin-top:18px"><button class="btn ghost" data-act="close-sheet">Done</button><button class="btn warn" data-act="pp-del">Remove</button></div>');
  }
  function reopen() { var p = byId(openId); if (p) sheet(p); L.render(); }
  A['pp-open'] = function (el) { var p = byId(el.getAttribute('data-id')); if (!p) return; openId = p.id; sheet(p); };
  A['pp-rel'] = function (el) { var p = byId(openId); if (!p) return; var v = el.getAttribute('data-v'); p.rel = p.rel === v ? '' : v; L.save(); reopen(); };
  A['pp-every'] = function (el) { var p = byId(openId); if (!p) return; p.every = +el.getAttribute('data-v'); L.save(); reopen(); };
  A['pp-gift-add'] = function () {
    var p = byId(openId), i = document.getElementById('pp-gift'), t = i && i.value.trim();
    if (!p || !t) return;
    fix(p).gifts.push({ id: L.uid(), t: t }); L.save(); reopen();
  };
  A['pp-gift-del'] = function (el) { var p = byId(openId); if (!p) return; var id = el.getAttribute('data-id'); p.gifts = fix(p).gifts.filter(function (g) { return g.id !== id; }); L.save(); reopen(); };
  A['pp-note-add'] = function () {
    var p = byId(openId), i = document.getElementById('pp-note'), t = i && i.value.trim();
    if (!p || !t) return;
    fix(p).notes.push({ id: L.uid(), date: todayKey(), t: t }); L.save(); reopen();
  };
  A['pp-note-del'] = function (el) { var p = byId(openId); if (!p) return; var id = el.getAttribute('data-id'); p.notes = fix(p).notes.filter(function (x) { return x.id !== id; }); L.save(); reopen(); };
  A['pp-del'] = function (el) {
    if (!L.armed(el, 'Tap again to remove')) return;
    var id = openId; L.lifeData().people = list().filter(function (x) { return x.id !== id; });
    openId = null; L.save(); L.closeSheet(); L.render(); L.queueReschedule();
  };
  document.addEventListener('change', function (e) {
    var id = e.target && e.target.id, p = byId(openId);
    if (!p || (id !== 'pp-bm' && id !== 'pp-bd' && id !== 'pp-by')) return;
    var m = +document.getElementById('pp-bm').value, d = +document.getElementById('pp-bd').value, y = +document.getElementById('pp-by').value;
    if (m && d) {
      var max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
      if (d > max) { toast('That month has ' + max + ' days'); return; }
      p.bday = L.pad(m) + '-' + L.pad(d);
    } else if (!m && !d) delete p.bday;
    if (y >= 1900 && y <= L.today().getFullYear()) p.byear = y; else delete p.byear;
    L.save(); L.queueReschedule();
    if (!m === !d) reopen();       // half a date (day picked, month not yet): keep the sheet as it is
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target) return;
    if (e.target.id === 'pp-gift') { e.preventDefault(); A['pp-gift-add'](); }
    else if (e.target.id === 'pp-note') { e.preventDefault(); A['pp-note-add'](); }
  });

  /* ---------------- add / talked ---------------- */
  A['p-new'] = function () {
    L.openSheet('<h3>Add a person</h3><label class="field"><span>Name</span><input id="p-name" maxlength="60"></label><p class="flabel" style="margin-top:14px">Check in every</p><div class="choice">' +
      EVERY.map(function (n) { return '<button type="button" class="chip" data-act="p-create" data-v="' + n + '">' + n + ' days</button>'; }).join('') + '</div>' +
      '<p class="muted small" style="margin-top:12px">You can add a birthday, gift ideas and life updates next.</p>');
  };
  A['p-create'] = function (el) {
    var n = document.getElementById('p-name').value.trim();
    if (!n) { toast('Enter a name'); return; }
    var p = { id: L.uid(), name: n, every: +el.getAttribute('data-v'), last: null, gifts: [], notes: [] };
    list().push(p); openId = p.id;
    L.save(); sheet(p); L.render();
  };
  A['p-talk'] = function (el) {
    var p = byId(el.getAttribute('data-id'));
    if (!p) return;
    p.last = todayKey(); L.save(); toast('Logged: ' + p.name);
    if (L.sheetOpen() && openId === p.id) reopen(); else L.render();
  };

  /* ---------------- Dashboard: birthdays and who to call ---------------- */
  H.dashCards.push(function () {
    var bd = upcoming(14), due = overdue().filter(function (p) { return !bd.slice(0, 3).some(function (x) { return x.p.id === p.id; }); }).slice(0, 3);
    if (!bd.length && !due.length) return '';
    var bRows = bd.slice(0, 3).map(function (x) {
      var g = fix(x.p).gifts.length;
      return '<li><button class="pp-open" data-act="pp-open" data-id="' + esc(x.p.id) + '"><b><span class="notr">' + esc(x.p.name) + '</span> 🎂</b><span class="muted small">' + whenTxt(x.n) +
        (x.n.turns ? ' · turns ' + x.n.turns : '') + (g ? ' · ' + g + ' gift idea' + (g === 1 ? '' : 's') : '') + '</span></button>' +
        (x.p.last === todayKey() ? '' : '<button class="btn ghost" data-act="p-talk" data-id="' + esc(x.p.id) + '">Talked</button>') + '</li>';
    }).join('');
    var dRows = due.map(function (p) {
      var last = (fix(p).notes.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0]);
      return '<li><button class="pp-open" data-act="pp-open" data-id="' + esc(p.id) + '"><b class="notr">' + esc(p.name) + '</b><span class="muted small">' + (p.last ? daysAgo(p.last) + ' days since you talked' : 'Not logged yet') +
        (last ? '</span><span class="muted small pp-ask"><span>Ask about:</span> <span class="notr">' + esc(last.t) + '</span>' : '') + '</span></button>' +
        '<button class="btn ghost" data-act="p-talk" data-id="' + esc(p.id) + '">Talked</button></li>';
    }).join('');
    return '<section><div class="sec-h"><h2>Stay in touch</h2></div><div class="card"><ul class="loglist pp-list">' + bRows + dRows + '</ul></div></section>';
  });

  /* ---------------- birthday reminders ---------------- */
  // 3 days before at 9 am (time to get a gift) and on the day at 9 am. IDs 7300-7399.
  H.notifs.push(function (out, t, now) {
    var i = 0;
    upcoming(10).forEach(function (x) {
      if (i > 48) return;
      var p = x.p, g = fix(p).gifts.length, at;
      if (x.n.days >= 3) {
        at = L.addDays(x.n.date, -3); at.setHours(9, 0, 0, 0);
        if (at.getTime() > now + 30000 && x.n.days - 3 < 7) out.push({ id: 7300 + i * 2, channelId: 'tasks', title: 'Birthday in 3 days: ' + p.name,
          body: g ? 'Gift ideas saved: ' + g : 'Time to think of a gift or a plan.', extra: { type: 'people' }, schedule: { at: at, allowWhileIdle: true } });
      }
      at = new Date(x.n.date); at.setHours(9, 0, 0, 0);
      if (at.getTime() > now + 30000 && x.n.days < 7) out.push({ id: 7301 + i * 2, channelId: 'tasks', title: 'Birthday today: ' + p.name, body: 'Call or send a message today.', extra: { type: 'people' }, schedule: { at: at, allowWhileIdle: true } });
      i++;
    });
  });
  H.tap.push(function (x) { if (x.type === 'people') { L.setTab('dashboard'); return true; } return false; });

  var AR = {
    'Family': 'عائلة', 'Friend': 'صديق', 'Mentor': 'مرشد', 'Colleague': 'زميل', 'Other': 'أخرى',
    'Birthday today': 'عيد ميلاده اليوم', 'Birthday tomorrow': 'عيد ميلاده غدًا', 'Birthday in': 'عيد ميلاده بعد',
    'Not logged yet': 'لم يُسجَّل بعد', 'Talked today': 'تحدثتما اليوم', 'days ago': 'أيام مضت', 'People': 'الأشخاص', 'Talked': 'تحدثنا',
    'The people you don’t want to drift from: family, old friends, mentors. Add birthdays, gift ideas and what’s going on in their lives. You’ll get a nudge when it’s been a while.':
      'الأشخاص الذين لا تريد أن تبتعد عنهم: العائلة، الأصدقاء القدامى، المرشدون. أضف أعياد الميلاد وأفكار الهدايا وما يجري في حياتهم. ستصلك تذكرة إن طال الوقت.',
    'Add a person': 'إضافة شخص', 'days since you talked': 'أيام منذ آخر حديث', 'turns': 'يبلغ',
    'Relation': 'الصلة', 'Check in every': 'تواصل كل', 'Birthday': 'عيد الميلاد', 'Year (optional)': 'السنة (اختياري)',
    'Gift ideas': 'أفكار هدايا', 'Something they mentioned wanting': 'شيء ذكر أنه يريده', 'Life updates': 'أخبار حياته',
    'New job, a move, an exam, a new baby: what to ask about next time.': 'عمل جديد، انتقال، امتحان، مولود جديد: ما تسأل عنه في المرة القادمة.',
    'What’s new with them': 'ما الجديد لديه', 'Tap again to remove': 'اضغط مجددًا للحذف', 'That month has': 'هذا الشهر فيه',
    'Enter a name': 'أدخل اسمًا', 'You can add a birthday, gift ideas and life updates next.': 'يمكنك بعدها إضافة عيد الميلاد وأفكار الهدايا وأخبار حياته.',
    'Logged:': 'سُجّل:', 'Stay in touch': 'ابقَ على تواصل', 'gift idea': 'فكرة هدية', 'gift ideas': 'أفكار هدايا', 'Ask about:': 'اسأل عن:',
    'Birthday in 3 days:': 'عيد ميلاد بعد 3 أيام:', 'Gift ideas saved:': 'أفكار هدايا محفوظة:', 'Time to think of a gift or a plan.': 'حان وقت التفكير في هدية أو خطة.',
    'Birthday today:': 'عيد ميلاد اليوم:', 'Call or send a message today.': 'اتصل أو أرسل رسالة اليوم.'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
