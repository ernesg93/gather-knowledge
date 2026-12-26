import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

async function harness({ failWrite = 0, failMetadata = false, metadataGate } = {}) {
  const source = await readFile(new URL('../../../src/App.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('  const executeSavePendingReviews =');
  const end = source.indexOf('\n  const handleRequestSaveReviews =', start);
  assert.ok(start >= 0 && end > start);
  const compiled = await transform(source.slice(start, end), { loader: 'ts', format: 'cjs' });
  const notices = [], queueUpdates = [], writes = [];
  const deps = {
    wikiIndex: { schemaConfig: { domains: [] }, sources: [], wikiPages: [] },
    workspace: { seedbedFolderId: 'seed', sourcesFolderId: 'sources', wikiFolderId: 'wiki' },
    accessToken: 'test', user: { email: 'test' },
    setIsSavingCapture() {}, setQueueItems(fn) { queueUpdates.push(fn); },
    showNotice(...args) { notices.push(args); }, pushUndoSnapshot() { return 'undo'; },
    slugifyText: (s) => s, buildSourceFromAnalyzeResult: (analysis, fields) => ({ ...analysis, ...fields, kind: '', origin: '', author: '', keyTakeaways: [], wikilinks: [] }),
    renderSourceMarkdown: () => '',
    async upsertDriveTextFile(_token, file) { writes.push(file); if (writes.length === failWrite) throw new Error('write failed'); return { id: `file-${writes.length}` }; },
    async persistVaultMetadata() { if (metadataGate) await metadataGate; if (failMetadata) throw new Error('metadata failed'); },
  };
  const fn = new Function(...Object.keys(deps), `${compiled.code}; return executeSavePendingReviews;`)(...Object.values(deps));
  const review = (id) => ({ tempId: id, chosenAction: 'seedbed', inputType: 'url', editedTitle: id, editedTags: [], editedSummary: '', editedWikilinks: [], analysis: { wikiUpdates: [], sourceMarkdownBody: '' } });
  return { fn, review, notices, queueUpdates, writes };
}

test('completion waits for metadata and returns only persisted review IDs', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const h = await harness({ metadataGate: gate });
  let settled = false;
  const pending = h.fn([h.review('one'), h.review('two')]).then((result) => { settled = true; return result; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  assert.equal(h.queueUpdates.length, 0);
  release();
  assert.deepEqual(await pending, ['one', 'two']);
  assert.deepEqual(h.queueUpdates[0]([{ id: 'one' }, { id: 'two' }, { id: 'other' }]), [{ id: 'other' }]);
});

test('write failure retains failed review, warns about partial files and does not retry', async () => {
  const h = await harness({ failWrite: 2 });
  assert.deepEqual(await h.fn([h.review('one'), h.review('two'), h.review('three')]), ['one']);
  assert.equal(h.writes.length, 2);
  assert.deepEqual(h.queueUpdates[0]([{ id: 'one' }, { id: 'two' }, { id: 'three' }]), [{ id: 'two' }, { id: 'three' }]);
  assert.equal(h.notices.at(-1)[0], 'error');
  assert.match(h.notices.at(-1)[1], /archivos.*parcial/i);
});

test('metadata failure reports no completed review and keeps the queue', async () => {
  const h = await harness({ failMetadata: true });
  assert.deepEqual(await h.fn([h.review('one')]), []);
  assert.equal(h.queueUpdates.length, 0);
  assert.equal(h.writes.length, 1);
  assert.equal(h.notices.at(-1)[0], 'error');
  assert.match(h.notices.at(-1)[1], /archivos.*parcial/i);
});
