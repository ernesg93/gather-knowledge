import { recoverRecord } from './recovery-record.js';

const record = document.getElementById('record');
const run = document.getElementById('run');
const lose = document.getElementById('lose');
const status = document.getElementById('status');
const driveKey = 'simulated-drive';

// This adapter handles the prototype's requests entirely in localStorage; it never calls fetch.
async function simulatedDrive(url, init = {}) {
  if (url === 'https://www.googleapis.com/drive/v3/files/generateIds?count=1') {
    return { ok: true, json: async () => ({ ids: [crypto.randomUUID()] }) };
  }
  if (url === 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id' && init.method === 'POST') {
    if (localStorage.getItem(driveKey) !== null) return { ok: false };
    const boundary = init.headers['Content-Type'].split('boundary=')[1];
    const parts = init.body.split(`--${boundary}`);
    const metadata = JSON.parse(parts[1].split('\r\n\r\n')[1].slice(0, -2));
    const content = parts[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').slice(0, -2);
    localStorage.setItem(driveKey, JSON.stringify({ ...metadata, content, trashed: false }));
    if (lose.checked) throw new Error('simulated lost response');
    return { ok: true };
  }
  const file = JSON.parse(localStorage.getItem(driveKey));
  if (!file) return { ok: false };
  const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`;
  if (url === `${base}?fields=id,mimeType,parents,trashed`) return { ok: true, json: async () => file };
  if (url === `${base}?alt=media`) return { ok: true, text: async () => file.content };
  return { ok: false };
}

try {
  const saved = localStorage.getItem('recovery-record');
  if (saved !== null) {
    const content = JSON.parse(saved)?.content;
    if (typeof content === 'string') record.value = content;
    record.readOnly = true;
  }
} catch {
  record.readOnly = true;
  status.textContent = 'Estado incierto: no se pudo leer el registro local.';
}

let busy = false;
run.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  run.disabled = true;
  try {
    const result = await recoverRecord({ token: 'simulated', account: 'simulated-account', folderId: 'simulated-folder', content: record.value, storage: localStorage, fetch: simulatedDrive });
    try {
      if (localStorage.getItem('recovery-record') !== null) record.readOnly = true;
    } catch { record.readOnly = true; }
    status.textContent = result.status === 'verified'
      ? `Verificado en Drive simulado: ${result.id}`
      : 'Estado incierto: vuelve a comprobar el mismo registro; no se confirma la creación.';
  } catch {
    record.readOnly = true;
    status.textContent = 'Estado incierto: no se pudo leer el registro local.';
  } finally {
    run.disabled = false;
    busy = false;
  }
});
