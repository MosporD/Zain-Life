// Password vault core (www/vault.js): create, unlock, wrong password, tampering, re-wrap, generator.
const assert = require('assert');
const V = require('../www/vault.js');
(async () => {
  const { blob, dek } = await V.create('olive camel river 7');
  assert.ok(V.isVault(blob) && blob.kdf.iter === 600000 && dek.length === 32);
  const raw = JSON.stringify(blob);
  assert.ok(!raw.includes('olive'), 'no password in the file');
  const items = [{ id: 'a', title: 'Bank', user: 'malek', pass: 'S3cr3t!pass', url: '', note: 'سؤال الأمان' }];
  const b2 = await V.write(blob, dek, items);
  assert.ok(!JSON.stringify(b2).includes('S3cr3t') && !JSON.stringify(b2).includes('malek'), 'nothing readable');
  assert.notStrictEqual(b2.data.iv, blob.data.iv, 'new IV on every save');
  const k = await V.unlock(b2, 'olive camel river 7');
  assert.deepStrictEqual(await V.read(b2, k), items);
  await assert.rejects(V.unlock(b2, 'olive camel river 8'), 'wrong password');
  const t = JSON.parse(JSON.stringify(b2)); t.data.ct = t.data.ct.slice(0, -4) + (t.data.ct.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  await assert.rejects(V.read(t, k), 'changed data refused');
  const swapped = JSON.parse(JSON.stringify(b2)); swapped.data = swapped.wrapPw;
  await assert.rejects(V.read(swapped, k), 'key box cannot pass as data (AAD)');
  const weak = JSON.parse(JSON.stringify(b2)); weak.kdf.iter = 1000;
  await assert.rejects(V.unlock(weak, 'olive camel river 7'), 'low-round file refused');
  const b3 = await V.rewrap(b2, k, 'new master phrase 42');
  await assert.rejects(V.unlock(b3, 'olive camel river 7'));
  assert.deepStrictEqual(await V.read(b3, await V.unlock(b3, 'new master phrase 42')), items, 'rewrap keeps the data');
  for (let i = 0; i < 200; i++) {
    const p = V.generate(20, true);
    assert.strictEqual(p.length, 20); assert.ok(/[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p));
  }
  assert.ok(/^[A-Za-z0-9]+$/.test(V.generate(16, false)));
  assert.strictEqual(V.strength('password123').label, 'Weak');
  assert.strictEqual(V.strength(V.generate(20, true)).label, 'Strong');
  console.log('vault: all passed');
})().catch(e => { console.error(e); process.exit(1); });
