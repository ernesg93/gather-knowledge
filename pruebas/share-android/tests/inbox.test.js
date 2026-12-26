import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listCaptureInbox, readCaptureOriginal } from '../../../src/services/captureInbox.ts';

test('lista fichas reconocidas con seguimiento validado o estado sin determinar', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('alt=media')) return { ok: true, text: async () => JSON.stringify({ captureId: 'one', status: 'pending' }) };
    if (new URL(url).pathname.endsWith('/state')) return { ok: true, json: async () => ({ id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json', parents: ['folder'], trashed: false }) };
    return { ok: true, json: async () => ({ files: [
      { id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown' },
      { id: 'two', name: 'synapse-prueba-two.md', mimeType: 'text/markdown' },
      { id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json' },
      { id: 'other', name: 'otro.md', mimeType: 'text/markdown' },
    ] }) };
  };
  const items = await listCaptureInbox('token', 'folder', fetch);
  assert.deepEqual(items.map(({ id, status }) => ({ id, status })), [{ id: 'one', status: 'pending' }, { id: 'two', status: 'unknown' }]);
  assert.ok(calls.every(call => !call.init.method || call.init.method === 'GET'));
  assert.ok(calls.every(call => call.init.headers.Authorization === 'Bearer token'));
});

test('identifica una captura procesada solo con seguimiento validado', async () => {
  const fetch = async (url) => url.includes('alt=media')
    ? { ok: true, text: async () => JSON.stringify({ captureId: 'one', status: 'processed' }) }
    : new URL(url).pathname.endsWith('/state')
      ? { ok: true, json: async () => ({ id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json', parents: ['folder'], trashed: false }) }
      : { ok: true, json: async () => ({ files: [{ id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown' }, { id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json' }] }) };
  assert.equal((await listCaptureInbox('token', 'folder', fetch))[0].status, 'processed');
});

test('consulta todas las páginas sin modificar archivos', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const second = new URL(url).searchParams.has('pageToken');
    return { ok: true, json: async () => second
      ? { files: [{ id: 'two', name: 'synapse-prueba-two.md', mimeType: 'text/markdown' }] }
      : { files: [{ id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown' }], nextPageToken: 'next' } };
  };
  const items = await listCaptureInbox('token', 'folder', fetch);
  assert.deepEqual(items.map(item => item.id), ['one', 'two']);
  assert.ok(calls.every(call => !call.init.method || call.init.method === 'GET'));
  assert.ok(calls.every(call => new URL(call.url).searchParams.get('q').includes("'folder' in parents")));
});

test('un error al leer el seguimiento no se presenta como estado conocido ni listado completo', async () => {
  const fetch = async (url) => url.includes('alt=media') ? { ok: false, status: 403 } : new URL(url).pathname.endsWith('/state') ? { ok: true, json: async () => ({ id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json', parents: ['folder'], trashed: false }) } : { ok: true, json: async () => ({ files: [{ id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown' }, { id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json' }] }) };
  await assert.rejects(listCaptureInbox('token', 'folder', fetch));
});

test('no lee una ficha que ya no pertenece a la carpeta elegida', async () => {
  let mediaReads = 0;
  const fetch = async (url) => {
    if (url.includes('alt=media')) { mediaReads++; return { ok: true, text: async () => 'no autorizado' }; }
    return { ok: true, json: async () => ({ id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown', parents: ['otra'], trashed: false }) };
  };
  const previous = globalThis.fetch;
  globalThis.fetch = fetch;
  try { await assert.rejects(readCaptureOriginal('token', 'folder', 'one')); }
  finally { globalThis.fetch = previous; }
  assert.equal(mediaReads, 0);
});

test('no lee seguimiento movido fuera de la carpeta elegida', async () => {
  let mediaReads = 0;
  const fetch = async (url) => {
    if (url.includes('alt=media')) { mediaReads++; return { ok: true, text: async () => '{"captureId":"one","status":"pending"}' }; }
    if (new URL(url).pathname.endsWith('/state')) return { ok: true, json: async () => ({ id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json', parents: ['otra'], trashed: false }) };
    return { ok: true, json: async () => ({ files: [{ id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown' }, { id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json' }] }) };
  };
  await assert.rejects(listCaptureInbox('token', 'folder', fetch));
  assert.equal(mediaReads, 0);
});

test('un seguimiento con identidad distinta no convierte la ficha en pendiente', async () => {
  const fetch = async (url) => url.includes('alt=media')
    ? { ok: true, text: async () => JSON.stringify({ captureId: 'otro', status: 'pending' }) }
    : new URL(url).pathname.endsWith('/state')
      ? { ok: true, json: async () => ({ id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json', parents: ['folder'], trashed: false }) }
      : { ok: true, json: async () => ({ files: [{ id: 'one', name: 'synapse-prueba-one.md', mimeType: 'text/markdown' }, { id: 'state', name: 'synapse-seguimiento-one.json', mimeType: 'application/json' }] }) };
  assert.equal((await listCaptureInbox('token', 'folder', fetch))[0].status, 'unknown');
});
