import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveToDrive } from '../drive.js';

function fixture() {
  let raw = JSON.stringify({ id: 'captura', content: 'text: https://example.test/', note: 'nota', trackingVersion: 1 });
  const files = new Map(), posts = [];
  let next = 0, failTracking = false, loseTrackingResponse = false, failTrackingReads = false;
  const storage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  const fetch = async (url, init) => {
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: [`id-${++next}`] }) };
    if (init.method === 'POST') {
      const metadata = JSON.parse(init.body.split('\r\n\r\n')[1].split('\r\n--')[0]);
      const content = init.body.split('\r\n\r\n')[2].split('\r\n--')[0];
      posts.push(metadata.id);
      if (failTracking && metadata.mimeType === 'application/json') throw Error('conexión interrumpida');
      files.set(metadata.id, { ...metadata, content, trashed: false });
      if (loseTrackingResponse && metadata.mimeType === 'application/json') throw Error('respuesta perdida');
      return { ok: true };
    }
    const id = new URL(url).pathname.split('/').pop();
    const file = files.get(id);
    if (failTrackingReads && id === 'id-2') return { ok: false, status: 503 };
    if (!file) return { ok: false, status: 404 };
    return url.includes('alt=media') ? { ok: true, text: async () => file.content } : { ok: true, json: async () => file };
  };
  return { files, posts, storage, get raw() { return raw; }, set failTracking(value) { failTracking = value; }, set loseTrackingResponse(value) { loseTrackingResponse = value; }, set failTrackingReads(value) { failTrackingReads = value; }, run(retry = false) { return saveToDrive({ token: 'token', account: 'cuenta', folder: { id: 'carpeta' }, draft: JSON.parse(raw), storage, locks: { request: async (_, fn) => fn() }, fetch, retry }); } };
}

test('una captura nueva solo se confirma después de verificar su seguimiento pendiente', async () => {
  const s = fixture();
  const result = await s.run();
  assert.equal(result.status, 'verified');
  assert.equal(s.files.size, 2);
  assert.match(s.files.get(result.id).content, /text: https:\/\/example\.test\//);
  const tracking = [...s.files.values()].find(file => file.id !== result.id);
  const record = JSON.parse(tracking.content);
  assert.equal(record.captureId, result.id);
  assert.equal(record.status, 'pending');
  assert.deepEqual(tracking.parents, ['carpeta']);
  assert.doesNotMatch(s.raw, /token/);
});

test('si falla el seguimiento no se confirma, se conserva la identidad y el reintento es explícito', async () => {
  const s = fixture(); s.failTracking = true;
  assert.equal((await s.run()).status, 'uncertain');
  const before = s.raw, firstPosts = [...s.posts];
  assert.equal(s.files.size, 1);
  assert.equal((await s.run()).status, 'retryable');
  assert.equal(s.raw, before);
  assert.deepEqual(s.posts, firstPosts);
  s.failTracking = false;
  const result = await s.run(true);
  assert.equal(result.status, 'verified');
  assert.equal(s.files.size, 2);
  assert.equal(s.posts.filter(id => id === result.id).length, 1);
  assert.equal(s.posts.at(-1), JSON.parse(before).drive.trackingId);
});

test('seguimiento contradictorio no confirma ni modifica la ficha original', async () => {
  for (const conflict of ['id', 'parents', 'content']) {
    const s = fixture();
    const result = await s.run();
    assert.equal(result.status, 'verified');
    const before = s.raw, posts = [...s.posts];
    const original = s.files.get(result.id).content;
    const record = s.files.get(JSON.parse(before).drive.trackingId);
    if (conflict === 'id') record.id = 'incorrecto';
    if (conflict === 'parents') record.parents = ['otra-carpeta'];
    if (conflict === 'content') record.content = JSON.stringify({ captureId: 'otro', status: 'pending' });
    assert.equal((await s.run(true)).status, 'conflict');
    assert.equal(s.raw, before);
    assert.deepEqual(s.posts, posts);
    assert.equal(s.files.get(result.id).content, original);
  }
});

test('respuesta perdida del seguimiento se recupera sin volver a crear archivos', async () => {
  const s = fixture(); s.loseTrackingResponse = true; s.failTrackingReads = true;
  assert.equal((await s.run()).status, 'uncertain');
  const before = s.raw, posts = [...s.posts];
  assert.equal(s.files.size, 2);
  s.failTrackingReads = false;
  assert.equal((await s.run()).status, 'verified');
  assert.equal(s.raw, before);
  assert.deepEqual(s.posts, posts);
});
