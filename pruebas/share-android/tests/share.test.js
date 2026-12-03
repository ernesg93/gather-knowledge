import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
const template = await readFile(new URL('../index.html', import.meta.url), 'utf8');
let onFetch;
vm.runInNewContext(source, {
  URL, Response,
  self: { registration: { scope: 'https://example.test/' }, addEventListener(type, handler) { if (type === 'fetch') onFetch = handler; } },
  fetch: async () => new Response(template),
});

for (const [name, fetch] of [
  ['rechazo de fetch', async () => { throw new Error('sin conexión'); }],
  ['respuesta no exitosa', async () => new Response('error', { status: 503 })],
]) {
  test(`el POST conserva visible y escapado el contenido ante ${name}`, async () => {
    let handler, result;
    vm.runInNewContext(source, {
      URL, Response, fetch,
      self: { registration: { scope: 'https://example.test/' }, addEventListener(type, fn) { if (type === 'fetch') handler = fn; } },
    });
    const form = new FormData();
    form.set('title', '<título>');
    form.set('text', 'nota & "texto"');
    form.set('url', "https://example.test/?a=1&b='2'");
    handler({ request: new Request('https://example.test/share', { method: 'POST', body: form }), respondWith(response) { result = response; } });
    const response = await result;
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html; charset=utf-8$/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const html = await response.text();
    assert.ok(html.includes('<pre>title: &lt;título&gt;\ntext: nota &amp; &quot;texto&quot;\nurl: https://example.test/?a=1&amp;b=&#39;2&#39;</pre>'));
    assert.match(html, /No se guardó en Drive/);
    assert.doesNotMatch(html, /<script|<link/i);
  });
}

for (const [token, escaped] of [['$$', '$$'], ['$&', '$&amp;'], ['$`', '$`'], ['video', 'video']]) {
  test(`el POST conserva literalmente ${token} en el contenido recibido`, async () => {
    const form = new FormData();
    form.set('text', `https://example.test/${token}`);
    const request = new Request('https://example.test/share', { method: 'POST', body: form });
    let result;
    onFetch({ request, respondWith(response) { result = response; } });
    const response = await result;
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes(`<textarea id="received" hidden>text: https://example.test/${escaped}</textarea>`));
  });
}
