const key = 'share-android-draft';
const status = document.querySelector('#status');
const pending = document.querySelector('#pending');
const incoming = document.querySelector('#incoming');
const received = document.querySelector('#received');
let displayedDraft = null;

function readDraft() {
  const value = localStorage.getItem(key);
  if (value === null) return null;
  const draft = JSON.parse(value);
  if (!draft || typeof draft.id !== 'string' || typeof draft.content !== 'string' || typeof draft.note !== 'string') {
    throw new Error('Borrador inválido');
  }
  return draft;
}

function hasRecovery(draft) {
  return draft && Object.hasOwn(draft, 'drive');
}

function recoveryStatus() {
  status.textContent = 'Resultado incierto: no se confirmó el guardado en Drive. Se conservan el borrador y su identidad de recuperación; no se pueden editar ni descartar.';
}

function showDraft() {
  const draft = readDraft();
  displayedDraft = draft ? JSON.stringify(draft) : null;
  pending.hidden = !draft;
  const protectedDraft = !!hasRecovery(draft);
  document.querySelector('#pending-note').disabled = protectedDraft;
  document.querySelector('#save-note').disabled = protectedDraft;
  document.querySelector('#discard').disabled = protectedDraft;
  if (draft) {
    document.querySelector('#pending-content').textContent = draft.content;
    document.querySelector('#pending-note').value = draft.note;
    if (protectedDraft) recoveryStatus();
  }
  return draft;
}

function storageError() {
  status.textContent = 'No se pudo acceder al almacenamiento local. No se confirmó ningún guardado; el contenido no está guardado en Drive.';
}

try {
  showDraft();
} catch {
  storageError();
}

if (received) {
  incoming.hidden = false;
  document.querySelector('#shared').textContent = received.value;
}

async function withDraftLock(action) {
  if (!navigator.locks || typeof navigator.locks.request !== 'function') {
    try {
      if (hasRecovery(readDraft())) recoveryStatus();
      else status.textContent = 'No está disponible el bloqueo seguro; no se modificó el borrador local.';
    } catch { storageError(); }
    return;
  }
  try {
    await navigator.locks.request(key, action);
  } catch {
    storageError();
  }
}

document.querySelector('#save').addEventListener('click', () => withDraftLock(() => {
  try {
    if (readDraft()) {
      const draft = showDraft();
      if (!hasRecovery(draft)) status.textContent = 'Ya existe un borrador pendiente. Revisalo o descartalo antes de guardar otro; no se guardó en Drive.';
      return;
    }
    localStorage.setItem(key, JSON.stringify({
      id: crypto.randomUUID(), content: received.value, note: document.querySelector('#note').value, trackingVersion: 1,
    }));
    showDraft();
    incoming.hidden = true;
    status.textContent = 'Borrador guardado localmente en este navegador; no se guardó en Drive.';
  } catch {
    storageError();
  }
}));

function currentDisplayedDraft() {
  const draft = readDraft();
  if (hasRecovery(draft)) {
    recoveryStatus();
    return null;
  }
  if (!draft || JSON.stringify(draft) !== displayedDraft) {
    status.textContent = 'El borrador cambió en otra pestaña; no se modificó. Recargá para revisarlo.';
    return null;
  }
  return draft;
}

document.querySelector('#save-note').addEventListener('click', () => withDraftLock(() => {
  try {
    const draft = currentDisplayedDraft();
    if (!draft) return;
    draft.note = document.querySelector('#pending-note').value;
    localStorage.setItem(key, JSON.stringify(draft));
    displayedDraft = JSON.stringify(draft);
    status.textContent = 'Nota guardada localmente; no se guardó en Drive.';
  } catch {
    storageError();
  }
}));

document.querySelector('#discard').addEventListener('click', () => withDraftLock(() => {
  try {
    if (!currentDisplayedDraft()) return;
    localStorage.removeItem(key);
    showDraft();
    status.textContent = 'Borrador local descartado; no se guardó en Drive.';
  } catch {
    storageError();
  }
}));

if (typeof window !== 'undefined') {
  window.shareAndroidDraft = {
    readDraft() {
      const draft = readDraft();
      if (draft && JSON.stringify(draft) !== displayedDraft) throw new Error('Borrador desactualizado');
      return draft;
    },
    showDraft,
  };
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    status.textContent = 'No se pudo registrar el service worker; no se puede recibir contenido compartido.';
  });
}
