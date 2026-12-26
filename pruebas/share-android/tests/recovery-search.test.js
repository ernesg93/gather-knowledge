import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchTestRecord } from '../../prueba-registro-drive/search.js';

function fixture() {
  const calls = [], candidate = { id: 'id-1', name: 'recovery-id-1.json' };
  const metadata = { id: 'id-1', name: candidate.name, mimeType: 'application/json', parents: ['folder'], trashed: false };
  let list = { files: [candidate] }, info = metadata, content = '{"fiction":"Registro de prueba ficticio"}', fail = false;
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (fail) return { ok: false };
    if (url.includes('alt=media')) return { ok: true, text: async () => content };
    if (url.includes('/id-1?')) return { ok: true, json: async () => info };
    return { ok: true, json: async () => list };
  };
  return { calls, run: () => searchTestRecord({ token: 'token', folderId: 'folder', fetch }), set list(v) { list = v; }, set info(v) { info = v; }, set content(v) { content = v; }, set fail(v) { fail = v; }, metadata };
}

test('finds and verifies the single fictional record using only GET requests', async () => {
  const f = fixture(); assert.deepEqual(await f.run(), { status: 'verified', id: 'id-1' });
  assert.equal(f.calls.length, 3); assert.ok(f.calls.every(c => !c.init.method || c.init.method === 'GET'));
  assert.equal(new URL(f.calls[0].url).searchParams.get('q'), "'folder' in parents and trashed = false");
});

test('does not conclude absence or select an ambiguous, incomplete or failed search', async () => {
  for (const list of [{ files: [] }, { files: [{ id: 'id-1', name: 'recovery-id-1.json' }, { id: 'id-2', name: 'recovery-id-2.json' }] }, { files: [{ id: 'id-1', name: 'recovery-id-1.json' }], nextPageToken: 'more' }, { files: [{ id: 'id-1', name: 'recovery-id-1.json' }], incompleteSearch: true }, {}]) {
    const f = fixture(); f.list = list; assert.deepEqual(await f.run(), { status: 'uncertain' }); assert.equal(f.calls.length, 1);
  }
  const f = fixture(); f.fail = true; assert.deepEqual(await f.run(), { status: 'uncertain' });
});

test('rejects mismatched metadata or content without writes', async () => {
  for (const [field, value] of [['id', 'other'], ['name', 'other'], ['mimeType', 'text/plain'], ['parents', ['other']], ['trashed', true]]) {
    const f = fixture(); f.info = { ...f.metadata, [field]: value }; assert.deepEqual(await f.run(), { status: 'uncertain' }); assert.ok(f.calls.every(c => !c.init.method || c.init.method === 'GET'));
  }
  const f = fixture(); f.content = '{}'; assert.deepEqual(await f.run(), { status: 'uncertain' });
});
