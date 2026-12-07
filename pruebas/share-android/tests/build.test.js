import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { build, resolveConfig } from 'vite';

const root = new URL('../', import.meta.url);

test('la configuración no carga archivos ni expone variables del entorno', async () => {
  process.env.VITE_SHARE_ANDROID_TEST_SENTINEL = 'no-publicar';
  try {
    const config = await resolveConfig({ configFile: fileURLToPath(new URL('vite.config.ts', root)), configLoader: 'runner' }, 'build');
    assert.equal(config.envDir, false);
    assert.equal(config.env.VITE_SHARE_ANDROID_TEST_SENTINEL, undefined);
    assert.equal(config.build.outDir, 'dist');
  } finally {
    delete process.env.VITE_SHARE_ANDROID_TEST_SENTINEL;
  }
});

test('el build aislado conserva el POST y publica solo el artefacto necesario', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'share-android-build-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = pathToFileURL(directory + sep);
  await build({ configFile: fileURLToPath(new URL('vite.config.ts', root)), configLoader: 'runner', logLevel: 'silent', build: { outDir: directory } });
  const hosting = JSON.parse(await readFile(new URL('firebase.json', root), 'utf8'));
  assert.equal(hosting.hosting.public, 'dist');
  assert.deepEqual((await readdir(output)).sort(), ['assets', 'icon-192.png', 'icon-512.png', 'index.html', 'manifest.webmanifest', 'sw.js']);
  const html = await readFile(new URL('index.html', output), 'utf8');
  assert.doesNotMatch(html, /(?:main\.js|connect\.ts)/);
  assert.match(html, /assets\/[^" ]+\.js/);
  const bundle = await Promise.all((await readdir(new URL('assets/', output))).map(name => readFile(new URL(`assets/${name}`, output), 'utf8')));
  assert.ok(bundle.some(contents => contents.includes('serviceWorker') && contents.includes('share-android-draft')));
  assert.ok(bundle.some(contents => contents.includes('firebase')));
  const manifestLink = html.match(/<link\s+rel="manifest"\s+href="([^"]+)"/);
  assert.ok(manifestLink, 'la página compilada debe enlazar el manifiesto');
  const manifestUrl = new URL(manifestLink[1], output);
  const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
  assert.equal(new URL(manifest.start_url, manifestUrl).href, new URL('index.html', output).href);
  assert.equal(new URL(manifest.scope, manifestUrl).href, output.href);
  for (const icon of manifest.icons) await readFile(new URL(icon.src, manifestUrl));
  assert.equal(new URL(manifest.share_target.action, manifestUrl).href, new URL('share', output).href);
  assert.equal(manifest.share_target.method, 'POST');
  assert.equal(manifest.share_target.action, './share');
  let handler, result;
  vm.runInNewContext(await readFile(new URL('sw.js', output), 'utf8'), {
    URL, Response, fetch: async () => new Response(html),
    self: { registration: { scope: 'https://example.test/' }, addEventListener(type, fn) { if (type === 'fetch') handler = fn; } },
  });
  const form = new FormData();
  form.set('text', 'https://example.test/?a=1&b=2');
  handler({ request: new Request('https://example.test/share', { method: 'POST', body: form }), respondWith(response) { result = response; } });
  const response = await result;
  assert.equal(response.status, 200);
  const received = await response.text();
  assert.match(received, /<textarea id="received" hidden>text: https:\/\/example\.test\/\?a=1&amp;b=2<\/textarea>/);
  assert.match(received, /assets\/[^" ]+\.js/);
});
