import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyScenario } from '../../registro-recuperacion/recovery-scenario.js';

function fixture() {
  const identity = { capture: 'capture', vault: 'vault', attempt: 'attempt' };
  const references = {
    source: { id: 'source', fileId: 'source-file', path: 'Sources/source.md' },
    wiki: { id: 'wiki', fileId: 'wiki-file', path: 'Wiki/page.md' },
  };
  const index = { sources: [{ id: 'source', sourceMarkdownFileId: 'source-file', sourceMarkdownPath: 'Sources/source.md' }],
    wikiPages: [{ id: 'wiki', driveFileId: 'wiki-file', filePath: 'Wiki/page.md', sourceIds: ['source'] }] };
  const indexText = JSON.stringify(index);
  const record = { ...identity, references, indexLocation: 'index.json', outputs: [
    { location: references.source.path, previous: '', expected: 'source text' },
    { location: references.wiki.path, previous: '', expected: 'wiki text' },
    { location: 'index.json', previous: 'old index', expected: indexText },
  ] };
  const observations = record.outputs.map(output => ({ location: output.location, content: output.expected }));
  return { record, identity, observations, index };
}

test('verifies matching identity, content and index relationships together', () => {
  const f = fixture();
  assert.equal(classifyScenario(f.record, f.identity, f.observations), 'verified');
});

test('returns uncertain for another capture, vault or attempt', () => {
  for (const key of ['capture', 'vault', 'attempt']) {
    const f = fixture(); f.identity[key] = 'other';
    assert.equal(classifyScenario(f.record, f.identity, f.observations), 'uncertain');
  }
});

test('returns uncertain for wrong index relationship even when index content matches the record', () => {
  const f = fixture(); f.index.wikiPages[0].sourceIds = ['other'];
  f.record.outputs[2].expected = JSON.stringify(f.index);
  f.observations[2].content = f.record.outputs[2].expected;
  assert.equal(classifyScenario(f.record, f.identity, f.observations), 'uncertain');
});

test('requires source, wiki and index output locations to be distinct and represented', () => {
  for (const mutate of [
    f => { f.record.references.source.path = 'other'; },
    f => { f.record.references.wiki.path = f.record.references.source.path; },
    f => { f.record.indexLocation = f.record.references.wiki.path; },
    f => { f.record.outputs.pop(); },
  ]) {
    const f = fixture(); mutate(f);
    assert.equal(classifyScenario(f.record, f.identity, f.observations), 'uncertain');
  }
});

test('returns pending for previous content and uncertain for missing or altered content', () => {
  const f = fixture(); f.observations[0].content = '';
  assert.equal(classifyScenario(f.record, f.identity, f.observations), 'pending');
  f.observations[1].content = 'different';
  assert.equal(classifyScenario(f.record, f.identity, f.observations), 'uncertain');
  f.observations.pop();
  assert.equal(classifyScenario(f.record, f.identity, f.observations), 'uncertain');
});

test('rejects invalid JSON even if it matches expected content', () => {
  const f = fixture(); f.record.outputs[2].expected = '{'; f.observations[2].content = '{';
  assert.equal(classifyScenario(f.record, f.identity, f.observations), 'uncertain');
});
