import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyRecovery } from '../../registro-recuperacion/recovery-contract.js';

const record = () => ({ capture: 'capture', vault: 'vault', attempt: 'attempt', outputs: [
  { location: 'source.md', previous: '', expected: 'source' },
  { location: 'index.json', previous: 'old', expected: 'new' },
] });
const identity = { capture: 'capture', vault: 'vault', attempt: 'attempt' };
const observations = () => [
  { location: 'source.md', content: 'source' },
  { location: 'index.json', content: 'new' },
];

test('verifies only when every referenced output matches expected content', () => {
  assert.equal(classifyRecovery(record(), identity, observations()), 'verified');
});

test('reports pending when a readable output still has its previous content', () => {
  const files = observations(); files[1].content = 'old';
  assert.equal(classifyRecovery(record(), identity, files), 'pending');
});

test('reports uncertainty for different, missing, ambiguous or unreadable outputs', () => {
  for (const files of [
    [{ location: 'source.md', content: 'different' }, observations()[1]],
    [observations()[0]],
    [...observations(), observations()[1]],
    [observations()[0], { location: 'index.json', content: null }],
  ]) assert.equal(classifyRecovery(record(), identity, files), 'uncertain');
});

test('uncertainty takes precedence over a pending output', () => {
  assert.equal(classifyRecovery(record(), identity, [
    { location: 'source.md', content: '' }, { location: 'index.json', content: 'different' },
  ]), 'uncertain');
});

test('rejects invalid records, references and mismatched identities', () => {
  for (const candidate of [null, {}, { ...record(), outputs: [] },
    { ...record(), outputs: [{ location: '', previous: 'old', expected: 'new' }] },
    { ...record(), outputs: [record().outputs[0], record().outputs[0]] },
    { ...record(), outputs: [{ location: 'source.md', expected: 'source' }] },
  ]) assert.equal(classifyRecovery(candidate, identity, observations()), 'uncertain');
  for (const key of ['capture', 'vault', 'attempt']) {
    assert.equal(classifyRecovery(record(), { ...identity, [key]: 'other' }, observations()), 'uncertain');
  }
});
