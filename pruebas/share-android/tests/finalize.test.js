import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as drive from '../drive.js';

function fixture() {
  const content = '# Ficha de prueba\n\nCaptura: d\n\nContenido:\nenlace\n\nNota:\nnota\n';
  let raw = JSON.stringify({ id: 'd', content: 'enlace', note: 'nota', trackingVersion: 1, drive: { id: 'file', trackingId: 'track', account: 'account', folderId: 'folder', content } });
  const draft = JSON.parse(raw), initial = raw, calls = [];
  let held = false, mode = 'ok';
  const storage = { getItem: () => raw, removeItem: () => { assert.equal(held, true); raw = null; } };
  const locks = { request: async (key, action) => { assert.equal(key, 'share-android-draft'); held = true; try { return await action(); } finally { held = false; } } };
  const fetch = async (url, init) => {
    assert.equal(held, true); calls.push({ url, method: init.method || 'GET' });
    if (mode === 'changed') raw = JSON.stringify({ ...draft, note: 'otro' });
    if (mode === 'error') return { ok: false, status: 503 };
    const id = new URL(url).pathname.split('/').pop();
    if (url.includes('alt=media')) return { ok: true, text: async () => id === 'file' ? content : JSON.stringify({ captureId: 'file', status: mode === 'conflict' ? 'processed' : 'pending' }) };
    return { ok: true, json: async () => ({ id, name: id === 'file' ? 'synapse-prueba-file.md' : 'synapse-seguimiento-file.json', mimeType: id === 'file' ? 'text/markdown' : 'application/json', parents: ['folder'], trashed: false }) };
  };
  return { initial, calls, get raw() { return raw; }, set mode(value) { mode = value; }, run(overrides = {}) { return drive.finalizeDraft({ token: 'token', account: 'account', folder: { id: 'folder' }, draft, storage, locks, fetch, ...overrides }); } };
}

test('finalizar verifica ficha y seguimiento pendientes bajo bloqueo sin escribir en Drive', async () => {
  assert.equal(typeof drive.finalizeDraft, 'function');
  const s = fixture();
  assert.equal((await s.run()).status, 'finalized');
  assert.equal(s.raw, null);
  assert.equal(s.calls.length, 4);
  assert.ok(s.calls.every(call => call.method === 'GET'));
});

test('incertidumbre, conflicto, cambio o falta de bloqueo conservan el borrador sin escribir en Drive', async () => {
  for (const mode of ['error', 'conflict', 'changed', 'lock']) {
    const s = fixture(); s.mode = mode;
    const result = await s.run(mode === 'lock' ? { locks: null } : {});
    assert.notEqual(result.status, 'finalized', mode);
    assert.equal(s.raw, mode === 'changed' ? JSON.stringify({ ...JSON.parse(s.initial), note: 'otro' }) : s.initial, mode);
    assert.ok(s.calls.every(call => call.method === 'GET'));
  }
});

test('un intento previo sin seguimiento no puede finalizarse ni crear archivos', async () => {
  const s = fixture(); const draft = JSON.parse(s.initial); delete draft.drive.trackingId;
  const result = await s.run({ draft, storage: { getItem: () => JSON.stringify(draft), removeItem: () => assert.fail('no borrar') } });
  assert.notEqual(result.status, 'finalized'); assert.equal(s.calls.length, 0);
});
