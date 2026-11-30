/* Zain Life: your own playlists on your plan. In Settings › Music the person pastes a playlist link
   (YouTube Music, Spotify, Anghami or any other music app) for each kind of block. Those blocks then
   get a play button that opens the playlist in the music app installed on the phone. The app never
   plays, streams or stores any music itself. MyLifePlanner only: the Zain Life build drops this file. */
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

  function M() {
    var s = L.st();
    if (!s.music || typeof s.music !== 'object') s.music = {};
    if (!s.music.links || typeof s.music.links !== 'object') s.music.links = {};
    return s.music;
  }
  function link(k) { return M().links[k] || ''; }
  function anyLink() { var l = M().links; return KINDS.some(function (x) { return !!l[x.k]; }); }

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

  // The installed app opens it: Android hands the link to YouTube Music, Spotify or Anghami when it is
  // on the phone (they own these links), and to the browser when it is not.
  function open(k) {
    var url = link(k);
    if (!url) { setup(); return; }
    var C = window.Capacitor, n = C && C.isNativePlatform && C.isNativePlatform() && C.Plugins ? C.Plugins.LifeNative : null;
    var web = function () { try { window.open(url, '_blank', 'noopener'); } catch (e) { L.toast('Could not open the playlist'); } };
    if (n && n.openUrl) n.openUrl({ url: url }).catch(function () { L.toast('No app on this phone can open this link'); });
    else web();
  }
  function setup() {
    M().seen = true; L.save();
    if (L.setSettingsGroup) L.setSettingsGroup('music');
    L.setTab('settings');
  }
  A['mu-play'] = function (el, e) { if (e) e.stopPropagation(); open(el.getAttribute('data-k')); };
  A['mu-setup'] = function (el, e) { if (e) e.stopPropagation(); setup(); };
  A['mu-clear'] = function (el) {
    delete M().links[el.getAttribute('data-k')];
    L.save(); L.render(); L.toast('Removed');
  };

  var ICON = '<svg class="mu-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  // A play button for other screens (for example the Focus session sheet). Empty when no link is set.
  function button(k, cls) {
    var x = BY_K[k];
    if (!x || !link(k)) return '';
    return '<button type="button" class="btn ' + (cls || 'ghost') + ' mu-play" data-act="mu-play" data-k="' + k + '">' + ICON + '<span>' + x.play + '</span></button>';
  }
  window.LPMusic = { kindOf: kindOf, link: link, button: button, open: open, parse: parse, service: service };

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
    if (link(k)) return '<div class="mu-now">' + button(k, '') + '<span class="muted small">Opens in <span class="notr">' + esc(service(link(k))) + '</span></span></div>';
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

  /* ---------------- Settings › Music ---------------- */
  H.settings.push(function (group) {
    if (group !== 'music') return '';
    var mu = M();
    if (!mu.seen) { mu.seen = true; L.saveSoon ? L.saveSoon() : L.save(); }
    var rows = KINDS.map(function (x) {
      var u = link(x.k), svc = service(u);
      return '<div class="mu-row"><div class="mu-top"><span><span class="st">' + x.name + '</span><br><span class="sd">' + x.sd + '</span></span></div>' +
        '<input type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" class="mu-in" id="mu-in-' + x.k + '" data-k="' + x.k + '" dir="ltr" value="' + esc(u) + '" placeholder="Paste a playlist link">' +
        (u ? '<div class="mu-st"><span class="muted small">Opens in <span class="notr">' + esc(svc) + '</span></span>' +
          '<span class="mu-btns"><button type="button" class="tl-move mu-tl" data-act="mu-play" data-k="' + x.k + '" aria-label="' + x.play + '">' + ICON + '<span>Test</span></button>' +
          '<button type="button" class="tl-move" data-act="mu-clear" data-k="' + x.k + '">Remove</button></span></div>' : '') +
        '</div>';
    }).join('');
    return '<section><h2>Music for your plan</h2><div class="card">' +
      '<p class="muted small">Paste a playlist link for each kind of block. Those blocks get a play button that opens the playlist in your music app.</p>' + rows + '</div></section>' +
      '<section><h2>How to get a link</h2><div class="card"><ol class="mu-how">' +
      '<li>Open the playlist in YouTube Music, Spotify or Anghami.</li><li>Tap Share, then Copy link.</li><li>Paste it in the box above.</li></ol>' +
      '<p class="muted small" style="margin-top:10px">The playlist opens in the app you use, or in the browser if it is not on your phone. Zain Life only opens your music app. It does not play or store any music.</p></div></section>';
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t.classList || !t.classList.contains('mu-in')) return;
    var k = t.getAttribute('data-k'), u = parse(t.value);
    if (u === null) { L.toast('That does not look like a link'); return; }
    if (u) M().links[k] = u; else delete M().links[k];
    L.save(); L.render();
    L.toast(u ? 'Saved · opens in ' + service(u) : 'Removed');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('mu-in')) e.target.blur();
  });
})();
