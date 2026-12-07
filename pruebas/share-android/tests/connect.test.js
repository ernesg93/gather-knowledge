import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bindDrive } from '../connect-ui.js';
import { saveToDrive } from '../drive.js';

function setup() {
  const ids = ['signin', 'folder', 'drive-save', 'drive-retry', 'drive-finalize', 'selection', 'status', 'pending-note'];
  const el = Object.fromEntries(ids.map(id => [id, { textContent: '', value: '', disabled: false, addEventListener(_, f) { this.click = f; } }]));
  let draft = { id: 'd', content: 'enlace', note: 'nota' }, session = { token: 'secreto', uid: 'cuenta' }, choice = { id: 'f', name: 'Prueba' }, result = { status: 'verified', id: 'archivo' }, confirmed = true;
  let calls = [], refreshes = 0;
  let save = async args => { calls.push(['save', args]); return result; };
  el['pending-note'].value = 'nota';
  const deps = { elements: el, finalize: async args => { calls.push(['finalize', args]); return { status: 'finalized' }; }, login: async () => session, pick: async token => { calls.push(['pick', token]); return choice; }, save: args => save(args), readDraft: () => draft, showDraft: () => { refreshes++; }, storage: {}, locks: {}, fetch: () => {}, confirm: () => confirmed };
  bindDrive(deps);
  return { el, calls, get refreshes() { return refreshes; }, set session(v) { session = v; }, set choice(v) { choice = v; }, set result(v) { result = v; }, set confirmed(v) { confirmed = v; }, set draft(v) { draft = v; }, set save(v) { save = v; }, deps };
}

test('finalizar requiere confirmación explícita y comunica que sigue pendiente', async () => {
  const s = setup(); await s.el.signin.click(); await s.el.folder.click();
  s.draft = { id: 'd', content: 'enlace', note: 'nota', drive: { id: 'id', trackingId: 'tracking' } };
  s.confirmed = false; await s.el['drive-finalize'].click();
  assert.equal(s.calls.filter(c => c[0] === 'finalize').length, 0);
  s.confirmed = true; await s.el['drive-finalize'].click();
  assert.equal(s.calls.filter(c => c[0] === 'finalize').length, 1);
  assert.match(s.el.status.textContent, /pendiente/i);
});

test('error de sesión muestra solo un código conocido, nunca detalles sensibles', async () => {
  for (const [error, expected] of [
    [{ code: 'auth/popup-closed-by-user', message: 'token secreto' }, 'No se pudo iniciar sesión; no se confirmó ningún guardado en Drive. Código: auth/popup-closed-by-user'],
    [{ code: 'auth/token-secreto', message: 'token secreto' }, 'No se pudo iniciar sesión; no se confirmó ningún guardado en Drive.'],
  ]) {
    const ids = ['signin', 'folder', 'drive-save', 'drive-retry', 'drive-finalize', 'selection', 'status', 'pending-note'];
    const elements = Object.fromEntries(ids.map(id => [id, { textContent: '', addEventListener(_, f) { this.click = f; } }]));
    bindDrive({ elements, login: async () => { throw error; } });
    await elements.signin.click();
    assert.equal(elements.status.textContent, expected);
    assert.equal(elements.folder.disabled, true);
    assert.equal(elements['drive-save'].disabled, true);
  }
});

test('solo un 404 ofrece acción separada y exige confirmación antes de reintentar', async () => {
  const s = setup(); await s.el.signin.click(); await s.el.folder.click();
  s.draft = { id: 'd', content: 'enlace', note: 'nota', drive: { id: 'id' } };
  assert.equal(s.el['drive-retry'].disabled, true);
  s.result = { status: 'retryable' }; await s.el['drive-save'].click();
  assert.equal(s.el['drive-retry'].disabled, false);
  assert.match(s.el.status.textContent, /404.*no demuestra ausencia/i);
  const before = JSON.stringify(s.deps.readDraft());
  s.confirmed = false; await s.el['drive-retry'].click();
  assert.equal(s.calls.filter(c => c[0] === 'save').length, 1);
  assert.equal(JSON.stringify(s.deps.readDraft()), before);
  assert.equal(s.el['drive-retry'].disabled, false);
  s.confirmed = true; s.result = { status: 'uncertain' }; await s.el['drive-retry'].click();
  assert.equal(s.calls.filter(c => c[0] === 'save').length, 2);
  assert.equal(s.calls.filter(c => c[0] === 'save')[1][1].retry, true);
  assert.equal(s.el['drive-retry'].disabled, true);
});

test('cancelar tras 404 conserva el pendiente y no envía creación', async () => {
  const s = setup();
  const content = '# Ficha de prueba\n\nCaptura: d\n\nContenido:\nenlace\n\nNota:\nnota\n';
  let raw = JSON.stringify({ id: 'd', content: 'enlace', note: 'nota', drive: { id: 'id-drive', account: 'cuenta', folderId: 'f', content } });
  const before = raw; let posts = 0, reads = 0;
  const storage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  const locks = { request: async (_, action) => action() };
  const fetch = async (_, init) => { if (init.method === 'POST') posts++; else reads++; return { ok: false, status: 404 }; };
  s.draft = JSON.parse(raw);
  s.save = args => saveToDrive({ ...args, storage, locks, fetch });
  await s.el.signin.click(); await s.el.folder.click(); await s.el['drive-save'].click();
  assert.equal(reads, 1); assert.equal(posts, 0); assert.match(s.el.status.textContent, /404.*no demuestra ausencia/i);
  s.confirmed = false; await s.el['drive-retry'].click();
  assert.equal(reads, 1); assert.equal(posts, 0); assert.equal(raw, before);
  assert.equal(s.el['drive-retry'].disabled, false);
});

test('la página advierte ambos permisos antes del botón de sesión', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const button = html.indexOf('id="signin"');
  assert.ok(button > html.indexOf('https://www.googleapis.com/auth/drive.file'));
  assert.ok(button > html.indexOf('https://www.googleapis.com/auth/drive.metadata.readonly'));
  assert.match(html, /src="\.\/connect\.ts"/);
});

test('requiere sesión, carpeta y confirmación; verified solo después del guardado', async () => {
  const s = setup();
  await s.el['drive-save'].click(); assert.equal(s.calls.length, 0);
  await s.el.signin.click(); await s.el.folder.click();
  s.confirmed = false; await s.el['drive-save'].click(); assert.equal(s.calls.filter(c => c[0] === 'save').length, 0);
  s.confirmed = true; await s.el['drive-save'].click();
  const args = s.calls.find(c => c[0] === 'save')[1];
  assert.equal(args.token, 'secreto'); assert.equal(args.account, 'cuenta'); assert.equal(args.folder.id, 'f');
  assert.equal(args.draft.note, 'nota'); assert.equal(s.refreshes, 1);
  assert.match(s.el.status.textContent, /verificad/i);
});

test('relogin borra carpeta incluso si falla y no permite escribir con selección anterior', async () => {
  const s = setup(); await s.el.signin.click(); await s.el.folder.click();
  s.session = null; await s.el.signin.click(); await s.el['drive-save'].click();
  assert.equal(s.calls.filter(c => c[0] === 'save').length, 0);
  assert.match(s.el.selection.textContent, /ninguna/i);
});

for (const status of ['uncertain', 'mismatch', 'stale']) test(`${status} no confirma éxito y refresca`, async () => {
  const s = setup(); await s.el.signin.click(); await s.el.folder.click(); s.result = { status };
  await s.el['drive-save'].click();
  assert.equal(s.refreshes, 1); assert.match(s.el.status.textContent, /no se confirm/i);
  assert.doesNotMatch(s.el.status.textContent, /verificada/i);
});

test('la interfaz pasa el borrador real a Drive y conserva el ID tras respuesta perdida', async () => {
  const s = setup();
  let raw = JSON.stringify({ id: 'd', content: 'enlace', note: 'nota' }), posts = 0;
  const storage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  const locks = { request: async (_, action) => action() };
  const fetch = async (url, init) => {
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: ['id-drive'] }) };
    if (init.method === 'POST') { posts++; throw Error('respuesta perdida'); }
    return { ok: false, status: 404 };
  };
  s.save = args => saveToDrive({ ...args, storage, locks, fetch });
  await s.el.signin.click(); await s.el.folder.click(); await s.el['drive-save'].click();
  assert.equal(JSON.parse(raw).drive.id, 'id-drive');
  assert.equal(JSON.parse(raw).note, 'nota');
  assert.doesNotMatch(raw, /secreto/);
  assert.equal(posts, 1); assert.match(s.el.status.textContent, /incierto/i);
});

test('operación en curso impide cambiar cuenta y repetir guardado', async () => {
  const s = setup(); let resolve;
  s.save = async args => { s.calls.push(['save', args]); return new Promise(r => { resolve = r; }); };
  await s.el.signin.click(); await s.el.folder.click();
  const pending = s.el['drive-save'].click();
  assert.equal(s.el['pending-note'].disabled, true);
  await s.el.signin.click(); await s.el['drive-save'].click();
  assert.equal(s.calls.filter(c => c[0] === 'save').length, 1);
  resolve({ status: 'uncertain' }); await pending;
  assert.match(s.el.status.textContent, /no se confirmó/i);
});

test('error de operación refresca y nunca confirma', async () => {
  const s = setup(); s.save = async () => { throw Error('error'); };
  await s.el.signin.click(); await s.el.folder.click(); await s.el['drive-save'].click();
  assert.equal(s.refreshes, 1); assert.match(s.el.status.textContent, /incierto/i);
});

test('no envía nota no guardada ni sesión incompleta', async () => {
  const s = setup(); s.session = { token: 'secreto' }; await s.el.signin.click(); await s.el.folder.click(); await s.el['drive-save'].click();
  assert.equal(s.calls.length, 0);
  s.session = { token: 'secreto', uid: 'cuenta' }; await s.el.signin.click(); await s.el.folder.click();
  s.el['pending-note'].value = 'nota sin guardar'; await s.el['drive-save'].click();
  assert.equal(s.calls.filter(c => c[0] === 'save').length, 0);
  assert.match(s.el.status.textContent, /nota/i);
});
