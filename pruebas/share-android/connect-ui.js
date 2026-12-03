export function bindDrive({ elements: e, login, pick, save, readDraft, showDraft, storage, locks, fetch, confirm }) {
  let session = null, folder = null, busy = false;
  const status = message => { e.status.textContent = message; };
  function refresh() {
    e.signin.disabled = busy;
    e.folder.disabled = busy || !session;
    e['drive-save'].disabled = busy || !session || !folder;
    e.selection.textContent = folder ? `Carpeta de prueba: ${folder.name} (${folder.id}). Cuenta: ${session.uid}` : 'Ninguna carpeta seleccionada.';
  }
  refresh();
  e.signin.addEventListener('click', async () => {
    if (busy) return;
    busy = true; session = null; folder = null; refresh();
    try {
      const result = await login();
      if (!result || typeof result.token !== 'string' || !result.token || typeof result.uid !== 'string' || !result.uid) throw Error('sesión incompleta');
      session = result;
      status(`Sesión iniciada: ${session.uid}. Elegí una carpeta de prueba.`);
    } catch { status('No se pudo iniciar sesión; no se confirmó ningún guardado en Drive.'); }
    finally { busy = false; refresh(); }
  });
  e.folder.addEventListener('click', async () => {
    if (busy || !session) return;
    busy = true; folder = null; refresh();
    try {
      const selected = await pick(session.token);
      if (selected && typeof selected.id === 'string' && selected.id && typeof selected.name === 'string' && selected.name) folder = selected;
      status(folder ? 'Carpeta de prueba seleccionada; todavía no se confirmó ningún guardado en Drive.' : 'No se seleccionó carpeta; no se confirmó ningún guardado en Drive.');
    } catch { status('No se pudo seleccionar carpeta; no se confirmó ningún guardado en Drive.'); }
    finally { busy = false; refresh(); }
  });
  e['drive-save'].addEventListener('click', async () => {
    if (busy || !session || !folder) return;
    let draft;
    try { draft = readDraft(); } catch { status('No se pudo leer el borrador; no se confirmó ningún guardado en Drive.'); return; }
    if (!draft) { status('No hay borrador local; no se confirmó ningún guardado en Drive.'); return; }
    if (e['pending-note'].value !== draft.note) { status('Guardá la nota localmente antes de continuar; no se confirmó ningún guardado en Drive.'); return; }
    if (!confirm(draft.drive ? `Se comprobará el intento en «${folder.name}» (${folder.id}). ¿Continuar?` : `Se creará una ficha de prueba en «${folder.name}» (${folder.id}). No se borrará automáticamente. ¿Continuar?`)) return;
    busy = true; e['pending-note'].disabled = true; refresh();
    try {
      const result = await save({ token: session.token, account: session.uid, folder, draft, storage, locks, fetch });
      showDraft();
      const messages = {
        verified: 'Ficha verificada en Drive: coinciden ID, carpeta y contenido. El borrador local se conserva.',
        mismatch: 'La cuenta o carpeta no coincide con el intento; no se confirmó el guardado en Drive.',
        stale: 'El borrador cambió en otra pestaña; no se confirmó el guardado en Drive.',
        uncertain: 'Resultado incierto; no se confirmó el guardado en Drive. Conservá el borrador y su ID para comprobarlo.',
      };
      status(messages[result.status] ?? messages.uncertain);
    } catch {
      try { showDraft(); } catch { /* No se puede confirmar si falló la lectura local. */ }
      status('Resultado incierto; no se confirmó el guardado en Drive. Conservá el borrador y su ID.');
    }
    finally { busy = false; refresh(); }
  });
}
