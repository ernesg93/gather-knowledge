import { initializeApp } from 'firebase/app';
import { browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence, initializeAuth, signInWithPopup } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { openDriveFolderPicker } from '../../src/services/googleDrive.ts';
import { saveToDrive, finalizeDraft, sendBatch } from './drive.js';
import { bindDrive } from './connect-ui.js';

const scopes = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.metadata.readonly'];
const auth = initializeAuth(initializeApp(firebaseConfig, 'share-android-test'), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
const elements = Object.fromEntries(['signin', 'folder', 'drive-save', 'drive-retry', 'drive-finalize', 'drive-batch', 'selection', 'status', 'pending-note'].map(id => [id, document.getElementById(id)!]));
const draft = (window as unknown as { shareAndroidDraft: { readDraft: () => unknown; showDraft: () => unknown; showQueue: () => unknown; hasUnsavedCaptureNote: () => boolean } }).shareAndroidDraft;

bindDrive({
  elements,
  async login() {
    const provider = new GoogleAuthProvider();
    scopes.forEach(scope => provider.addScope(scope));
    provider.setCustomParameters({ prompt: 'select_account' });
    const session = await signInWithPopup(auth, provider);
    return { token: GoogleAuthProvider.credentialFromResult(session)?.accessToken, uid: session.user.uid };
  },
  pick: openDriveFolderPicker,
  save: saveToDrive,
  finalize: finalizeDraft,
  sendBatch,
  readDraft: draft.readDraft,
  showDraft: draft.showDraft,
  showQueue: draft.showQueue,
  hasUnsavedCaptureNote: draft.hasUnsavedCaptureNote,
  storage: localStorage,
  locks: navigator.locks,
  fetch: window.fetch.bind(window),
  confirm: window.confirm.bind(window),
});
