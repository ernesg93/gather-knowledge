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
