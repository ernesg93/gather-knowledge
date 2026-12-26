import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyReadSimulation } from '../../registro-recuperacion/recovery-read-simulation.js';

function fixture() {
  const identity = { capture: 'capture', vault: 'vault', attempt: 'attempt' };
  const references = { source: { id: 'source', fileId: 'sf', path: 'source.md' }, wiki: { id: 'wiki', fileId: 'wf', path: 'wiki.md' } };
  const index = JSON.stringify({ sources: [{ id: 'source', sourceMarkdownFileId: 'sf', sourceMarkdownPath: 'source.md' }], wikiPages: [{ id: 'wiki', driveFileId: 'wf', filePath: 'wiki.md', sourceIds: ['source'] }] });
  const record = { ...identity, references, indexLocation: 'index.json', captureFolder: 'inbox', recordId: 'rec', recordFolder: 'records', outputs: [
    { location: 'source.md', id: 'sf', parent: 'sources', mimeType: 'text/markdown', previous: '', expected: 'source' },
    { location: 'wiki.md', id: 'wf', parent: 'wiki', mimeType: 'text/markdown', previous: '', expected: 'wiki' },
    { location: 'index.json', id: 'if', parent: 'vault', mimeType: 'application/json', previous: '{}', expected: index },
  ] };
  const file = (id, parent, mimeType, content) => ({ id, parents: [parent], mimeType, trashed: false, content });
  return { record, identity, capture: file('capture', 'inbox', 'text/markdown', 'capture text'), recovery: file('rec', 'records', 'application/json', JSON.stringify(record)),
    files: record.outputs.map(o => ({ location: o.location, ...file(o.id, o.parent, o.mimeType, o.expected) })) };
}

test('classifies a fully matching fictional read without effects', () => {
  const f = fixture(); const before = JSON.stringify(f);
  assert.equal(classifyReadSimulation(f), 'verified');
  assert.equal(JSON.stringify(f), before);
});

test('rejects unreadable or mismatched capture and recovery metadata and content', () => {
  for (const mutate of [
    f => { f.capture.id = 'wrong'; }, f => { f.capture.parents = ['wrong']; },
    f => { f.capture.mimeType = 'wrong'; }, f => { f.capture.trashed = true; },
    f => { f.capture.content = null; }, f => { f.recovery.id = 'wrong'; },
    f => { f.recovery.parents = ['wrong']; }, f => { f.recovery.mimeType = 'wrong'; },
    f => { f.recovery.trashed = true; }, f => { f.recovery.content = '{}'; },
    f => { f.identity.capture = 'other'; },
  ]) { const f = fixture(); mutate(f); assert.equal(classifyReadSimulation(f), 'uncertain'); }
});

test('rejects missing, duplicate, moved, trashed, mistyped or wrong output files', () => {
  for (const mutate of [
    f => { f.files.pop(); }, f => { f.files.push({ ...f.files[0] }); },
    f => { f.files[0].id = 'wrong'; }, f => { f.files[0].parents = ['wrong']; },
    f => { f.files[0].mimeType = 'wrong'; }, f => { f.files[0].trashed = true; },
    f => { f.files[0].content = null; }, f => { f.record.outputs[0].id = 'wrong'; f.recovery.content = JSON.stringify(f.record); },
  ]) { const f = fixture(); mutate(f); assert.equal(classifyReadSimulation(f), 'uncertain'); }
});

test('classifies previous content as pending and wrong relationships as uncertain', () => {
  const pending = fixture(); pending.files[0].content = '';
  assert.equal(classifyReadSimulation(pending), 'pending');
  const wrong = fixture(); const parsed = JSON.parse(wrong.files[2].content); parsed.wikiPages[0].sourceIds = ['other'];
  wrong.record.outputs[2].expected = JSON.stringify(parsed); wrong.files[2].content = wrong.record.outputs[2].expected; wrong.recovery.content = JSON.stringify(wrong.record);
  assert.equal(classifyReadSimulation(wrong), 'uncertain');
});
