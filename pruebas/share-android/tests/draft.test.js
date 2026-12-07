import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { saveToDrive } from '../drive.js';

const source = await readFile(new URL('../main.js', import.meta.url), 'utf8');
const key = 'share-android-draft';
function storage() {
  const data = new Map();
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
}
function locks() {
  let tail = Promise.resolve();
  return { request(name, callback) { const result = tail.then(callback); tail = result.catch(() => {}); return result; } };
}
function page(store, lock, content) {
  const elements = Object.fromEntries(['status', 'pending', 'pending-content', 'pending-note', 'incoming', 'shared', 'note', 'save', 'save-note', 'discard', 'queue-content', 'duplicate', 'duplicate-detail', 'duplicate-save', 'duplicate-cancel'].map(id => [id, { hidden: false, value: '', textContent: '', addEventListener(_, fn) { this.click = fn; } }]));
  const received = content === undefined ? null : { value: content };
  const document = { querySelector(selector) { return selector === '#received' ? received : elements[selector.slice(1)]; } };
  vm.runInNewContext(source, { document, localStorage: store, navigator: lock ? { locks: lock } : {}, crypto: { randomUUID: () => Math.random().toString() }, URL, URLSearchParams });
  return elements;
}

test('reintento y edición o descarte comparten bloqueo y conservan el intento', async () => {
  const store = storage(), lock = locks();
  const content = '# Ficha de prueba\n\nCaptura: captura\n\nContenido:\nenlace\n\nNota:\nnota\n';
  const attempt = { id: 'captura', content: 'enlace', note: 'nota', drive: { id: 'drive-id', account: 'cuenta', folderId: 'carpeta', content } };
  const before = JSON.stringify(attempt); store.setItem(key, before);
  const view = page(store, lock); let release, entered;
  const enteredPromise = new Promise(resolve => { entered = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  let posts = 0, reads = 0, body;
  const fetch = async (url, init) => {
    if (init.method === 'POST') { posts++; body = init.body; return { ok: false, status: 409 }; }
    if (++reads === 1) { entered(); await wait; return { ok: false, status: 404 }; }
    if (url.includes('alt=media')) return { ok: true, text: async () => content };
    return { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  };
  const saving = saveToDrive({ token: 'token', account: 'cuenta', folder: { id: 'carpeta' }, draft: attempt, storage: store, locks: lock, fetch, retry: true });
  await enteredPromise;
  view['pending-note'].value = 'cambio';
  const editing = view['save-note'].click(), discarding = view.discard.click();
  assert.equal(store.getItem(key), before); assert.equal(posts, 0);
  release();
  const [result] = await Promise.all([saving, editing, discarding]);
  assert.deepEqual(result, { status: 'verified', id: 'drive-id' });
  assert.equal(posts, 1); assert.match(body, /"id":"drive-id"/); assert.match(body, /"parents":\["carpeta"\]/); assert.ok(body.includes(content)); assert.equal(store.getItem(key), before);
  assert.match(view.status.textContent, /incierto.*no se confirmó/i);
});

test('un intento con identidad de recuperación bloquea edición, descarte y nueva captura', async () => {
  const store = storage(), lock = locks();
  const saved = { id: 'captura', content: 'enlace', note: 'nota', drive: { id: 'drive-id', account: 'cuenta', folderId: 'carpeta' } };
  store.setItem(key, JSON.stringify(saved));
  const view = page(store, lock, 'otro enlace');
  const before = store.getItem(key);
  assert.equal(view['pending-content'].textContent, 'enlace');
  assert.equal(view['pending-note'].value, 'nota');
  assert.equal(view['pending-note'].disabled, true);
  assert.equal(view['save-note'].disabled, true);
  assert.equal(view.discard.disabled, true);
  assert.match(view.status.textContent, /incierto/i);
  assert.match(view.status.textContent, /no se confirmó.*Drive/i);
  view['pending-note'].value = 'cambio';
  await view['save-note'].click();
  assert.equal(store.getItem(key), before);
  assert.match(view.status.textContent, /incierto/i);
  await view.discard.click();
  assert.equal(store.getItem(key), before);
  assert.match(view.status.textContent, /no se confirmó.*Drive/i);
  await view.save.click();
  assert.equal(store.getItem(key), before);
  assert.equal(view.incoming.hidden, false);
  assert.equal(view.shared.textContent, 'otro enlace');
  assert.match(view.status.textContent, /incierto/i);
});

test('identidad de recuperación añadida en otra pestaña detiene acciones concurrentes', async () => {
  const store = storage(), lock = locks();
  store.setItem(key, JSON.stringify({ id: 'captura', content: 'enlace', note: 'nota' }));
  const stale = page(store, lock, 'nuevo');
  const attempt = { id: 'captura', content: 'enlace', note: 'nota', drive: { id: 'drive-id', account: 'cuenta', folderId: 'carpeta' } };
  const writer = lock.request(key, () => store.setItem(key, JSON.stringify(attempt)));
  stale['pending-note'].value = 'cambio';
  await Promise.all([writer, stale['save-note'].click(), stale.discard.click(), stale.save.click()]);
  assert.equal(store.getItem(key), JSON.stringify(attempt));
  assert.equal(stale.incoming.hidden, false);
  assert.match(stale.status.textContent, /incierto/i);
  assert.match(stale.status.textContent, /no se confirmó.*Drive/i);
});

test('identidad de recuperación incompleta también protege el pendiente', async () => {
  const store = storage(), lock = locks();
  const raw = JSON.stringify({ id: 'captura', content: 'enlace', note: 'nota', drive: { account: 'cuenta' } });
  store.setItem(key, raw);
  const view = page(store, lock);
  await view.discard.click();
  assert.equal(store.getItem(key), raw);
  assert.match(view.status.textContent, /incierto/i);
});

test('sin bloqueo se conserva un intento de recuperación y se indica incertidumbre', async () => {
  const store = storage();
  const raw = JSON.stringify({ id: 'captura', content: 'enlace', note: 'nota', drive: { id: 'drive-id' } });
  store.setItem(key, raw);
  const view = page(store, null, 'otro');
  await view['save-note'].click();
  await view.discard.click();
  await view.save.click();
  assert.equal(store.getItem(key), raw);
  assert.equal(view.incoming.hidden, false);
  assert.match(view.status.textContent, /incierto.*no se confirmó.*Drive/i);
});

test('un pendiente sin identidad de recuperación permite editar la nota', async () => {
  const store = storage(), lock = locks();
  store.setItem(key, JSON.stringify({ id: 'captura', content: 'enlace', note: '' }));
  const view = page(store, lock);
  assert.equal(view['pending-note'].disabled, false);
  view['pending-note'].value = 'nota actualizada';
  await view['save-note'].click();
  assert.equal(JSON.parse(store.getItem(key)).note, 'nota actualizada');
  assert.match(view.status.textContent, /nota guardada localmente/i);
});

test('sin bloqueo seguro no modifica el borrador ni oculta el contenido', async () => {
  const store = storage();
  const view = page(store, null, 'text: https://example.test/a');
  await view.save.click();
  assert.equal(store.getItem(key), null);
  assert.equal(view.incoming.hidden, false);
  assert.match(view.status.textContent, /no se pudo|no está disponible/i);
});

test('dos capturas concurrentes no reemplazan el borrador anterior', async () => {
  const store = storage(), lock = locks();
  const original = JSON.stringify({ id: 'viejo', content: 'original', note: 'nota' });
  store.setItem(key, original);
  const a = page(store, lock, 'primera'), b = page(store, lock, 'segunda');
  await Promise.all([a.save.click(), b.save.click()]);
  assert.equal(store.getItem(key), original);
  assert.deepEqual(JSON.parse(store.getItem('share-android-queue')).map(item => item.content), ['primera', 'segunda']);
  assert.equal(b.incoming.hidden, false);
});

test('una vista antigua no cambia ni descarta un borrador reemplazado', async () => {
  const store = storage(), lock = locks();
  store.setItem(key, JSON.stringify({ id: 'primera', content: 'primera', note: '' }));
  const first = page(store, lock);
  const stale = page(store, lock);
  await first.discard.click();
  assert.equal(store.getItem(key), null);
  store.setItem(key, JSON.stringify({ id: 'segunda', content: 'segunda', note: '' }));
  const before = store.getItem(key);
  stale['pending-note'].value = 'nota antigua';
  await stale['save-note'].click();
  assert.equal(store.getItem(key), before);
  await stale.discard.click();
  assert.equal(store.getItem(key), before);
});

test('fallo de almacenamiento conserva visible la captura y la nota', async () => {
  const store = storage(), lock = locks();
  const view = page(store, lock, 'text: https://example.test/a');
  view.note.value = 'nota ficticia';
  store.setItem = () => { throw new Error('cuota'); };
  await view.save.click();
  assert.equal(store.getItem(key), null);
  assert.equal(view.incoming.hidden, false);
  assert.equal(view.shared.textContent, 'text: https://example.test/a');
  assert.equal(view.note.value, 'nota ficticia');
  assert.match(view.status.textContent, /no se pudo acceder/i);
});

test('sin bloqueo no modifica ni descarta un pendiente', async () => {
  const store = storage(), lock = locks();
  store.setItem(key, JSON.stringify({ id: 'primera', content: 'primera', note: '' }));
  const before = store.getItem(key);
  const unsafe = page(store, null);
  unsafe['pending-note'].value = 'otra';
  await unsafe['save-note'].click();
  assert.equal(store.getItem(key), before);
  await unsafe.discard.click();
  assert.equal(store.getItem(key), before);
});

test('guarda y recupera nota opcional del borrador anterior', async () => {
  const store = storage(), lock = locks();
  store.setItem(key, JSON.stringify({ id: 'captura', content: 'text: https://example.test/a', note: '', trackingVersion: 1 }));
  const view = page(store, lock);
  view['pending-note'].value = 'nota ficticia';
  await view['save-note'].click();
  assert.equal(JSON.parse(store.getItem(key)).trackingVersion, 1);
  const recovered = page(store, lock);
  assert.equal(recovered['pending-content'].textContent, 'text: https://example.test/a');
  assert.equal(recovered['pending-note'].value, 'nota ficticia');
});
