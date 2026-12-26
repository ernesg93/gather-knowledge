import test from 'node:test';
import assert from 'node:assert/strict';

async function simulation(mode) {
  globalThis.location = new URL(`http://127.0.0.1:4175/?fail=${mode}`);
  const drive = await import(`../../simulacion-captura/drive.js?case=${mode}`);
  const { createSimulationFetch } = await import('../../simulacion-captura/fetch.js');
  return { ...drive, fetch: createSimulationFetch(drive.state, location.origin) };
}

const tracking = 'https://www.googleapis.com/drive/v3/files/tracking-1';
const patch = 'https://www.googleapis.com/upload/drive/v3/files/tracking-1?uploadType=media';

test('metadata save failure preserves original and tracking after partial writes', async () => {
  const sim = await simulation('metadata');
  const original = sim.state.original;
  await sim.upsertDriveTextFile('', { name: 'source.md' });
  await assert.rejects(sim.upsertDriveTextFile('', { name: 'index.json' }), /Fallo ficticio/);
  assert.deepEqual(sim.state.writes.map(w => w.name), ['source.md', 'index.json']);
  assert.equal(sim.state.trackingWrites, 0);
  assert.equal(sim.state.status, 'pending');
  assert.equal(sim.state.original, original);
});

test('tracking rejection after save does not update state', async () => {
  const sim = await simulation('tracking-rejected');
  const original = sim.state.original;
  assert.equal((await sim.fetch(`${tracking}?fields=id`)).status, 200);
  await sim.upsertDriveTextFile('', { name: 'index.json' });
  assert.equal((await sim.fetch(`${tracking}?fields=id`)).status, 503);
  assert.equal(sim.state.trackingWrites, 0);
  assert.equal(sim.state.status, 'pending');
  assert.equal(sim.state.original, original);
});

test('uncertain tracking response leaves pending state and records one attempt', async () => {
  const sim = await simulation('tracking-uncertain');
  const original = sim.state.original;
  const response = await sim.fetch(patch, { method: 'PATCH', body: JSON.stringify({ captureId: 'capture-1', status: 'processed' }) });
  assert.equal(response.status, 503);
  assert.equal(sim.state.trackingWrites, 1);
  assert.equal(sim.state.status, 'pending');
  assert.equal(sim.state.original, original);
});

test('successful tracking and original simulated save failure remain available', async () => {
  const success = await simulation('none');
  assert.equal((await success.fetch(patch, { method: 'PATCH', body: JSON.stringify({ captureId: 'capture-1', status: 'processed' }) })).status, 200);
  assert.equal(success.state.status, 'processed');
  assert.equal(success.state.trackingWrites, 1);
  const failed = await simulation('save');
  await assert.rejects(failed.upsertDriveTextFile('', { name: 'source.md' }), /Fallo ficticio/);
  assert.equal(failed.state.writes.length, 1);
});
