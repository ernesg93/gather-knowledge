export function bindDrive({ elements: e, login, pick, save, finalize, sendBatch, readDraft, showDraft, showQueue, hasUnsavedCaptureNote, storage, locks, fetch, confirm }) {
  let session = null, folder = null, busy = false, retryDraft = null;
  const status = message => { e.status.textContent = message; };
  function refresh() {
    e.signin.disabled = busy;
    e.folder.disabled = busy || !session;
    e['drive-save'].disabled = busy || !session || !folder;
    e['drive-retry'].disabled = busy || !session || !folder || !retryDraft;
    e['drive-finalize'].disabled = busy || !session || !folder;
    if (e['drive-batch']) e['drive-batch'].disabled = busy || !session || !folder;
    e.selection.textContent = folder ? `Carpeta de prueba: ${folder.name} (${folder.id}). Cuenta: ${session.uid}` : 'Ninguna carpeta seleccionada.';
  }
  refresh();
  e.signin.addEventListener('click', async () => {
    if (busy) return;
    busy = true; session = null; folder = null; retryDraft = null; refresh();
    try {
      const result = await login();
      if (!result || typeof result.token !== 'string' || !result.token || typeof result.uid !== 'string' || !result.uid) throw Error('sesión incompleta');
      session = result;
      status(`Sesión iniciada: ${session.uid}. Elegí una carpeta de prueba.`);
    } catch (error) {
      const knownCodes = ['auth/popup-closed-by-user', 'auth/popup-blocked', 'auth/cancelled-popup-request', 'auth/unauthorized-domain', 'auth/network-request-failed', 'auth/operation-not-allowed', 'auth/internal-error'];
      const code = knownCodes.includes(error?.code) ? ` Código: ${error.code}` : '';
      status(`No se pudo iniciar sesión; no se confirmó ningún guardado en Drive.${code}`);
    }
    finally { busy = false; refresh(); }
  });
  e.folder.addEventListener('click', async () => {
    if (busy || !session) return;
    busy = true; folder = null; retryDraft = null; refresh();
    try {
      const selected = await pick(session.token);
      if (selected && typeof selected.id === 'string' && selected.id && typeof selected.name === 'string' && selected.name) folder = selected;
      status(folder ? 'Carpeta de prueba seleccionada; todavía no se confirmó ningún guardado en Drive.' : 'No se seleccionó carpeta; no se confirmó ningún guardado en Drive.');
    } catch { status('No se pudo seleccionar carpeta; no se confirmó ningún guardado en Drive.'); }
    finally { busy = false; refresh(); }
  });
  async function perform(retry) {
    if (busy || !session || !folder || (retry && !retryDraft)) return;
    let draft;
    try { draft = readDraft(); } catch { status('No se pudo leer el borrador; no se confirmó ningún guardado en Drive.'); return; }
    if (!draft) { status('No hay borrador local; no se confirmó ningún guardado en Drive.'); return; }
    if (e['pending-note'].value !== draft.note) { status('Guardá la nota localmente antes de continuar; no se confirmó ningún guardado en Drive.'); return; }
    if (retry && JSON.stringify(draft) !== retryDraft) { retryDraft = null; refresh(); status('El borrador cambió; no se confirmó el guardado en Drive.'); return; }
    const prompt = retry ? `Un 404 no demuestra ausencia. Se enviará de nuevo el mismo contenido con el mismo ID a «${folder.name}» (${folder.id}), cuenta ${session.uid}. ¿Reintentar?` : draft.drive ? `Se comprobará el intento en «${folder.name}» (${folder.id}). ¿Continuar?` : `Se creará una ficha de prueba en «${folder.name}» (${folder.id}). No se borrará automáticamente. ¿Continuar?`;
    if (!confirm(prompt)) return;
    retryDraft = null;
    busy = true; e['pending-note'].disabled = true; refresh();
    try {
      const result = await save({ token: session.token, account: session.uid, folder, draft, storage, locks, fetch, ...(retry ? { retry: true } : {}) });
      showDraft();
      if (result.status === 'retryable' && draft.drive) retryDraft = JSON.stringify(draft);
      const messages = {
        verified: 'Ficha verificada en Drive: coinciden ID, carpeta y contenido. El borrador local se conserva.',
        retryable: 'La lectura devolvió 404; no demuestra ausencia. Podés reintentar con el mismo ID o revisar la sesión y carpeta; no se confirmó el guardado en Drive.',
        conflict: 'Conflicto: la ficha encontrada no coincide; no se confirmó el guardado en Drive. Conservá el borrador.',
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
  }
  e['drive-finalize'].addEventListener('click', async () => {
    if (busy || !session || !folder) return;
    let draft;
    try { draft = readDraft(); } catch { status('No se pudo leer el borrador; se conserva.'); return; }
    if (!draft?.drive || e['pending-note'].value !== draft.note) { status('No hay un intento de recuperación válido para finalizar.'); return; }
    if (!confirm(`Se volverán a comprobar la ficha y su seguimiento en «${folder.name}» (${folder.id}), cuenta ${session.uid}. Si coinciden, se quitará el borrador local; en Drive seguirá pendiente, sin procesar. ¿Finalizar?`)) return;
    busy = true; retryDraft = null; refresh();
    try {
      const result = await finalize({ token: session.token, account: session.uid, folder, draft, storage, locks, fetch });
      showDraft();
      status(result.status === 'finalized' ? 'Borrador local finalizado. La captura sigue pendiente en Drive; no fue procesada.' : 'No se pudo finalizar con seguridad; se conservó el borrador. Revisá la cuenta, carpeta y archivos.');
    } catch { status('Resultado incierto; no se confirmó la finalización del borrador.'); }
    finally { busy = false; refresh(); }
  });
  e['drive-batch']?.addEventListener('click', async () => {
    if (busy || !session || !folder) return;
    try {
      if (hasUnsavedCaptureNote()) { status('Guardá la nota localmente antes de enviar el lote.'); return; }
    } catch { status('No se pudo leer la bandeja; no se envió el lote.'); return; }
    if (!confirm(`Se enviará secuencialmente la bandeja a «${folder.name}» (${folder.id}), cuenta ${session.uid}. Los intentos inciertos solo se comprobarán, sin recrearlos. ¿Continuar?`)) return;
    busy = true; refresh();
    try {
      const result = await sendBatch({ token: session.token, account: session.uid, folder, storage, locks, fetch });
      showQueue();
      status(result.status === 'complete' ? 'Lote terminado. Revisá el estado de cada captura en la bandeja.' : 'No se pudo completar el lote; revisá cada captura y conservá sus identidades.');
    } catch { status('Resultado incierto; revisá cada captura y conservá sus identidades.'); }
    finally { busy = false; refresh(); }
  });
  e['drive-save'].addEventListener('click', () => perform(false));
  e['drive-retry'].addEventListener('click', () => perform(true));
}
