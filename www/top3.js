/* Daily shutdown: the nightly report ends with a short checklist (clear the inbox, look at tomorrow's
   meetings...) and "Tomorrow's top 3": up to three things that matter most tomorrow, picked from open
   Work tasks, today's unfinished top 3, or typed in. They show at the top of Today and the Dashboard
   the next day, with ticks. Ticking one that came from a Work task ticks the task too.
   Data: days[k].top = [{id, t, done, task}] (k = the day they are for); days[k].shut = {itemId: true};
   settings.shutdown = [{id, t}] (the checklist, editable). */
(function () {
  'use strict';
  var L = window.LP;
  if (!L) return;
  var esc = L.esc, H = L.HOOKS, A = L.ACTIONS, toast = L.toast;
  var MAX = 3;
  var DEFAULT_SHUT = [{ id: 'inbox', t: 'Clear my inbox' }, { id: 'meet', t: 'Look at tomorrow’s meetings' }, { id: 'desk', t: 'Close what’s open and tidy my desk' }];

  function tops(k) { var r = L.peekDay(k); return Array.isArray(r.top) ? r.top : []; }
  function topsRw(k) { var r = L.dayRec(k); if (!Array.isArray(r.top)) r.top = []; return r.top; }
  // A pick that came from a Work task counts as done when the task is ticked on the Work tab too.
  function isDone(x) {
    if (x.done) return true;
    if (!x.task || !L.workTasks) return false;
    return L.workTasks().some(function (t) { return t.id === x.task && t.done; });
  }
  function nextKey(k) { return L.dateKey(L.addDays(L.fromKey(k), 1)); }
  function shutList() { var s = L.st().settings; if (!Array.isArray(s.shutdown)) s.shutdown = DEFAULT_SHUT.map(function (x) { return { id: x.id, t: x.t }; }); return s.shutdown; }
  // The built-in checklist items are app text (translated); ones the person adds are theirs (left as typed).
  function isDefault(x) { return DEFAULT_SHUT.some(function (d) { return d.id === x.id && d.t === x.t; }); }
  function has(k, t) { var low = String(t).trim().toLowerCase(); return tops(k).some(function (x) { return x.t.toLowerCase() === low; }); }
  function addTop(k, t, task) {
    t = String(t || '').trim();
    if (!t) { toast('Write something first'); return false; }
    var list = topsRw(k);
    if (list.length >= MAX) { toast('Three is the limit. Remove one first.'); return false; }
    if (has(k, t)) { toast('Already in the top 3'); return false; }
    list.push({ id: L.uid(), t: t.slice(0, 140), done: false, task: task || null });
    L.save(); return true;
  }

  /* ---------------- the list, shown on Today, the Dashboard and in the report ---------------- */
  function rows(k, edit) {
    return '<ul class="job-tasks t3-list">' + tops(k).map(function (x, i) {
      return '<li><button class="job-tick' + (isDone(x) ? ' on' : '') + '" data-act="t3-tick" data-k="' + k + '" data-id="' + esc(x.id) + '" aria-label="' + (isDone(x) ? 'Mark not done' : 'Mark done') + '"></button>' +
        '<span class="ln"><b class="notr' + (isDone(x) ? ' t3-done' : '') + '">' + esc(x.t) + '</b>' + (x.task ? '<span>Work task</span>' : '') + '</span>' +
        (edit ? '<button class="x" data-act="t3-del" data-k="' + k + '" data-id="' + esc(x.id) + '" aria-label="Remove">×</button>' : '<span class="t3-n">' + (i + 1) + '</span>') + '</li>';
    }).join('') + '</ul>';
  }
  // First on Today and the Dashboard: it's the day's plan in three lines.
  H.todayTop.unshift(function (k) {
    var list = tops(k);
    if (!list.length) return '';
    var n = list.filter(isDone).length;
    return '<div class="card t3-card"><div class="sec-h" style="margin:0"><span class="lbl">Today’s top 3</span><span class="muted small">' + n + '/' + list.length + '</span></div>' + rows(k, false) + '</div>';
  });
  A['t3-tick'] = function (el) {
    var k = el.getAttribute('data-k'), id = el.getAttribute('data-id');
    topsRw(k).forEach(function (x) {
      if (x.id !== id) return;
      x.done = !isDone(x);
      if (x.task && L.tickWorkTask) L.tickWorkTask(x.task, x.done);
      if (x.done) toast('Done: ' + x.t);
    });
    L.save(); L.render();
  };
  A['t3-del'] = function (el) {
    var r = L.dayRec(el.getAttribute('data-k')), id = el.getAttribute('data-id');
    r.top = (r.top || []).filter(function (x) { return x.id !== id; });
    L.save(); L.render();
  };

  /* ---------------- nightly report: shutdown checklist + pick tomorrow's top 3 ---------------- */
  function suggestions(k, tk) {
    var out = [], seen = {};
    function push(t, task, from) { var key = t.toLowerCase(); if (seen[key] || has(tk, t)) return; seen[key] = 1; out.push({ t: t, task: task, from: from }); }
    tops(k).forEach(function (x) { if (!isDone(x)) push(x.t, x.task, 'Not done today'); });
    var tasks = (L.workTasks ? L.workTasks() : []).filter(function (x) { return !x.done; }).sort(function (a, b) {
      var ra = a.due ? (a.due <= tk ? 0 : 1) : 2, rb = b.due ? (b.due <= tk ? 0 : 1) : 2;
      return ra - rb || String(a.due || '').localeCompare(String(b.due || ''));
    });
    tasks.forEach(function (x) { push(x.title, x.id, x.due && x.due < tk ? 'Overdue' : x.due === tk ? 'Due tomorrow' : 'Work task'); });
    return out.slice(0, 6);
  }
  function shutdownCard(k) {
    var ticks = L.peekDay(k).shut || {}, list = shutList();
    if (!list.length) return '<div class="card"><div class="row-btns" style="margin-top:0"><button class="btn ghost" data-act="t3-shut-edit">Add a shutdown checklist</button></div></div>';
    var n = list.filter(function (x) { return ticks[x.id]; }).length;
    return '<div class="card"><div class="sec-h" style="margin:0"><span class="lbl">Shutdown checklist</span><span class="muted small">' + n + '/' + list.length + '</span></div>' +
      '<ul class="job-tasks">' + list.map(function (x) {
        return '<li><button class="job-tick' + (ticks[x.id] ? ' on' : '') + '" data-act="t3-shut" data-k="' + k + '" data-id="' + esc(x.id) + '" aria-label="Tick"></button><span class="ln"><b' + (isDefault(x) ? '' : ' class="notr"') + '>' + esc(x.t) + '</b></span></li>';
      }).join('') + '</ul><div class="row-btns" style="margin-top:4px"><button class="btn ghost" data-act="t3-shut-edit">Edit list</button></div></div>';
  }
  function pickCard(k) {
    var tk = nextKey(k), list = tops(tk), full = list.length >= MAX;
    var sug = full ? [] : suggestions(k, tk);
    return '<div class="card" style="margin-top:12px"><div class="sec-h" style="margin:0"><span class="lbl">Tomorrow’s top 3</span><span class="muted small">' + list.length + '/' + MAX + '</span></div>' +
      (list.length ? rows(tk, true) : '<p class="muted small" style="margin:8px 0">The three things that would make tomorrow a good day. They show at the top of Today.</p>') +
      (full ? '' : '<div class="sd-q" style="margin-top:8px"><input type="text" id="t3-in" data-k="' + tk + '" placeholder="Something that matters tomorrow" maxlength="140"><button class="btn" data-act="t3-add" data-k="' + tk + '">Add</button></div>' +
        (sug.length ? '<p class="flabel" style="margin-top:12px">Pick from</p><div class="t3-sug">' + sug.map(function (s, i) {
          return '<button type="button" class="t3-s" data-act="t3-pick" data-k="' + tk + '" data-i="' + i + '"><b class="notr">' + esc(s.t) + '</b><span>' + s.from + '</span></button>';
        }).join('') + '</div>' : '')) + '</div>';
  }
  var lastSug = {};
  H.reportEnd.push(function (k) {
    lastSug[nextKey(k)] = suggestions(k, nextKey(k));
    return '<section><h2>Close the day</h2>' + shutdownCard(k) + pickCard(k) + '</section>';
  });
  A['t3-add'] = function (el) {
    var k = el.getAttribute('data-k'), i = document.getElementById('t3-in');
    if (i && addTop(k, i.value, null)) { L.render(); var again = document.getElementById('t3-in'); if (again) again.focus(); }
  };
  A['t3-pick'] = function (el) {
    var k = el.getAttribute('data-k'), s = (lastSug[k] || [])[+el.getAttribute('data-i')];
    if (s && addTop(k, s.t, s.task)) L.render();
  };
  A['t3-shut'] = function (el) {
    var r = L.dayRec(el.getAttribute('data-k')), id = el.getAttribute('data-id');
    r.shut = r.shut || {}; r.shut[id] = !r.shut[id]; if (!r.shut[id]) delete r.shut[id];
    L.save(); L.render();
  };
  function shutSheet() {
    L.openSheet('<h3>Shutdown checklist</h3><p class="muted small">What you do before you call it a day. It shows in the nightly report.</p>' +
      '<ul class="loglist">' + shutList().map(function (x) {
        return '<li><span class="ln' + (isDefault(x) ? '' : ' notr') + '">' + esc(x.t) + '</span><button class="x" data-act="t3-shut-del" data-id="' + esc(x.id) + '" aria-label="Remove">×</button></li>';
      }).join('') + '</ul><div class="sd-q" style="margin-top:12px"><input type="text" id="t3-shut-in" placeholder="e.g. Write tomorrow’s first step" maxlength="80"><button class="btn" data-act="t3-shut-add">Add</button></div>' +
      '<div class="row-btns"><button class="btn ghost" data-act="close-sheet">Done</button></div>');
  }
  A['t3-shut-edit'] = shutSheet;
  A['t3-shut-add'] = function () {
    var i = document.getElementById('t3-shut-in'), t = i && i.value.trim();
    if (!t) return;
    shutList().push({ id: L.uid(), t: t }); L.save(); shutSheet(); L.render();
  };
  A['t3-shut-del'] = function (el) {
    var s = L.st().settings, id = el.getAttribute('data-id');
    s.shutdown = shutList().filter(function (x) { return x.id !== id; }); L.save(); shutSheet(); L.render();
  };
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target) return;
    if (e.target.id === 't3-in') { e.preventDefault(); A['t3-add']({ getAttribute: function () { return e.target.getAttribute('data-k'); } }); }
    else if (e.target.id === 't3-shut-in') { e.preventDefault(); A['t3-shut-add'](); }
  });

  // Someday list (someday.js) can send an item straight to tomorrow's top 3.
  if (L.somedayTargets) L.somedayTargets.push({ id: 'top3', label: 'Tomorrow’s top 3', run: function (t) {
    if (!addTop(nextKey(L.todayKey()), t, null)) return false;
    toast('Added to tomorrow’s top 3'); return true;
  } });

  var AR = {
    'Clear my inbox': 'أفرغ بريدي الوارد', 'Look at tomorrow’s meetings': 'راجع اجتماعات الغد', 'Close what’s open and tidy my desk': 'أغلق ما هو مفتوح ورتّب مكتبي',
    'Write something first': 'اكتب شيئًا أولًا', 'Three is the limit. Remove one first.': 'الحد ثلاثة. احذف واحدًا أولًا.', 'Already in the top 3': 'موجود بالفعل في الأهم 3',
    'Work task': 'مهمة عمل', 'Today’s top 3': 'أهم 3 اليوم', 'Not done today': 'لم يُنجز اليوم', 'Overdue': 'متأخرة', 'Due tomorrow': 'مستحقة غدًا',
    'Add a shutdown checklist': 'أضف قائمة إنهاء اليوم', 'Shutdown checklist': 'قائمة إنهاء اليوم', 'Edit list': 'عدّل القائمة', 'Tick': 'علّم',
    'Tomorrow’s top 3': 'أهم 3 للغد', 'The three things that would make tomorrow a good day. They show at the top of Today.': 'ثلاثة أشياء تجعل الغد يومًا جيدًا. تظهر أعلى صفحة اليوم.',
    'Something that matters tomorrow': 'شيء مهم للغد', 'Pick from': 'اختر من', 'Close the day': 'أنهِ اليوم',
    'What you do before you call it a day. It shows in the nightly report.': 'ما تفعله قبل أن تنهي يومك. يظهر في التقرير الليلي.',
    'e.g. Write tomorrow’s first step': 'مثلًا: اكتب أول خطوة للغد', 'Added to tomorrow’s top 3': 'أُضيف إلى أهم 3 للغد'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
