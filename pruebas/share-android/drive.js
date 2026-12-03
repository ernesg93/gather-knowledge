const key = 'share-android-draft';
const api = 'https://www.googleapis.com/drive/v3/files';

function contentOf(draft) {
  return `# Ficha de prueba\n\nCaptura: ${draft.id}\n\nContenido:\n${draft.content}\n\nNota:\n${draft.note}\n`;
}

// The caller supplies an authenticated account and an explicitly selected folder.
// The lock and storage must be the same ones used by the local draft UI.
export async function saveToDrive({ token, account, folder, draft, storage, locks, fetch }) {
  if (typeof token !== 'string' || !token || typeof account !== 'string' || !account ||
      !folder || typeof folder.id !== 'string' || !folder.id || !draft ||
      typeof draft.id !== 'string' || !draft.id || typeof draft.content !== 'string' ||
      typeof draft.note !== 'string' || !locks || typeof locks.request !== 'function') return { status: 'uncertain' };
  try {
    return await locks.request(key, async () => {
      const raw = storage.getItem(key);
      if (raw !== JSON.stringify(draft)) return { status: 'stale' };
      let current = JSON.parse(raw);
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
      }
      const request = (url, init = {}) => fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
      if (!hasRecovery) {
        const generated = await request(`${api}/generateIds?count=1`);
        if (!generated.ok) return { status: 'uncertain' };
        const id = (await generated.json()).ids?.[0];
        if (typeof id !== 'string' || !id) return { status: 'uncertain' };
        current = { ...current, drive: { id, account, folderId: folder.id, content } };
        const next = JSON.stringify(current);
        storage.setItem(key, next);
        if (storage.getItem(key) !== next) return { status: 'uncertain' };
        const metadata = { id, name: `synapse-prueba-${id}.md`, mimeType: 'text/markdown', parents: [folder.id] };
        const boundary = `synapse_${crypto.randomUUID()}`;
        if (content.includes(boundary)) return { status: 'uncertain' };
        const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
        const created = await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
        if (!created.ok) return { status: 'uncertain' };
      }
      const id = current.drive.id;
      const url = `${api}/${encodeURIComponent(id)}`;
      const info = await request(`${url}?fields=id,name,mimeType,parents,trashed`);
      if (!info.ok) return { status: 'uncertain' };
      const saved = await info.json();
      if (saved.id !== id || saved.name !== `synapse-prueba-${id}.md` || saved.mimeType !== 'text/markdown' || saved.trashed !== false || !Array.isArray(saved.parents) || saved.parents.length !== 1 || saved.parents[0] !== folder.id) return { status: 'uncertain' };
      const media = await request(`${url}?alt=media`);
      if (!media.ok || await media.text() !== content) return { status: 'uncertain' };
      return { status: 'verified', id };
    });
  } catch {
    return { status: 'uncertain' };
  }
}
