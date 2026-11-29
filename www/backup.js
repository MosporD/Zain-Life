/* Backups locked with a password (AES-GCM, key from PBKDF2-SHA256).
   Backup files land in Downloads/ZainLife, a shared folder other apps and cloud sync can read, and the
   copied backup text goes through the clipboard. Both hold everything: money, mood, people, health.
   So every backup is locked. The key made from the password stays on this phone (next to the app's own
   data, never in a backup), so weekly backups run without asking for it. A new phone needs the password.
   BackupLock (top) is plain functions, also used by test/backup.test.js in Node. */
(function (root) {
  'use strict';
  var ITER = 600000;     // PBKDF2 rounds (OWASP 2023 for SHA-256); about a second on a mid-range phone
  function C() { return root.crypto; }
  function b64(u8) {
    var s = '', i, CH = 0x8000;
    for (i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return root.btoa(s);
  }
  function unb64(s) { var b = root.atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function rand(n) { var a = new Uint8Array(n); C().getRandomValues(a); return a; }
  function available() { return !!(C() && C().subtle && root.TextEncoder); }
  // Password + salt -> 32 raw key bytes.
  function derive(pw, salt, iter) {
    var S = C().subtle;
    return S.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits'])
      .then(function (k) { return S.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iter || ITER }, k, 256); })
      .then(function (bits) { return new Uint8Array(bits); });
  }
  function aes(raw, use) { return C().subtle.importKey('raw', raw, 'AES-GCM', false, [use]); }
  // A new key from a password: {key, salt, iter} with the bytes as base64.
  function newKey(pw) {
    var salt = rand(16);
    return derive(pw, salt, ITER).then(function (raw) { return { key: b64(raw), salt: b64(salt), iter: ITER }; });
  }
  // text -> the locked envelope. "lock" comes first so a file can be told apart by its first bytes.
  function lock(k, text, meta) {
    var iv = rand(12);
    return aes(unb64(k.key), 'encrypt').then(function (key) {
      return C().subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(text));
    }).then(function (ct) {
      var env = { lock: 'AES-GCM', app: 'lifeplanner', v: 2 };
      if (meta) Object.keys(meta).forEach(function (m) { env[m] = meta[m]; });
      env.kdf = { name: 'PBKDF2-SHA256', iter: k.iter, salt: k.salt };
      env.iv = b64(iv);
      env.data = b64(new Uint8Array(ct));
      return env;
    });
  }
  function isLocked(o) { return !!(o && o.lock === 'AES-GCM' && o.data && o.iv && o.kdf && o.kdf.salt); }
  // Fails (rejects) on a wrong key or a changed file: AES-GCM checks both.
  function unlockWithKey(rawB64, env) {
    return aes(unb64(rawB64), 'decrypt').then(function (key) {
      return C().subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, key, unb64(env.data));
    }).then(function (pt) { return new TextDecoder().decode(pt); });
  }
  function unlock(pw, env) {
    return derive(pw, unb64(env.kdf.salt), env.kdf.iter).then(function (raw) { return unlockWithKey(b64(raw), env); });
  }
  root.BackupLock = { ITER: ITER, available: available, newKey: newKey, lock: lock, isLocked: isLocked, unlock: unlock, unlockWithKey: unlockWithKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BackupLock;
})(typeof window !== 'undefined' ? window : globalThis);

(function () {
  'use strict';
  var L = typeof window !== 'undefined' && window.LP;
  if (!L) return;
  var esc = L.esc, H = L.HOOKS, A = L.ACTIONS, toast = L.toast, B = window.BackupLock;
  var KEY = 'lifeplanner.backupkey';

  function NP() {
    var C = window.Capacitor;
    return C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.LifeNative ? C.Plugins.LifeNative : null;
  }
  function F() { var f = L.lifeData(); f.backup = f.backup || { auto: true, last: null }; return f.backup; }
  function stored() { try { var k = JSON.parse(localStorage.getItem(KEY)); return k && k.key && k.salt ? k : null; } catch (e) { return null; } }
  function store(k) { try { localStorage.setItem(KEY, JSON.stringify(k)); return true; } catch (e) { return false; } }
  function daysAgo(k) { return Math.round((L.today() - L.fromKey(k)) / 86400000); }
  function blob() { return JSON.stringify({ app: 'lifeplanner', v: 1, saved: new Date().toISOString(), state: L.st(), photos: L.photos ? L.photos() : [] }); }
  function locked(text) { return B.lock(stored(), text, { saved: new Date().toISOString() }).then(function (env) { return JSON.stringify(env); }); }

  /* ---------------- password sheet ---------------- */
  var after = null;      // what to do once a password is set (save, copy)
  function openPassword(then) {
    after = then || null;
    var had = !!stored();
    L.openSheet('<h3>' + (had ? 'Change backup password' : 'Set a backup password') + '</h3>' +
      '<p class="small">Backups are locked with this password, so nobody who finds the file can read it.</p>' +
      '<label class="field"><span>Password</span><input type="password" id="bk-pw1" autocomplete="new-password" minlength="8"></label>' +
      '<label class="field"><span>Type it again</span><input type="password" id="bk-pw2" autocomplete="new-password" minlength="8"></label>' +
      '<p class="muted small" style="margin-top:8px">At least 8 characters. Keep it somewhere safe: it can’t be recovered, and without it a backup can’t be opened on a new phone.' +
      (had ? ' Backups you saved before keep their old password.' : '') + '</p>' +
      '<div class="row-btns"><button class="btn" data-act="bk-pw-save">Save password</button><button class="btn ghost" data-act="close-sheet">Cancel</button></div>');
  }
  A['bk-pw'] = function () { openPassword(null); };
  A['bk-pw-save'] = function (el) {
    var a = document.getElementById('bk-pw1'), b = document.getElementById('bk-pw2');
    if (!a || !b) return;
    if (a.value.length < 8) { toast('Use at least 8 characters'); return; }
    if (a.value !== b.value) { toast('The two passwords don’t match'); return; }
    if (!B.available()) { toast('Locking isn’t available on this phone'); return; }
    el.disabled = true; el.textContent = 'Locking…';
    B.newKey(a.value).then(function (k) {
      k.set = L.todayKey();
      if (!store(k)) throw new Error('store');
      var next = after; after = null;
      L.closeSheet();
      toast('Backup password saved');
      if (next) next(); else if (NP()) saveFile(true).then(function () { L.render(); }); else L.render();
    }).catch(function () { el.disabled = false; el.textContent = 'Save password'; toast('Could not save the password'); });
  };

  /* ---------------- backup files (Downloads/ZainLife) ---------------- */
  function saveFile(quiet) {
    if (!stored()) { if (!quiet) openPassword(function () { saveFile(false); }); return Promise.resolve(); }
    var n = NP(), name = 'ZainLife-backup-' + L.todayKey() + '.json';
    var done = function () { F().last = L.todayKey(); L.save(); if (!quiet) { toast('Saved to Downloads/ZainLife'); L.render(); } };
    return locked(blob()).then(function (data) {
      if (n) return n.saveBackup({ name: name, data: data }).then(done);
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      done();
    }).catch(function (e) { if (!quiet) toast('Could not save the backup: ' + (e && e.message || 'error')); });
  }
  // Runs when the app opens: one locked file a week. With no password yet, nothing is written.
  function autoBackup() {
    var b = F();
    if (!NP() || !b.auto || !L.st().profile || !stored()) return;
    if (b.last && daysAgo(b.last) < 7) return;
    saveFile(true);
  }
  // Older versions wrote unlocked files. The app can remove the ones it made since it was installed.
  A['bk-clean'] = function (el) {
    var n = NP();
    if (!n || !n.cleanBackups) { toast('Works in the installed app'); return; }
    if (!L.armed(el, 'Tap again to remove')) return;
    n.cleanBackups().then(function (r) {
      var c = (r && r.deleted) || 0;
      toast(c ? 'Unlocked backups removed: ' + c : 'No unlocked backups found');
    }).catch(function () { toast('Could not remove them. Delete them in the Files app.'); });
  };

  /* ---------------- copy as text (clipboard) ---------------- */
  function copyText() {
    if (!stored()) { openPassword(copyText); return; }
    var bk = document.getElementById('bk');
    locked(JSON.stringify(L.st())).then(function (txt) {
      if (bk) bk.value = txt;
      var done = function () { toast('Locked backup copied. Paste it somewhere safe.'); };
      var fallback = function () { if (bk) { bk.focus(); bk.select(); } toast('Select all and copy the text below'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, fallback); else fallback();
    }).catch(function () { toast('Could not lock the backup'); });
  }
  A['export'] = copyText;

  /* ---------------- restore (file or pasted text) ---------------- */
  var pending = null, lockedEnv = null;
  // Old unlocked backups are a backup file {state, photos} or the bare state.
  function unpack(o) {
    var st = o && o.state ? o.state : o;
    if (!st || !st.templates || !st.settings) return null;
    return { state: st, photos: o.photos || null, saved: o.saved };
  }
  function confirmRestore(p, wasLocked) {
    pending = p;
    L.openSheet('<h3>Restore this backup?</h3><p class="small">' + (p.saved ? 'Saved ' + esc(new Date(p.saved).toLocaleString()) + '. ' : '') + 'It replaces everything in the app now.</p>' +
      (wasLocked ? '' : '<p class="muted small" style="margin-top:8px">This backup isn’t locked. Once it’s restored, delete the file so nobody else can read it.</p>') +
      '<div class="row-btns"><button class="btn warn" data-act="bk-restore">Replace and restore</button><button class="btn ghost" data-act="close-sheet">Cancel</button></div>');
  }
  function opened(text, env) {
    var o;
    try { o = JSON.parse(text); } catch (e) { toast('That is not a Zain Life backup'); return; }
    var p = unpack(o);
    if (!p) { toast('That is not a Zain Life backup'); return; }
    if (!p.saved && env) p.saved = env.saved;
    confirmRestore(p, !!env);
  }
  function askPassword(env) {
    lockedEnv = env;
    L.openSheet('<h3>This backup is locked</h3><p class="small">Type the backup password it was saved with.</p>' +
      '<label class="field"><span>Password</span><input type="password" id="bk-open-pw" autocomplete="current-password"></label>' +
      '<div class="row-btns"><button class="btn" data-act="bk-unlock">Open backup</button><button class="btn ghost" data-act="close-sheet">Cancel</button></div>');
  }
  A['bk-unlock'] = function (el) {
    var i = document.getElementById('bk-open-pw'), env = lockedEnv;
    if (!i || !env) return;
    if (!i.value) { toast('Type the password'); return; }
    el.disabled = true; el.textContent = 'Opening…';
    B.unlock(i.value, env).then(function (txt) { lockedEnv = null; opened(txt, env); })
      .catch(function () { el.disabled = false; el.textContent = 'Open backup'; toast('Wrong password'); });
  };
  function restoreText(raw) {
    var o;
    try { o = JSON.parse(raw); } catch (e) { toast('That is not a Zain Life backup'); return; }
    if (!B.isLocked(o)) { opened(raw, null); return; }
    if (!B.available()) { toast('Locked backups can’t be opened on this phone'); return; }
    // Saved on this phone with the current password: opens without asking.
    var k = stored();
    if (k && k.salt === o.kdf.salt) B.unlockWithKey(k.key, o).then(function (t) { opened(t, o); }).catch(function () { askPassword(o); });
    else askPassword(o);
  }
  A['import'] = function () {
    var bk = document.getElementById('bk'), raw = bk ? bk.value.trim() : '';
    if (!raw) { toast('Paste a backup into the box first'); return; }
    restoreText(raw);
  };
  document.addEventListener('change', function (e) {
    if (e.target.id === 'bk-auto') { F().auto = e.target.checked; L.save(); if (e.target.checked) { if (stored()) saveFile(true); else openPassword(null); } return; }
    if (e.target.id !== 'bk-file' || !e.target.files || !e.target.files[0]) return;
    var rd = new FileReader();
    rd.onload = function () { restoreText(String(rd.result)); };
    rd.readAsText(e.target.files[0]);
    e.target.value = '';
  });
  A['bk-restore'] = function () {
    if (!pending) return;
    var s = L.normalize(pending.state);
    if (!s.profile) s.profile = { name: '', goals: [], done: true, legacy: true };
    L.setState(s);
    if (pending.photos && L.savePhotos) L.savePhotos(pending.photos);
    pending = null;
    L.save(); L.closeSheet(); L.applyTheme(); L.render(); L.queueReschedule(); toast('Backup restored');
  };
  A['bk-save'] = function () { saveFile(false); };

  /* ---------------- Settings › General ---------------- */
  H.settings.push(function (group) {
    if (group !== 'general') return '';
    var b = F(), native = !!NP(), k = stored();
    var lockRow = k ?
      '<div class="setrow"><span><span class="st">Backup password</span><br><span class="sd">Every backup is locked with it</span></span><button class="btn ghost" data-act="bk-pw">Change</button></div>' :
      '<div class="warnbox" style="margin-bottom:12px"><b>Set a backup password.</b> Backups hold your money, health and people notes, so they are locked. Weekly backups start once a password is set.' +
        '<div class="row-btns"><button class="btn" data-act="bk-pw">Set a password</button></div></div>';
    return '<section><h2>Backup</h2><div class="card">' + lockRow +
      '<label class="setrow"><span><span class="st">Weekly backup file</span><br><span class="sd">' + (native ? 'Saved to Downloads/ZainLife. Survives uninstalling the app.' : 'Works in the installed app') + '</span></span>' +
      '<span class="switch"><input type="checkbox" id="bk-auto"' + (b.auto ? ' checked' : '') + (native ? '' : ' disabled') + '><span></span></span></label>' +
      '<p class="muted small">' + (b.last ? 'Last backup: ' + esc(L.shortDate(b.last)) : 'No backup file yet.') + '</p>' +
      '<div class="row-btns"><button class="btn" data-act="bk-save">Save a backup now</button><label class="btn ghost filebtn">Restore from file<input type="file" accept="application/json,.json,text/plain" id="bk-file" hidden></label></div>' +
      (native && k ? '<div class="setrow" style="margin-top:12px"><span><span class="st">Old unlocked backups</span><br><span class="sd">Files saved before backups were locked</span></span><button class="btn ghost" data-act="bk-clean">Remove</button></div>' : '') +
      '<p class="flabel" style="margin-top:16px">As text</p>' +
      '<div class="row-btns" style="margin-top:0"><button class="btn ghost" data-act="export">Copy backup</button><button class="btn ghost" data-act="import">Restore from backup</button></div>' +
      '<textarea id="bk" placeholder="Your locked backup text appears here. To restore, paste a backup here and tap Restore." style="margin-top:12px;font-size:.8rem"></textarea>' +
      '</div></section>';
  });

  // Weekly backups were on before passwords existed: say once, on the Dashboard, that they now need one.
  H.dashTop.push(function () {
    var b = F();
    if (!NP() || !b.auto || stored() || b.nudged) return '';
    return '<section><div class="card"><b>Lock your backups</b><p class="muted small" style="margin-top:4px">Weekly backup files now need a password, so nobody else can read them. Until you set one, no new backup is saved.</p>' +
      '<div class="row-btns"><button class="btn" data-act="bk-pw">Set a password</button><button class="btn ghost" data-act="bk-nudge-off">Later</button></div></div></section>';
  });
  A['bk-nudge-off'] = function () { F().nudged = true; L.save(); L.render(); };

  H.resume.push(autoBackup);
  document.addEventListener('DOMContentLoaded', function () { setTimeout(autoBackup, 2600); });

  var AR = {
    'Set a backup password': 'عيّن كلمة مرور للنسخ الاحتياطي', 'Change backup password': 'غيّر كلمة مرور النسخ الاحتياطي',
    'Backups are locked with this password, so nobody who finds the file can read it.': 'تُقفل النسخ الاحتياطية بكلمة المرور هذه، فلا يستطيع من يجد الملف قراءته.',
    'Password': 'كلمة المرور', 'Type it again': 'اكتبها مرة أخرى',
    'At least 8 characters. Keep it somewhere safe: it can’t be recovered, and without it a backup can’t be opened on a new phone.': '8 أحرف على الأقل. احفظها في مكان آمن: لا يمكن استرجاعها، وبدونها لا يمكن فتح النسخة على هاتف جديد.',
    'Backups you saved before keep their old password.': 'النسخ التي حفظتها سابقًا تبقى بكلمة مرورها القديمة.',
    'Save password': 'احفظ كلمة المرور', 'Locking…': 'جارٍ القفل…', 'Use at least 8 characters': 'استخدم 8 أحرف على الأقل',
    'The two passwords don’t match': 'كلمتا المرور غير متطابقتين', 'Locking isn’t available on this phone': 'القفل غير متاح على هذا الهاتف',
    'Backup password saved': 'تم حفظ كلمة المرور', 'Could not save the password': 'تعذّر حفظ كلمة المرور',
    'Tap again to remove': 'اضغط مجددًا للحذف', 'Unlocked backups removed:': 'النسخ غير المقفلة المحذوفة:', 'No unlocked backups found': 'لا توجد نسخ غير مقفلة',
    'Could not remove them. Delete them in the Files app.': 'تعذّر حذفها. احذفها من تطبيق الملفات.',
    'Locked backup copied. Paste it somewhere safe.': 'تم نسخ النسخة المقفلة. الصقها في مكان آمن.', 'Could not lock the backup': 'تعذّر قفل النسخة',
    'Select all and copy the text below': 'حدّد الكل وانسخ النص أدناه',
    'This backup isn’t locked. Once it’s restored, delete the file so nobody else can read it.': 'هذه النسخة غير مقفلة. بعد استعادتها احذف الملف حتى لا يقرأه أحد.',
    'This backup is locked': 'هذه النسخة مقفلة', 'Type the backup password it was saved with.': 'اكتب كلمة المرور التي حُفظت بها النسخة.',
    'Open backup': 'افتح النسخة', 'Opening…': 'جارٍ الفتح…', 'Type the password': 'اكتب كلمة المرور', 'Wrong password': 'كلمة المرور غير صحيحة',
    'Locked backups can’t be opened on this phone': 'لا يمكن فتح النسخ المقفلة على هذا الهاتف',
    'Backup password': 'كلمة مرور النسخ', 'Every backup is locked with it': 'كل نسخة احتياطية تُقفل بها', 'Change': 'تغيير',
    'Set a backup password.': 'عيّن كلمة مرور للنسخ.',
    'Backups hold your money, health and people notes, so they are locked. Weekly backups start once a password is set.': 'تحوي النسخ بيانات مالك وصحتك وملاحظاتك عن الناس، لذلك تُقفل. تبدأ النسخ الأسبوعية بعد تعيين كلمة المرور.',
    'Set a password': 'عيّن كلمة مرور', 'Backup': 'النسخ الاحتياطي', 'Old unlocked backups': 'نسخ قديمة غير مقفلة',
    'Files saved before backups were locked': 'ملفات حُفظت قبل قفل النسخ', 'Remove': 'حذف', 'As text': 'كنص',
    'Your locked backup text appears here. To restore, paste a backup here and tap Restore.': 'يظهر نص نسختك المقفلة هنا. للاستعادة، الصق نسخة هنا واضغط استعادة.',
    'Lock your backups': 'اقفل نسخك الاحتياطية',
    'Weekly backup files now need a password, so nobody else can read them. Until you set one, no new backup is saved.': 'ملفات النسخ الأسبوعية تحتاج الآن كلمة مرور حتى لا يقرأها غيرك. لن تُحفظ نسخة جديدة حتى تعيّنها.',
    'Later': 'لاحقًا'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
