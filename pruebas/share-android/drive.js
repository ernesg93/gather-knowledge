const key = 'share-android-draft';
const api = 'https://www.googleapis.com/drive/v3/files';

function contentOf(draft) {
  return `# Ficha de prueba\n\nCaptura: ${draft.id}\n\nContenido:\n${draft.content}\n\nNota:\n${draft.note}\n`;
}

// The caller supplies an authenticated account and an explicitly selected folder.
// The lock and storage must be the same ones used by the local draft UI.
async function run({ token, account, folder, draft, storage, locks, fetch, retry = false }, finalize) {
  if (finalize) retry = false;
  if (typeof token !== 'string' || !token || typeof account !== 'string' || !account ||
      !folder || typeof folder.id !== 'string' || !folder.id || !draft ||
      typeof draft.id !== 'string' || !draft.id || typeof draft.content !== 'string' ||
      typeof draft.note !== 'string' || !locks || typeof locks.request !== 'function') return { status: 'uncertain' };
  try {
    return await locks.request(key, async () => {
      const raw = await storage.getItem(key);
      if (raw !== JSON.stringify(draft)) return { status: 'stale' };
      let current = JSON.parse(raw);
      if (Object.hasOwn(current, 'trackingVersion') && current.trackingVersion !== 1) return { status: 'uncertain' };
      const hasRecovery = Object.hasOwn(current, 'drive');
      const content = contentOf(current);
      if (hasRecovery) {
        const recovery = current.drive;
        if (!recovery || typeof recovery !== 'object' || Array.isArray(recovery) ||
            typeof recovery.id !== 'string' || !recovery.id ||
            typeof recovery.account !== 'string' || !recovery.account ||
            typeof recovery.folderId !== 'string' || !recovery.folderId ||
            recovery.content !== content) return { status: 'uncertain' };
        if (recovery.account !== account || recovery.folderId !== folder.id) return { status: 'mismatch' };
      } else if (retry || finalize) return { status: 'uncertain' };
      if (finalize && (typeof current.drive.trackingId !== 'string' || !current.drive.trackingId || current.drive.trackingId === current.drive.id)) return { status: 'uncertain' };
      const request = (url, init = {}) => fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
      const verify = async (id = current.drive.id, name = `synapse-prueba-${id}.md`, mimeType = 'text/markdown', expected = content) => {
        const url = `${api}/${encodeURIComponent(id)}`;
        const info = await request(`${url}?fields=id,name,mimeType,parents,trashed`);
        if (!info.ok) return { status: info.status === 404 ? 'retryable' : 'uncertain' };
        const saved = await info.json();
        if (!saved || typeof saved.id !== 'string' || typeof saved.name !== 'string' ||
            typeof saved.mimeType !== 'string' || typeof saved.trashed !== 'boolean' || !Array.isArray(saved.parents)) return { status: 'uncertain' };
        if (saved.id !== id || saved.name !== name || saved.mimeType !== mimeType || saved.trashed || saved.parents.length !== 1 || saved.parents[0] !== folder.id) return { status: 'conflict' };
        const media = await request(`${url}?alt=media`);
        if (!media.ok) return { status: 'uncertain' };
        if (await media.text() !== expected) return { status: 'conflict' };
        return { status: 'verified', id };
      };
      let fresh = false;
      if (!hasRecovery) {
        const generated = await request(`${api}/generateIds?count=1`);
        if (!generated.ok) return { status: 'uncertain' };
        const id = (await generated.json()).ids?.[0];
        if (typeof id !== 'string' || !id) return { status: 'uncertain' };
        let trackingId;
        if (current.trackingVersion === 1) {
          const generatedTracking = await request(`${api}/generateIds?count=1`);
          if (!generatedTracking.ok) return { status: 'uncertain' };
          trackingId = (await generatedTracking.json()).ids?.[0];
          if (typeof trackingId !== 'string' || !trackingId || id === trackingId) return { status: 'uncertain' };
        }
        current = { ...current, drive: { id, account, folderId: folder.id, content, ...(trackingId ? { trackingId } : {}) } };
        const next = JSON.stringify(current);
        await storage.setItem(key, next);
        if (await storage.getItem(key) !== next) return { status: 'uncertain' };
        fresh = true;
      }
      const id = current.drive.id;
      const trackingId = current.drive.trackingId;
      if ((current.trackingVersion === 1 || Object.hasOwn(current.drive, 'trackingId')) && (typeof trackingId !== 'string' || !trackingId || trackingId === id)) return { status: 'uncertain' };
      const create = async (fileId, name, mimeType, text) => {
        const metadata = { id: fileId, name, mimeType, parents: [folder.id] };
        const boundary = `synapse_${crypto.randomUUID()}`;
        if (text.includes(boundary)) return false;
        const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}; charset=UTF-8\r\n\r\n${text}\r\n--${boundary}--`;
        try { await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body }); } catch { /* Verify even when the response is lost. */ }
        return true;
      };
      let original = fresh ? { status: 'retryable' } : await verify();
      if (original.status === 'retryable' && (fresh || retry)) {
        if (!await create(id, `synapse-prueba-${id}.md`, 'text/markdown', content)) return { status: 'uncertain' };
        original = await verify();
        if (original.status === 'retryable') return { status: 'uncertain' };
      }
      if (original.status !== 'verified' || !trackingId) return original;
      const trackingName = `synapse-seguimiento-${id}.json`;
      const trackingContent = JSON.stringify({ captureId: id, status: 'pending' });
      let tracking = fresh ? { status: 'retryable' } : await verify(trackingId, trackingName, 'application/json', trackingContent);
      if (tracking.status === 'retryable' && (fresh || retry)) {
        if (!await create(trackingId, trackingName, 'application/json', trackingContent)) return { status: 'uncertain' };
        tracking = await verify(trackingId, trackingName, 'application/json', trackingContent);
        if (tracking.status === 'retryable') return { status: 'uncertain' };
      }
      if (tracking.status !== 'verified') return tracking;
      if (finalize) {
        if (storage.getItem(key) !== raw) return { status: 'stale' };
        storage.removeItem(key);
        return { status: 'finalized', id };
      }
      return { status: 'verified', id };
    });
  } catch {
    return { status: 'uncertain' };
  }
}

// Serialize batches separately; take the UI lock only for queue snapshots and
// updates, never while waiting for Drive. The legacy record is untouched.
export async function sendBatch(args) {
  const { storage, locks } = args;
  if (!locks || typeof locks.request !== 'function') return { status: 'uncertain' };
  try {
    return await locks.request('share-android-batch', async () => {
      const queueKey = 'share-android-queue';
      const readQueue = () => {
        const raw = storage.getItem(queueKey);
        const queue = raw === null ? [] : JSON.parse(raw);
        if (!Array.isArray(queue) || queue.some(item => !item || typeof item.id !== 'string' || !item.id || typeof item.content !== 'string' || typeof item.note !== 'string') || new Set(queue.map(item => item.id)).size !== queue.length) throw Error('Bandeja inválida');
        return queue;
      };
      const queue = await locks.request(key, readQueue);
      for (const item of queue) {
        if (item.status === 'verified') continue;
        let expected = JSON.stringify(item);
        const update = value => locks.request(key, () => {
          const current = readQueue();
          const index = current.findIndex(entry => entry.id === item.id);
          if (index < 0 || JSON.stringify(current[index]) !== expected) throw Error('Captura desactualizada');
          current[index] = JSON.parse(value);
          const next = JSON.stringify(current);
          storage.setItem(queueKey, next);
          if (storage.getItem(queueKey) !== next) throw Error('No se pudo conservar la bandeja');
          expected = value;
        });
        const itemStorage = {
          getItem: () => locks.request(key, () => {
            const current = readQueue().find(entry => entry.id === item.id);
            return current ? JSON.stringify(current) : null;
          }),
          setItem: (_key, value) => update(value),
        };
        const result = await saveToDrive({ ...args, draft: item, storage: itemStorage, locks: { request: async (_name, action) => action() } });
        const status = result.status === 'verified' ? 'verified' : ['conflict', 'mismatch', 'stale'].includes(result.status) ? 'error' : 'uncertain';
        await update(JSON.stringify({ ...JSON.parse(expected), status }));
      }
      return { status: 'complete' };
    });
  } catch {
    return { status: 'uncertain' };
  }
}

export function saveToDrive(args) {
  return run(args, false);
}

export function finalizeDraft(args) {
  return run(args, true);
}
