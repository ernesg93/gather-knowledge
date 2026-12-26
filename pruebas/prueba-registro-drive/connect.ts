import { initializeApp } from 'firebase/app';
import { browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence, initializeAuth, signInWithPopup } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { openDriveFolderPicker } from '../../src/services/googleDrive.ts';
import { bindRecovery } from './page.js';

const auth = initializeAuth(initializeApp(firebaseConfig, 'recovery-drive-test'), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
const elements = Object.fromEntries(['signin', 'folder', 'run', 'search', 'lose', 'selection', 'status'].map(id => [id, document.getElementById(id)!]));
bindRecovery({
  elements,
  async login() {
    const provider = new GoogleAuthProvider();
    provider.addScope('https://www.googleapis.com/auth/drive.file');
    provider.addScope('https://www.googleapis.com/auth/drive.metadata.readonly');
    provider.setCustomParameters({ prompt: 'select_account' });
    const session = await signInWithPopup(auth, provider);
    return { token: GoogleAuthProvider.credentialFromResult(session)?.accessToken, uid: session.user.uid };
  },
  pick: openDriveFolderPicker,
  storage: localStorage,
  locks: navigator.locks,
  fetch: window.fetch.bind(window),
  confirm: window.confirm.bind(window),
});
