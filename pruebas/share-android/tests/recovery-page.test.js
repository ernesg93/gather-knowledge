import { test } from 'node:test';
import assert from 'node:assert/strict';

let version = 0;
function browser() {
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)) };
  let networkCalls = 0;
  async function load() {
    const elements = Object.fromEntries(['record', 'run', 'lose', 'status'].map(id => [id, {
      value: '', checked: false, disabled: false, textContent: '', listeners: {},
      addEventListener(type, listener) { this.listeners[type] = listener; },
    }]));
    globalThis.document = { getElementById: id => elements[id] };
    globalThis.localStorage = storage;
    globalThis.fetch = () => { networkCalls++; throw Error('real network forbidden'); };
    await import(`../../registro-recuperacion/page.js?load=${version++}`);
    return { elements, click: () => elements.run.listeners.click() };
  }
  return { load, storage, get networkCalls() { return networkCalls; } };
}

test('denied storage reports uncertainty and permits retry when access returns', async () => {
  const b = browser();
  const page = await b.load();
  page.elements.record.value = '{"fiction":"example"}';
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('storage denied'); } });
  try {
    await page.click();
    assert.match(page.elements.status.textContent, /inciert/i);
    assert.equal(page.elements.run.disabled, false);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: b.storage });
  }
  await page.click();
  assert.match(page.elements.status.textContent, /verificad/i);
  assert.equal(b.networkCalls, 0);
});

test('page creates a fictional record and rechecks the same record after reload without network', async () => {
  const b = browser();
  let page = await b.load();
  page.elements.record.value = '{"fiction":"example"}';
  await page.click();
  assert.match(page.elements.status.textContent, /verificad/i);
  const recovery = b.storage.getItem('recovery-record');
  assert.ok(recovery);
  page = await b.load();
  assert.equal(page.elements.record.value, '{"fiction":"example"}');
  await page.click();
  assert.match(page.elements.status.textContent, /verificad/i);
  assert.equal(b.storage.getItem('recovery-record'), recovery);
  assert.equal(b.networkCalls, 0);
});

test('lost simulated create response remains uncertain and reload rechecks without duplicate creation', async () => {
  const b = browser();
  let page = await b.load();
  page.elements.record.value = '{"fiction":"lost response"}';
  page.elements.lose.checked = true;
  await page.click();
  assert.match(page.elements.status.textContent, /inciert/i);
  const recovery = b.storage.getItem('recovery-record');
  const drive = b.storage.getItem('simulated-drive');
  assert.ok(recovery);
  assert.ok(drive);
  page = await b.load();
  await page.click();
  assert.match(page.elements.status.textContent, /verificad/i);
  assert.equal(b.storage.getItem('recovery-record'), recovery);
  assert.equal(b.storage.getItem('simulated-drive'), drive);
  assert.equal(b.networkCalls, 0);
});
