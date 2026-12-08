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

const queueKey = 'share-android-queue';
let capturedId = null;
function readQueue() {
  const raw = localStorage.getItem(queueKey);
  const queue = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(queue) || queue.some(item => !item || typeof item.id !== 'string' || typeof item.content !== 'string' || typeof item.note !== 'string')) throw new Error('Bandeja inválida');
  return queue;
}
function showQueue(queue) {
  document.querySelector('#queue-content').textContent = queue.length
    ? queue.map((item, index) => `Captura ${index + 1} — ${{ verified: 'Verificada en Drive', uncertain: 'Resultado incierto', error: 'Error confirmado' }[item.status] || 'Todavía no enviada'}:\n${item.content}\nNota:\n${item.note}`).join('\n\n')
    : 'No hay capturas en la bandeja local.';
}
try { showQueue(readQueue()); } catch { storageError(); }

// Only compare a single, unambiguous URL; never resolve redirects or short links.
function identity(content) {
  const urls = content.match(/https?:\/\/[^\s]+/g);
  if (!urls || urls.length !== 1) return null;
  let url;
  try { url = new URL(urls[0]); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const path = url.pathname;
  if (url.port && (['youtube.com', 'youtu.be', 'facebook.com', 'instagram.com'].some(domain => host === domain || host.endsWith(`.${domain}`)))) return null;
  let match;
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    let id;
    if (host === 'youtu.be') id = /^\/([\w-]{11})\/?$/.exec(path)?.[1];
    else if (path === '/watch' && url.searchParams.getAll('v').length === 1) id = url.searchParams.get('v');
    else id = /^\/(?:shorts|embed)\/([\w-]{11})\/?$/.exec(path)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id) || url.searchParams.getAll('t').length > 1 || url.searchParams.getAll('start').length > 1) return null;
    const fragmentStart = new URLSearchParams(url.hash.slice(1)).get('t');
    return { key: `youtube:${id}`, start: url.searchParams.get('t') || url.searchParams.get('start') || fragmentStart || null };
  }
  if (host === 'instagram.com') {
    match = /^\/(p|reel)\/([\w-]+)\/?$/.exec(path);
    return match ? { key: `instagram:${match[2]}` } : null;
  }
  if (host === 'facebook.com' || host === 'm.facebook.com') {
    match = /^\/([\w.]+)\/posts\/(\d+)\/?$/.exec(path);
    return match ? { key: `facebook:${match[1]}:${match[2]}` } : null;
  }
  if (['fb.watch', 'fb.me', 'goo.gl', 'instagr.am', 't.co', 'bit.ly', 'tinyurl.com'].includes(host) || ['youtube.com', 'facebook.com', 'instagram.com'].some(domain => host.endsWith(`.${domain}`))) return null;
  // Unknown parameters remain part of the comparison, including order and duplicates.
  const campaign = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid']);
  const parameters = url.search.slice(1).split('&').filter(part => {
    let name;
    try { name = decodeURIComponent(part.split('=')[0].replace(/\+/g, ' ')); } catch { return true; }
    return !campaign.has(name);
  });
  return { key: `web:${url.origin}${url.pathname}${parameters.length && parameters.join('&') ? `?${parameters.join('&')}` : ''}${url.hash}` };
}

function comparableStart(start) {
  if (start === null) return 0n;
  if (/^\d+$/.test(start)) return BigInt(start);
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(start);
  if (!match || !match[0]) return start;
  return BigInt(match[1] || 0) * 3600n + BigInt(match[2] || 0) * 60n + BigInt(match[3] || 0);
}

let warnedMatches = null;
function saveCapture(confirmDuplicate = false) {
  return withDraftLock(() => {
    try {
      const queue = readQueue();
      if (capturedId) {
        const item = queue.find(entry => entry.id === capturedId);
        if (!item || item.content !== received.value) throw new Error('Captura desactualizada');
        if (Object.hasOwn(item, 'drive') || item.status === 'verified') {
          status.textContent = 'La captura tiene un envío protegido; no se modificó su nota.';
          return;
        }
        item.note = document.querySelector('#note').value;
      } else {
        const incomingIdentity = identity(received.value);
        const matches = incomingIdentity ? queue.filter(item => identity(item.content)?.key === incomingIdentity.key) : [];
        const fingerprint = JSON.stringify(matches);
        if (matches.length && (!confirmDuplicate || fingerprint !== warnedMatches)) {
          warnedMatches = fingerprint;
          const previous = identity(matches[0].content);
          document.querySelector('#duplicate-detail').textContent = `Posible coincidencia: ${matches[0].content}${incomingIdentity.start !== undefined && comparableStart(previous.start) !== comparableStart(incomingIdentity.start) ? `\nInicio anterior: ${previous.start ?? 'inicio'}; inicio recibido: ${incomingIdentity.start ?? 'inicio'}` : ''}`;
          document.querySelector('#duplicate').hidden = false;
          return;
        }
        const item = { id: crypto.randomUUID(), content: received.value, note: document.querySelector('#note').value, trackingVersion: 1 };
        queue.push(item);
        localStorage.setItem(queueKey, JSON.stringify(queue));
        capturedId = item.id;
        document.querySelector('#duplicate').hidden = true;
        showQueue(queue);
        status.textContent = 'Captura guardada localmente; no se guardó en Drive.';
        if (hasRecovery(readDraft())) recoveryStatus();
        return;
      }
      localStorage.setItem(queueKey, JSON.stringify(queue));
      showQueue(queue);
      status.textContent = 'Nota guardada localmente; no se guardó en Drive.';
      if (hasRecovery(readDraft())) recoveryStatus();
    } catch {
      storageError();
    }
  });
}

document.querySelector('#save').addEventListener('click', () => saveCapture());
document.querySelector('#duplicate-save').addEventListener('click', () => saveCapture(true));
document.querySelector('#duplicate-cancel').addEventListener('click', () => {
  warnedMatches = null;
  document.querySelector('#duplicate').hidden = true;
  status.textContent = 'Captura no guardada; el contenido y la nota siguen visibles.';
});
if (received) saveCapture();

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
    showQueue() { showQueue(readQueue()); },
    hasUnsavedCaptureNote() {
      if (!capturedId) return false;
      const item = readQueue().find(entry => entry.id === capturedId);
      if (!item) throw new Error('Captura desactualizada');
      return item.note !== document.querySelector('#note').value;
    },
  };
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    status.textContent = 'No se pudo registrar el service worker; no se puede recibir contenido compartido.';
  });
}
