// Brands: one codebase, two apps. Checks that the personal app has nothing Zain in it (text, logo,
// swirl mark, step challenge and its GPS, Microsoft work sign-in), that the Zain app is unchanged,
// and that www/brand.js matches brands/zain.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const B = require('../tools/brand.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-test-'));
const read = (dir, f) => fs.readFileSync(path.join(dir, f), 'utf8');

// Every brand builds and has no other brand's text.
for (const id of B.ids()) {
  const dir = path.join(tmp, id);
  B.buildWeb(id, dir);
  assert.deepStrictEqual(B.leaks(id, [dir]), [], id + ' has another brand\'s text');
}

const zain = path.join(tmp, 'zain'), mine = path.join(tmp, 'personal'), P = B.load('personal');
// Zain build: the source as it is, except brand.js.
for (const f of ['app.js', 'ar.js', 'styles.css', 'challenge.js']) assert.strictEqual(read(zain, f), read(path.join(__dirname, '..', 'www'), f), 'zain ' + f + ' changed');
// ...and without the music playlist links (MyLifePlanner only).
assert.strictEqual(read(zain, 'index.html'), read(path.join(__dirname, '..', 'www'), 'index.html').replace('<script src="music.js"></script>\n', ''), 'zain index.html changed');
assert.ok(!fs.existsSync(path.join(zain, 'music.js')), 'music shipped in Zain Life');
assert.ok(!fs.existsSync(path.join(zain, 'brand', 'personal')), 'personal assets in the Zain app');

// Personal build: own name, logo, colours, no challenge.
const html = read(mine, 'index.html');
assert.ok(html.includes('<title>' + P.name + '</title>'));
assert.ok(html.includes('brand/personal/logo.svg') && html.includes('brand/personal/theme.css'));
assert.ok(html.includes(P.mark), 'splash uses the personal mark');
// New icon: the full icon (with its name) on the welcome animation and setup intro; the launcher
// uses the notebook without text on its own background layer, plus a monochrome layer.
assert.ok(fs.existsSync(path.join(mine, 'brand', 'personal', 'icon.png')), 'personal icon.png missing');
assert.ok(/#splash \.sp-swirlwrap \{[^}]*url\("icon\.png"\)/.test(read(mine, 'brand/personal/theme.css')) && /\.ob-hero::before \{[^}]*url\("icon\.png"\)/.test(read(mine, 'brand/personal/theme.css')), 'icon not on splash/intro');
const pres = path.join(__dirname, '..', 'brands', 'personal', 'android', 'res');
for (const n of ['ic_launcher', 'ic_launcher_round']) {
  const x = fs.readFileSync(path.join(pres, 'mipmap-anydpi-v26', n + '.xml'), 'utf8');
  for (const r of ['@drawable/ic_app_bg', '@drawable/ic_app_mark', '@drawable/ic_app_mono']) assert.ok(x.includes(r), n + ' lacks ' + r);
  for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) assert.ok(fs.existsSync(path.join(pres, 'mipmap-' + d, n + '.png')), n + ' ' + d);
}
for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) for (const f of ['ic_app_mark.png', 'ic_app_bg.png']) assert.ok(fs.existsSync(path.join(pres, 'drawable-' + d, f)), f + ' ' + d);
assert.ok(!html.includes('challenge.js') && !fs.existsSync(path.join(mine, 'challenge.js')), 'challenge left in');
assert.ok(!fs.existsSync(path.join(mine, 'brand', 'zain')), 'Zain logo shipped');
assert.ok(read(mine, 'life.js').includes('Downloads/' + P.folder), 'backup folder renamed');
assert.ok(read(mine, 'ar.js').includes(P.nameAr), 'Arabic name');
// Arabic words that merely contain the letters of the short name stay intact ("تخزين" = storage).
const ar = read(path.join(__dirname, '..', 'www'), 'ar.js');
if (ar.includes('تخزين')) assert.ok(read(mine, 'ar.js').includes('تخزين'), 'Arabic word damaged');
// No Microsoft sign-in and no step challenge (code, Arabic text, styles) in the personal app.
for (const f of ['msauth.js', 'ms-config.js']) assert.ok(!html.includes(f) && !fs.existsSync(path.join(mine, f)), f + ' left in');
for (const f of ['ar.js', 'styles.css', 'app.js', 'shifts.js']) {
  const t = read(mine, f);
  for (const w of ['Microsoft', 'مايكروسوفت', 'GPS', 'Step challenge', 'تحدي الخطوات', '.ms-row', '.ch-head', 'NOC', '@brand']) assert.ok(!t.includes(w), w + ' left in personal ' + f);
}
// ...while the Zain app keeps them.
for (const w of ['Microsoft', 'Step challenge', 'NOC']) assert.ok(read(zain, 'ar.js').includes(w) || read(zain, 'shifts.js').includes(w), 'Zain lost ' + w);
assert.ok(read(mine, 'shifts.js').includes('like nurses or security teams'), 'personal shift hint');
assert.ok(read(mine, 'app.js').includes("var shiftHint = 'Like nurses"), 'personal setup hint');
new Function('window', read(mine, 'ar.js'))({});                        // still valid JS with the blocks taken out

// @brand blocks: kept for the listed brands, dropped for the rest, mistakes stop the build.
const blk = 'a\n// @brand zain, other\nb\n// @brand end\nc';
assert.strictEqual(B.regions(blk, 'zain', 'x'), blk);
assert.strictEqual(B.regions(blk, 'personal', 'x'), 'a\nc');
assert.strictEqual(B.regions('a\n/* @brand zain */\nb\n/* @brand end */', 'personal', 'x'), 'a');
assert.strictEqual(B.regions('a\n<!-- @brand zain -->\nb\n<!-- @brand end -->', 'personal', 'x'), 'a');
assert.throws(() => B.regions('// @brand zain\nb', 'personal', 'x'), /no "@brand end"/);
assert.throws(() => B.regions('b\n// @brand end', 'personal', 'x'), /without/);

// The leak check also catches the brand's forbidden words (even after "Zain" became the brand name)
// and byte copies of another brand's assets.
const probe = path.join(tmp, 'probe'); fs.mkdirSync(probe);
fs.writeFileSync(path.join(probe, 'a.js'), "t('Sign in with your MyLifePlanner Microsoft account');\nvar hr = 'hr-row';\n");
fs.copyFileSync(path.join(__dirname, '..', 'www', 'brand', 'zain', 'mark.svg'), path.join(probe, 'icon.svg'));
const hits = B.leaks('personal', [probe]).join('\n');
assert.ok(/a\.js:1 +"Microsoft"/.test(hits), 'forbidden word missed');
assert.ok(!/a\.js:2/.test(hits), '"HR" must only match in capitals');
assert.ok(/icon\.svg +is a copy of the zain asset/.test(hits), 'Zain asset copy missed');

// Android: GPS step check and Microsoft sign-in are Zain-only code and permissions.
const root = path.join(__dirname, '..'), rd = f => fs.readFileSync(path.join(root, f), 'utf8');
const zj = 'brands/zain/android/java/com/personal/lifeplanner/';
for (const f of ['ChallengeService.java', 'ChallengePlugin.java', 'MsAuthPlugin.java', 'StepCheck.java', 'BrandPlugins.java']) assert.ok(fs.existsSync(path.join(root, zj, f)), f);
for (const d of ['native/java', 'android/app/src/main/java']) for (const f of ['ChallengeService.java', 'MsAuthPlugin.java', 'StepCheck.java']) assert.ok(!fs.existsSync(path.join(root, d, 'com/personal/lifeplanner', f)), f + ' in ' + d);
assert.ok(/LIST = Collections\.emptyList\(\)/.test(rd('brands/personal/android/java/com/personal/lifeplanner/BrandPlugins.java')));
const mainMf = rd('android/app/src/main/AndroidManifest.xml');
for (const w of ['LOCATION', 'ACTIVITY_RECOGNITION', 'ChallengeService', 'android:host="auth"']) assert.ok(!mainMf.includes(w), w + ' in the shared manifest');
assert.ok(/ACCESS_FINE_LOCATION/.test(rd('brands/zain/android/AndroidManifest.xml')) && /ChallengeService/.test(rd('brands/zain/android/AndroidManifest.xml')));
assert.ok(!/LifeNative/.test(read(zain, 'challenge.js')) && /StepChallenge/.test(read(zain, 'challenge.js')), 'challenge.js talks to the Zain-only plugin');
// The shared Android sources (main/) and each brand's own go into that brand's APK: no other-brand text.
for (const id of B.ids()) {
  const a = path.join(root, 'android/app/src/');
  assert.deepStrictEqual(B.leaks(id, ['main/res', 'main/java', 'main/AndroidManifest.xml', 'native'].map(d => d === 'native' ? path.join(root, 'native') : a + d).concat(path.join(root, 'brands', id, 'android'))), [], id + ' Android sources');
}
// Light blue personal theme and icon.
assert.strictEqual(P.iconBackground.toLowerCase(), '#3a9de8');
assert.ok(/--accent: #0f68bb/.test(read(mine, 'brand/personal/theme.css')));

// brand.js carries the brand's switches.
const win = {}; new Function('window', 'document', read(mine, 'brand.js'))(win, { documentElement: { setAttribute() {} } });
assert.strictEqual(win.BRAND.id, 'personal'); assert.strictEqual(win.BRAND.features.challenge, false);
assert.strictEqual(win.BRAND.features.music, true); assert.ok(html.includes('music.js') && fs.existsSync(path.join(mine, 'music.js')), 'music missing in MyLifePlanner');

// The www/brand.js default matches brands/zain/brand.json.
const src = {}; new Function('window', 'document', read(path.join(__dirname, '..', 'www'), 'brand.js'))(src, { documentElement: { setAttribute() {} } });
const Z = B.load('zain');
assert.deepStrictEqual(src.BRAND, { id: Z.id, name: Z.name, nameAr: Z.nameAr, folder: Z.folder, features: Z.features });

// Each brand has its own app id, key and APK name.
const all = B.ids().map(B.load);
for (const k of ['appId', 'apk', 'folder']) assert.strictEqual(new Set(all.map(b => b[k])).size, all.length, 'brands share ' + k);
assert.strictEqual(new Set(all.map(b => b.key.dir + '/' + b.key.file)).size, all.length, 'brands share a signing key');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('brand: all passed');
