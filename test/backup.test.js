// Locked backups (www/backup.js): round trip, wrong password, tampering, and the file's first bytes.
const assert = require('assert');
const B = require('../www/backup.js');
(async () => {
  assert.ok(B.available());
  const k = await B.newKey('correct horse');
  assert.strictEqual(k.iter, B.ITER);
  const text = JSON.stringify({ app: 'lifeplanner', v: 1, state: { templates: {}, settings: { lang: 'ar' }, note: 'سلام 💰' } });
  const env = await B.lock(k, text, { saved: '2026-11-29T10:00:00Z' });
  const raw = JSON.stringify(env);
  assert.ok(raw.startsWith('{"lock":"AES-GCM"'), 'lock field first, for the native clean-up check');
  assert.ok(!raw.includes('settings') && !raw.includes('lang'), 'nothing readable inside');
  assert.ok(B.isLocked(JSON.parse(raw)) && !B.isLocked({ state: {} }));
  assert.strictEqual(await B.unlock('correct horse', env), text);
  assert.strictEqual(await B.unlockWithKey(k.key, env), text);
  await assert.rejects(B.unlock('wrong horse', env));
  const bad = Object.assign({}, env, { data: env.data.slice(0, -4) + (env.data.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA') });
  await assert.rejects(B.unlockWithKey(k.key, bad), 'a changed file is refused');
  const env2 = await B.lock(k, text);
  assert.notStrictEqual(env2.iv, env.iv, 'a new IV every time');
  const big = 'x'.repeat(3 * 1024 * 1024);
  assert.strictEqual((await B.unlockWithKey(k.key, await B.lock(k, big))).length, big.length, 'large backups with photos');
  console.log('backup: all passed');
})().catch(e => { console.error(e); process.exit(1); });
