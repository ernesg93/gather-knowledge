import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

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
  const elements = Object.fromEntries(['status', 'pending', 'pending-content', 'pending-note', 'incoming', 'shared', 'note', 'save', 'save-note', 'discard'].map(id => [id, { hidden: false, value: '', textContent: '', addEventListener(_, fn) { this.click = fn; } }]));
  const received = content === undefined ? null : { value: content };
  const document = { querySelector(selector) { return selector === '#received' ? received : elements[selector.slice(1)]; } };
  vm.runInNewContext(source, { document, localStorage: store, navigator: lock ? { locks: lock } : {}, crypto: { randomUUID: () => Math.random().toString() } });
  return elements;
}

test('sin bloqueo seguro no modifica el borrador ni oculta el contenido', async () => {
  const store = storage();
  const view = page(store, null, 'text: https://example.test/a');
  await view.save.click();
  assert.equal(store.getItem(key), null);
  assert.equal(view.incoming.hidden, false);
  assert.match(view.status.textContent, /no se pudo|no está disponible/i);
});

test('dos capturas concurrentes no reemplazan el borrador', async () => {
  const store = storage(), lock = locks();
  const a = page(store, lock, 'primera'), b = page(store, lock, 'segunda');
  await Promise.all([a.save.click(), b.save.click()]);
  assert.equal(JSON.parse(store.getItem(key)).content, 'primera');
  assert.equal(b.incoming.hidden, false);
  assert.match(b.status.textContent, /ya existe/i);
});

test('una vista antigua no cambia ni descarta un borrador reemplazado', async () => {
  const store = storage(), lock = locks();
  const first = page(store, lock, 'primera');
  await first.save.click();
  const stale = page(store, lock);
  await first.discard.click();
  const second = page(store, lock, 'segunda');
  await second.save.click();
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
  const view = page(store, lock, 'primera');
  await view.save.click();
  const before = store.getItem(key);
  const unsafe = page(store, null);
  unsafe['pending-note'].value = 'otra';
  await unsafe['save-note'].click();
  assert.equal(store.getItem(key), before);
  await unsafe.discard.click();
  assert.equal(store.getItem(key), before);
});

test('guarda y recupera nota opcional', async () => {
  const store = storage(), lock = locks();
  const view = page(store, lock, 'text: https://example.test/a');
  view.note.value = 'nota ficticia';
  await view.save.click();
  const recovered = page(store, lock);
  assert.equal(recovered['pending-content'].textContent, 'text: https://example.test/a');
  assert.equal(recovered['pending-note'].value, 'nota ficticia');
});
