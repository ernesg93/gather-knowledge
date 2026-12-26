// La búsqueda invoca searchTestRecord y no accede al almacenamiento local.
import { recoverRecord } from '../registro-recuperacion/recovery-record.js';
import { searchTestRecord } from './search.js';

const content = '{"fiction":"Registro de prueba ficticio"}';
const storageKey = 'prueba-registro-drive-record';

export function bindRecovery({ elements: e, login, pick, storage, locks, fetch, confirm }) {
  let session = null, folder = null, busy = false;
  const status = text => { e.status.textContent = text; };
  function refresh() {
    e.signin.disabled = busy;
    e.folder.disabled = busy || !session;
    e.run.disabled = busy || !session || !folder;
    e.search.disabled = busy || !session || !folder;
    e.selection.textContent = folder ? `Cuenta: ${session.uid}. Carpeta: ${folder.name} (${folder.id}).` : 'Sin cuenta y carpeta seleccionadas.';
  }
  e.signin.addEventListener('click', async () => {
    if (busy) return;
    busy = true; session = null; folder = null; refresh();
    try {
      const result = await login();
      if (!result || typeof result.uid !== 'string' || !result.uid || typeof result.token !== 'string' || !result.token) throw Error();
      session = result; status('Sesión conectada. Seleccioná una carpeta de prueba.');
    } catch { status('No se pudo conectar. Resultado incierto; no se confirmó ningún archivo.'); }
    finally { busy = false; refresh(); }
  });
  e.folder.addEventListener('click', async () => {
    if (busy || !session) return;
    busy = true; folder = null; refresh();
    try {
      const result = await pick(session.token);
      if (result && typeof result.id === 'string' && result.id && typeof result.name === 'string' && result.name) folder = result;
      status(folder ? 'Carpeta seleccionada; aún no se creó ningún archivo.' : 'No se seleccionó carpeta.');
    } catch { status('No se pudo seleccionar carpeta. Resultado incierto.'); }
    finally { busy = false; refresh(); }
  });
  e.search.addEventListener('click', async () => {
    if (busy || !session || !folder) return;
    busy = true; refresh();
    try {
      const result = await searchTestRecord({ token: session.token, folderId: folder.id, fetch });
      status(result.status === 'verified' ? `Registro ficticio verificado (${result.id}).` : 'Resultado incierto: no se confirmó el registro.');
    } finally { busy = false; refresh(); }
  });
  e.run.addEventListener('click', async () => {
    if (busy || !session || !folder) return;
    if (!confirm(`Se creará o comprobará un registro ficticio en «${folder.name}» (${folder.id}), cuenta ${session.uid}. No se borrará automáticamente. ¿Continuar?`)) return;
    busy = true; refresh();
    let discardedSuccess = false;
    try {
      if (!locks || typeof locks.request !== 'function') throw Error();
      const result = await locks.request('prueba-registro-drive', () => recoverRecord({
        token: session.token, account: session.uid, folderId: folder.id, content,
        storage: { getItem: () => storage.getItem(storageKey), setItem: (_key, value) => storage.setItem(storageKey, value) },
        fetch: async (url, init) => {
          const response = await fetch(url, init);
          if (init?.method === 'POST' && e.lose.checked && response.ok) {
            discardedSuccess = true;
            throw Error('respuesta descartada');
          }
          return response;
        },
      }));
      status(result.status === 'verified' ? `Verificado: ID, carpeta y contenido coinciden (${result.id}).` : discardedSuccess ? 'El servidor respondió correctamente; la respuesta fue descartada deliberadamente. El registro sigue pendiente de verificación. Conservá la identidad y volvé a comprobar.' : 'Resultado incierto: no se confirmó el archivo. Conservá la identidad y volvé a comprobar.');
    } catch { status('Resultado incierto: no se confirmó el archivo. Conservá la identidad y volvé a comprobar.'); }
    finally { busy = false; refresh(); }
  });
  refresh();
}
