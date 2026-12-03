import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveToDrive } from '../drive.js';

const key = 'share-android-draft';
function setup() {
  let value = JSON.stringify({ id: 'captura', content: 'text: https://example.test/', note: 'nota' });
  const calls = [];
  const storage = { getItem: () => value, setItem: (_, v) => { value = v; } };
  const locks = { request: async (_, fn) => fn() };
  const account = 'cuenta', folder = { id: 'carpeta', name: 'Prueba' };
  const response = (data, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => data, text: async () => data });
  let fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('generateIds')) return response({ ids: ['drive-id'] });
    if (init.method === 'POST') return response({ id: 'drive-id' });
    if (url.includes('alt=media')) return response('# Ficha de prueba\n\nCaptura: captura\n\nContenido:\ntext: https://example.test/\n\nNota:\nnota\n');
    return response({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false });
  };
  return { storage, locks, account, folder, calls, get draft() { return JSON.parse(value); }, set fetch(fn) { fetch = fn; }, run(overrides = {}) { return saveToDrive({ token: 'secreto', account, folder, draft: JSON.parse(value), storage, locks, fetch: (...args) => fetch(...args), ...overrides }); } };
}

for (const marker of [null, false, 0, '', [], {}, { id: 'drive-id' }]) {
  test(`un marcador drive malformado ${JSON.stringify(marker)} no genera solicitudes ni modifica el pendiente`, async () => {
    const s = setup();
    const before = JSON.stringify({ ...s.draft, drive: marker });
    s.storage.setItem(key, before);
    let writes = 0;
    s.storage.setItem = () => { writes++; };
    const result = await s.run();
    assert.equal(result.status, 'uncertain');
    assert.equal(s.calls.length, 0);
    assert.equal(writes, 0);
    assert.equal(s.storage.getItem(key), before);
  });
}

test('persiste identidad antes de crear y verifica ficha real sin guardar token', async () => {
  const s = setup();
  let persistedAtPost;
  s.fetch = async (url, init) => {
    s.calls.push({ url, init });
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: ['drive-id'] }) };
    if (init.method === 'POST') { persistedAtPost = s.draft; return { ok: true }; }
    if (url.includes('alt=media')) return { ok: true, text: async () => '# Ficha de prueba\n\nCaptura: captura\n\nContenido:\ntext: https://example.test/\n\nNota:\nnota\n' };
    return { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  };
  const result = await s.run();
  assert.equal(persistedAtPost.drive.id, 'drive-id');
  assert.equal(result.status, 'verified');
  assert.equal(s.draft.drive.id, 'drive-id');
  assert.equal(s.draft.drive.account, 'cuenta');
  assert.equal(s.draft.drive.folderId, 'carpeta');
  assert.ok(!JSON.stringify(s.draft).includes('secreto'));
  const post = s.calls.find(c => c.init.method === 'POST');
  assert.match(post.init.body, /text: https:\/\/example.test\//);
  assert.match(post.init.body, /nota/);
  assert.match(post.init.body, /"parents":\["carpeta"\]/);
});

test('creación incierta conserva ID y al reintentar solo verifica', async () => {
  const s = setup(); let posts = 0, generates = 0;
  s.fetch = async (url, init) => {
    if (url.includes('generateIds')) { generates++; return { ok: true, json: async () => ({ ids: ['drive-id'] }) }; }
    if (init.method === 'POST') { posts++; throw Error('respuesta perdida'); }
    throw Error('lectura fallida');
  };
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(s.draft.drive.id, 'drive-id');
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(posts, 1); assert.equal(generates, 1);
});

test('cuenta o carpeta diferente no escriben ni verifican', async () => {
  const s = setup(); await s.run(); const before = JSON.stringify(s.draft); s.calls.length = 0;
  assert.equal((await s.run({ account: 'otra' })).status, 'mismatch');
  assert.equal((await s.run({ folder: { id: 'otra', name: 'Otra' } })).status, 'mismatch');
  assert.equal(s.calls.length, 0); assert.equal(JSON.stringify(s.draft), before);
});

test('contenido distinto o lectura fallida nunca confirman', async () => {
  const s = setup(); await s.run();
  s.fetch = async (url) => url.includes('alt=media') ? { ok: true, text: async () => 'contenido incorrecto' } : { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  assert.equal((await s.run()).status, 'conflict');
  s.fetch = async () => ({ ok: false, status: 404 });
  assert.equal((await s.run()).status, 'retryable');
  assert.equal(s.draft.drive.id, 'drive-id');
});

test('409, metadatos incorrectos y falta de bloqueo no confirman ni duplican', async () => {
  const s = setup(); let posts = 0;
  s.fetch = async (url, init) => {
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: ['drive-id'] }) };
    if (init.method === 'POST') { posts++; return { ok: false, status: 409 }; }
    return { ok: true, json: async () => ({ id: 'otro', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  };
  assert.equal((await s.run({ locks: null })).status, 'uncertain');
  assert.equal((await s.run()).status, 'conflict');
  assert.equal((await s.run()).status, 'conflict');
  assert.equal(posts, 1); assert.equal(s.draft.drive.id, 'drive-id');
});

test('404 ofrece reintento explícito; confirmación revalida y verifica incluso tras 409', async () => {
  const s = setup(); await s.run();
  const before = JSON.stringify(s.draft); s.calls.length = 0;
  let posted = false;
  s.fetch = async (url, init) => {
    s.calls.push({ url, init });
    if (init.method === 'POST') { posted = true; return { ok: false, status: 409 }; }
    if (!posted) return { ok: false, status: 404 };
    if (url.includes('alt=media')) return { ok: true, text: async () => s.draft.drive.content };
    return { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  };
  assert.equal((await s.run()).status, 'retryable');
  assert.equal(s.calls.filter(c => c.init.method === 'POST').length, 0);
  assert.equal((await s.run({ retry: true })).status, 'verified');
  assert.equal(s.calls.filter(c => c.init.method === 'POST').length, 1);
  const post = s.calls.find(c => c.init.method === 'POST');
  assert.match(post.init.body, /"id":"drive-id"/);
  assert.match(post.init.body, /"parents":\["carpeta"\]/);
  assert.ok(post.init.body.includes(s.draft.drive.content));
  assert.equal(JSON.stringify(s.draft), before);
});

test('respuesta perdida de creación se verifica sin confirmar falsamente', async () => {
  const s = setup(); let reads = 0;
  s.fetch = async (url, init) => {
    if (url.includes('generateIds')) return { ok: true, json: async () => ({ ids: ['drive-id'] }) };
    if (init.method === 'POST') throw Error('respuesta perdida');
    reads++; return { ok: false, status: 503 };
  };
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(reads, 1);
  assert.equal(s.draft.drive.id, 'drive-id');
});

test('la nueva comprobación impide escribir si el archivo aparece, hay conflicto o falla la lectura', async () => {
  for (const mode of ['verified', 'conflict', 'error', 'partial']) {
    const s = setup(); await s.run(); const before = JSON.stringify(s.draft); let posts = 0;
    s.fetch = async (url, init) => {
      if (init.method === 'POST') { posts++; return { ok: true }; }
      if (mode === 'error') return { ok: false, status: 403 };
      if (url.includes('alt=media')) return { ok: true, text: async () => s.draft.drive.content };
      return { ok: true, json: async () => mode === 'partial' ? { id: 'drive-id' } : { id: mode === 'conflict' ? 'otro' : 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false } };
    };
    assert.equal((await s.run({ retry: true })).status, mode === 'error' || mode === 'partial' ? 'uncertain' : mode);
    assert.equal(posts, 0); assert.equal(JSON.stringify(s.draft), before);
  }
});

test('errores y respuestas de creación siempre llevan a lectura posterior sin alterar el intento', async () => {
  for (const creation of ['ok', '409', 'error', 'lost']) for (const outcome of ['verified', '404', 'conflict']) {
    const s = setup(); await s.run(); const before = JSON.stringify(s.draft); let posted = false, reads = 0;
    s.fetch = async (url, init) => {
      if (init.method === 'POST') { posted = true; if (creation === 'lost') throw Error('perdida'); return { ok: creation === 'ok', status: creation === '409' ? 409 : 503 }; }
      if (!posted) return { ok: false, status: 404 };
      reads++;
      if (outcome === '404') return { ok: false, status: 404 };
      if (url.includes('alt=media')) return { ok: true, text: async () => outcome === 'conflict' ? 'distinto' : s.draft.drive.content };
      return { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
    };
    assert.equal((await s.run({ retry: true })).status, outcome === '404' ? 'uncertain' : outcome);
    assert.ok(reads > 0); assert.equal(JSON.stringify(s.draft), before);
  }
});

test('reintento valida pendiente, cuenta, carpeta y bloqueo antes de consultar', async () => {
  const s = setup(); await s.run(); const draft = s.draft, before = JSON.stringify(draft); s.calls.length = 0;
  assert.equal((await s.run({ retry: true, account: 'otra' })).status, 'mismatch');
  assert.equal((await s.run({ retry: true, folder: { id: 'otra' } })).status, 'mismatch');
  assert.equal((await s.run({ retry: true, draft: { ...draft, note: 'cambio' } })).status, 'stale');
  assert.equal((await s.run({ retry: true, locks: null })).status, 'uncertain');
  assert.equal(s.calls.length, 0); assert.equal(JSON.stringify(s.draft), before);
});

test('el bloqueo cubre lectura previa, envío y lectura posterior del reintento', async () => {
  const s = setup(); await s.run(); let held = false, posted = false, calls = 0;
  const locks = { request: async (name, fn) => { assert.equal(name, key); held = true; try { return await fn(); } finally { held = false; } } };
  s.fetch = async (url, init) => {
    assert.equal(held, true); calls++;
    if (init.method === 'POST') { posted = true; return { ok: true }; }
    if (!posted) return { ok: false, status: 404 };
    if (url.includes('alt=media')) return { ok: true, text: async () => s.draft.drive.content };
    return { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  };
  assert.equal((await s.run({ locks, retry: true })).status, 'verified');
  assert.equal(calls, 4); assert.equal(held, false);
});

test('cambio externo entre metadatos y contenido no confirma ni crea', async () => {
  const s = setup(); await s.run(); const before = JSON.stringify(s.draft); let posts = 0, reads = 0;
  s.fetch = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer secreto');
    if (init.method === 'POST') { posts++; throw Error('no debe crear'); }
    reads++;
    if (url.includes('alt=media')) return { ok: true, text: async () => 'contenido externo modificado' };
    return { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
  };
  assert.equal((await s.run({ retry: true })).status, 'conflict');
  assert.equal(reads, 2); assert.equal(posts, 0); assert.equal(JSON.stringify(s.draft), before);
});

test('archivo externo aparece justo antes de crear: 409 requiere comprobar contenido y ubicación', async () => {
  for (const outcome of ['same', 'moved', 'changed', 'lost']) {
    const s = setup(); await s.run(); const before = JSON.stringify(s.draft); let posts = 0, created = false, body;
    s.fetch = async (url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer secreto');
      if (init.method === 'POST') {
        posts++; created = true;
        body = init.body;
        if (outcome === 'lost') throw Error('respuesta perdida');
        return { ok: false, status: 409 };
      }
      if (!created) return { ok: false, status: 404 };
      if (url.includes('alt=media')) return { ok: true, text: async () => outcome === 'changed' ? 'otro contenido' : s.draft.drive.content };
      return { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: [outcome === 'moved' ? 'otra' : 'carpeta'], trashed: false }) };
    };
    const result = await s.run({ retry: true });
    assert.equal(result.status, outcome === 'same' || outcome === 'lost' ? 'verified' : 'conflict');
    if (result.status === 'verified') assert.equal(result.id, 'drive-id');
    assert.equal(posts, 1); assert.match(body, /"id":"drive-id"/); assert.match(body, /"parents":\["carpeta"\]/); assert.ok(body.includes(s.draft.drive.content)); assert.equal(JSON.stringify(s.draft), before);
  }
});

test('errores de lectura previa no permiten reintentar ni alteran el intento', async () => {
  for (const mode of ['network', 'session', 'permission', 'media404']) {
    const s = setup(); await s.run(); const before = JSON.stringify(s.draft); let posts = 0;
    s.fetch = async (url, init) => {
      if (init.method === 'POST') { posts++; throw Error('no debe crear'); }
      if (mode === 'network') throw Error('red');
      if (mode === 'session' || mode === 'permission') return { ok: false, status: mode === 'session' ? 401 : 403 };
      if (url.includes('alt=media')) return { ok: false, status: 404 };
      return { ok: true, json: async () => ({ id: 'drive-id', name: 'synapse-prueba-drive-id.md', mimeType: 'text/markdown', parents: ['carpeta'], trashed: false }) };
    };
    assert.equal((await s.run({ retry: true })).status, 'uncertain');
    assert.equal(posts, 0); assert.equal(JSON.stringify(s.draft), before);
  }
});

test('borrador desactualizado o almacenamiento fallido no crean', async () => {
  const s = setup();
  assert.equal((await s.run({ draft: { ...s.draft, note: 'vieja' } })).status, 'stale');
  assert.equal(s.calls.length, 0);
  s.storage.setItem = () => { throw Error('cuota'); };
  assert.equal((await s.run()).status, 'uncertain');
  assert.equal(s.calls.filter(c => c.init.method === 'POST').length, 0);
});
