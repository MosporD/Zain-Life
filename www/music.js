/* Zain Life: your own playlists on your plan, and what is popular today. In the Music page (and Settings ›
   Music) the person keeps several playlist links (YouTube Music, Spotify, Anghami or any other music app)
   for each kind of block and for genres they add themselves. Plan blocks get a play button that opens
   the playlist in the music app installed on the phone. Top songs and top artists per genre come from
   Deezer's free public charts (no account or key), refreshed once a day and kept for offline use; every
   song opens as a YouTube Music search. The app never plays, streams or stores any music itself.
   MyLifePlanner only: the Zain Life build drops this file. */
(function () {
  'use strict';
  var L = window.LP;
  if (!L || (window.BRAND && window.BRAND.features && window.BRAND.features.music === false)) return;
  var esc = L.esc, A = L.ACTIONS, H = L.HOOKS, toMin = L.toMin;

  var KINDS = [
    { k: 'workout', name: 'Workout', play: 'Play workout music', add: 'Add a workout playlist', sd: 'Training, walks and exercise' },
    { k: 'focus', name: 'Focus & study', play: 'Play focus music', add: 'Add a focus playlist', sd: 'Study, courses, reading and focus sessions' },
    { k: 'calm', name: 'Wind down & calm', play: 'Play calm music', add: 'Add a calm playlist', sd: 'Winding down before sleep, meditation and breathing' },
    { k: 'commute', name: 'Commute', play: 'Play commute music', add: 'Add a commute playlist', sd: 'The drive to and from work' }
  ];
  var BY_K = {};
  KINDS.forEach(function (x) { BY_K[x.k] = x; });
  var MAX_PER = 12, MAX_GENRES = 12;

  // Older builds kept one link per kind in music.links; now each kind (and each genre the person adds)
  // holds a list of { id, url, name }.
  function M() {
    var s = L.st();
    if (!s.music || typeof s.music !== 'object') s.music = {};
    var m = s.music;
    if (!m.lists || typeof m.lists !== 'object') m.lists = {};
    if (!Array.isArray(m.genres)) m.genres = [];
    if (m.links && typeof m.links === 'object') {
      Object.keys(m.links).forEach(function (k) {
        var u = m.links[k];
        if (typeof u !== 'string' || !u) return;
        if (!Array.isArray(m.lists[k])) m.lists[k] = [];
        if (!m.lists[k].some(function (p) { return p.url === u; })) m.lists[k].unshift({ id: L.uid(), url: u, name: '' });
      });
      delete m.links;
    }
    return m;
  }
  function lists(k) { var l = M().lists[k]; return Array.isArray(l) ? l.filter(function (p) { return p && p.url; }) : []; }
  function link(k) { var l = lists(k); return l.length ? l[0].url : ''; }
  function anyLink() { var m = M(); return Object.keys(m.lists).some(function (k) { return lists(k).length > 0; }); }
  function cats() {
    return KINDS.concat(M().genres.map(function (g) { return { k: g.k, name: g.name, custom: true }; }));
  }
  function catOf(k) { return BY_K[k] || cats().filter(function (c) { return c.k === k; })[0] || null; }
  function title(p, i) { return p.name || (service(p.url) + (i ? ' ' + (i + 1) : '')); }

  /* ---------------- which kind of music a block wants ---------------- */
  var RE = {
    commute: /\b(commut\w*|driv\w*|traffic)\b|مواصلات|الطريق|قيادة/i,
    workout: /\b(gym|train\w*|workout|exercis\w*|walk\w*|run\w*|jog\w*|bike|cycl\w*|sport\w*|football|swim\w*|padel|cardio|yoga|stretch\w*)\b|تمرين|رياضة|جيم|مشي|جري/i,
    calm: /\b(wind\w*|meditat\w*|breath\w*|relax\w*)\b|تأمل|استرخاء/i,
    focus: /\b(focus\w*|stud\w*|learn\w*|read\w*|course\w*|deep work)\b|دراسة|تعلم|قراءة|تركيز/i
  };
  function kindOf(b) {
    if (!b || b.prayer || b.cat === 'faith') return '';
    var t = String(b.title || '');
    if (RE.commute.test(t)) return 'commute';
    if (RE.workout.test(t) && b.cat !== 'sleep') return 'workout';
    if (RE.calm.test(t) && (b.cat === 'sleep' || b.cat === 'rest')) return 'calm';
    if (b.cat === 'growth' || RE.focus.test(t) && b.cat !== 'sleep') return 'focus';
    return '';
  }

  /* ---------------- links: what was pasted, and which app it opens ---------------- */
  // Share sheets often copy a sentence with the link inside ("Listen to … on Anghami https://…").
  function parse(text) {
    var s = String(text || '').trim();
    if (!s) return '';
    var m = s.match(/(https?:\/\/[^\s<>"']+)/i) || s.match(/(spotify:[A-Za-z0-9:]+)/);
    if (m) return m[1].replace(/[).,;!?»”]+$/, '');
    if (/^([a-z0-9-]+\.)+[a-z]{2,}\/\S*$/i.test(s)) return 'https://' + s;     // "open.spotify.com/playlist/…"
    return null;
  }
  // The share text often starts with the playlist's name: "Listen to Gym Mix on Anghami https://…".
  function nameFrom(text) {
    var s = String(text || '').replace(/(https?:\/\/|spotify:)\S+/gi, '').trim();
    var m = s.match(/^(?:listen to|check out|play)\s+(.+?)\s+on\s+[A-Za-z ]+$/i);
    if (m) s = m[1];
    s = s.replace(/[\s:·|-]+$/, '').trim();
    return s.length > 1 && s.length <= 60 ? s : '';
  }
  function service(url) {
    if (!url) return '';
    if (/^spotify:/i.test(url)) return 'Spotify';
    var h = (url.match(/^https?:\/\/([^/?#:]+)/i) || [])[1] || '';
    h = h.toLowerCase().replace(/^www\./, '');
    if (/(^|\.)music\.youtube\.com$/.test(h)) return 'YouTube Music';
    if (/(^|\.)(youtube\.com|youtu\.be)$/.test(h)) return 'YouTube';
    if (/(^|\.)(spotify\.com|spotify\.link)$/.test(h)) return 'Spotify';
    if (/(^|\.)(anghami\.com|anghami\.app\.link)$/.test(h)) return 'Anghami';
    if (/(^|\.)music\.apple\.com$/.test(h)) return 'Apple Music';
    if (/(^|\.)soundcloud\.com$/.test(h)) return 'SoundCloud';
    if (/(^|\.)deezer\.(com|page\.link)$/.test(h)) return 'Deezer';
    return h;
  }
  // A song or artist opens as a YouTube Music search: the app (or the site) shows it first.
  function ytm(q) { return 'https://music.youtube.com/search?q=' + encodeURIComponent(String(q || '').replace(/\s+/g, ' ').trim()); }

  // The installed app opens it: Android hands the link to YouTube Music, Spotify or Anghami when it is
  // on the phone (they own these links), and to the browser when it is not.
  function go(url) {
    var C = window.Capacitor, n = C && C.isNativePlatform && C.isNativePlatform() && C.Plugins ? C.Plugins.LifeNative : null;
    if (n && n.openUrl) { n.openUrl({ url: url }).catch(function () { L.toast('No app on this phone can open this link'); }); return; }
    try { window.open(url, '_blank', 'noopener'); } catch (e) { L.toast('Could not open the playlist'); }
  }
  // One playlist plays straight away; with several, a sheet lets the person pick.
  function open(k) {
    var l = lists(k), c = catOf(k);
    if (!l.length) { setup(); return; }
    if (l.length === 1) { go(l[0].url); return; }
    L.openSheet('<h3>' + esc(c ? c.name : 'Music') + '</h3><p class="muted small">Pick a playlist</p><div class="mu-pick">' + l.map(function (p, i) {
      return '<button type="button" class="mu-pi" data-act="mu-go" data-k="' + esc(k) + '" data-id="' + esc(p.id) + '">' + ICON +
        '<span><b class="notr" dir="auto">' + esc(title(p, i)) + '</b><span class="muted small">Opens in <span class="notr">' + esc(service(p.url)) + '</span></span></span></button>';
    }).join('') + '</div>');
  }
  function setup() {
    M().seen = true; L.save();
    view = 'mine';
    L.setTab('music');
  }

  var ICON = '<svg class="mu-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  // A play button for other screens (for example the Focus session sheet). Empty when no playlist is set.
  function button(k, cls) {
    var x = BY_K[k];
    if (!x || !link(k)) return '';
    return '<button type="button" class="btn ' + (cls || 'ghost') + ' mu-play" data-act="mu-play" data-k="' + k + '">' + ICON + '<span>' + x.play + '</span></button>';
  }
  function opensIn(k) {
    var l = lists(k);
    if (l.length > 1) return l.length + ' playlists';
    return 'Opens in <span class="notr">' + esc(service(l[0].url)) + '</span>';
  }

  /* ---------------- on the plan ---------------- */
  function currentBlock() {
    var m = L.nowMin(), cur = null;
    L.blocksForDate(L.today()).forEach(function (b) {
      var s = toMin(b.start), e = toMin(b.end);
      if (m >= s && m < e && (!cur || s >= toMin(cur.start))) cur = b;
    });
    return cur;
  }
  // The Now card (Today and Dashboard): a clear play button while a workout, study or commute block runs.
  H.nowExtra.push(function () {
    var b = currentBlock(), k = kindOf(b), x = BY_K[k];
    if (!x) return '';
    if (link(k)) return '<div class="mu-now">' + button(k, '') + '<span class="muted small">' + opensIn(k) + '</span></div>';
    if (M().seen || anyLink()) return '';
    return '<button type="button" class="linkbtn mu-add" data-act="mu-setup">' + ICON + '<span>' + x.add + '</span></button>';
  });
  // Today's plan: a small play button on the blocks still to come.
  H.timeline.push(function (b, done, isCurrent) {
    var k = kindOf(b), x = BY_K[k];
    if (!x || done || !link(k)) return '';
    if (!isCurrent && toMin(b.end) <= L.nowMin()) return '';
    return '<button type="button" class="tl-move mu-tl" data-act="mu-play" data-k="' + k + '" aria-label="' + x.play + '">' + ICON + '<span>Play</span></button>';
  });

  /* ---------------- your playlists ---------------- */
  function renderLists() {
    var mu = M();
    if (!mu.seen) { mu.seen = true; L.saveSoon ? L.saveSoon() : L.save(); }
    var blocks = KINDS.map(catCard).join(''), mine = mu.genres.map(function (g) { return catCard({ k: g.k, name: g.name, custom: true }); }).join('');
    return '<section><h2>Music for your plan</h2>' +
      '<p class="muted small mu-lead">Add as many playlists as you like to each kind of block. Those blocks get a play button; with more than one playlist, you pick which one.</p>' + blocks + '</section>' +
      '<section><h2>Your genres</h2>' +
      (mine || '<p class="muted small mu-lead">Keep playlists by genre or mood too, for example Arabic pop, Rock or Quran recitation.</p>') +
      (mu.genres.length < MAX_GENRES ? '<div class="row-btns"><button type="button" class="btn ghost" data-act="mu-genre-new">+ New genre</button></div>' : '') + '</section>' +
      '<section><h2>How to get a link</h2><div class="card"><ol class="mu-how">' +
      '<li>Open the playlist in YouTube Music, Spotify or Anghami.</li><li>Tap Share, then Copy link.</li><li>Tap Add playlist here and paste it.</li></ol>' +
      '<p class="muted small" style="margin-top:10px">The playlist opens in the app you use, or in the browser if it is not on your phone. Zain Life only opens your music app. It does not play or store any music.</p></div></section>';
  }
  function catCard(c) {
    var l = lists(c.k);
    var rows = l.map(function (p, i) {
      return '<div class="mu-pl"><button type="button" class="mu-pl-main" data-act="mu-go" data-k="' + esc(c.k) + '" data-id="' + esc(p.id) + '">' + ICON +
        '<span><b class="notr" dir="auto">' + esc(title(p, i)) + '</b><span class="muted small">Opens in <span class="notr">' + esc(service(p.url)) + '</span></span></span></button>' +
        '<button type="button" class="tl-move" data-act="mu-edit" data-k="' + esc(c.k) + '" data-id="' + esc(p.id) + '">Edit</button></div>';
    }).join('');
    return '<div class="card mu-cat"><div class="mu-top"><span><span class="st' + (c.custom ? ' notr' : '') + '">' + esc(c.name) + '</span>' +
      (c.sd ? '<br><span class="sd">' + c.sd + '</span>' : '') + '</span>' +
      (c.custom ? '<button type="button" class="tl-move" data-act="mu-genre-edit" data-k="' + esc(c.k) + '">Rename</button>' : '') + '</div>' +
      (rows ? '<div class="mu-pls">' + rows + '</div>' : '<p class="muted small" style="margin-top:6px">No playlists yet</p>') +
      (l.length < MAX_PER ? '<button type="button" class="linkbtn mu-addpl" data-act="mu-add" data-k="' + esc(c.k) + '">+ Add playlist</button>' : '') + '</div>';
  }
  function findPl(k, id) { var l = M().lists[k] || []; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function plSheet(k, p) {
    var c = catOf(k);
    L.openSheet('<h3>' + (p ? 'Edit playlist' : 'Add playlist') + '</h3><p class="muted small' + (c && c.custom ? ' notr' : '') + '">' + esc(c ? c.name : '') + '</p>' +
      '<label class="flabel" for="mu-url">Playlist link</label>' +
      '<input type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" class="mu-in" id="mu-url" dir="ltr" value="' + esc(p ? p.url : '') + '" placeholder="Paste a playlist link">' +
      '<label class="flabel" for="mu-name" style="margin-top:12px;display:block">Name (optional)</label>' +
      '<input type="text" class="mu-in notr" id="mu-name" maxlength="60" autocomplete="off" value="' + esc(p ? p.name : '') + '" placeholder="For example: Gym mix">' +
      '<div class="row-btns"><button type="button" class="btn" data-act="mu-save" data-k="' + esc(k) + '" data-id="' + esc(p ? p.id : '') + '">Save</button>' +
      (p ? '<button type="button" class="btn warn" data-act="mu-del" data-k="' + esc(k) + '" data-id="' + esc(p.id) + '">Remove</button>' : '<button type="button" class="btn ghost" data-act="close-sheet">Cancel</button>') + '</div>');
    setTimeout(function () { var i = document.getElementById('mu-url'); if (i && !p) i.focus(); }, 60);
  }
  function genreSheet(g) {
    var has = g && lists(g.k).length;
    L.openSheet('<h3>' + (g ? 'Rename genre' : 'New genre') + '</h3>' +
      '<label class="flabel" for="mu-gname">Name</label>' +
      '<input type="text" class="mu-in notr" id="mu-gname" maxlength="40" autocomplete="off" value="' + esc(g ? g.name : '') + '" placeholder="For example: Arabic pop">' +
      '<div class="row-btns"><button type="button" class="btn" data-act="mu-genre-save" data-k="' + esc(g ? g.k : '') + '">Save</button>' +
      (g ? '<button type="button" class="btn warn" data-act="mu-genre-del" data-k="' + esc(g.k) + '">' + (has ? 'Delete genre and its playlists' : 'Delete genre') + '</button>' : '') + '</div>');
    setTimeout(function () { var i = document.getElementById('mu-gname'); if (i && !g) i.focus(); }, 60);
  }
  function val(id) { var e = document.getElementById(id); return e ? e.value : ''; }

  A['mu-play'] = function (el, e) { if (e) e.stopPropagation(); open(el.getAttribute('data-k')); };
  A['mu-setup'] = function (el, e) { if (e) e.stopPropagation(); setup(); };
  A['mu-go'] = function (el, e) {
    if (e) e.stopPropagation();
    var p = findPl(el.getAttribute('data-k'), el.getAttribute('data-id'));
    if (L.sheetOpen()) L.closeSheet();
    if (p) go(p.url);
  };
  A['mu-add'] = function (el) { plSheet(el.getAttribute('data-k'), null); };
  A['mu-edit'] = function (el) { plSheet(el.getAttribute('data-k'), findPl(el.getAttribute('data-k'), el.getAttribute('data-id'))); };
  A['mu-save'] = function (el) {
    var k = el.getAttribute('data-k'), id = el.getAttribute('data-id'), raw = val('mu-url'), u = parse(raw);
    if (!catOf(k)) { L.closeSheet(); return; }
    if (!u) { L.toast(u === null ? 'That does not look like a link' : 'Paste a playlist link first'); return; }
    var name = val('mu-name').trim().slice(0, 60) || nameFrom(raw), m = M();
    if (!Array.isArray(m.lists[k])) m.lists[k] = [];
    var p = id && findPl(k, id);
    if (p) { p.url = u; p.name = name; }
    else {
      if (m.lists[k].some(function (x) { return x.url === u; })) { L.toast('That playlist is already here'); return; }
      m.lists[k].push({ id: L.uid(), url: u, name: name });
    }
    L.save(); L.closeSheet(); L.render();
    L.toast('Saved · opens in ' + service(u));
  };
  A['mu-del'] = function (el) {
    var k = el.getAttribute('data-k'), id = el.getAttribute('data-id'), m = M();
    if (!L.armed(el, 'Tap again to remove')) return;
    m.lists[k] = (m.lists[k] || []).filter(function (p) { return p.id !== id; });
    if (!m.lists[k].length) delete m.lists[k];
    L.save(); L.closeSheet(); L.render(); L.toast('Removed');
  };
  A['mu-genre-new'] = function () { genreSheet(null); };
  A['mu-genre-edit'] = function (el) {
    var k = el.getAttribute('data-k');
    genreSheet(M().genres.filter(function (g) { return g.k === k; })[0] || null);
  };
  A['mu-genre-save'] = function (el) {
    var k = el.getAttribute('data-k'), name = val('mu-gname').trim().slice(0, 40), m = M();
    if (!name) { L.toast('Give the genre a name'); return; }
    var g = k && m.genres.filter(function (x) { return x.k === k; })[0];
    if (g) g.name = name;
    else {
      if (m.genres.length >= MAX_GENRES) { L.closeSheet(); return; }
      m.genres.push({ k: 'g' + L.uid(), name: name });
    }
    L.save(); L.closeSheet(); L.render(); L.toast('Saved');
  };
  A['mu-genre-del'] = function (el) {
    var k = el.getAttribute('data-k'), m = M();
    if (!L.armed(el, 'Tap again to delete')) return;
    m.genres = m.genres.filter(function (g) { return g.k !== k; });
    delete m.lists[k];
    L.save(); L.closeSheet(); L.render(); L.toast('Deleted');
  };

  /* ---------------- top songs and top artists (Deezer's public charts) ---------------- */
  // Deezer's genre ids. Names are drawn by the app so Arabic works; the list is checked against
  // Deezer's own genre list once a week and ids Deezer no longer has are hidden.
  var GENRES = [
    [0, 'All genres'], [132, 'Pop'], [116, 'Hip hop'], [12, 'Arabic'], [152, 'Rock'], [113, 'Dance'], [165, 'R&B'],
    [106, 'Electronic'], [85, 'Alternative'], [197, 'Latin'], [129, 'Jazz'], [98, 'Classical'], [169, 'Soul & funk'],
    [464, 'Metal'], [153, 'Blues'], [84, 'Country'], [144, 'Reggae'], [2, 'African'], [81, 'Indian'], [173, 'Film & games'], [95, 'Kids']
  ];
  var API = 'https://api.deezer.com', CACHE_KEY = 'lp-music-charts', N_SONGS = 30, N_ARTISTS = 20, N_TOP = 10;

  // Charts live in their own small store, not in the plan's data, so they stay out of backups.
  var cache = null;
  function C() {
    if (cache) return cache;
    try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (e) { cache = {}; }
    ['songs', 'artists', 'top'].forEach(function (k) { if (!cache[k] || typeof cache[k] !== 'object') cache[k] = {}; });
    return cache;
  }
  function keep() {
    var c = C(), top = Object.keys(c.top);
    // Keep the 30 artists opened most recently.
    if (top.length > 30) top.sort(function (a, b) { return (c.top[b].at || 0) - (c.top[a].at || 0); }).slice(30).forEach(function (k) { delete c.top[k]; });
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) { /* full or blocked: the list still shows until the app closes */ }
  }

  // In the app the request goes through Android (no browser CORS rules); in a browser preview, fetch.
  function get(path) {
    var url = API + path, Cap = window.Capacitor;
    var http = Cap && Cap.isNativePlatform && Cap.isNativePlatform() && Cap.Plugins ? Cap.Plugins.CapacitorHttp : null;
    var p = http && http.request ?
      http.request({ url: url, method: 'GET', connectTimeout: 12000, readTimeout: 12000 }).then(function (r) {
        if (!r || r.status < 200 || r.status >= 300) throw new Error('HTTP ' + (r && r.status));
        return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
      }) :
      fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    return p.then(function (d) {
      if (!d || d.error || !Array.isArray(d.data)) throw new Error((d && d.error && d.error.message) || 'Bad reply');
      return d.data;
    });
  }
  function songsOf(data) {
    return data.map(function (x) {
      return { t: String(x.title_short || x.title || '').trim(), a: String(x.artist && x.artist.name || '').trim() };
    }).filter(function (s) { return s.t; });
  }
  function artistsOf(data) {
    return data.map(function (x) { return { id: x.id, n: String(x.name || '').trim() }; }).filter(function (a) { return a.id && a.n; });
  }

  // need('songs', 132) -> the saved entry; fetches a fresh one when it is not from today.
  var busy = {}, failed = {};
  function need(kind, key) {
    var c = C(), e = c[kind][key], id = kind + ':' + key, day = L.todayKey();
    if (e && e.day === day) return e;
    if (busy[id] || failed[id] === day) return e || null;
    busy[id] = true;
    var path = kind === 'songs' ? '/chart/' + key + '/tracks?limit=' + N_SONGS :
      kind === 'artists' ? '/chart/' + key + '/artists?limit=' + N_ARTISTS : '/artist/' + key + '/top?limit=' + N_TOP;
    get(path).then(function (data) {
      var list = kind === 'artists' ? artistsOf(data) : songsOf(data);
      c[kind][key] = { day: day, at: Date.now(), list: list };
      delete failed[id];
      keep();
    }).catch(function () { failed[id] = day; }).then(function () {
      busy[id] = false;
      if (L.tab() === 'music' && !L.sheetOpen() && !L.isTyping()) L.render();
    });
    return e || null;
  }
  function loading(id) { return !!busy[id]; }
  // Hide genre ids Deezer does not list any more (checked once a week, quietly).
  function checkGenres() {
    var c = C(), g = c.genres, wk = Math.floor(Date.now() / 6048e5);
    if (g && g.wk === wk) return;
    if (busy.genres) return;
    busy.genres = true;
    get('/genre').then(function (data) {
      c.genres = { wk: wk, ids: data.map(function (x) { return x.id; }) };
      keep();
    }).catch(function () {}).then(function () { busy.genres = false; });
  }
  function genres() {
    var ok = C().genres && C().genres.ids;
    return ok && ok.length ? GENRES.filter(function (g) { return ok.indexOf(g[0]) >= 0 || g[0] === 0; }) : GENRES;
  }
  function genre() {
    var g = +M().genre || 0;
    return genres().some(function (x) { return x[0] === g; }) ? g : 0;
  }
  function genreName(id) { var g = GENRES.filter(function (x) { return x[0] === id; })[0]; return g ? g[1] : ''; }

  // "Updated today", or the date of the saved list when today's could not be fetched.
  function status(e, id) {
    if (loading(id)) return '<p class="muted small mu-status">' + (e ? 'Refreshing…' : 'Loading…') + '</p>';
    if (!e) return '<div class="card mu-empty"><p><b>No connection</b></p><p class="muted small">Top songs and artists need the internet the first time. After that, the last list stays on your phone.</p>' +
      '<div class="row-btns"><button type="button" class="btn ghost" data-act="mu-retry">Try again</button></div></div>';
    if (e.day === L.todayKey()) return '<p class="muted small mu-status">Updated today</p>';
    return '<p class="muted small mu-status">Offline · list from ' + L.shortDate(e.day) + ' <button type="button" class="linkbtn" data-act="mu-retry">Try again</button></p>';
  }
  function chips() {
    var g = genre();
    return '<div class="chips mu-genres" role="tablist">' + genres().map(function (x) {
      return '<button type="button" role="tab" class="chip' + (x[0] === g ? ' on' : '') + '" data-act="mu-g" data-v="' + x[0] + '" aria-selected="' + (x[0] === g) + '">' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  var YT = '<svg class="mu-ic mu-yt" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 8.5v7l6-3.5z"/></svg>';
  function songRow(s, i) {
    return '<button type="button" class="mu-song" data-act="mu-yt" data-q="' + esc(s.a + ' ' + s.t) + '"><span class="mu-n">' + (i + 1) + '</span>' +
      '<span class="mu-tx notr"><b dir="auto">' + esc(s.t) + '</b><span class="muted small" dir="auto">' + esc(s.a) + '</span></span>' + YT + '</button>';
  }
  function renderSongs() {
    var g = genre(), e = need('songs', g), id = 'songs:' + g;
    return chips() + '<section><h2>Top songs · ' + genreName(g) + '</h2>' + status(e, id) +
      (e && e.list.length ? '<div class="card mu-list">' + e.list.map(songRow).join('') + '</div>' :
        e ? '<div class="card"><p class="muted small">No chart for this genre today.</p></div>' : '') + '</section>' + credit();
  }
  var openArtist = null;
  function renderArtists() {
    var g = genre(), e = need('artists', g), id = 'artists:' + g;
    var rows = e ? e.list.map(function (a, i) {
      var on = openArtist === a.id, t = on ? need('top', a.id) : null, tid = 'top:' + a.id;
      return '<div class="mu-art' + (on ? ' on' : '') + '"><button type="button" class="mu-song" data-act="mu-artist" data-id="' + a.id + '" aria-expanded="' + on + '"><span class="mu-n">' + (i + 1) + '</span>' +
        '<span class="mu-tx"><b class="notr" dir="auto">' + esc(a.n) + '</b><span class="muted small">' + (on ? 'Top songs' : 'Tap for top songs') + '</span></span>' +
        '<svg class="mu-ic mu-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
        (on ? '<div class="mu-top10">' + (t && t.list.length ? t.list.map(songRow).join('') : '<p class="muted small" style="padding:8px 4px">' + (loading(tid) ? 'Loading…' : t ? 'No songs found.' : 'No connection. Try again later.') + '</p>') +
          '<button type="button" class="linkbtn mu-addpl" data-act="mu-yt" data-q="' + esc(a.n) + '">Open ' + '<span class="notr">' + esc(a.n) + '</span> on YouTube Music</button></div>' : '') + '</div>';
    }).join('') : '';
    return chips() + '<section><h2>Top artists · ' + genreName(g) + '</h2>' + status(e, id) +
      (e && e.list.length ? '<div class="card mu-list">' + rows + '</div>' : e ? '<div class="card"><p class="muted small">No chart for this genre today.</p></div>' : '') + '</section>' + credit();
  }
  function credit() {
    return '<p class="muted small mu-credit">Charts from Deezer, refreshed once a day. Tap a song to find it on YouTube Music.</p>';
  }
  A['mu-g'] = function (el) { M().genre = +el.getAttribute('data-v') || 0; openArtist = null; L.saveSoon ? L.saveSoon() : L.save(); L.render(); };
  A['mu-yt'] = function (el, e) { if (e) e.stopPropagation(); go(ytm(el.getAttribute('data-q'))); };
  A['mu-artist'] = function (el) { var id = +el.getAttribute('data-id'); openArtist = openArtist === id ? null : id; L.render(); };
  A['mu-retry'] = function () { failed = {}; L.render(); };

  /* ---------------- the Music page ---------------- */
  var view = 'mine';
  var VIEWS = [['mine', 'My playlists'], ['songs', 'Top songs'], ['artists', 'Top artists']];
  function renderMusic() {
    if (view !== 'mine') checkGenres();
    var bar = '<div class="chips setgroups" role="tablist">' + VIEWS.map(function (v) {
      return '<button type="button" role="tab" class="chip' + (view === v[0] ? ' on' : '') + '" data-act="mu-view" data-v="' + v[0] + '" aria-selected="' + (view === v[0]) + '">' + v[1] + '</button>';
    }).join('') + '</div>';
    return bar + (view === 'songs' ? renderSongs() : view === 'artists' ? renderArtists() : renderLists());
  }
  A['mu-view'] = function (el) { view = el.getAttribute('data-v'); L.render(); window.scrollTo(0, 0); };
  L.TABS.music = ['Music', renderMusic];
  H.resume.push(function () { if (L.tab() === 'music' && view !== 'mine') L.render(); });   // a new day: fetch the new charts

  // A Music entry in the side menu, just above Profile and Settings.
  function addMenu() {
    var d = document.getElementById('drawer');
    if (!d || d.querySelector('[data-tab="music"]')) return;
    var b = document.createElement('button');
    b.setAttribute('data-tab', 'music'); b.setAttribute('aria-label', 'Music');
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><span>Music</span>';
    var sep = d.querySelector('.dr-sep');
    d.insertBefore(b, sep || null);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addMenu); else addMenu();

  /* ---------------- Settings › Music ---------------- */
  H.settings.push(function (group) {
    if (group !== 'music') return '';
    return renderLists() + '<section><div class="card"><div class="setrow"><span><span class="st">Top songs and artists</span><br><span class="sd">What is popular today, by genre</span></span>' +
      '<button type="button" class="btn ghost" data-act="mu-charts">Open</button></div></div></section>';
  });
  A['mu-charts'] = function () { view = 'songs'; L.setTab('music'); };
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target.classList || !e.target.classList.contains('mu-in')) return;
    var b = document.querySelector('#sheet-root [data-act="mu-save"], #sheet-root [data-act="mu-genre-save"]');
    if (b) b.click(); else e.target.blur();
  });

  window.LPMusic = { kindOf: kindOf, link: link, lists: lists, button: button, open: open, parse: parse, nameFrom: nameFrom, service: service, ytm: ytm, migrate: M, songsOf: songsOf, artistsOf: artistsOf };
})();
