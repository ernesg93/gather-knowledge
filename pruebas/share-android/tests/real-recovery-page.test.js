import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindRecovery } from '../../prueba-registro-drive/page.js';

function fixture() {
  const data = new Map(), calls = [], files = new Map();
  const elements = Object.fromEntries(['signin', 'folder', 'run', 'search', 'lose', 'selection', 'status'].map(id => [id, { disabled: false, checked: false, textContent: '', addEventListener(_type, fn) { this.click = fn; } }]));
  let uid = 'user', confirmed = true, denied = false, postError = false, postErrorReads = 0, prompt = '';
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method });
    if (denied) return { ok: false };
    if (new URL(url).searchParams.has('q')) return { ok: true, json: async () => ({ files: [...files.values()].map(({ id, name }) => ({ id, name })) }) };
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: ['fixed-id'] }) };
    if (init.method === 'POST') {
      if (postError) return { get ok() { postErrorReads++; return false; } };
      const metadata = JSON.parse(init.body.split('\r\n\r\n')[1].split('\r\n--')[0]);
      const content = init.body.split('\r\n\r\n')[2].split('\r\n--')[0];
      files.set('fixed-id', { ...metadata, content, trashed: false });
      return { ok: true };
    }
    const file = files.get('fixed-id');
    if (!file) return { ok: false };
    return url.includes('alt=media') ? { ok: true, text: async () => file.content } : { ok: true, json: async () => file };
  };
  function load(locks = { request: async (_key, fn) => fn() }) {
    bindRecovery({ elements, login: async () => ({ uid, token: 'secret-token' }), pick: async () => ({ id: 'folder-id', name: 'Test folder' }), storage, fetch, locks, confirm: value => { prompt = value; return confirmed; } });
    return elements;
  }
  return { data, calls, files, load, set uid(v) { uid = v; }, set confirmed(v) { confirmed = v; }, set denied(v) { denied = v; }, set postError(v) { postError = v; }, get postErrorReads() { return postErrorReads; }, get prompt() { return prompt; } };
}

async function connect(e) { await e.signin.click(); await e.folder.click(); }

test('separate search requires a selected folder and never creates or changes local storage', async () => {
  const f = fixture(), e = f.load();
  assert.equal(e.search.disabled, true);
  await e.search.click(); assert.equal(f.calls.length, 0);
  await e.signin.click(); await e.search.click(); assert.equal(f.calls.length, 0);
  await e.folder.click(); assert.equal(e.search.disabled, false);
  await e.search.click(); assert.match(e.status.textContent, /inciert/i);
  assert.equal(f.data.size, 0); assert.ok(f.calls.every(call => call.method === 'GET'));
  f.files.set('fixed-id', { id: 'fixed-id', name: 'recovery-fixed-id.json', mimeType: 'application/json', parents: ['folder-id'], trashed: false, content: '{"fiction":"Registro de prueba ficticio"}' });
  await e.search.click(); assert.match(e.status.textContent, /verificad/i);
  assert.equal(f.data.size, 0); assert.ok(f.calls.every(call => call.method === 'GET'));
});
test('explicit confirmation names destination; cancellation and missing lock never write', async () => {
  const f = fixture(); let e = f.load(); await connect(e); f.confirmed = false; await e.run.click();
  assert.match(f.prompt, /Test folder/); assert.match(f.prompt, /folder-id/); assert.match(f.prompt, /user/);
  assert.equal(f.calls.length, 0); assert.equal(f.data.size, 0);
  f.confirmed = true; e = f.load(null); await connect(e); await e.run.click();
  assert.equal(f.calls.length, 0); assert.equal(f.data.size, 0); assert.match(e.status.textContent, /inciert/i);
});

test('denied permission stays uncertain without create or vault writes', async () => {
  const f = fixture(), e = f.load(); await connect(e); f.denied = true; await e.run.click();
  assert.match(e.status.textContent, /inciert/i); assert.equal(f.data.size, 0); assert.equal(f.calls.filter(c => c.method === 'POST').length, 0);
});

test('creation error is passed through when loss simulation is enabled', async () => {
  const f = fixture(), e = f.load(); await connect(e); f.postError = true; e.lose.checked = true; await e.run.click();
  assert.equal(f.postErrorReads, 2); // The simulator checks success and recovery receives the original error.
  assert.match(e.status.textContent, /inciert/i); assert.equal(f.files.size, 0);
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 1); assert.equal(f.calls.length, 2);
  assert.deepEqual([...f.data.keys()], ['prueba-registro-drive-record']);
});

test('successful creation without loss simulation verifies', async () => {
  const f = fixture(), e = f.load(); await connect(e); await e.run.click();
  assert.match(e.status.textContent, /verificad/i); assert.equal(f.files.size, 1);
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 1);
});

test('lost response reload requires reconnect and same identity, then verifies without duplication; conflict stays uncertain', async () => {
  const f = fixture(); let e = f.load(); await connect(e); e.lose.checked = true; await e.run.click();
  assert.equal(e.status.textContent, 'El servidor respondió correctamente; la respuesta fue descartada deliberadamente. El registro sigue pendiente de verificación. Conservá la identidad y volvé a comprobar.');
  assert.equal(f.files.size, 1); assert.equal(f.calls.filter(c => c.method === 'POST').length, 1); assert.equal(f.calls.length, 2);
  assert.deepEqual([...f.data.keys()], ['prueba-registro-drive-record']); assert.doesNotMatch([...f.data.values()][0], /secret-token/);
  e = f.load(); e.lose.checked = false; const before = f.calls.length; await e.run.click(); assert.equal(f.calls.length, before);
  f.uid = 'other'; await connect(e); await e.run.click(); assert.match(e.status.textContent, /inciert/i); assert.equal(f.calls.length, before);
  f.uid = 'user'; await connect(e); await e.run.click(); assert.match(e.status.textContent, /verificad/i); assert.equal(f.calls.filter(c => c.method === 'POST').length, 1);
  f.files.get('fixed-id').content = 'conflict'; await e.run.click(); assert.match(e.status.textContent, /inciert/i); assert.equal(f.calls.filter(c => c.method === 'POST').length, 1);
});
