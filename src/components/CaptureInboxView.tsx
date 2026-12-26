import { useEffect, useRef, useState } from 'react';
import { openDriveFolderPicker } from '../services/googleDrive.ts';
import { listCaptureInbox, prepareCaptureForReview, readCaptureOriginal, readPendingCapture, type CaptureInboxItem } from '../services/captureInbox.ts';
import type { BatchQueueItem } from './CaptureWorkspace.tsx';

export function CaptureInboxView({ accessToken, onQueueCapture }: { accessToken: string; onQueueCapture: (item: BatchQueueItem) => boolean }) {
  const [folder, setFolder] = useState<{ id: string; name: string } | null>(null);
  const [items, setItems] = useState<CaptureInboxItem[]>([]);
  const [original, setOriginal] = useState<{ id: string; content: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    generation.current += 1;
    setFolder(null); setItems([]); setOriginal(null); setError(null); setBusy(false);
    return () => { generation.current += 1; };
  }, [accessToken]);

  async function chooseFolder() {
    const request = ++generation.current;
    setBusy(true); setError(null); setFolder(null); setItems([]); setOriginal(null);
    try {
      const chosen = await openDriveFolderPicker(accessToken);
      if (request !== generation.current || !chosen) return;
      setFolder({ id: chosen.id, name: chosen.name });
      const found = await listCaptureInbox(accessToken, chosen.id);
      if (request === generation.current) setItems(found);
    } catch {
      if (request === generation.current) setError('No se pudo leer la carpeta de capturas. Revisá la conexión y los permisos.');
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }

  async function openOriginal(id: string) {
    if (!folder) return;
    const request = generation.current;
    setBusy(true); setError(null); setOriginal(null);
    try {
      const item = items.find(candidate => candidate.id === id);
      const content = item?.status === 'pending'
        ? await readPendingCapture(accessToken, folder.id, id)
        : await readCaptureOriginal(accessToken, folder.id, id);
      if (request === generation.current) setOriginal({ id, content });
    } catch {
      if (request === generation.current) setError('No se pudo leer la ficha original.');
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }

  async function queueCapture(id: string) {
    if (!folder || busy) return;
    const request = generation.current;
    setBusy(true); setError(null);
    try {
      const content = await readPendingCapture(accessToken, folder.id, id);
      if (request !== generation.current) return;
      if (!onQueueCapture(prepareCaptureForReview(id, content, folder.id))) setError('No se puede agregar esta captura: hay una operación en curso, otra captura en la cola o ya se intentó guardarla. Revisá Drive antes de volver a procesarla.');
    } catch (err) {
      if (request === generation.current) setError(err instanceof Error ? err.message : 'No se pudo preparar la captura.');
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }

  return (
    <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="text-lg font-semibold">Capturas de prueba en Drive</h2>
      <p className="mt-1 text-sm">Elegí una carpeta de prueba. Podés enviar una captura pendiente a la cola para analizarla y revisarla. Esto no modifica su seguimiento ni inicia el análisis o guardado.</p>
      <button type="button" disabled={busy} onClick={() => void chooseFolder()} className="mt-4 border border-slate-300 px-4 py-2 text-sm disabled:opacity-50 dark:border-slate-700">Elegir carpeta de capturas</button>
      {folder && <p className="mt-3 text-sm">Carpeta seleccionada: {folder.name}</p>}
      {busy && <p role="status" className="mt-3 text-sm">Consultando…</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {folder && !busy && !error && items.length === 0 && <p className="mt-3 text-sm">No se encontraron fichas de prueba reconocidas.</p>}
      <ul className="mt-4 space-y-3">
        {items.map(item => <li key={item.id} className="border border-slate-200 p-3 dark:border-slate-700">
          <p className="break-all text-sm">{item.name}</p>
          <p className="mt-1 text-sm">{item.status === 'pending' ? 'Pendiente' : item.status === 'processed' ? 'Procesada' : 'Estado sin determinar'}</p>
          <button type="button" disabled={busy} onClick={() => void openOriginal(item.id)} className="mt-2 border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700">Ver ficha original</button>
          {item.status === 'pending' && <button type="button" disabled={busy} onClick={() => void queueCapture(item.id)} className="ml-2 mt-2 border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700">Enviar a la cola de revisión</button>}
          {original?.id === item.id && <pre className="mt-3 whitespace-pre-wrap break-words text-sm">{original.content}</pre>}
        </li>)}
      </ul>
    </section>
  );
}
