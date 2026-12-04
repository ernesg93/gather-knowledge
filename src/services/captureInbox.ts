export interface CaptureInboxItem {
  id: string;
  name: string;
  status: 'pending' | 'unknown';
}

type FileEntry = { id: string; name: string; mimeType: string };

// Read only files in the explicitly selected folder. No vault or cache is consulted.
export async function listCaptureInbox(
  token: string,
  folderId: string,
  fetcher: typeof fetch = fetch,
): Promise<CaptureInboxItem[]> {
  const headers = { Authorization: `Bearer ${token}` };
  const query = `'${folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' in parents and trashed = false`;
  const files: FileEntry[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ q: query, fields: 'nextPageToken,files(id,name,mimeType)', pageSize: '200' });
    if (pageToken) params.set('pageToken', pageToken);
    const response = await fetcher(`https://www.googleapis.com/drive/v3/files?${params}`, { headers });
    if (!response.ok) throw new Error('No se pudo leer la carpeta de capturas.');
    const data = await response.json() as { files?: FileEntry[]; nextPageToken?: string };
    if (!Array.isArray(data.files)) throw new Error('La respuesta de Drive está incompleta.');
    files.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);

  const captures = files.filter(file => typeof file.id === 'string' && file.name === `synapse-prueba-${file.id}.md` && file.mimeType === 'text/markdown');
  return Promise.all(captures.map(async file => {
    const matching = files.filter(candidate => candidate.name === `synapse-seguimiento-${file.id}.json` && candidate.mimeType === 'application/json');
    let status: CaptureInboxItem['status'] = 'unknown';
    if (matching.length === 1 && typeof matching[0].id === 'string') {
      const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(matching[0].id)}`;
      const metadata = await fetcher(`${url}?fields=id,name,mimeType,parents,trashed`, { headers });
      if (!metadata.ok) throw new Error('No se pudo comprobar el seguimiento de una captura.');
      const stateFile = await metadata.json() as { id?: string; name?: string; mimeType?: string; parents?: string[]; trashed?: boolean };
      if (stateFile.id !== matching[0].id || stateFile.name !== `synapse-seguimiento-${file.id}.json` || stateFile.mimeType !== 'application/json' || stateFile.trashed !== false || !Array.isArray(stateFile.parents) || stateFile.parents.length !== 1 || stateFile.parents[0] !== folderId) throw new Error('El seguimiento ya no coincide con la carpeta seleccionada.');
      const response = await fetcher(`${url}?alt=media`, { headers });
      if (!response.ok) throw new Error('No se pudo leer el seguimiento de una captura.');
      try {
        const record: unknown = JSON.parse(await response.text());
        if (record && typeof record === 'object' && 'captureId' in record && 'status' in record && record.captureId === file.id && record.status === 'pending') status = 'pending';
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
    return { id: file.id, name: file.name, status };
  }));
}

export async function readCaptureOriginal(token: string, folderId: string, fileId: string): Promise<string> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const headers = { Authorization: `Bearer ${token}` };
  const metadata = await fetch(`${url}?fields=id,name,mimeType,parents,trashed`, { headers });
  if (!metadata.ok) throw new Error('No se pudo comprobar la ficha original.');
  const file = await metadata.json() as { id?: string; name?: string; mimeType?: string; parents?: string[]; trashed?: boolean };
  if (file.id !== fileId || file.name !== `synapse-prueba-${fileId}.md` || file.mimeType !== 'text/markdown' || file.trashed !== false || !Array.isArray(file.parents) || file.parents.length !== 1 || file.parents[0] !== folderId) throw new Error('La ficha ya no coincide con la carpeta seleccionada.');
  const response = await fetch(`${url}?alt=media`, { headers });
  if (!response.ok) throw new Error('No se pudo leer la ficha original.');
  return response.text();
}
