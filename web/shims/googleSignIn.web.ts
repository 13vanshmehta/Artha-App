type GoogleUser = { name?: string; email?: string; photo?: string; id?: string };
type GoogleResponse = { type: 'success'; data: { idToken: string; user: GoogleUser } } | { type: 'cancelled' };

let clientId = '';
let currentUser: GoogleUser | null = null;
let scriptPromise: Promise<void> | null = null;

function loadGis(): Promise<void> {
  if ((window as any).google?.accounts?.id) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google Identity Services could not load.'));
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export const GoogleSignin = {
  configure(options: { webClientId?: string }) { clientId = options.webClientId || ''; },
  async hasPlayServices() { return true; },
  async signIn(): Promise<GoogleResponse> {
    if (!clientId) return { type: 'cancelled' };
    await loadGis();
    return new Promise((resolve) => {
      (window as any).google.accounts.id.initialize({
        client_id: clientId,
        callback: (response: { credential?: string }) => {
          const token = response.credential;
          if (!token) { resolve({ type: 'cancelled' }); return; }
          const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
          currentUser = { id: payload.sub, name: payload.name, email: payload.email, photo: payload.picture };
          resolve({ type: 'success', data: { idToken: token, user: currentUser } });
        },
      });
      (window as any).google.accounts.id.prompt((notification: any) => {
        if (notification.isNotDisplayed?.() || notification.isSkippedMoment?.()) resolve({ type: 'cancelled' });
      });
    });
  },
  async signOut() { currentUser = null; (window as any).google?.accounts?.id?.disableAutoSelect?.(); },
  getCurrentUser() { return currentUser ? { user: currentUser } : null; },
  async signInSilently() { return currentUser ? { type: 'success', data: { idToken: '', user: currentUser } } : { type: 'cancelled' }; },
  async addScopes() { return undefined; },
  async getTokens() { return { idToken: '', accessToken: '' }; },
};

export const isCancelledResponse = (response: any) => response?.type === 'cancelled';
export const isSuccessResponse = (response: any) => response?.type === 'success';
export const isErrorWithCode = (error: any) => Boolean(error?.code);
export const statusCodes = {
  SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
  IN_PROGRESS: 'IN_PROGRESS',
  PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
};
