import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as inbox from '../../../src/services/captureInbox.ts';

test('prepara una captura inequívoca para la cola conservando el original como contexto', () => {
  const original = '# Ficha de prueba\n\nCaptura: borrador-distinto\n\nContenido:\ntext: https://example.com/a\n\nNota:\nUna nota\n';
  const item = inbox.prepareCaptureForReview('one', original, 'folder');
  assert.deepEqual(item.captureInbox, { folderId: 'folder', fileId: 'one', original });
  assert.equal(item.url, 'https://example.com/a');
  assert.equal(item.customFocus, original);
  assert.equal(item.status, 'queued');
  assert.equal(item.inputType, 'url');
});

test('prepara una URL con paréntesis equilibrados conservando el original', () => {
  const url = 'https://en.wikipedia.org/wiki/Function_(mathematics)';
  const original = `# Ficha de prueba\n\nCaptura: one\n\nContenido:\n${url}\n\nNota:\nUna nota\n`;
  const item = inbox.prepareCaptureForReview('one', original, 'folder');
  assert.equal(item.url, url);
  assert.equal(item.displayLabel, url);
  assert.deepEqual(item.captureInbox, { folderId: 'folder', fileId: 'one', original });
  assert.equal(item.customFocus, original);
});

test('acepta paréntesis anidados equilibrados y rechaza enlaces ambiguos', () => {
  const capture = url => `# Ficha de prueba\n\nCaptura: one\n\nContenido:\n${url}\n\nNota:\nnota\n`;
  const url = 'https://example.com/a_(b_(c))';
  const original = capture(url);
  const item = inbox.prepareCaptureForReview('one', original, 'folder');
  assert.equal(item.url, url);
  assert.equal(item.displayLabel, url);
  assert.equal(item.captureInbox.original, original);
  for (const invalid of ['https://example.com/a_(b_(c)))', 'https://example.com/a_(b_(c)', 'https://example.com/a_(b_(c)).', 'https://example.com/a https://example.org/b']) {
    assert.throws(() => inbox.prepareCaptureForReview('one', capture(invalid), 'folder'), /un solo enlace inequívoco/);
  }
});

test('conserva una URL válida con paréntesis de apertura en la consulta', () => {
  const url = 'https://example.com/search?q=(draft';
  const original = `# Ficha de prueba\n\nCaptura: one\n\nContenido:\n${url}\n\nNota:\nnota\n`;
  const item = inbox.prepareCaptureForReview('one', original, 'folder');
  assert.equal(item.url, url);
  assert.equal(item.captureInbox.original, original);
});

test('el análisis conserva el original al editar o borrar el foco de una captura', () => {
  const original = '# Ficha de prueba\n\nCaptura: one\n\nContenido:\nhttps://example.com/a\n\nNota:\nUna nota importante\n';
  const queued = inbox.prepareCaptureForReview('one', original, 'folder');
  const index = { schemaConfig: {}, wikiPages: [], sources: [] };
  for (const focus of ['foco editado', '']) {
    const request = inbox.buildCaptureAnalyzeRequest({ ...queued, customFocus: focus }, 'foco global', 'standard', index);
    assert.ok(request.focusPrompt.includes(original));
    assert.ok(request.focusPrompt.includes(focus || 'foco global'));
    assert.equal(request.url, 'https://example.com/a');
  }
});

test('el análisis ordinario conserva la prioridad de foco anterior', () => {
  const index = { schemaConfig: {}, wikiPages: [], sources: [] };
  const item = { inputType: 'url', url: 'https://example.com', customFocus: '  específico  ', manualTranscript: '' };
  assert.equal(inbox.buildCaptureAnalyzeRequest(item, 'global', 'standard', index).focusPrompt, 'específico');
  assert.equal(inbox.buildCaptureAnalyzeRequest({ ...item, customFocus: '' }, ' global ', 'standard', index).focusPrompt, 'global');
});

test('rechaza formatos ambiguos y múltiples enlaces', () => {
  for (const original of [
    '# Ficha de prueba\n\nCaptura: \n\nContenido:\nhttps://example.com\n\nNota:\nnota\n',
    '# Ficha de prueba\n\nCaptura: one\n\nContenido:\nhttps://example.com https://example.org\n\nNota:\nnota\n',
    '# Ficha de prueba\n\nCaptura: one\n\nContenido:\nhttps://example.com\n\nNota:\nnota\n\nNota:\notra\n',
    '# Ficha de prueba\n\nCaptura: one\n\nContenido:\ntexto\n\nNota:\nnota\n',
  ]) assert.throws(() => inbox.prepareCaptureForReview('one', original));
});

test('solo confirma el seguimiento de capturas cuyos guardados fueron confirmados', async () => {
  const calls = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const operation = inbox.trackConfirmedCaptures(
    [{ id: 'b', captureInbox: { folderId: 'folder-b', fileId: 'file-b' } }],
    async () => { await gate; return ['b']; },
    async (...args) => { calls.push(args); return 'confirmed'; }
  );
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, []);
  release();
  assert.deepEqual(await operation, []);
  assert.deepEqual(calls, [['folder-b', 'file-b']]);
});

test('un guardado rechazado o una identidad de resultado distinta no actualizan seguimiento', async () => {
  for (const completed of [null, [], ['otra-revisión'], ['file']]) {
    const items = [{ id: 'capture_file', captureInbox: { folderId: 'folder', fileId: 'file' } }];
    const before = structuredClone(items);
    let marks = 0;
    const run = () => inbox.trackConfirmedCaptures(items, async () => {
      if (completed === null) throw new Error('falló el guardado');
      return completed;
    }, async () => { marks++; return 'confirmed'; });
    if (completed === null) await assert.rejects(run, /falló el guardado/);
    else assert.deepEqual(await run(), []);
    assert.equal(marks, 0);
    assert.deepEqual(items, before);
  }
});

test('rechaza una captura de bandeja junto a cualquier otra selección antes de guardar o actualizar', async () => {
  const capture = { id: 'a', captureInbox: { folderId: 'folder', fileId: 'file' } };
  for (const other of [{ id: 'b' }, { id: 'b', captureInbox: { folderId: 'folder', fileId: 'other' } }]) {
    let saves = 0;
    let marks = 0;
    const items = [capture, other];
    const before = structuredClone(items);
    await assert.rejects(inbox.trackConfirmedCaptures(items, async () => { saves++; return ['a', 'b']; }, async () => { marks++; return 'confirmed'; }), /guarda.*captura.*individualmente/i);
    assert.deepEqual(items, before);
    assert.equal(saves, 0);
    assert.equal(marks, 0);
  }
});

test('mantiene el guardado múltiple sin capturas de bandeja', async () => {
  let saves = 0;
  let marks = 0;
  assert.deepEqual(await inbox.trackConfirmedCaptures([{ id: 'a' }, { id: 'b' }], async () => { saves++; return ['a', 'b']; }, async () => { marks++; return 'confirmed'; }), []);
  assert.equal(saves, 1);
  assert.equal(marks, 0);
});

test('distingue rechazo e incertidumbre sin repetir el seguimiento', async () => {
  for (const [mark, expected] of [[async () => { throw new Error('rechazado'); }, 'rejected'], [async () => 'uncertain', 'uncertain']]) {
    let count = 0;
    const result = await inbox.trackConfirmedCaptures([{ id: 'a', captureInbox: { folderId: 'folder', fileId: 'file' } }], async () => ['a'], async (...args) => { count++; return mark(...args); });
    assert.deepEqual(result, [{ id: 'a', outcome: expected }]);
    assert.equal(count, 1);
  }
});

function drive(status) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const path = new URL(url).pathname;
    if (path.endsWith('/files')) return { ok: true, json: async () => ({ files: [
      { id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown' },
      { id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json' },
    ] }) };
    if (url.includes('alt=media')) return { ok: true, text: async () => path.endsWith('/state') ? JSON.stringify({ captureId: 'one', status }) : 'original y nota' };
    return { ok: true, json: async () => path.endsWith('/state')
      ? { id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json', parents: ['folder'], trashed: false }
      : { id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown', parents: ['folder'], trashed: false } };
  };
  return { fetch, calls };
}

function transitionDrive({ record = { captureId: 'one', status: 'pending', note: 'conservar' }, captureParents = ['folder'], stateParents = ['folder'], duplicate = false, patchFailure = false, readbackFailure = false } = {}) {
  const calls = [];
  let stored = { ...record };
  let writes = 0;
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    const parsed = new URL(url);
    const path = parsed.pathname;
    if (init.method === 'PATCH') {
      writes++;
      stored = JSON.parse(init.body);
      if (patchFailure) throw new Error('connection lost');
      return { ok: true };
    }
    if (path.endsWith('/files')) return { ok: true, json: async () => ({ files: [
      { id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown' },
      { id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json' },
      ...(duplicate ? [{ id: 'state2', name: 'synapse-seguimiento-one.json', mimeType: 'application/json' }] : []),
    ] }) };
    if (parsed.searchParams.get('alt') === 'media') {
      if (writes && readbackFailure) throw new Error('connection lost');
      return { ok: true, text: async () => JSON.stringify(stored) };
    }
    return { ok: true, json: async () => path.endsWith('/state')
      ? { id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json', parents: stateParents, trashed: false }
      : { id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown', parents: captureParents, trashed: false } };
  };
  return { fetch, calls, stored: () => stored, writes: () => writes };
}

test('confirma el seguimiento procesado mediante lectura posterior sin modificar el original', async () => {
  const mock = transitionDrive();
  assert.equal(await inbox.markCaptureProcessed('token', 'folder', 'one', mock.fetch), 'confirmed');
  assert.deepEqual(mock.stored(), { captureId: 'one', status: 'processed', note: 'conservar' });
  assert.equal(mock.writes(), 1);
  const patch = mock.calls.find(({ init }) => init.method === 'PATCH');
  assert.equal(patch.url, 'https://www.googleapis.com/upload/drive/v3/files/state?uploadType=media');
  assert.equal(patch.init.headers.Authorization, 'Bearer token');
  assert.equal(patch.init.headers['Content-Type'], 'application/json');
  assert.equal(mock.calls.at(-1).url, 'https://www.googleapis.com/drive/v3/files/state?alt=media');
  assert.ok(mock.calls.every(({ url, init }) => init.method !== 'PATCH' || !url.includes('/one')));
});

test('rechaza identidad, carpeta o estado no verificables sin escribir', async () => {
  for (const options of [
    { record: { captureId: 'otro', status: 'pending' } },
    { record: { captureId: 'one', status: 'processed' } },
    { captureParents: ['otra'] }, { stateParents: ['otra'] }, { duplicate: true },
  ]) {
    const mock = transitionDrive(options);
    const original = mock.stored();
    await assert.rejects(inbox.markCaptureProcessed('token', 'folder', 'one', mock.fetch));
    assert.deepEqual(mock.stored(), original);
    assert.equal(mock.writes(), 0);
  }
});

test('informa incertidumbre sin reintentar si falla la actualización o su confirmación', async () => {
  for (const options of [{ patchFailure: true }, { readbackFailure: true }]) {
    const mock = transitionDrive(options);
    assert.equal(await inbox.markCaptureProcessed('token', 'folder', 'one', mock.fetch), 'uncertain');
    assert.equal(mock.writes(), 1);
    assert.equal(mock.stored().status, 'processed'); // El fallo no demuestra que Drive no haya escrito.
  }
});

test('lee una sola ficha pendiente verificada sin modificar Drive', async () => {
  const mock = drive('pending');
  const previous = globalThis.fetch;
  globalThis.fetch = mock.fetch;
  try { assert.equal(await inbox.readPendingCapture('token', 'folder', 'one'), 'original y nota'); }
  finally { globalThis.fetch = previous; }
  assert.ok(mock.calls.every(({ init }) => !init.method || init.method === 'GET'));
});

test('rechaza fichas procesadas o de estado desconocido sin leer su contenido', async () => {
  for (const status of ['processed', 'other']) {
    const mock = drive(status);
    const previous = globalThis.fetch;
    globalThis.fetch = mock.fetch;
    try { await assert.rejects(inbox.readPendingCapture('token', 'folder', 'one')); }
    finally { globalThis.fetch = previous; }
    assert.ok(!mock.calls.some(({ url }) => url.includes('/one?alt=media')));
    assert.ok(mock.calls.every(({ init }) => !init.method || init.method === 'GET'));
  }
});
