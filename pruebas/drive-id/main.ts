import { initializeApp } from 'firebase/app';
import { browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence, initializeAuth, signInWithPopup } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { openDriveFolderPicker } from '../../src/services/googleDrive.ts';

// Keep this temporary test isolated from the main app's persisted Firebase session.
const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.metadata.readonly'];
const auth = initializeAuth(initializeApp(firebaseConfig, 'drive-id-test'), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
const key = 'synapse-drive-recovery-test-v1';
type Pending = { captureId: string; url: string; date: string; note: string; uid: string; folderId: string; folderName: string; driveId: string | null; phase: 'prepared' | 'uncertain' };
const signIn = document.querySelector<HTMLButtonElement>('#signin')!;
const chooseFolder = document.querySelector<HTMLButtonElement>('#folder')!;
const prepare = document.querySelector<HTMLButtonElement>('#prepare')!;
const create = document.querySelector<HTMLButtonElement>('#create')!;
const recover = document.querySelector<HTMLButtonElement>('#recover')!;
const selection = document.querySelector<HTMLElement>('#selection')!;
const result = document.querySelector<HTMLElement>('#result')!;
let token: string | null = null;
let uid: string | null = null;
let folder: { id: string; name: string } | null = null;
let busy = false;
let pending: Pending | null = null;
let storageValid = true;
let loadedPhase: Pending['phase'] | null = null;

function show(message: string) { result.textContent += `${message}\n`; }
function request(url: string, init: RequestInit = {}) {
  return fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
}
function store(value: Pending) {
  localStorage.setItem(key, JSON.stringify(value));
  pending = value;
}
function refresh() {
  const matched = !!pending && uid === pending.uid && folder?.id === pending.folderId;
  prepare.disabled = busy || !storageValid || !token || !uid || !folder || !!pending;
  create.disabled = busy || !matched || pending?.phase !== 'prepared' || loadedPhase !== 'prepared';
  recover.disabled = busy || !matched || pending?.phase !== 'uncertain' || loadedPhase !== 'uncertain' || !pending.driveId;
  chooseFolder.disabled = busy || !token;
}
try {
  const raw = localStorage.getItem(key);
  if (raw) {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object') throw new Error('Registro inválido');
    const p = data as Partial<Pending>;
    if (typeof p.captureId !== 'string' || typeof p.url !== 'string' || typeof p.date !== 'string' || typeof p.note !== 'string' || typeof p.uid !== 'string' || typeof p.folderId !== 'string' || typeof p.folderName !== 'string' || (p.phase !== 'prepared' && p.phase !== 'uncertain') || !(p.driveId === null || typeof p.driveId === 'string') || (p.phase === 'uncertain' && !p.driveId)) throw new Error('Registro incompleto');
    pending = p as Pending;
    loadedPhase = pending.phase;
    show(`Pendiente local recuperado: ${pending.captureId}; estado ${pending.phase}; ID Drive ${pending.driveId ?? 'aún no generado'}.`);
    show('Para continuar, iniciá sesión con la misma cuenta y elegí la misma carpeta.');
  }
} catch {
  storageValid = false;
  show('No se pudo leer el pendiente local. No se sobrescribirá ni se realizará ninguna operación.');
}
refresh();

signIn.onclick = async () => {
  signIn.disabled = true;
  try {
    const provider = new GoogleAuthProvider();
    DRIVE_SCOPES.forEach((scope) => provider.addScope(scope));
    provider.setCustomParameters({ prompt: 'select_account' });
    const session = await signInWithPopup(auth, provider);
    token = GoogleAuthProvider.credentialFromResult(session)?.accessToken ?? null;
    if (!token) throw new Error('No Drive token');
    uid = session.user.uid;
    show(pending && pending.uid !== uid ? 'La cuenta no coincide con el pendiente. No se podrá continuar.' : 'Sesión iniciada. Elegí la carpeta de prueba.');
  } catch {
    token = null;
    uid = null;
    show('No se pudo iniciar sesión.');
    signIn.disabled = false;
  }
  refresh();
};

chooseFolder.onclick = async () => {
  if (!token || busy) return;
  busy = true; folder = null; selection.textContent = 'Ninguna carpeta seleccionada.'; refresh();
  try {
    folder = await openDriveFolderPicker(token);
    if (folder) {
      selection.textContent = `Carpeta elegida: ${folder.name} (${folder.id})`;
      if (pending && pending.folderId !== folder.id) show('La carpeta no coincide con el pendiente. No se podrá continuar.');
    }
  } catch { show('No se pudo abrir el selector de carpetas.'); }
  finally { busy = false; refresh(); }
};

prepare.onclick = async () => {
  if (!token || !uid || !folder || pending || !storageValid || busy) return;
  if (!navigator.locks) { show('El navegador no permite coordinar pestañas; no se preparará el pendiente.'); return; }
  busy = true; refresh();
  const account = uid;
  const selected = folder;
  try {
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      if (!lock || localStorage.getItem(key) !== null) throw new Error('Ya existe un pendiente o hay otra pestaña activa; recargá.');
      store({ captureId: crypto.randomUUID(), url: 'https://example.com/synapse-prueba', date: new Date().toISOString(), note: 'Contenido ficticio para probar recuperación.', uid: account, folderId: selected.id, folderName: selected.name, driveId: null, phase: 'prepared' });
      show(`Pendiente ficticio guardado localmente: ${pending!.captureId}. Recargá la página antes de crear nada en Drive.`);
    });
  } catch { show('No se pudo guardar localmente o ya existe un pendiente. No se creó ningún archivo en Drive.'); }
  finally { busy = false; refresh(); }
};

create.onclick = async () => {
  if (!token || !pending || pending.phase !== 'prepared' || loadedPhase !== 'prepared' || pending.uid !== uid || folder?.id !== pending.folderId || busy) return;
  if (!window.confirm(`Se creará una ficha ficticia en «${folder.name}». No se borrará automáticamente. ¿Continuar?`)) return;
  if (!navigator.locks) { show('El navegador no permite coordinar pestañas; no se creará la ficha.'); return; }
  busy = true; refresh();
  const current = pending;
  let recoveryNeeded = false;
  try {
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error('Otra pestaña está procesando el pendiente.');
    if (localStorage.getItem(key) !== JSON.stringify(current)) throw new Error('El pendiente cambió en otra pestaña; recargá antes de continuar.');
    const generated = await request('https://www.googleapis.com/drive/v3/files/generateIds?count=1');
    if (!generated.ok) throw new Error(`No se pudo generar el ID (HTTP ${generated.status}).`);
    const data = await generated.json() as { ids?: string[] };
    const id = data.ids?.[0];
    if (!id) throw new Error('Drive no devolvió un ID.');
    const next: Pending = { ...current, driveId: id, phase: 'uncertain' };
    store(next); // Persist the recovery identity before the create request.
    recoveryNeeded = true;
    const content = `# Ficha de prueba\n\nCaptura: ${next.captureId}\nURL: ${next.url}\nFecha: ${next.date}\nNota: ${next.note}\n`;
    const metadata = { id, name: `synapse-prueba-${id}.md`, mimeType: 'text/markdown', parents: [next.folderId] };
    const boundary = `synapse_${crypto.randomUUID()}`;
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
    show(`ID pregenerado guardado localmente: ${id}. Creando ficha.`);
    const response = await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
    if (!response.ok) throw new Error(`Creación no confirmada (HTTP ${response.status}).`);
    await response.body?.cancel();
    show('Se recibió un estado exitoso y se descartó el cuerpo. Recargá; después iniciá sesión y elegí la misma carpeta para comprobar por ID.');
    });
  } catch (error) {
    show(error instanceof Error ? error.message : 'Error desconocido.');
    show(recoveryNeeded ? 'Resultado no confirmado. Conservá el pendiente, recargá y comprobá el ID antes de repetir.' : 'No se inició la creación de la ficha. Conservá el pendiente y recargá antes de continuar.');
  } finally { busy = false; refresh(); }
};

recover.onclick = async () => {
  if (!token || !pending || pending.phase !== 'uncertain' || loadedPhase !== 'uncertain' || !pending.driveId || pending.uid !== uid || folder?.id !== pending.folderId || busy) return;
  busy = true; refresh();
  const p = pending;
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(p.driveId!)}`;
  try {
    const info = await request(`${url}?fields=id,name,mimeType,parents,trashed`);
    if (!info.ok) throw new Error(`No se pudo verificar el archivo (HTTP ${info.status}); esto no prueba ausencia.`);
    const saved = await info.json() as { id?: string; name?: string; mimeType?: string; parents?: string[]; trashed?: boolean };
    const response = await request(`${url}?alt=media`);
    if (!response.ok) throw new Error(`No se pudo leer el contenido (HTTP ${response.status}).`);
    const content = `# Ficha de prueba\n\nCaptura: ${p.captureId}\nURL: ${p.url}\nFecha: ${p.date}\nNota: ${p.note}\n`;
    if (saved.id !== p.driveId || saved.name !== `synapse-prueba-${p.driveId}.md` || saved.mimeType !== 'text/markdown' || saved.trashed || !saved.parents?.includes(p.folderId) || await response.text() !== content) throw new Error('La ficha no coincide; no se confirma el resultado.');
    show('Ficha recuperada y verificada: ID, nombre, tipo, carpeta y contenido coinciden. El pendiente local y la ficha de Drive se conservan.');
  } catch (error) { show(error instanceof Error ? error.message : 'Resultado incierto.'); }
  finally { busy = false; refresh(); }
};
