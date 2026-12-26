import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyRelationships } from '../../registro-recuperacion/recovery-relationships.js';

const references = () => ({
  source: { id: 'source-1', fileId: 'source-file', path: 'Sources/source.md' },
  wiki: { id: 'wiki-1', fileId: 'wiki-file', path: 'Wiki/page.md' },
});
const index = () => ({
  sources: [{ id: 'source-1', sourceMarkdownFileId: 'source-file', sourceMarkdownPath: 'Sources/source.md' }],
  wikiPages: [{ id: 'wiki-1', driveFileId: 'wiki-file', filePath: 'Wiki/page.md', sourceIds: ['source-1'] }],
});

test('verifies matching source and wiki references and their relationship in the index', () => {
  assert.equal(classifyRelationships(references(), index()), 'verified');
});

test('rejects missing, duplicate or mismatched source and wiki references', () => {
  for (const mutate of [
    i => { i.sources = []; },
    i => { i.wikiPages = []; },
    i => { i.sources.push({ ...i.sources[0] }); },
    i => { i.wikiPages.push({ ...i.wikiPages[0] }); },
    i => { i.sources[0].sourceMarkdownFileId = 'other'; },
    i => { i.sources[0].sourceMarkdownPath = 'other'; },
    i => { i.wikiPages[0].driveFileId = 'other'; },
    i => { i.wikiPages[0].filePath = 'other'; },
    i => { i.wikiPages[0].sourceIds = ['other']; },
    i => { delete i.wikiPages[0].sourceIds; },
  ]) {
    const observed = index(); mutate(observed);
    assert.equal(classifyRelationships(references(), observed), 'uncertain');
  }
});

test('rejects incomplete reference data or an unreadable index', () => {
  for (const value of [null, {}, { source: references().source }, { ...references(), source: { ...references().source, path: '' } }]) {
    assert.equal(classifyRelationships(value, index()), 'uncertain');
  }
  for (const value of [null, {}, { sources: [], wikiPages: null }]) {
    assert.equal(classifyRelationships(references(), value), 'uncertain');
  }
});
