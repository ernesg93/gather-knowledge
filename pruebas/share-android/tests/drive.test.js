import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveToDrive } from '../drive.js';

const key = 'share-android-draft';
function setup() {
  let value = JSON.stringify({ id: 'captura', content: 'text: https://example.test/', note: 'nota' });
  const calls = [];
  const storage = { getItem: () => value, setItem: (_, v) => { value = v; } };
  const locks = { request: async (_, fn) => fn() };
  const account = 'cuenta', folder = { id: 'carpeta', name: 'Prueba' };
  const response = (data, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => data, text: async () => data });
  let fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('generateIds')) return response({ ids: ['drive-id'] });
    if (init.method === 'POST') return response({ id: 'drive-id' });
    if (url.includes('alt=media')) return response('# Ficha de prueba\n\nCaptura: captura\n\nContenido:\ntext: https://example.test/\n\nNota:\nnota\n');
    return response({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false });
  };
  return { storage, locks, account, folder, calls, get draft() { return JSON.parse(value); }, set fetch(fn) { fetch = fn; }, run(overrides = {}) { return saveToDrive({ token: 'secreto', account, folder, draft: JSON.parse(value), storage, locks, fetch: (...args) => fetch(...args), ...overrides }); } };
}

for (const marker of [null, false, 0, '', [], {}, { id: 'drive-id' }]) {
  test(`un marcador drive malformado ${JSON.stringify(marker)} no genera solicitudes ni modifica el pendiente`, async () => {
    const s = setup();
    const before = JSON.stringify({ ...s.draft, drive: marker });
    s.storage.setItem(key, before);
    let writes = 0;
    s.storage.setItem = () => { writes++; };
    const result = await s.run();
    assert.equal(result.status, 'uncertain');
    assert.equal(s.calls.length, 0);
    assert.equal(writes, 0);
    assert.equal(s.storage.getItem(key), before);
  });
}

test('persiste identidad antes de crear y verifica ficha real sin guardar token', async () => {
  const s = setup();
  let persistedAtPost;
  s.fetch = async (url, init) => {
    s.calls.push({ url, init });
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: ['drive-id'] }) };
    if (init.method === 'POST') { persistedAtPost = s.draft; return { ok: true }; }
    if (url.includes('alt=media')) return { ok: true, text: async () => '# Ficha de prueba\n\nCaptura: captura\n\nContenido:\ntext: https://example.test/\n\nNota:\nnota\n' };
    return { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  };
  const result = await s.run();
  assert.equal(persistedAtPost.drive.id, 'drive-id');
  assert.equal(result.status, 'verified');
  assert.equal(s.draft.drive.id, 'drive-id');
  assert.equal(s.draft.drive.account, 'cuenta');
  assert.equal(s.draft.drive.folderId, 'carpeta');
  assert.ok(!JSON.stringify(s.draft).includes('secreto'));
  const post = s.calls.find(c => c.init.method === 'POST');
  assert.match(post.init.body, /text: https:\/\/example.test\//);
  assert.match(post.init.body, /nota/);
  assert.match(post.init.body, /"parents":\["carpeta"\]/);
});

test('creación incierta conserva ID y al reintentar solo verifica', async () => {
  const s = setup(); let posts = 0, generates = 0;
  s.fetch = async (url, init) => {
    if (url.includes('generateIds')) { generates++; return { ok: true, json: async () => ({ ids: ['drive-id'] }) }; }
    if (init.method === 'POST') { posts++; throw Error('respuesta perdida'); }
    throw Error('lectura fallida');
  };
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(s.draft.drive.id, 'drive-id');
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(posts, 1); assert.equal(generates, 1);
});

test('cuenta o carpeta diferente no escriben ni verifican', async () => {
  const s = setup(); await s.run(); const before = JSON.stringify(s.draft); s.calls.length = 0;
  assert.equal((await s.run({ account: 'otra' })).status, 'mismatch');
  assert.equal((await s.run({ folder: { id: 'otra', name: 'Otra' } })).status, 'mismatch');
  assert.equal(s.calls.length, 0); assert.equal(JSON.stringify(s.draft), before);
});

test('contenido distinto o lectura fallida nunca confirman', async () => {
  const s = setup(); await s.run();
  s.fetch = async (url) => url.includes('alt=media') ? { ok: true, text: async () => 'contenido incorrecto' } : { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  assert.equal((await s.run()).status, 'uncertain');
  s.fetch = async () => ({ ok: false, status: 404 });
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(s.draft.drive.id, 'drive-id');
});

test('409, metadatos incorrectos y falta de bloqueo no confirman ni duplican', async () => {
  const s = setup(); let posts = 0;
  s.fetch = async (url, init) => {
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: ['drive-id'] }) };
    if (init.method === 'POST') { posts++; return { ok: false, status: 409 }; }
    return { ok: true, json: async () => ({ id: 'otro', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  };
  assert.equal((await s.run({ locks: null })).status, 'uncertain');
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(posts, 1); assert.equal(s.draft.drive.id, 'drive-id');
});

test('borrador desactualizado o almacenamiento fallido no crean', async () => {
  const s = setup();
  assert.equal((await s.run({ draft: { ...s.draft, note: 'vieja' } })).status, 'stale');
  assert.equal(s.calls.length, 0);
  s.storage.setItem = () => { throw Error('cuota'); };
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(s.calls.filter(c => c.init.method === 'POST').length, 0);
});
