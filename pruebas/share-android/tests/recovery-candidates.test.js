import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyCandidates } from '../../registro-recuperacion/recovery-candidates.js';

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
  const candidate = { record, capture: file('capture', 'inbox', 'text/markdown', 'capture'), recovery: file('rec', 'records', 'application/json', JSON.stringify(record)), files: record.outputs.map(o => ({ location: o.location, ...file(o.id, o.parent, o.mimeType, o.expected) })) };
  return { identity, complete: true, candidates: [candidate] };
}

test('validates the single candidate without changing the input', () => {
  const input = fixture(), before = JSON.stringify(input);
  assert.equal(classifyCandidates(input), 'verified');
  assert.equal(JSON.stringify(input), before);
});

test('returns uncertain for no candidate, multiple candidates, incomplete search or invalid input', () => {
  for (const mutate of [
    f => { f.candidates = []; }, f => { f.candidates.push(f.candidates[0]); },
    f => { f.complete = false; }, f => { delete f.complete; }, f => { f.candidates = null; },
  ]) { const f = fixture(); mutate(f); assert.equal(classifyCandidates(f), 'uncertain'); }
  assert.equal(classifyCandidates(null), 'uncertain');
});

test('a single candidate must match the trusted capture, vault and attempt and pass validation', () => {
  for (const key of ['capture', 'vault', 'attempt']) {
    const f = fixture(); f.identity[key] = 'other';
    assert.equal(classifyCandidates(f), 'uncertain');
  }
  const f = fixture(); f.candidates[0].recovery.trashed = true;
  assert.equal(classifyCandidates(f), 'uncertain');
});

test('missing independently supplied identity never verifies a candidate', () => {
  for (const key of ['capture', 'vault', 'attempt']) {
    const f = fixture(); delete f.identity[key];
    const before = JSON.stringify(f);
    assert.equal(classifyCandidates(f), 'uncertain');
    assert.equal(JSON.stringify(f), before);
  }
});

test('a valid candidate with an unchanged output remains pending', () => {
  const f = fixture(); f.candidates[0].files[0].content = '';
  assert.equal(classifyCandidates(f), 'pending');
});

test('classifies fictional search results with a separately supplied identity without creating another candidate', () => {
  for (const [change, expected] of [
    [() => {}, 'verified'],
    [f => { f.candidates = []; }, 'uncertain'],
    [f => { f.candidates.push(f.candidates[0]); }, 'uncertain'],
    [f => { f.complete = false; }, 'uncertain'],
    [f => { f.candidates[0].recovery.content = '{'; }, 'uncertain'],
  ]) {
    const f = fixture(); change(f);
    const before = JSON.stringify(f);
    assert.equal(classifyCandidates(f), expected);
    assert.equal(JSON.stringify(f), before);
  }
});
