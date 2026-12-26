export interface CaptureInboxItem {
  id: string;
  name: string;
  status: 'pending' | 'processed' | 'unknown';
}

import type { BatchQueueItem } from '../components/CaptureWorkspace.tsx';
import type { AnalysisProfile, AnalyzeRequest, WikiIndex } from '../types.ts';

type FileEntry = { id: string; name: string; mimeType: string };

export function buildCaptureAnalyzeRequest(item: BatchQueueItem, globalFocus: string, profile: AnalysisProfile, index: WikiIndex): AnalyzeRequest {
  const focus = item.customFocus.trim() || globalFocus.trim();
  return {
    inputType: item.inputType,
    url: item.url,
    file: item.filePayload,
    focusPrompt: item.captureInbox
      ? (focus === item.captureInbox.original.trim() ? item.captureInbox.original : [item.captureInbox.original, focus].filter(Boolean).join('\n\n'))
      : focus || undefined,
    manualTranscript: item.manualTranscript.trim() || undefined,
    schemaConfig: { ...index.schemaConfig, analysisProfile: profile },
    existingWikiSummaries: index.wikiPages.slice(0, 60).map((w) => ({
      slug: w.slug, title: w.title, domainNames: w.domainNames, oneLineSummary: w.oneLineSummary,
    })),
    seedbedCount: index.sources.filter((s) => s.triageStatus === 'seedbed').length,
  };
}

export function validateCaptureSaveSelection(items: Array<{ captureInbox?: unknown }>): void {
  if (items.length > 1 && items.some(item => item.captureInbox)) {
    throw new Error('Guarda la captura de la bandeja individualmente, sin seleccionar otras fuentes.');
  }
}

export async function trackConfirmedCaptures(
  items: Array<{ id: string; captureInbox?: { folderId: string; fileId: string } }>,
  save: () => Promise<string[]>,
  mark: (folderId: string, fileId: string) => Promise<'confirmed' | 'uncertain'>
): Promise<Array<{ id: string; outcome: 'rejected' | 'uncertain' }>> {
  validateCaptureSaveSelection(items);
  const completed = new Set(await save());
  const failures: Array<{ id: string; outcome: 'rejected' | 'uncertain' }> = [];
  for (const item of items) {
    if (!completed.has(item.id) || !item.captureInbox) continue;
    try {
      if (await mark(item.captureInbox.folderId, item.captureInbox.fileId) === 'uncertain') failures.push({ id: item.id, outcome: 'uncertain' });
    } catch {
      failures.push({ id: item.id, outcome: 'rejected' });
    }
  }
  return failures;
}

// Accept only the unambiguous single-URL form of the mobile capture template.
export function prepareCaptureForReview(id: string, original: string, folderId: string) {
  const header = /^# Ficha de prueba\n\nCaptura: ([^\r\n]+)\n\nContenido:\n/.exec(original);
  const delimiter = '\n\nNota:\n';
  if (!header || !original.endsWith('\n')) throw new Error('Formato de captura no reconocido.');
  const body = original.slice(header[0].length, -1);
  const split = body.indexOf(delimiter);
  if (split < 0 || body.indexOf(delimiter, split + delimiter.length) !== -1) throw new Error('Formato de captura ambiguo.');
  const content = body.slice(0, split);
  const note = body.slice(split + delimiter.length);
  const links = content.match(/https?:\/\/[^\s]+/gi) ?? [];
  let depth = 0;
  let unbalanced = false;
  for (const char of links[0] ?? '') {
    if (char === '(') depth++;
    if (char === ')' && --depth < 0) unbalanced = true;
  }
  if (links.length !== 1 || (content.match(/https?:\/\//gi) ?? []).length !== 1 || /https?:\/\//i.test(note) || body.includes('\n\nContenido:\n') || /[,.;\]}]$/.test(links[0]) || (links[0].endsWith(')') && (unbalanced || depth !== 0))) throw new Error('La captura debe contener un solo enlace inequívoco.');
  let url: URL;
  try { url = new URL(links[0]); } catch { throw new Error('La captura debe contener un enlace válido.'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) throw new Error('La captura debe contener un enlace válido.');
  return { captureInbox: { folderId, fileId: id, original }, id: `capture_${id}`, inputType: 'url' as const, url: links[0], displayLabel: links[0], customFocus: original, manualTranscript: '', status: 'queued' as const };
}

async function listFolderFiles(token: string, folderId: string, fetcher: typeof fetch): Promise<FileEntry[]> {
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

  return files;
}

// Read only files in the explicitly selected folder. No vault or cache is consulted.
export async function listCaptureInbox(token: string, folderId: string, fetcher: typeof fetch = fetch): Promise<CaptureInboxItem[]> {
  const headers = { Authorization: `Bearer ${token}` };
  const files = await listFolderFiles(token, folderId, fetcher);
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
        if (record && typeof record === 'object' && 'captureId' in record && 'status' in record && record.captureId === file.id && (record.status === 'pending' || record.status === 'processed')) status = record.status;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
    return { id: file.id, name: file.name, status };
  }));
}

export async function readPendingCapture(token: string, folderId: string, fileId: string): Promise<string> {
  const items = await listCaptureInbox(token, folderId);
  if (!items.some(item => item.id === fileId && item.status === 'pending')) {
    throw new Error('La captura ya no está pendiente o no se pudo verificar.');
  }
  return readCaptureOriginal(token, folderId, fileId);
}

async function verifyCaptureOriginal(token: string, folderId: string, fileId: string, fetcher: typeof fetch): Promise<void> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const headers = { Authorization: `Bearer ${token}` };
  const metadata = await fetcher(`${url}?fields=id,name,mimeType,parents,trashed`, { headers });
  if (!metadata.ok) throw new Error('No se pudo comprobar la ficha original.');
  const file = await metadata.json() as { id?: string; name?: string; mimeType?: string; parents?: string[]; trashed?: boolean };
  if (file.id !== fileId || file.name !== `synapse-prueba-${fileId}.md` || file.mimeType !== 'text/markdown' || file.trashed !== false || !Array.isArray(file.parents) || file.parents.length !== 1 || file.parents[0] !== folderId) throw new Error('La ficha ya no coincide con la carpeta seleccionada.');
}

export async function readCaptureOriginal(token: string, folderId: string, fileId: string): Promise<string> {
  await verifyCaptureOriginal(token, folderId, fileId, fetch);
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const response = await fetch(`${url}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error('No se pudo leer la ficha original.');
  return response.text();
}

export async function markCaptureProcessed(token: string, folderId: string, fileId: string, fetcher: typeof fetch = fetch): Promise<'confirmed' | 'uncertain'> {
  const files = await listFolderFiles(token, folderId, fetcher);
  const captures = files.filter(file => file.id === fileId && file.name === `synapse-prueba-${fileId}.md` && file.mimeType === 'text/markdown');
  const states = files.filter(file => file.name === `synapse-seguimiento-${fileId}.json` && file.mimeType === 'application/json');
  if (captures.length !== 1 || states.length !== 1 || typeof states[0].id !== 'string' || !states[0].id || states[0].id === fileId) throw new Error('La captura o su seguimiento no se pudo verificar.');
  await verifyCaptureOriginal(token, folderId, fileId, fetcher);
  const headers = { Authorization: `Bearer ${token}` };
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(states[0].id)}`;
  const metadata = await fetcher(`${url}?fields=id,name,mimeType,parents,trashed`, { headers });
  if (!metadata.ok) throw new Error('No se pudo comprobar el seguimiento de una captura.');
  const state = await metadata.json() as { id?: string; name?: string; mimeType?: string; parents?: string[]; trashed?: boolean };
  if (state.id !== states[0].id || state.name !== `synapse-seguimiento-${fileId}.json` || state.mimeType !== 'application/json' || state.trashed !== false || !Array.isArray(state.parents) || state.parents.length !== 1 || state.parents[0] !== folderId) throw new Error('El seguimiento ya no coincide con la carpeta seleccionada.');
  const response = await fetcher(`${url}?alt=media`, { headers });
  if (!response.ok) throw new Error('No se pudo leer el seguimiento de una captura.');
  const record: unknown = JSON.parse(await response.text());
  if (!record || typeof record !== 'object' || Array.isArray(record) || !('captureId' in record) || !('status' in record) || record.captureId !== fileId || record.status !== 'pending') throw new Error('La captura ya no está pendiente o no se pudo verificar.');
  const updated = { ...record, status: 'processed' };
  try {
    const patch = await fetcher(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(states[0].id)}?uploadType=media`, { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(updated) });
    if (!patch.ok) return 'uncertain';
    const confirmation = await fetcher(`${url}?alt=media`, { headers });
    if (!confirmation.ok) return 'uncertain';
    const actual: unknown = JSON.parse(await confirmation.text());
    return JSON.stringify(actual) === JSON.stringify(updated) ? 'confirmed' : 'uncertain';
  } catch {
    return 'uncertain';
  }
}
