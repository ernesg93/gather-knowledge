import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('ver original usa lectura independiente y la cola vuelve a verificar pendiente', async () => {
  const source = await readFile(new URL('../../../src/components/CaptureInboxView.tsx', import.meta.url), 'utf8');
  const original = source.split('  async function openOriginal(id: string) {')[1].split('  async function queueCapture(id: string) {')[0];
  const queue = source.split('  async function queueCapture(id: string) {')[1].split('\n  return (')[0];
  assert.match(original, /await readCaptureOriginal\(accessToken, folder\.id, id\)/);
  assert.doesNotMatch(original, /readPendingCapture/);
  assert.match(queue, /await readPendingCapture\(accessToken, folder\.id, id\)/);
});
