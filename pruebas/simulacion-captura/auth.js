const user = { uid: 'simulated-user', email: 'simulacion@example.invalid' };
export function initAuth(onAuth) { onAuth(user, 'simulated-token'); return () => {}; }
export function getAccessToken() { return 'simulated-token'; }
export async function googleSignIn() { return { user, accessToken: 'simulated-token' }; }
export async function logout() {}
