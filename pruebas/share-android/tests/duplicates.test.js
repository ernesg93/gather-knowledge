import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../main.js', import.meta.url), 'utf8');
const queueKey = 'share-android-queue';
function setup(initial = []) {
  const data = new Map([[queueKey, JSON.stringify(initial)]]);
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  let tail = Promise.resolve(), nextId = 0;
  const locks = { request(_key, action) { const result = tail.then(action); tail = result.catch(() => {}); return result; } };
  function page(content) {
    const ids = ['status', 'pending', 'pending-content', 'pending-note', 'incoming', 'shared', 'note', 'save', 'save-note', 'discard', 'queue-content', 'duplicate', 'duplicate-detail', 'duplicate-save', 'duplicate-cancel'];
    const elements = Object.fromEntries(ids.map(id => [id, { hidden: false, value: '', textContent: '', addEventListener(_event, fn) { this.click = fn; } }]));
    const document = { querySelector: selector => selector === '#received' ? { value: content } : elements[selector.slice(1)] };
    vm.runInNewContext(source, { document, localStorage: storage, navigator: { locks }, crypto: { randomUUID: () => String(++nextId) }, URL, URLSearchParams });
    return elements;
  }
  return { storage, page, settled: () => tail, queue: () => JSON.parse(storage.getItem(queueKey)) };
}
const entry = content => ({ id: 'old', content, note: 'nota anterior' });

test('YouTube: advierte mismo video con otro minuto y permite guardar original y nota', async () => {
  const env = setup([entry('https://www.youtube.com/watch?v=abcdefghijk&t=10')]);
  const view = env.page('https://youtu.be/abcdefghijk?t=30'); await env.settled();
  assert.equal(env.queue().length, 1); assert.equal(view.duplicate.hidden, false);
  assert.match(view['duplicate-detail'].textContent, /10/); assert.match(view['duplicate-detail'].textContent, /30/);
  view.note.value = 'nota nueva'; await view['duplicate-save'].click();
  assert.deepEqual(env.queue().map(({ content, note }) => ({ content, note })), [{ content: 'https://www.youtube.com/watch?v=abcdefghijk&t=10', note: 'nota anterior' }, { content: 'https://youtu.be/abcdefghijk?t=30', note: 'nota nueva' }]);
});

for (const [previous, incoming] of [
  ['https://www.youtube.com/watch?v=abcdefghijk&t=60', 'https://youtu.be/abcdefghijk?t=1m'],
  ['https://www.youtube.com/watch?v=abcdefghijk', 'https://youtu.be/abcdefghijk?t=0'],
]) {
  test(`YouTube: tiempos equivalentes no indican inicio distinto: ${previous} / ${incoming}`, async () => {
    const env = setup([entry(previous)]), view = env.page(incoming); await env.settled();
    assert.deepEqual(env.queue(), [entry(previous)]);
    assert.equal(view.duplicate.hidden, false);
    assert.equal(view['duplicate-detail'].textContent, `Posible coincidencia: ${previous}`);
    view.note.value = 'nota nueva'; await view['duplicate-save'].click();
    assert.deepEqual(env.queue().map(({ content, note }) => ({ content, note })), [
      { content: previous, note: 'nota anterior' }, { content: incoming, note: 'nota nueva' },
    ]);
  });
}

for (const [previousTime, incomingTime] of [['inicio', '0'], ['0', 'inicio']]) {
  test(`YouTube: inicio literal y cero conservan aviso: ${previousTime} / ${incomingTime}`, async () => {
    const previous = `https://www.youtube.com/watch?v=abcdefghijk&t=${previousTime}`;
    const incoming = `https://youtu.be/abcdefghijk?t=${incomingTime}`;
    const env = setup([entry(previous)]), view = env.page(incoming); await env.settled();
    assert.deepEqual(env.queue(), [entry(previous)]);
    assert.equal(view.duplicate.hidden, false);
    assert.equal(view['duplicate-detail'].textContent, `Posible coincidencia: ${previous}\nInicio anterior: ${previousTime}; inicio recibido: ${incomingTime}`);
    view.note.value = 'nota nueva'; await view['duplicate-save'].click();
    assert.deepEqual(env.queue().map(({ content, note }) => ({ content, note })), [
      { content: previous, note: 'nota anterior' }, { content: incoming, note: 'nota nueva' },
    ]);
  });
}

test('cancelar conserva bandeja y borrador y no guarda al reintentar sin elección', async () => {
  const env = setup([entry('https://example.com/article')]);
  const legacy = JSON.stringify({ id: 'draft', content: 'original', note: 'nota', drive: { id: 'drive' } }); env.storage.setItem('share-android-draft', legacy);
  const view = env.page('https://example.com/article'); await env.settled();
  view.note.value = 'sin perder'; await view['duplicate-cancel'].click(); await view.save.click();
  assert.equal(env.queue().length, 1); assert.equal(env.storage.getItem('share-android-draft'), legacy); assert.equal(view.note.value, 'sin perder'); assert.equal(view.shared.textContent, 'https://example.com/article');
});

test('identifica publicaciones inequívocas y campañas conocidas, no parámetros desconocidos ni enlaces ambiguos', async () => {
  for (const [a, b, duplicate] of [
    ['https://www.instagram.com/p/ABC123/', 'https://instagram.com/p/ABC123/', true],
    ['https://www.facebook.com/alguien/posts/12345', 'https://facebook.com/alguien/posts/12345', true],
    ['https://example.com/a?utm_source=x', 'https://example.com/a?utm_source=y', true],
    ['https://example.com/a?ref=uno', 'https://example.com/a?ref=dos', false],
    ['https://fb.watch/abc', 'https://fb.watch/abc', false],
    ['https://instagram.com/stories/user/123', 'https://instagram.com/stories/user/123', false],
    ['https://youtube.com/playlist?list=abc', 'https://youtube.com/playlist?list=abc', false],
    ['https://l.facebook.com/redirect', 'https://l.facebook.com/redirect', false],
  ]) {
    const env = setup([entry(a)]), view = env.page(b); await env.settled();
    assert.equal(env.queue().length, duplicate ? 1 : 2, `${a} / ${b}`);
    if (duplicate) assert.equal(view.duplicate.hidden, false);
  }
});

for (const url of ['https://fb.me/abc', 'https://goo.gl/abc']) {
  test(`${url}: enlace corto queda sin determinar y se conserva original`, async () => {
    const env = setup([entry(url)]), view = env.page(url); await env.settled();
    assert.deepEqual(env.queue().map(({ content, note }) => ({ content, note })), [
      { content: url, note: 'nota anterior' }, { content: url, note: '' },
    ]);
    assert.equal(view.shared.textContent, url);
  });
}

test('Instagram compara shortcode entre p y reel y conserva ambos originales y notas', async () => {
  const original = 'https://www.instagram.com/p/ABC123/';
  const incoming = 'https://instagram.com/reel/ABC123/?utm_source=share';
  const env = setup([entry(original)]), view = env.page(incoming); await env.settled();
  assert.deepEqual(env.queue(), [entry(original)]);
  assert.equal(view.duplicate.hidden, false);
  assert.match(view['duplicate-detail'].textContent, /instagram\.com\/p\/ABC123/);
  view.note.value = 'nota nueva'; await view['duplicate-save'].click();
  assert.deepEqual(env.queue().map(({ content, note }) => ({ content, note })), [
    { content: original, note: 'nota anterior' }, { content: incoming, note: 'nota nueva' },
  ]);
});

test('capturas simultáneas se comparan bajo bloqueo y fallo de escritura permite reintentar', async () => {
  const env = setup(), a = env.page('https://example.com/a'), b = env.page('https://example.com/a'); await env.settled();
  assert.equal(env.queue().length, 1); assert.equal(b.duplicate.hidden, false);
  const write = env.storage.setItem; env.storage.setItem = () => { throw Error('cuota'); };
  await b['duplicate-save'].click(); assert.equal(env.queue().length, 1); assert.match(b.status.textContent, /almacenamiento/);
  env.storage.setItem = write; await b['duplicate-save'].click(); assert.equal(env.queue().length, 2);
  assert.equal(a.shared.textContent, 'https://example.com/a');
});
