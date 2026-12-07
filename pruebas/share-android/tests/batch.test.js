import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as drive from '../drive.js';
import { bindDrive } from '../connect-ui.js';

test('envía secuencialmente, conserva originales y no reenvía una captura verificada', async () => {
  const key = 'share-android-queue';
  const legacy = '{"id":"viejo","content":"original","note":"nota","drive":{"id":"recuperacion"}}';
  const data = new Map([[key, JSON.stringify([{ id: 'a', content: 'https://example.test/', note: 'nota A' }, { id: 'b', content: 'otro', note: 'nota B' }, { id: 'c', content: 'tercero', note: 'nota C' }])], ['share-android-draft', legacy]]);
  const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  let generated = 0, posts = 0; const files = new Map();
  const fetch = async (url, init) => {
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: [`id-${++generated}`] }) };
    if (init.method === 'POST') {
      posts++;
      const metadata = JSON.parse(init.body.split('\r\n\r\n')[1].split('\r\n--')[0]);
      const content = init.body.split('\r\n\r\n')[2].split('\r\n--')[0];
      if (metadata.id === 'id-2') throw Error('respuesta perdida');
      files.set(metadata.id, { ...metadata, content, trashed: false }); return { ok: true };
    }
    const file = files.get(new URL(url).pathname.split('/').pop());
    if (!file) return { ok: false, status: 503 };
    return url.includes('alt=media') ? { ok: true, text: async () => file.content } : { ok: true, json: async () => file };
  };
  const args = { token: 'token', account: 'cuenta', folder: { id: 'carpeta' }, storage, locks: { request: async (_, fn) => fn() }, fetch };
  await drive.sendBatch(args);
  let queue = JSON.parse(data.get(key));
  assert.equal(queue[0].status, 'verified'); assert.equal(queue[1].status, 'uncertain'); assert.equal(queue[2].status, 'verified');
  assert.equal(queue[0].content, 'https://example.test/'); assert.equal(queue[0].note, 'nota A');
  assert.equal(queue[1].drive.id, 'id-2'); assert.equal(data.get('share-android-draft'), legacy);
  await drive.sendBatch(args);
  queue = JSON.parse(data.get(key));
  assert.equal(queue[0].status, 'verified'); assert.equal(queue[1].drive.id, 'id-2');
  assert.equal(generated, 3); assert.equal(posts, 3); assert.equal(data.get('share-android-draft'), legacy);
});

test('cuenta o carpeta distintas conservan la identidad y no hacen solicitudes para el intento', async () => {
  for (const selected of [{ account: 'otra', folder: { id: 'carpeta' } }, { account: 'cuenta', folder: { id: 'otra' } }]) {
    const item = { id: 'a', content: 'original', note: 'nota', drive: { id: 'drive-id', account: 'cuenta', folderId: 'carpeta', content: '# Ficha de prueba\n\nCaptura: a\n\nContenido:\noriginal\n\nNota:\nnota\n' } };
    let raw = JSON.stringify([item]), calls = 0;
    const storage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
    const result = await drive.sendBatch({ token: 'token', ...selected, storage, locks: { request: async (_, fn) => fn() }, fetch: async () => { calls++; throw Error('no debe consultar'); } });
    assert.equal(result.status, 'complete'); assert.equal(calls, 0);
    const [saved] = JSON.parse(raw); assert.deepEqual(saved, { ...item, status: 'error' });
  }
});

test('un fallo al persistir la identidad detiene el lote sin crear y conserva pendientes', async () => {
  const original = JSON.stringify([{ id: 'a', content: 'original', note: 'nota' }, { id: 'b', content: 'pendiente', note: 'otra' }]);
  let raw = original, posts = 0, generated = 0;
  const storage = { getItem: () => raw, setItem: () => { throw Error('cuota'); } };
  const fetch = async (url, init) => { if (url.includes('generateIds')) { generated++; return { ok: true, json: async () => ({ ids: ['id'] }) }; } if (init.method === 'POST') posts++; throw Error('inesperado'); };
  const result = await drive.sendBatch({ token: 'token', account: 'cuenta', folder: { id: 'carpeta' }, storage, locks: { request: async (_, fn) => fn() }, fetch });
  assert.equal(result.status, 'uncertain'); assert.equal(raw, original); assert.equal(posts, 0); assert.equal(generated, 1);
});

test('sin bloqueo o con identidades locales duplicadas no consulta ni modifica', async () => {
  const items = [{ id: 'a', content: 'uno', note: '' }, { id: 'a', content: 'dos', note: '' }];
  let raw = JSON.stringify(items), calls = 0, writes = 0;
  const storage = { getItem: () => raw, setItem: (_, value) => { writes++; raw = value; } };
  const args = { token: 'token', account: 'cuenta', folder: { id: 'carpeta' }, storage, fetch: async () => { calls++; } };
  assert.equal((await drive.sendBatch({ ...args, locks: null })).status, 'uncertain');
  assert.equal((await drive.sendBatch({ ...args, locks: { request: async (_, fn) => fn() } })).status, 'uncertain');
  assert.equal(raw, JSON.stringify(items)); assert.equal(calls, 0); assert.equal(writes, 0);
});

test('el bloqueo de lote serializa envíos concurrentes y las escrituras usan el bloqueo compartido', async () => {
  let raw = JSON.stringify([{ id: 'a', content: 'uno', note: 'nota' }]), held = false, release;
  const tails = new Map();
  const gate = new Promise(resolve => { release = resolve; }); let generated = 0, posts = 0, file;
  const locks = { request(name, fn) { const result = (tails.get(name) || Promise.resolve()).then(async () => { if (name === 'share-android-draft') held = true; try { return await fn(); } finally { if (name === 'share-android-draft') held = false; } }); tails.set(name, result.catch(() => {})); return result; } };
  const storage = { getItem: () => raw, setItem: (_, value) => { assert.equal(held, true); raw = value; } };
  const fetch = async (url, init) => {
    assert.equal(held, false);
    if (url.includes('generateIds')) { generated++; await gate; return { ok: true, json: async () => ({ ids: ['id'] }) }; }
    if (init.method === 'POST') { posts++; const metadata = JSON.parse(init.body.split('\r\n\r\n')[1].split('\r\n--')[0]); file = { ...metadata, content: init.body.split('\r\n\r\n')[2].split('\r\n--')[0], trashed: false }; return { ok: true }; }
    return url.includes('alt=media') ? { ok: true, text: async () => file.content } : { ok: true, json: async () => file };
  };
  const args = { token: 'token', account: 'cuenta', folder: { id: 'carpeta' }, storage, locks, fetch };
  const first = drive.sendBatch(args), second = drive.sendBatch(args); release();
  await Promise.all([first, second]);
  assert.equal(generated, 1); assert.equal(posts, 1); assert.equal(JSON.parse(raw)[0].status, 'verified');
});

test('la acción de lote requiere sesión, carpeta, nota guardada y confirmación', async () => {
  const ids = ['signin', 'folder', 'drive-save', 'drive-retry', 'drive-finalize', 'drive-batch', 'selection', 'status', 'pending-note'];
  const elements = Object.fromEntries(ids.map(id => [id, { textContent: '', addEventListener(_, fn) { this.click = fn; } }]));
  let unsaved = true, confirmed = false, sends = 0, refreshes = 0;
  bindDrive({ elements, login: async () => ({ token: 'token', uid: 'cuenta' }), pick: async () => ({ id: 'carpeta', name: 'Prueba' }), hasUnsavedCaptureNote: () => unsaved, confirm: () => confirmed, sendBatch: async args => { sends++; assert.equal(args.account, 'cuenta'); assert.equal(args.folder.id, 'carpeta'); return { status: 'complete' }; }, showQueue: () => { refreshes++; } });
  await elements['drive-batch'].click(); assert.equal(sends, 0);
  await elements.signin.click(); await elements.folder.click(); await elements['drive-batch'].click(); assert.match(elements.status.textContent, /nota localmente/); assert.equal(sends, 0);
  unsaved = false; await elements['drive-batch'].click(); assert.equal(sends, 0);
  confirmed = true; await elements['drive-batch'].click(); assert.equal(sends, 1); assert.equal(refreshes, 1); assert.match(elements.status.textContent, /cada captura/);
});
