/* Password vault (MyLifePlanner only: the Zain Life build drops this file, and BRAND.features.vault gates it).
   Usernames and passwords, kept on this phone only. NEEDS AN INDEPENDENT SECURITY REVIEW before anyone
   else relies on it.

   Design
   - A random 256-bit data key (DEK) encrypts the list with AES-256-GCM (Web Crypto, the browser's own
     implementation: nothing hand-rolled). A fresh 96-bit IV on every save.
   - The master password never leaves memory: PBKDF2-SHA256 (600,000 rounds, 16-byte salt) turns it into a
     key that wraps the DEK (AES-GCM). Changing the password re-wraps the DEK; the list is not re-encrypted.
   - Fingerprint/face unlock (optional): the DEK is also wrapped by an Android Keystore key that only works
     after a strong biometric check (VaultPlugin.java). A new fingerprint on the phone invalidates it.
   - The encrypted vault lives in a file in the app's no-backup folder (VaultPlugin.load/store), never in
     the app state: not in backup files, not in "Copy backup", not in Android's cloud backup.
   - Locks when you leave the Passwords page, after 3 minutes without a tap, and 30 seconds after the app
     goes to the background. The DEK and the list are dropped from memory on lock (best effort in JS).
   - While open: FLAG_SECURE (no screenshots, blank in Recents). Copied passwords are marked sensitive and
     cleared from the clipboard after 30 seconds. No autofill service, no network, no cloud.
   - 5 wrong passwords in a row: a growing wait (30 s doubling, up to 15 min), kept across restarts.
   - Export: the encrypted vault as a file (needs the master password to open). Import merges into the
     open vault. There is no recovery: a forgotten master password means the vault is gone.
   Data (inside the encryption): {items: [{id, title, user, pass, url, note, updated}]}. */
(function (root) {
  'use strict';
  var ITER = 600000, AAD_KEY = 'lp-vault-key-v1', AAD_DATA = 'lp-vault-data-v1';
  function C() { return root.crypto; }
  function enc(s) { return new TextEncoder().encode(s); }
  function b64(u8) { var s = '', CH = 0x8000; for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH)); return root.btoa(s); }
  function unb64(s) { var b = root.atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function rand(n) { var a = new Uint8Array(n); C().getRandomValues(a); return a; }
  function kek(pw, salt, iter) {
    var S = C().subtle;
    return S.importKey('raw', enc(pw), 'PBKDF2', false, ['deriveKey']).then(function (k) {
      return S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iter }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }
  function aesKey(raw) { return C().subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }
  function seal(key, bytes, aad) {
    var iv = rand(12);
    return C().subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: enc(aad) }, key, bytes).then(function (ct) { return { iv: b64(iv), ct: b64(new Uint8Array(ct)) }; });
  }
  function open(key, box, aad) {
    return C().subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: enc(aad) }, key, unb64(box.ct)).then(function (pt) { return new Uint8Array(pt); });
  }
  function wrapWithPassword(dek, pw) {
    var salt = rand(16);
    return kek(pw, salt, ITER).then(function (k) { return seal(k, dek, AAD_KEY); })
      .then(function (box) { return { kdf: { name: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt) }, wrapPw: box }; });
  }
  function isVault(o) { return !!(o && o.app === 'lifeplanner-vault' && o.kdf && o.kdf.salt && o.wrapPw && o.data); }
  // New vault: {blob, dek}
  function create(pw) {
    var dek = rand(32);
    return wrapWithPassword(dek, pw).then(function (w) {
      var blob = { app: 'lifeplanner-vault', v: 1, kdf: w.kdf, wrapPw: w.wrapPw, wrapBio: null, data: null };
      return write(blob, dek, []).then(function (b) { return { blob: b, dek: dek }; });
    });
  }
  // Master password -> DEK (rejects on a wrong password: AES-GCM authenticates).
  function unlock(blob, pw) {
    var iter = +blob.kdf.iter;
    if (!(iter >= 100000)) return Promise.reject(new Error('weak kdf'));    // refuse a tampered file with few rounds
    return kek(pw, unb64(blob.kdf.salt), iter).then(function (k) { return open(k, blob.wrapPw, AAD_KEY); });
  }
  function read(blob, dek) {
    return aesKey(dek).then(function (k) { return open(k, blob.data, AAD_DATA); })
      .then(function (pt) { var o = JSON.parse(new TextDecoder().decode(pt)); return Array.isArray(o.items) ? o.items : []; });
  }
  function write(blob, dek, items) {
    return aesKey(dek).then(function (k) { return seal(k, enc(JSON.stringify({ items: items })), AAD_DATA); })
      .then(function (box) { var b = Object.assign({}, blob); b.data = box; b.saved = new Date().toISOString(); return b; });
  }
  function rewrap(blob, dek, pw) {
    return wrapWithPassword(dek, pw).then(function (w) { var b = Object.assign({}, blob); b.kdf = w.kdf; b.wrapPw = w.wrapPw; return b; });
  }
  // Uniform random password (rejection sampling, no modulo bias).
  var SETS = { lower: 'abcdefghijkmnopqrstuvwxyz', upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ', digits: '23456789', symbols: '!@#$%^&*-_=+?' };
  function generate(len, symbols) {
    var pool = SETS.lower + SETS.upper + SETS.digits + (symbols ? SETS.symbols : ''), need = [SETS.lower, SETS.upper, SETS.digits].concat(symbols ? [SETS.symbols] : []);
    function pick(set) { var lim = 256 - (256 % set.length), b; do { b = rand(1)[0]; } while (b >= lim); return set.charAt(b % set.length); }
    for (var tries = 0; tries < 50; tries++) {
      var out = ''; for (var i = 0; i < len; i++) out += pick(pool);
      if (need.every(function (s) { return out.split('').some(function (ch) { return s.indexOf(ch) >= 0; }); })) return out;
    }
    return out;
  }
  function strength(pw) {
    pw = String(pw || '');
    var pool = 0;
    if (/[a-z]/.test(pw)) pool += 26; if (/[A-Z]/.test(pw)) pool += 26; if (/\d/.test(pw)) pool += 10; if (/[^A-Za-z0-9]/.test(pw)) pool += 30;
    var bits = Math.round(pw.length * Math.log(Math.max(pool, 1)) / Math.LN2);
    if (/^(.)\1+$/.test(pw) || /password|123456|qwerty/i.test(pw)) bits = Math.min(bits, 20);
    return { bits: bits, label: bits < 45 ? 'Weak' : bits < 70 ? 'Fair' : 'Strong' };
  }
  root.VaultCore = { ITER: ITER, create: create, unlock: unlock, read: read, write: write, rewrap: rewrap, isVault: isVault, generate: generate, strength: strength, b64: b64, unb64: unb64 };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.VaultCore;
})(typeof window !== 'undefined' ? window : globalThis);

(function () {
  'use strict';
  var L = typeof window !== 'undefined' && window.LP;
  if (!L || !(window.BRAND && window.BRAND.features && window.BRAND.features.vault)) return;
  var esc = L.esc, A = L.ACTIONS, toast = L.toast, V = window.VaultCore;
  var LS = 'lifeplanner.vault', TRIES = 'lifeplanner.vault.tries';
  var IDLE_MS = 3 * 60000, BG_MS = 30000, CLIP_MS = 30000, MIN_PW = 10;   // the texts say 10, 3 minutes, 30 seconds

  var blob = null, loaded = false, S = null;          // S = open session {dek, items}
  var q = '', busy = false, lastTap = Date.now(), hiddenAt = 0, editId = null, shown = {};

  function NP() {
    var C = window.Capacitor;
    return C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.Vault ? C.Plugins.Vault : null;
  }
  /* ---------------- storage (native no-backup file; browser preview: localStorage) ---------------- */
  function loadBlob() {
    var n = NP();
    var p = n ? n.load().then(function (r) { return r && r.data ? JSON.parse(r.data) : null; }) :
      Promise.resolve((function () { try { return JSON.parse(localStorage.getItem(LS)); } catch (e) { return null; } })());
    return p.then(function (b) { blob = V.isVault(b) ? b : null; loaded = true; }).catch(function () { loaded = true; });
  }
  function storeBlob(b) {
    var n = NP(), data = JSON.stringify(b);
    return (n ? n.store({ data: data }) : Promise.resolve(localStorage.setItem(LS, data))).then(function () { blob = b; });
  }
  function removeBlob() { var n = NP(); blob = null; return n ? n.remove() : Promise.resolve(localStorage.removeItem(LS)); }

  /* ---------------- session ---------------- */
  var secureOn = null;
  function setSecure(on) { if (secureOn === on) return; secureOn = on; var n = NP(); if (n) n.secure({ on: on }).catch(function () {}); }
  function tr(x) { return window.I18N && I18N.str ? I18N.str(x) : x; }
  function lock(why) {
    if (!S) return;
    if (S.dek && S.dek.fill) S.dek.fill(0);
    S = null; shown = {}; editId = null;
    if (L.sheetOpen() && document.querySelector('#sheet-root .vt-sheet')) L.closeSheet();
    if (why) toast(why);
    if (L.tab() === 'vault') L.render();
  }
  function opened(dek) {
    return V.read(blob, dek).then(function (items) { S = { dek: dek, items: items }; lastTap = Date.now(); tries(0); checkBio(); L.render(); });
  }
  // Whether the phone has a strong biometric set up (asked again on each unlock: it can change).
  function checkBio() {
    var n = NP();
    if (n) n.bioStatus().then(function (r) { var was = bioState.available; bioState = r || bioState; if (S && was !== bioState.available && L.tab() === 'vault') L.render(); }).catch(function () {});
  }
  function persist() {
    if (!S) return Promise.reject(new Error('locked'));
    return V.write(blob, S.dek, S.items).then(storeBlob).catch(function (e) { toast('Could not save the vault'); throw e; });
  }
  // Auto-lock: away from the page, idle, or in the background too long.
  setInterval(function () {
    if (L.tab() !== 'vault') { setSecure(false); if (S) lock(); return; }
    if (S && Date.now() - lastTap > IDLE_MS) lock('Locked after 3 minutes without use');
  }, 2000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (S && hiddenAt && Date.now() - hiddenAt > BG_MS) lock('Vault locked');
    hiddenAt = 0;
  });
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { lastTap = Date.now(); }, true); });

  /* ---------------- wrong-password throttle ---------------- */
  function tries(n) {
    if (n === 0) { try { localStorage.removeItem(TRIES); } catch (e) {} return; }
    var t; try { t = JSON.parse(localStorage.getItem(TRIES)) || { n: 0, until: 0 }; } catch (e) { t = { n: 0, until: 0 }; }
    if (n === undefined) return t;
    t.n++;
    if (t.n >= 5) t.until = Date.now() + Math.min(15 * 60000, 30000 * Math.pow(2, t.n - 5));
    try { localStorage.setItem(TRIES, JSON.stringify(t)); } catch (e) {}
    return t;
  }
  function waitLeft() { var t = tries(); return t && t.until > Date.now() ? Math.ceil((t.until - Date.now()) / 1000) : 0; }

  /* ---------------- page ---------------- */
  function intro() {
    return '<div class="card vt-hero"><div class="vt-lock">' + lockIcon() + '</div><h2 style="margin:8px 0 4px">Your passwords, on this phone only</h2>' +
      '<p class="muted small">Encrypted with a master password only you know. Never sent anywhere, not in backups, not in the cloud.</p>' +
      '<div class="row-btns" style="justify-content:center"><button class="btn" data-act="vt-new">Create vault</button>' +
      '<label class="btn ghost filebtn">Restore exported vault<input type="file" accept="application/json,.json" id="vt-file" hidden></label></div></div>' +
      '<div class="card" style="margin-top:12px"><p class="flabel" style="margin-top:0">Before you start</p><ul class="vt-facts">' +
      '<li>There is no password reset. Forget the master password and the vault can’t be opened by anyone, including you.</li>' +
      '<li>The vault isn’t in your backup files. Use Export in the vault to keep an encrypted copy.</li>' +
      '<li>It isn’t an autofill service: you copy a password and paste it.</li></ul></div>';
  }
  function lockedView() {
    var w = waitLeft(), bio = !!(blob.wrapBio && NP());
    return '<div class="card vt-hero"><div class="vt-lock">' + lockIcon() + '</div><h2 style="margin:8px 0 12px">Vault locked</h2>' +
      (w ? '<p class="warn-t small">Too many wrong passwords. Try again in ' + w + ' s.</p>' : '') +
      '<label class="field"><span>Master password</span><input type="password" id="vt-pw" autocomplete="current-password"' + (w ? ' disabled' : '') + '></label>' +
      '<div class="row-btns" style="justify-content:center"><button class="btn" data-act="vt-unlock"' + (w || busy ? ' disabled' : '') + '>' + (busy ? 'Unlocking…' : 'Unlock') + '</button>' +
      (bio ? '<button class="btn ghost" data-act="vt-bio">Use fingerprint</button>' : '') + '</div></div>' +
      '<p class="muted small" style="text-align:center;margin-top:12px">Forgot it? <button class="linkbtn" data-act="vt-forgot">Delete the vault and start again</button></p>';
  }
  function itemRow(x) {
    return '<li><button class="vt-item" data-act="vt-open" data-id="' + esc(x.id) + '"><span class="vt-av">' + esc((x.title || '?').trim().charAt(0).toUpperCase()) + '</span>' +
      '<span class="ln"><b class="notr">' + esc(x.title || 'Untitled') + '</b><span class="notr">' + esc(x.user || '') + '</span></span></button>' +
      '<button class="btn ghost vt-cp" data-act="vt-copy" data-id="' + esc(x.id) + '" data-f="pass">Copy</button></li>';
  }
  function openView() {
    var items = S.items.slice().sort(function (a, b) { return String(a.title).localeCompare(String(b.title)); });
    var low = q.trim().toLowerCase();
    var shownItems = low ? items.filter(function (x) { return [x.title, x.user, x.url].join(' ').toLowerCase().indexOf(low) >= 0; }) : items;
    var reused = reuseMap(), weak = S.items.filter(function (x) { return x.pass && V.strength(x.pass).label === 'Weak'; }).length;
    var dup = Object.keys(reused).filter(function (k) { return reused[k] > 1; }).length;
    return '<div class="vt-bar"><input type="text" inputmode="search" id="vt-q" placeholder="Search" value="' + esc(q) + '" autocomplete="off"><button class="btn" data-act="vt-add">Add</button><button class="btn ghost" data-act="vt-lock" aria-label="Lock now">' + lockIcon(16) + '</button></div>' +
      ((weak || dup) ? '<div class="warnbox" style="margin-top:12px">' + (weak ? '<span>Weak passwords:</span> ' + weak : '') + (weak && dup ? ' · ' : '') + (dup ? '<span>Reused passwords:</span> ' + dup : '') + '<br><span>Open a login to change it.</span></div>' : '') +
      '<div class="card" style="margin-top:12px">' + (shownItems.length ? '<ul class="loglist vt-list">' + shownItems.map(itemRow).join('') + '</ul>' :
        '<p class="muted small">' + (S.items.length ? 'No match.' : 'No passwords yet. Tap Add to save your first login.') + '</p>') + '</div>' +
      '<section><h2>Vault settings</h2><div class="card">' + bioRow() +
      '<div class="setrow"><span><span class="st">Master password</span><br><span class="sd">Change it any time</span></span><button class="btn ghost" data-act="vt-chpw">Change</button></div>' +
      '<div class="setrow"><span><span class="st">Export</span><br><span class="sd">An encrypted file. Opens only with the master password.</span></span><button class="btn ghost" data-act="vt-export">Export</button></div>' +
      '<div class="setrow"><span><span class="st">Import</span><br><span class="sd">Adds logins from an exported vault</span></span><label class="btn ghost filebtn">Import<input type="file" accept="application/json,.json" id="vt-file" hidden></label></div>' +
      '<div class="setrow"><span><span class="st">Delete vault</span><br><span class="sd">Removes every saved password from this phone</span></span><button class="btn warn" data-act="vt-delete">Delete</button></div>' +
      '<p class="muted small" style="margin-top:8px">Locks when you leave this page, after 3 minutes without use, and 30 seconds after you switch apps. Copied passwords are cleared from the clipboard after 30 seconds.</p></div></section>';
  }
  var bioState = { available: false };
  function bioRow() {
    if (!NP() || !bioState.available) return '';
    return '<label class="setrow"><span><span class="st">Unlock with fingerprint</span><br><span class="sd">Turns off by itself if a new fingerprint is added to the phone</span></span>' +
      '<span class="switch"><input type="checkbox" id="vt-bio-on"' + (blob.wrapBio ? ' checked' : '') + '><span></span></span></label>';
  }
  function renderVault() {
    setSecure(true);
    if (!loaded) { loadBlob().then(function () { if (L.tab() === 'vault') L.render(); }); return '<div class="card"><p class="muted small">Opening…</p></div>'; }
    if (!blob) return intro();
    if (!S) return lockedView();
    return openView();
  }
  L.TABS.vault = ['Passwords', renderVault];
  function lockIcon(sz) {
    return '<svg viewBox="0 0 24 24" width="' + (sz || 34) + '" height="' + (sz || 34) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.4"/></svg>';
  }
  // Drawer entry, after Life.
  function addDrawer() {
    var life = document.querySelector('#drawer [data-tab="life"]');
    if (!life || document.querySelector('#drawer [data-tab="vault"]')) return;
    var b = document.createElement('button');
    b.setAttribute('data-tab', 'vault'); b.setAttribute('aria-label', 'Passwords');
    b.innerHTML = lockIcon(22).replace('width="22" height="22" ', '') + '<span>Passwords</span>';
    life.parentNode.insertBefore(b, life.nextSibling);
  }
  if (document.readyState !== 'loading') addDrawer(); else document.addEventListener('DOMContentLoaded', addDrawer);

  /* ---------------- create / unlock ---------------- */
  function pwSheet(title, intro, act) {
    L.openSheet('<div class="vt-sheet"><h3>' + title + '</h3><p class="small">' + intro + '</p>' +
      '<label class="field"><span>Master password</span><input type="password" id="vt-n1" autocomplete="new-password"></label>' +
      '<label class="field"><span>Type it again</span><input type="password" id="vt-n2" autocomplete="new-password"></label>' +
      '<p class="muted small" id="vt-meter">At least 10 characters. A few unrelated words work well, e.g. “olive camel river 7”.</p>' +
      '<div class="row-btns"><button class="btn" data-act="' + act + '">Save</button><button class="btn ghost" data-act="close-sheet">Cancel</button></div></div>');
  }
  function readNew() {
    var a = document.getElementById('vt-n1'), b = document.getElementById('vt-n2');
    if (!a || !b) return null;
    if (a.value.length < MIN_PW) { toast('Use at least 10 characters'); return null; }
    if (a.value !== b.value) { toast('The two passwords don’t match'); return null; }
    if (V.strength(a.value).label === 'Weak') { toast('Too easy to guess. Make it longer.'); return null; }
    return a.value;
  }
  A['vt-new'] = function () { pwSheet('Create your vault', 'The master password unlocks every password in the vault. It can’t be recovered, so write it down and keep it somewhere safe.', 'vt-create'); };
  A['vt-create'] = function (el) {
    var pw = readNew(); if (!pw) return;
    el.disabled = true; el.textContent = 'Creating…';
    V.create(pw).then(function (r) { return storeBlob(r.blob).then(function () { L.closeSheet(); toast('Vault created'); return opened(r.dek); }); })
      .catch(function () { el.disabled = false; el.textContent = 'Save'; toast('Could not create the vault'); });
  };
  A['vt-unlock'] = function () {
    var i = document.getElementById('vt-pw');
    if (!i || !i.value || busy || waitLeft()) return;
    var pw = i.value; busy = true; L.render();
    V.unlock(blob, pw).then(opened).catch(function () { var t = tries(1); toast(t.n >= 5 ? 'Wrong password. Wait before trying again.' : 'Wrong password'); })
      .then(function () { busy = false; if (L.tab() === 'vault') L.render(); });
  };
  A['vt-bio'] = function () {
    var n = NP(); if (!n || !blob.wrapBio) return;
    n.bioUnlock({ iv: blob.wrapBio.iv, ct: blob.wrapBio.ct, title: tr('Unlock passwords'), cancel: tr('Use password') })
      .then(function (r) { return opened(V.unb64(r.secret)); })
      .catch(function (e) {
        if (e && e.code === 'invalidated') {
          var b = Object.assign({}, blob); b.wrapBio = null; storeBlob(b);
          toast('Fingerprints changed on this phone. Use the master password, then turn fingerprint unlock on again.');
          L.render();
        }
      });
  };
  A['vt-lock'] = function () { lock('Vault locked'); };
  A['vt-forgot'] = function () {
    L.openSheet('<div class="vt-sheet"><h3>Delete the vault?</h3><p class="small">Without the master password the saved passwords can’t be opened. Deleting the vault removes them for good and lets you create a new one.</p>' +
      '<div class="row-btns"><button class="btn ghost" data-act="close-sheet">Cancel</button><button class="btn warn" data-act="vt-wipe">Delete for good</button></div></div>');
  };
  A['vt-delete'] = A['vt-forgot'];
  A['vt-wipe'] = function (el) {
    if (!L.armed(el, 'Tap again: this can’t be undone')) return;
    removeBlob().then(function () { S = null; tries(0); L.closeSheet(); L.render(); toast('Vault deleted'); });
  };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'vt-pw') { e.preventDefault(); A['vt-unlock'](); }
  });
  document.addEventListener('input', function (e) {
    var id = e.target && e.target.id;
    if (id === 'vt-q') {
      q = e.target.value;
      var pos = e.target.selectionStart; L.render();
      var again = document.getElementById('vt-q'); if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (er) {} }
    } else if (id === 'vt-n1' || id === 'vt-e-pass') {
      var m = document.getElementById(id === 'vt-n1' ? 'vt-meter' : 'vt-e-meter'), s = V.strength(e.target.value);
      if (m) { m.textContent = tr(s.label); m.className = 'small vt-s-' + s.label.toLowerCase(); }
    }
  });

  /* ---------------- items ---------------- */
  function byId(id) { return S ? S.items.filter(function (x) { return x.id === id; })[0] : null; }
  function reuseMap() { var m = {}; (S ? S.items : []).forEach(function (x) { if (x.pass) m[x.pass] = (m[x.pass] || 0) + 1; }); return m; }
  function copy(text, what) {
    var n = NP();
    if (!text) return;
    (n ? n.copySecret({ text: text, clearMs: CLIP_MS }) : navigator.clipboard.writeText(text).then(function () {
      setTimeout(function () { navigator.clipboard.writeText('').catch(function () {}); }, CLIP_MS);
    })).then(function () { toast(what === 'pass' ? 'Password copied. Clears in 30 seconds.' : 'Copied'); }).catch(function () { toast('Could not copy'); });
  }
  A['vt-copy'] = function (el) { var x = byId(el.getAttribute('data-id')), f = el.getAttribute('data-f'); if (x) copy(x[f], f); };
  function field(label, val, f, id, secret) {
    if (!val) return '';
    return '<div class="vt-f"><span class="flabel">' + label + '</span><div class="vt-fv"><span class="notr' + (secret ? ' vt-mono' : '') + '">' + (secret && !shown[id] ? '••••••••••' : esc(val)) + '</span>' +
      (secret ? '<button class="btn ghost" data-act="vt-show" data-id="' + esc(id) + '">' + (shown[id] ? 'Hide' : 'Show') + '</button>' : '') +
      (f ? '<button class="btn ghost" data-act="vt-copy" data-id="' + esc(id) + '" data-f="' + f + '">Copy</button>' : '') + '</div></div>';
  }
  function detail(x) {
    var s = x.pass ? V.strength(x.pass) : null, reused = x.pass ? reuseMap()[x.pass] : 0;
    L.openSheet('<div class="vt-sheet"><h3 class="notr">' + esc(x.title || 'Untitled') + '</h3>' +
      field('Username', x.user, 'user', x.id, false) + field('Password', x.pass, 'pass', x.id, true) +
      (s ? '<p class="small vt-s-' + s.label.toLowerCase() + '">' + s.label + (reused > 1 ? ' · <span>Also used for another login</span>' : '') + '</p>' : '') +
      (x.url ? '<div class="vt-f"><span class="flabel">Website</span><div class="vt-fv"><span class="notr">' + esc(x.url) + '</span></div></div>' : '') +
      (x.note ? '<div class="vt-f"><span class="flabel">Note</span><p class="notr small" style="margin:4px 0 0;white-space:pre-wrap">' + esc(x.note) + '</p></div>' : '') +
      '<p class="muted small" style="margin-top:10px">Last changed ' + esc(L.shortDate(String(x.updated || '').slice(0, 10) || L.todayKey())) + '</p>' +
      '<div class="row-btns"><button class="btn" data-act="vt-edit" data-id="' + esc(x.id) + '">Edit</button><button class="btn ghost" data-act="close-sheet">Close</button><button class="btn warn" data-act="vt-del" data-id="' + esc(x.id) + '">Delete</button></div></div>');
  }
  A['vt-open'] = function (el) { var x = byId(el.getAttribute('data-id')); if (x) detail(x); };
  A['vt-show'] = function (el) { var id = el.getAttribute('data-id'); shown[id] = !shown[id]; var x = byId(id); if (x) detail(x); };
  function editor(x) {
    editId = x ? x.id : null; x = x || {};
    L.openSheet('<div class="vt-sheet"><h3>' + (editId ? 'Edit login' : 'New login') + '</h3>' +
      '<label class="field"><span>Name</span><input type="text" id="vt-e-title" maxlength="80" placeholder="e.g. Bank, Gmail, Netflix" value="' + esc(x.title || '') + '"></label>' +
      '<label class="field"><span>Username or email</span><input type="text" id="vt-e-user" maxlength="160" autocomplete="off" autocapitalize="off" value="' + esc(x.user || '') + '"></label>' +
      '<label class="field"><span>Password</span><div class="vt-pwrow"><input id="vt-e-pass" type="password" maxlength="256" autocomplete="new-password" value="' + esc(x.pass || '') + '">' +
        '<button type="button" class="btn ghost" data-act="vt-e-show">Show</button></div></label>' +
      '<p class="small" id="vt-e-meter">' + (x.pass ? V.strength(x.pass).label : '') + '</p>' +
      '<div class="row-btns" style="margin-top:0"><button type="button" class="btn ghost" data-act="vt-gen" data-v="20">Generate</button><label class="setrow" style="border:0;padding:0;gap:8px"><span class="small">Symbols</span><span class="switch"><input type="checkbox" id="vt-sym" checked><span></span></span></label></div>' +
      '<label class="field"><span>Website</span><input type="text" id="vt-e-url" maxlength="200" autocapitalize="off" placeholder="optional" value="' + esc(x.url || '') + '"></label>' +
      '<label class="field"><span>Note</span><textarea id="vt-e-note" maxlength="1000" placeholder="Security questions, account number hints… (optional)">' + esc(x.note || '') + '</textarea></label>' +
      '<div class="row-btns"><button class="btn" data-act="vt-save">Save</button><button class="btn ghost" data-act="close-sheet">Cancel</button></div></div>');
  }
  A['vt-add'] = function () { editor(null); };
  A['vt-edit'] = function (el) { var x = byId(el.getAttribute('data-id')); if (x) editor(x); };
  A['vt-e-show'] = function (el) { var i = document.getElementById('vt-e-pass'); if (!i) return; var on = i.type === 'password'; i.type = on ? 'text' : 'password'; el.textContent = tr(on ? 'Hide' : 'Show'); };
  A['vt-gen'] = function () {
    var i = document.getElementById('vt-e-pass'), sym = document.getElementById('vt-sym');
    if (!i) return;
    i.value = V.generate(20, !sym || sym.checked); i.type = 'text';
    i.dispatchEvent(new Event('input', { bubbles: true }));
  };
  A['vt-save'] = function () {
    if (!S) return;
    function v(id) { var e = document.getElementById(id); return e ? e.value : ''; }
    var title = v('vt-e-title').trim(), user = v('vt-e-user').trim(), pass = v('vt-e-pass');
    if (!title) { toast('Give it a name'); return; }
    if (!user && !pass) { toast('Add a username or a password'); return; }
    var now = new Date().toISOString(), x = editId && byId(editId);
    var rec = { title: title, user: user, pass: pass, url: v('vt-e-url').trim(), note: v('vt-e-note').trim(), updated: now };
    if (x) Object.assign(x, rec); else S.items.push(Object.assign({ id: L.uid() }, rec));
    persist().then(function () { editId = null; L.closeSheet(); L.render(); toast('Saved'); });
  };
  A['vt-del'] = function (el) {
    if (!L.armed(el, 'Tap again to delete')) return;
    var id = el.getAttribute('data-id');
    S.items = S.items.filter(function (x) { return x.id !== id; });
    persist().then(function () { L.closeSheet(); L.render(); toast('Deleted'); });
  };

  /* ---------------- settings: master password, fingerprint, export, import ---------------- */
  A['vt-chpw'] = function () { pwSheet('Change master password', 'The vault is re-locked with the new password. Exported files keep the password they were made with.', 'vt-chpw-save'); };
  A['vt-chpw-save'] = function (el) {
    var pw = readNew(); if (!pw || !S) return;
    el.disabled = true; el.textContent = 'Saving…';
    V.rewrap(blob, S.dek, pw).then(storeBlob).then(function () { L.closeSheet(); toast('Master password changed'); })
      .catch(function () { el.disabled = false; el.textContent = 'Save'; toast('Could not change it'); });
  };
  document.addEventListener('change', function (e) {
    if (e.target.id === 'vt-bio-on') {
      var n = NP(); if (!n || !S) return;
      if (!e.target.checked) { n.bioDisable(); var b = Object.assign({}, blob); b.wrapBio = null; storeBlob(b).then(function () { toast('Fingerprint unlock off'); }); return; }
      n.bioEnable({ secret: V.b64(S.dek), title: tr('Turn on fingerprint unlock'), cancel: tr('Cancel') }).then(function (r) {
        var b = Object.assign({}, blob); b.wrapBio = { iv: r.iv, ct: r.ct }; return storeBlob(b);
      }).then(function () { toast('Fingerprint unlock on'); L.render(); }).catch(function () { L.render(); });
      return;
    }
    if (e.target.id !== 'vt-file' || !e.target.files || !e.target.files[0]) return;
    var rd = new FileReader();
    rd.onload = function () {
      var o; try { o = JSON.parse(rd.result); } catch (er) { o = null; }
      if (!V.isVault(o)) { toast('That is not an exported vault'); return; }
      importAsk(o);
    };
    rd.readAsText(e.target.files[0]); e.target.value = '';
  });
  var pendingImport = null;
  function importAsk(o) {
    pendingImport = o;
    L.openSheet('<div class="vt-sheet"><h3>Open exported vault</h3><p class="small">Type the master password the file was exported with.' + (S ? ' Its logins are added to this vault.' : ' It becomes your vault, with that password.') + '</p>' +
      '<label class="field"><span>Master password</span><input type="password" id="vt-imp-pw" autocomplete="current-password"></label>' +
      '<div class="row-btns"><button class="btn" data-act="vt-import">Open file</button><button class="btn ghost" data-act="close-sheet">Cancel</button></div></div>');
  }
  A['vt-import'] = function (el) {
    var i = document.getElementById('vt-imp-pw'), o = pendingImport;
    if (!i || !o || !i.value) return;
    el.disabled = true; el.textContent = 'Opening…';
    V.unlock(o, i.value).then(function (dek) {
      return V.read(o, dek).then(function (items) {
        if (S) {
          var have = {}; S.items.forEach(function (x) { have[x.id] = 1; });
          var add = items.filter(function (x) { return !have[x.id]; });
          S.items = S.items.concat(add);
          return persist().then(function () { L.closeSheet(); L.render(); toast('Logins added: ' + add.length); });
        }
        var b = Object.assign({}, o); b.wrapBio = null;
        return storeBlob(b).then(function () { L.closeSheet(); return opened(dek); }).then(function () { toast('Vault restored'); });
      });
    }).catch(function () { el.disabled = false; el.textContent = tr('Open file'); toast('Wrong password'); })
      .then(function () { pendingImport = null; });
  };
  A['vt-export'] = function () {
    if (!blob) return;
    var b = Object.assign({}, blob); b.wrapBio = null;     // the fingerprint key only works on this phone
    var data = JSON.stringify(b), name = 'ZainLife-vault-' + L.todayKey() + '.json';
    var n = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.LifeNative;
    if (n && NP()) { n.saveBackup({ name: name, data: data }).then(function () { toast('Encrypted vault saved to Downloads/ZainLife'); }).catch(function () { toast('Could not export'); }); return; }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  };

  var AR = {
    'Passwords': 'كلمات المرور', 'Your passwords, on this phone only': 'كلمات مرورك، على هذا الهاتف فقط',
    'Encrypted with a master password only you know. Never sent anywhere, not in backups, not in the cloud.': 'مشفّرة بكلمة مرور رئيسية تعرفها وحدك. لا تُرسل لأي مكان، وليست في النسخ الاحتياطية ولا في السحابة.',
    'Create vault': 'أنشئ الخزنة', 'Restore exported vault': 'استعد خزنة مُصدَّرة', 'Before you start': 'قبل أن تبدأ',
    'There is no password reset. Forget the master password and the vault can’t be opened by anyone, including you.': 'لا توجد استعادة لكلمة المرور. إن نسيت كلمة المرور الرئيسية فلن يستطيع أحد فتح الخزنة، ولا أنت.',
    'The vault isn’t in your backup files. Use Export in the vault to keep an encrypted copy.': 'الخزنة ليست ضمن ملفات النسخ الاحتياطي. استخدم التصدير داخل الخزنة لحفظ نسخة مشفّرة.',
    'It isn’t an autofill service: you copy a password and paste it.': 'ليست خدمة ملء تلقائي: تنسخ كلمة المرور وتلصقها.',
    'Vault locked': 'الخزنة مقفلة', 'Too many wrong passwords. Try again in': 'محاولات خاطئة كثيرة. حاول مجددًا بعد', 'Master password': 'كلمة المرور الرئيسية',
    'Unlock': 'افتح', 'Unlocking…': 'جارٍ الفتح…', 'Use fingerprint': 'استخدم البصمة', 'Forgot it?': 'نسيتها؟', 'Delete the vault and start again': 'احذف الخزنة وابدأ من جديد',
    'Untitled': 'بلا اسم', 'Export': 'تصدير', 'Import': 'استيراد', 'Lock now': 'اقفل الآن', 'Last changed': 'آخر تعديل', 'Open file': 'افتح الملف', 'Also used for another login': 'مستخدمة لحساب آخر أيضًا', 'Use at least 10 characters': 'استخدم 10 أحرف على الأقل', 'At least 10 characters.': '10 أحرف على الأقل.', 'Search': 'بحث', 'Weak passwords:': 'كلمات مرور ضعيفة:', 'Reused passwords:': 'كلمات مرور مكررة:', 'Open a login to change it.': 'افتح الحساب لتغييرها.',
    'No match.': 'لا نتائج.', 'No passwords yet. Tap Add to save your first login.': 'لا كلمات مرور بعد. اضغط إضافة لحفظ أول حساب.',
    'Vault settings': 'إعدادات الخزنة', 'Change it any time': 'غيّرها متى شئت', 
    'An encrypted file. Opens only with the master password.': 'ملف مشفّر. لا يُفتح إلا بكلمة المرور الرئيسية.', 
    'Adds logins from an exported vault': 'يضيف الحسابات من خزنة مُصدَّرة', 'Delete vault': 'احذف الخزنة', 'Removes every saved password from this phone': 'يحذف كل كلمات المرور المحفوظة من هذا الهاتف',
    'Locks when you leave this page, after 3 minutes without use, and 30 seconds after you switch apps. Copied passwords are cleared from the clipboard after 30 seconds.':
      'تُقفل عند مغادرة هذه الصفحة، وبعد 3 دقائق دون استخدام، وبعد 30 ثانية من الانتقال لتطبيق آخر. تُمسح كلمات المرور المنسوخة من الحافظة بعد 30 ثانية.',
    'Unlock with fingerprint': 'افتح بالبصمة', 'Turns off by itself if a new fingerprint is added to the phone': 'يتوقف تلقائيًا إن أُضيفت بصمة جديدة للهاتف',
    'Opening…': 'جارٍ الفتح…', 'Type it again': 'اكتبها مرة أخرى', 
    'A few unrelated words work well, e.g. “olive camel river 7”.': 'بضع كلمات غير مترابطة تفي بالغرض، مثل “زيتون جمل نهر 7”.', 
    'The two passwords don’t match': 'كلمتا المرور غير متطابقتين', 'Too easy to guess. Make it longer.': 'سهلة التخمين. اجعلها أطول.',
    'Create your vault': 'أنشئ خزنتك', 'The master password unlocks every password in the vault. It can’t be recovered, so write it down and keep it somewhere safe.': 'كلمة المرور الرئيسية تفتح كل كلمات المرور في الخزنة. لا يمكن استرجاعها، فاكتبها واحفظها في مكان آمن.',
    'Creating…': 'جارٍ الإنشاء…', 'Vault created': 'تم إنشاء الخزنة', 'Could not create the vault': 'تعذّر إنشاء الخزنة', 'Wrong password': 'كلمة المرور غير صحيحة',
    'Wrong password. Wait before trying again.': 'كلمة مرور خاطئة. انتظر قبل المحاولة مجددًا.', 'Unlock passwords': 'افتح كلمات المرور', 'Use password': 'استخدم كلمة المرور',
    'Fingerprints changed on this phone. Use the master password, then turn fingerprint unlock on again.': 'تغيّرت البصمات على هذا الهاتف. استخدم كلمة المرور الرئيسية ثم فعّل الفتح بالبصمة مجددًا.',
    'Delete the vault?': 'حذف الخزنة؟', 'Without the master password the saved passwords can’t be opened. Deleting the vault removes them for good and lets you create a new one.': 'بدون كلمة المرور الرئيسية لا يمكن فتح كلمات المرور المحفوظة. حذف الخزنة يزيلها نهائيًا ويتيح لك إنشاء خزنة جديدة.',
    'Delete for good': 'احذف نهائيًا', 'Tap again: this can’t be undone': 'اضغط مجددًا: لا يمكن التراجع', 'Vault deleted': 'تم حذف الخزنة',
    'Password copied. Clears in 30 seconds.': 'نُسخت كلمة المرور. تُمسح بعد 30 ثانية.', 'Copied': 'تم النسخ', 'Could not copy': 'تعذّر النسخ',
    'Username': 'اسم المستخدم', 'Password': 'كلمة المرور', 'Hide': 'إخفاء', 'Show': 'إظهار', 'Website': 'الموقع', 
    'Edit': 'تعديل', 'Delete': 'حذف', 'Edit login': 'تعديل الحساب', 'New login': 'حساب جديد', 
    'e.g. Bank, Gmail, Netflix': 'مثلًا: البنك، Gmail، Netflix', 'Username or email': 'اسم المستخدم أو البريد', 'Generate': 'أنشئ', 'Symbols': 'رموز', 
    'Security questions, account number hints… (optional)': 'أسئلة الأمان، تلميحات… (اختياري)', 'Give it a name': 'أعطه اسمًا', 'Add a username or a password': 'أضف اسم مستخدم أو كلمة مرور',
    'Saved': 'تم الحفظ', 'Tap again to delete': 'اضغط مجددًا للحذف', 'Deleted': 'تم الحذف', 'Change master password': 'غيّر كلمة المرور الرئيسية',
    'The vault is re-locked with the new password. Exported files keep the password they were made with.': 'تُقفل الخزنة بكلمة المرور الجديدة. الملفات المُصدَّرة تبقى بكلمة مرورها القديمة.',
    'Saving…': 'جارٍ الحفظ…', 'Master password changed': 'تم تغيير كلمة المرور الرئيسية', 'Could not change it': 'تعذّر التغيير',
    'Fingerprint unlock off': 'أُوقف الفتح بالبصمة', 'Turn on fingerprint unlock': 'فعّل الفتح بالبصمة', 'Fingerprint unlock on': 'فُعّل الفتح بالبصمة',
    'That is not an exported vault': 'هذا ليس ملف خزنة مُصدَّرة', 'Open exported vault': 'افتح خزنة مُصدَّرة', 'Type the master password the file was exported with.': 'اكتب كلمة المرور الرئيسية التي صُدّر بها الملف.',
    'Its logins are added to this vault.': 'ستُضاف حساباته إلى هذه الخزنة.', 'It becomes your vault, with that password.': 'ستصبح خزنتك، بكلمة المرور تلك.', 
    'Logins added:': 'الحسابات المضافة:', 'Vault restored': 'تمت استعادة الخزنة', 'Encrypted vault saved to Downloads/ZainLife': 'حُفظت الخزنة المشفّرة في Downloads/ZainLife', 'Could not export': 'تعذّر التصدير',
    'Locked after 3 minutes without use': 'قُفلت بعد 3 دقائق دون استخدام', 'Could not save the vault': 'تعذّر حفظ الخزنة', 'Weak': 'ضعيفة', 'Fair': 'مقبولة', 'Strong': 'قوية'
  };
  if (window.AR_DICT) Object.keys(AR).forEach(function (k) { if (!window.AR_DICT[k]) window.AR_DICT[k] = AR[k]; });
})();
