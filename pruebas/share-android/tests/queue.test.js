import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { sendBatch } from '../drive.js';

const source = await readFile(new URL('../main.js', import.meta.url), 'utf8');
const legacyKey = 'share-android-draft', queueKey = 'share-android-queue';
function setup() {
  const data = new Map();
  const store = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  const tails = new Map();
  const locks = { request(name, action) { const result = (tails.get(name) || Promise.resolve()).then(action); tails.set(name, result.catch(() => {})); return result; } };
  function page(content, lock = locks) {
    const ids = ['status', 'pending', 'pending-content', 'pending-note', 'incoming', 'shared', 'note', 'save', 'save-note', 'discard', 'queue-content', 'duplicate', 'duplicate-detail', 'duplicate-save', 'duplicate-cancel'];
    const elements = Object.fromEntries(ids.map(id => [id, { hidden: false, value: '', textContent: '', addEventListener(_event, fn) { this.click = fn; } }]));
    const document = { querySelector: selector => selector === '#received' ? (content === undefined ? null : { value: content }) : elements[selector.slice(1)] };
    vm.runInNewContext(source, { document, localStorage: store, navigator: lock ? { locks: lock } : {}, crypto: { randomUUID: () => Math.random().toString() }, URL, URLSearchParams });
    return elements;
  }
  return { store, page, locks, settled: () => tails.get(legacyKey) || Promise.resolve() };
}

test('una captura nueva enviada en lote crea seguimiento pendiente sin modificar archivos anteriores', async () => {
  const { store, page, locks, settled } = setup();
  const legacy = JSON.stringify({ id: 'viejo', content: 'original', note: 'nota', drive: { id: 'recuperación' } });
  store.setItem(legacyKey, legacy);
  const files = new Map([['antiguo', { id: 'antiguo', content: 'ficha anterior sin seguimiento' }]]);
  const original = JSON.stringify(files.get('antiguo'));
  let next = 0;
  const fetch = async (url, init) => {
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: [`id-${++next}`] }) };
    if (init.method === 'POST') {
      const metadata = JSON.parse(init.body.split('\r\n\r\n')[1].split('\r\n--')[0]);
      const content = init.body.split('\r\n\r\n')[2].split('\r\n--')[0];
      files.set(metadata.id, { ...metadata, content, trashed: false });
      return { ok: true };
    }
    const file = files.get(new URL(url).pathname.split('/').pop());
    if (!file) return { ok: false, status: 404 };
    return url.includes('alt=media') ? { ok: true, text: async () => file.content } : { ok: true, json: async () => file };
  };
  const view = page('captura nueva'); await settled();
  view.note.value = 'nota nueva'; await view.save.click();
  assert.equal((await sendBatch({ token: 'token', account: 'cuenta', folder: { id: 'carpeta' }, storage: store, locks, fetch })).status, 'complete');
  const [item] = JSON.parse(store.getItem(queueKey));
  assert.equal(item.status, 'verified');
  assert.equal(files.get(item.drive.id).content, `# Ficha de prueba\n\nCaptura: ${item.id}\n\nContenido:\ncaptura nueva\n\nNota:\nnota nueva\n`);
  assert.deepEqual(JSON.parse(files.get(item.drive.trackingId).content), { captureId: item.drive.id, status: 'pending' });
  assert.deepEqual(files.get(item.drive.trackingId).parents, ['carpeta']);
  assert.equal(files.size, 3);
  assert.equal(JSON.stringify(files.get('antiguo')), original);
  assert.equal(store.getItem(legacyKey), legacy);
});

test('una captura entrante se conserva mientras el lote espera la red', async () => {
  const { store, page, locks, settled } = setup();
  const legacy = JSON.stringify({ id: 'viejo', content: 'original', note: 'nota', drive: { id: 'recuperación' } });
  store.setItem(legacyKey, legacy);
  page('primera'); await settled();
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { started = resolve; });
  const fetch = async () => { started(); await gate; return { ok: false }; };
  const batch = sendBatch({ token: 'token', account: 'cuenta', folder: { id: 'carpeta' }, storage: store, locks, fetch });
  await waiting;
  page('segunda');
  const persisted = await Promise.race([settled().then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 100))]);
  release(); await batch; await settled();
  assert.equal(persisted, true);
  assert.deepEqual(JSON.parse(store.getItem(queueKey)).map(item => item.content), ['primera', 'segunda']);
  assert.equal(store.getItem(legacyKey), legacy);
});

test('cada captura se acumula automáticamente bajo el bloqueo sin alterar la identidad anterior', async () => {
  const { store, page, settled } = setup();
  const original = JSON.stringify({ id: 'viejo', content: 'original', note: 'nota', drive: { id: 'recuperación' } });
  store.setItem(legacyKey, original);
  page('primera'); page('segunda');
  await settled();
  assert.equal(store.getItem(legacyKey), original);
  assert.deepEqual(JSON.parse(store.getItem(queueKey)).map(({ content, note }) => ({ content, note })), [{ content: 'primera', note: '' }, { content: 'segunda', note: '' }]);
});

test('la bandeja muestra contenido y nota guardados después de recargar', async () => {
  const { page, settled } = setup();
  const view = page('text: https://example.test/?a=1&b=2');
  await settled();
  view.note.value = 'nota asociada';
  await view.save.click();
  const reloaded = page();
  assert.match(reloaded['queue-content'].textContent, /text: https:\/\/example\.test\/\?a=1&b=2/);
  assert.match(reloaded['queue-content'].textContent, /nota asociada/);
});

test('un envío con identidad protege la nota y muestra estados individuales', async () => {
  const { store, page, settled } = setup();
  const view = page('original'); await settled();
  const queue = JSON.parse(store.getItem(queueKey));
  queue[0].drive = { id: 'recuperación' }; queue[0].status = 'uncertain';
  queue.push({ id: '2', content: 'otra', note: 'nota', status: 'verified' });
  const before = JSON.stringify(queue); store.setItem(queueKey, before);
  view.note.value = 'no sobrescribir'; await view.save.click();
  assert.equal(store.getItem(queueKey), before);
  assert.match(view.status.textContent, /protegido/);
  const reloaded = page();
  assert.match(reloaded['queue-content'].textContent, /Resultado incierto/);
  assert.match(reloaded['queue-content'].textContent, /Verificada en Drive/);
});

test('sin bloqueo conserva la captura visible y la bandeja anterior', async () => {
  const { store, page } = setup();
  const original = '[{"id":"1","content":"anterior","note":"nota"}]';
  store.setItem(queueKey, original);
  const view = page('nuevo', null);
  await view.save.click();
  assert.equal(store.getItem(queueKey), original);
  assert.equal(view.incoming.hidden, false);
  assert.equal(view.shared.textContent, 'nuevo');
  assert.match(view.status.textContent, /bloqueo seguro/);
});

test('fallo local conserva contenido y permite reintentar sin modificar registros anteriores', async () => {
  const { store, page, settled } = setup();
  const original = '[{"id":"1","content":"anterior","note":"nota"}]';
  store.setItem(queueKey, original);
  const write = store.setItem; store.setItem = () => { throw new Error('cuota'); };
  const view = page('nuevo'); await settled();
  assert.equal(store.getItem(queueKey), original);
  assert.equal(view.incoming.hidden, false);
  assert.equal(view.shared.textContent, 'nuevo');
  view.note.value = 'nota nueva'; store.setItem = write;
  await view.save.click();
  assert.deepEqual(JSON.parse(store.getItem(queueKey)).map(({ content, note }) => ({ content, note })), [{ content: 'anterior', note: 'nota' }, { content: 'nuevo', note: 'nota nueva' }]);
});
