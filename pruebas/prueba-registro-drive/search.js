const api = 'https://www.googleapis.com/drive/v3/files';
const content = '{"fiction":"Registro de prueba ficticio"}';

// Read-only prototype: a partial or ambiguous search never proves absence.
export async function searchTestRecord({ token, folderId, fetch }) {
  if (typeof token !== 'string' || !token || typeof folderId !== 'string' || !folderId || typeof fetch !== 'function') return { status: 'uncertain' };
  try {
    const escaped = folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const params = new URLSearchParams({ q: `'${escaped}' in parents and trashed = false`, fields: 'nextPageToken,incompleteSearch,files(id,name)' });
    const request = url => fetch(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
    const response = await request(`${api}?${params}`);
    if (!response.ok) return { status: 'uncertain' };
    const result = await response.json();
    if (!result || !Array.isArray(result.files) || result.nextPageToken || result.incompleteSearch !== false && result.incompleteSearch !== undefined) return { status: 'uncertain' };
    const candidates = result.files.filter(file => typeof file?.id === 'string' && file.id && file.name === `recovery-${file.id}.json`);
    if (candidates.length !== 1) return { status: 'uncertain' };
    const candidate = candidates[0], url = `${api}/${encodeURIComponent(candidate.id)}`;
    const info = await request(`${url}?fields=id,name,mimeType,parents,trashed`);
    if (!info.ok) return { status: 'uncertain' };
    const file = await info.json();
    if (!file || file.id !== candidate.id || file.name !== candidate.name || file.mimeType !== 'application/json' || file.trashed !== false ||
      !Array.isArray(file.parents) || file.parents.length !== 1 || file.parents[0] !== folderId) return { status: 'uncertain' };
    const media = await request(`${url}?alt=media`);
    if (!media.ok || await media.text() !== content) return { status: 'uncertain' };
    return { status: 'verified', id: candidate.id };
  } catch { return { status: 'uncertain' }; }
}
