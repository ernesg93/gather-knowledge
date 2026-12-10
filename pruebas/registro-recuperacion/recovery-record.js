const key = 'recovery-record';
const api = 'https://www.googleapis.com/drive/v3/files';

// Prototype only: the caller must serialize processing on a single device.
export async function recoverRecord({ token, account, folderId, content, storage, fetch }) {
  if (typeof token !== 'string' || !token || typeof account !== 'string' || !account || typeof folderId !== 'string' || !folderId ||
      typeof content !== 'string' || !storage || typeof fetch !== 'function') return { status: 'uncertain' };
  try {
    const request = (url, init = {}) => fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
    const raw = await storage.getItem(key);
    let record;
    if (raw === null) {
      const generated = await request(`${api}/generateIds?count=1`);
      if (!generated.ok) return { status: 'uncertain' };
      const id = (await generated.json()).ids?.[0];
      if (typeof id !== 'string' || !id) return { status: 'uncertain' };
      record = { id, account, folderId, content };
      const saved = JSON.stringify(record);
      await storage.setItem(key, saved);
      if (await storage.getItem(key) !== saved) return { status: 'uncertain' };
      const boundary = `recovery_${crypto.randomUUID()}`;
      if (content.includes(boundary)) return { status: 'uncertain' };
      const metadata = { id, name: `recovery-${id}.json`, mimeType: 'application/json', parents: [folderId] };
      const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
      const created = await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
      if (!created.ok) return { status: 'uncertain' };
    } else {
      record = JSON.parse(raw);
      if (!record || typeof record !== 'object' || Array.isArray(record) ||
          Object.keys(record).length !== 4 || typeof record.id !== 'string' || !record.id ||
          record.account !== account || record.folderId !== folderId || record.content !== content) return { status: 'uncertain' };
    }
    const url = `${api}/${encodeURIComponent(record.id)}`;
    const info = await request(`${url}?fields=id,mimeType,parents,trashed`);
    if (!info.ok) return { status: 'uncertain' };
    const saved = await info.json();
    if (!saved || saved.id !== record.id || saved.mimeType !== 'application/json' ||
        saved.trashed !== false || !Array.isArray(saved.parents) || saved.parents.length !== 1 ||
        saved.parents[0] !== folderId) return { status: 'uncertain' };
    const media = await request(`${url}?alt=media`);
    if (!media.ok || await media.text() !== content) return { status: 'uncertain' };
    return { status: 'verified', id: record.id };
  } catch {
    return { status: 'uncertain' };
  }
}
