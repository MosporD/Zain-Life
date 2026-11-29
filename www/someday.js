/* Someday list: a holding place for ideas, books, projects and places, so they stay out of today's plan.
   Lives at the top of the Life tab, takes quick adds from the centre button, and shows up in the weekly
   review so it gets looked at. "Move to" turns an item into real work: a Work task, a point of this
   week's focus, or anything another module adds to L.somedayTargets ({id, label, run(text) -> bool}).
   Data: state.someday = [{id, t, kind, at}] (at = date added). */
(function () {
  'use strict';
  var L = window.LP;
  if (!L) return;
  var esc = L.esc, H = L.HOOKS, A = L.ACTIONS, toast = L.toast;
  var KINDS = [['idea', 'Idea'], ['book', 'Book'], ['project', 'Project'], ['place', 'Place'], ['other', 'Other']];
  var filter = 'all', moving = null;

  function list() { var s = L.st(); if (!Array.isArray(s.someday)) s.someday = []; return s.someday; }
  function kindName(k) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i][0] === k) return KINDS[i][1]; return 'Other'; }
  function byId(id) { return list().filter(function (x) { return x.id === id; })[0]; }
  function daysOld(x) { return Math.max(0, Math.round((L.today() - L.fromKey(x.at)) / 86400000)); }
  function add(t, kind) {
    t = String(t || '').trim();
    if (!t) { toast('Write something first'); return false; }
    list().unshift({ id: L.uid(), t: t.slice(0, 140), kind: kind || 'idea', at: L.todayKey() });
    L.save(); return true;
  }
  function remove(id) { L.st().someday = list().filter(function (x) { return x.id !== id; }); L.save(); }

  // Modules that can take an item. Work tasks and the week's focus are always there.
  var targets = L.somedayTargets = [
    { id: 'task', label: 'A Work task', run: function (t) { if (!L.addWorkTask) return false; L.addWorkTask(t); toast('Added to Work tasks'); return true; } },
    { id: 'focus', label: 'This week’s focus', run: function (t) {
      if (!L.addWeekFocus) return false;
      if (!L.addWeekFocus(t)) { toast('This week already has 3 focus points'); return false; }
      toast('Added to this week’s focus'); return true;
    } }
  ];

  /* ---------------- Life tab ---------------- */
  function rows(items) {
    return '<ul class="loglist sd-list">' + items.map(function (x) {
      var age = daysOld(x);
      return '<li><span class="ln"><b class="notr">' + esc(x.t) + '</b><span class="muted small">' + esc(kindName(x.kind)) + ' · ' +
        (age === 0 ? 'added today' : 'added ' + esc(L.shortDate(x.at))) + '</span></span>' +
        '<span class="lk"><button class="btn ghost" data-act="sd-move" data-id="' + esc(x.id) + '">Move to</button>' +
        '<button class="x" data-act="sd-del" data-id="' + esc(x.id) + '" aria-label="Remove">×</button></span></li>';
    }).join('') + '</ul>';
  }
  function section() {
    var all = list(), shown = filter === 'all' ? all : all.filter(function (x) { return x.kind === filter; });
    var counts = {}; all.forEach(function (x) { counts[x.kind] = (counts[x.kind] || 0) + 1; });
    var chips = all.length ? '<div class="chips" style="margin:12px 0 4px">' +
      [['all', 'All']].concat(KINDS).filter(function (k) { return k[0] === 'all' || counts[k[0]]; }).map(function (k) {
        return '<button type="button" class="chip' + (filter === k[0] ? ' on' : '') + '" data-act="sd-filter" data-v="' + k[0] + '">' + k[1] +
          ' <span class="sd-n">' + (k[0] === 'all' ? all.length : counts[k[0]]) + '</span></button>';
      }).join('') + '</div>' : '';
    var form = '<div class="sd-add"><input type="text" id="sd-in" placeholder="An idea, a book, a place to visit…" maxlength="140">' +
      '<select id="sd-kind" aria-label="Kind">' + KINDS.map(function (k) { return '<option value="' + k[0] + '">' + k[1] + '</option>'; }).join('') + '</select>' +
      '<button class="btn" data-act="sd-add">Add</button></div>';
    var body = shown.length ? rows(shown) : '<p class="muted small" style="margin-top:12px">' + (all.length ? 'Nothing of this kind.' :
      'Park things you want to do one day, so they stay out of today’s plan. Look over the list in your weekly review and move what’s ready.') + '</p>';
    return '<section><div class="sec-h"><h2>Someday</h2></div><div class="card">' + form + chips + body + '</div></section>';
  }
  H.life.push(section);

  /* ---------------- actions ---------------- */
  A['sd-add'] = function () {
    var i = document.getElementById('sd-in'), k = document.getElementById('sd-kind');
    if (!i) return;
    if (add(i.value, k && k.value)) { filter = 'all'; L.render(); var again = document.getElementById('sd-in'); if (again) again.focus(); }
  };
  A['sd-filter'] = function (el) { filter = el.getAttribute('data-v'); L.render(); };
  A['sd-del'] = function (el) { if (!L.armed(el, 'Sure?')) return; remove(el.getAttribute('data-id')); L.render(); };
  A['sd-move'] = function (el) {
    var x = byId(el.getAttribute('data-id'));
    if (!x) return;
    moving = x.id;
    L.openSheet('<h3>Move to…</h3><p class="small notr">' + esc(x.t) + '</p><p class="muted small">It leaves the Someday list.</p>' +
      '<div class="sd-targets">' + targets.map(function (g) { return '<button class="btn ghost" data-act="sd-to" data-v="' + esc(g.id) + '">' + g.label + '</button>'; }).join('') +
      '<button class="btn ghost" data-act="sd-done">I did it, remove it</button></div>' +
      '<div class="row-btns"><button class="btn ghost" data-act="close-sheet">Cancel</button></div>');
  };
  A['sd-to'] = function (el) {
    var x = byId(moving), g = targets.filter(function (t) { return t.id === el.getAttribute('data-v'); })[0];
    if (!x || !g) return;
    if (g.run(x.t)) { remove(x.id); moving = null; L.closeSheet(); L.render(); }
  };
  A['sd-done'] = function () { if (!moving) return; remove(moving); moving = null; L.closeSheet(); L.render(); toast('Nice. Removed from Someday'); };
  A['sd-qadd'] = function () {
    var i = document.getElementById('sd-q');
    if (i && add(i.value, 'idea')) { i.value = ''; toast('Parked in Someday'); if (L.tab() === 'life') L.render(); }
  };
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target) return;
    if (e.target.id === 'sd-in') { e.preventDefault(); A['sd-add'](); }
    else if (e.target.id === 'sd-q') { e.preventDefault(); A['sd-qadd'](); }
  });

  /* ---------------- centre button: park a thought in one tap ---------------- */
  H.quick.push(function () {
    return '<section class="qk-sec"><h3>Someday</h3><div class="sd-q"><input type="text" id="sd-q" placeholder="Park an idea for later" maxlength="140">' +
      '<button class="btn ghost" data-act="sd-qadd">Park</button></div></section>';
  });

  /* ---------------- weekly review: look over the list ---------------- */
  H.weeklyExtra.push(function () {
    var all = list();
    if (!all.length) return '';
    var oldest = all.reduce(function (m, x) { return Math.max(m, daysOld(x)); }, 0);
    return '<section><div class="sec-h"><h2>Someday list</h2></div><button class="card dcard" data-tab="life"><b>' + all.length + ' ' + (all.length === 1 ? 'item' : 'items') + ' waiting</b>' +
      '<p class="muted small" style="margin-top:4px">' + (oldest >= 30 ? 'The oldest has waited ' + oldest + ' days. Move it, or let it go.' : 'Anything ready to move into next week?') + '</p></button></section>';
  });

  var AR = {
    'Idea': 'فكرة', 'Book': 'كتاب', 'Project': 'مشروع', 'Place': 'مكان', 'Other': 'أخرى', 'All': 'الكل',
    'Someday': 'يومًا ما', 'Someday list': 'قائمة يومًا ما', 'Write something first': 'اكتب شيئًا أولًا',
    'A Work task': 'مهمة عمل', 'Added to Work tasks': 'أُضيفت إلى مهام العمل', 'This week’s focus': 'تركيز هذا الأسبوع',
    'This week already has 3 focus points': 'لهذا الأسبوع 3 نقاط تركيز بالفعل', 'Added to this week’s focus': 'أُضيفت إلى تركيز هذا الأسبوع',
    'added today': 'أُضيف اليوم', 'added': 'أُضيف', 'Move to': 'انقل إلى', 'Move to…': 'انقل إلى…',
    'An idea, a book, a place to visit…': 'فكرة، كتاب، مكان تزوره…', 'Kind': 'النوع', 'Nothing of this kind.': 'لا شيء من هذا النوع.',
    'Park things you want to do one day, so they stay out of today’s plan. Look over the list in your weekly review and move what’s ready.':
      'احفظ هنا ما تريد فعله يومًا ما، حتى يبقى خارج خطة اليوم. راجع القائمة في مراجعتك الأسبوعية وانقل ما أصبح جاهزًا.',
    'It leaves the Someday list.': 'سيخرج من قائمة يومًا ما.', 'I did it, remove it': 'أنجزته، احذفه', 'Nice. Removed from Someday': 'رائع. حُذف من يومًا ما',
    'Parked in Someday': 'حُفظ في يومًا ما', 'Park an idea for later': 'احفظ فكرة لوقت لاحق', 'Park': 'احفظ',
    'items waiting': 'عناصر تنتظر', 'item waiting': 'عنصر ينتظر', 'The oldest has waited': 'أقدمها ينتظر منذ', 'Move it, or let it go.': 'انقله، أو تخلَّ عنه.',
    'Anything ready to move into next week?': 'هل هناك ما هو جاهز للأسبوع القادم؟'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
