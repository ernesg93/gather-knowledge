import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recoverRecord } from '../../registro-recuperacion/recovery-record.js';

function fixture() {
  let raw = null, file, lose = false, unavailable = false;
  const calls = [];
  const storage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  const fetch = async (url, init = {}) => {
    calls.push({ url, init, raw });
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: ['record-id'] }) };
    if (init.method === 'POST') {
      const metadata = JSON.parse(init.body.split('\r\n\r\n')[1].split('\r\n--')[0]);
      const content = init.body.split('\r\n\r\n')[2].split('\r\n--')[0];
      file = { ...metadata, content, trashed: false };
      if (lose) throw Error('lost response');
      return { ok: true };
    }
    if (unavailable || !file) return { ok: false, status: 404 };
    return url.includes('alt=media') ? { ok: true, text: async () => file.content } : { ok: true, json: async () => file };
  };
  return { calls, storage, get raw() { return raw; }, set raw(value) { raw = value; }, get file() { return file; }, set lose(value) { lose = value; }, set unavailable(value) { unavailable = value; }, run(overrides = {}) { return recoverRecord({ token: 'secret', account: 'account', folderId: 'folder', content: '{"future":"value"}', storage, fetch, ...overrides }); } };
}

test('persists expected content and generated ID before creation and verifies the remote record', async () => {
  const s = fixture();
  assert.deepEqual(await s.run(), { status: 'verified', id: 'record-id' });
  const post = s.calls.find(call => call.init.method === 'POST');
  assert.deepEqual(JSON.parse(post.raw), { id: 'record-id', account: 'account', folderId: 'folder', content: '{"future":"value"}' });
  assert.doesNotMatch(s.raw, /secret/);
  assert.equal(s.file.content, '{"future":"value"}');
  assert.deepEqual(s.file.parents, ['folder']);
  assert.equal(s.file.mimeType, 'application/json');
  const before = s.raw, count = s.calls.filter(c => c.init.method === 'POST').length;
  assert.equal((await s.run()).status, 'verified');
  assert.equal(s.raw, before);
  assert.equal(s.calls.filter(c => c.init.method === 'POST').length, count);
});

test('lost response preserves the record and a later 404 never triggers another creation', async () => {
  const s = fixture(); s.lose = true;
  assert.equal((await s.run()).status, 'uncertain');
  const before = s.raw; s.unavailable = true;
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(s.raw, before);
  assert.equal(s.calls.filter(c => c.init.method === 'POST').length, 1);
  s.unavailable = false;
  assert.equal((await s.run()).status, 'verified');
  assert.equal(s.raw, before);
  assert.equal(s.calls.filter(c => c.init.method === 'POST').length, 1);
});

test('contradictory remote metadata or content never verifies or creates again', async () => {
  for (const [field, value] of [['id', 'other'], ['parents', ['other']], ['mimeType', 'text/plain'], ['trashed', true], ['content', 'other']]) {
    const s = fixture(); await s.run(); const before = s.raw;
    s.file[field] = value;
    assert.notEqual((await s.run()).status, 'verified', field);
    assert.equal(s.raw, before);
    assert.equal(s.calls.filter(c => c.init.method === 'POST').length, 1);
  }
});

test('a different account cannot resume a stored record', async () => {
  const s = fixture();
  assert.equal((await s.run()).status, 'verified');
  const before = s.raw, calls = s.calls.length;
  let writes = 0;
  s.storage.setItem = () => { writes++; };
  assert.equal((await s.run({ account: 'other-account' })).status, 'uncertain');
  assert.equal(s.raw, before);
  assert.equal(s.calls.length, calls);
  assert.equal(writes, 0);
});

test('missing or invalid account fails closed before requests or writes', async () => {
  for (const account of [undefined, null, '', 42]) {
    const s = fixture();
    let writes = 0;
    s.storage.setItem = () => { writes++; };
    assert.equal((await s.run({ account })).status, 'uncertain');
    assert.equal(s.raw, null);
    assert.equal(s.calls.length, 0);
    assert.equal(writes, 0);
  }
});

test('malformed or mismatched local records fail closed without requests or writes', async () => {
  for (const raw of ['{', 'null', '{}', JSON.stringify({ id: 'x', folderId: 'folder', content: '{"future":"value"}' }), JSON.stringify({ id: 'x', account: 'account', folderId: 'folder', content: 'other' }), JSON.stringify({ id: 'x', account: 'account', folderId: 'other', content: '{"future":"value"}' }), JSON.stringify({ id: 'x', account: 'account', folderId: 'folder', content: '{"future":"value"}', token: 'secret' })]) {
    const s = fixture(); s.raw = raw;
    assert.equal((await s.run()).status, 'uncertain');
    assert.equal(s.raw, raw);
    assert.equal(s.calls.length, 0);
  }
});

test('failed local persistence prevents creation', async () => {
  const s = fixture(); s.storage.setItem = () => {};
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(s.raw, null);
  assert.equal(s.calls.filter(c => c.init.method === 'POST').length, 0);
});
