/**
 * Google Sign-In for the PWA.
 *
 * One Tap (Google Identity Services `prompt()`) does not show in iOS Safari,
 * in an installed home-screen app, or after a user has dismissed it a few
 * times, so it cannot back a "Continue with Google" button. Instead this uses
 * Google's OpenID Connect redirect: the page goes to Google's account chooser
 * and Google sends the user back to `<origin>/#id_token=...`.
 *
 * On the way back this module (loaded before the app renders) reads the ID
 * token out of the URL, removes it from the address bar, checks the state and
 * nonce it saved before leaving, and holds the result. The auth screen sees
 * `hasPendingRedirect()` and calls `signIn()` again, which returns the held
 * token straight away; the backend verifies it like any other Google ID token.
 *
 * Google Cloud Console -> the Web OAuth client must list this origin under
 * "Authorized JavaScript origins" and `<origin>/` under "Authorized redirect
 * URIs" (for example http://localhost:4174/ and the deployed HTTPS address).
 */
type GoogleUser = { name?: string; email?: string; photo?: string; id?: string };
type GoogleResponse = { type: 'success'; data: { idToken: string; user: GoogleUser } } | { type: 'cancelled' };

const PENDING_KEY = 'artha-google-redirect';
const PENDING_MAX_AGE_MS = 10 * 60 * 1000;
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

let clientId = '';
let currentUser: GoogleUser | null = null;
let currentIdToken = '';
let redirectResult: GoogleResponse | null = null;

function decodeJwtPayload(token: string): Record<string, any> | null {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = part + '='.repeat((4 - (part.length % 4)) % 4);
    const json = decodeURIComponent(
      Array.from(atob(padded), (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function randomToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function redirectUri(): string {
  return `${window.location.origin}/`;
}

/** Runs once at load: picks up Google's answer if we have just come back from it. */
function captureRedirect(): void {
  if (typeof window === 'undefined') return;
  const hash = window.location.hash || '';
  if (!/[#&](id_token|error)=/.test(hash)) return;

  const params = new URLSearchParams(hash.slice(1));
  // Never leave the token in the address bar, history or a shared link.
  window.history.replaceState(null, '', window.location.pathname + window.location.search);

  let pending: { state?: string; nonce?: string; at?: number } | null = null;
  try {
    pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
  } catch {
    pending = null;
  }
  localStorage.removeItem(PENDING_KEY);
  if (!pending || pending.state !== params.get('state')) return;
  if (!pending.at || Date.now() - pending.at > PENDING_MAX_AGE_MS) return;

  const idToken = params.get('id_token');
  if (!idToken) return; // error=access_denied etc.: the user backed out, say nothing.
  const payload = decodeJwtPayload(idToken);
  if (!payload || payload.nonce !== pending.nonce) return;

  currentUser = { id: payload.sub, name: payload.name, email: payload.email, photo: payload.picture };
  currentIdToken = idToken;
  redirectResult = { type: 'success', data: { idToken, user: currentUser } };
}

captureRedirect();

export const GoogleSignin = {
  configure(options: { webClientId?: string }) {
    clientId = options.webClientId || '';
  },
  async hasPlayServices() {
    return true;
  },
  /** True right after Google has sent the user back with a usable ID token. */
  hasPendingRedirect(): boolean {
    return redirectResult?.type === 'success';
  },
  signIn(): Promise<GoogleResponse> {
    // Taken synchronously so a second caller in the same tick cannot reuse it.
    if (redirectResult) {
      const result = redirectResult;
      redirectResult = null;
      return Promise.resolve(result);
    }
    if (!clientId) return Promise.resolve({ type: 'cancelled' });

    const state = randomToken();
    const nonce = randomToken();
    localStorage.setItem(PENDING_KEY, JSON.stringify({ state, nonce, at: Date.now() }));
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri(),
      response_type: 'id_token',
      scope: 'openid email profile',
      prompt: 'select_account',
      state,
      nonce,
    });

    return new Promise((resolve) => {
      // If the user comes back with the browser's Back button the page may be
      // restored from cache instead of reloaded: stop the spinner.
      const onShow = (event: PageTransitionEvent) => {
        if (!event.persisted) return;
        window.removeEventListener('pageshow', onShow);
        resolve({ type: 'cancelled' });
      };
      window.addEventListener('pageshow', onShow);
      window.location.assign(`${GOOGLE_AUTH_URL}?${params.toString()}`);
    });
  },
  async signOut() {
    currentUser = null;
    currentIdToken = '';
    localStorage.removeItem(PENDING_KEY);
  },
  getCurrentUser() {
    return currentUser ? { user: currentUser } : null;
  },
  async signInSilently() {
    return currentUser
      ? { type: 'success', data: { idToken: currentIdToken, user: currentUser } }
      : { type: 'cancelled' };
  },
  async addScopes() {
    return undefined;
  },
  async getTokens() {
    return { idToken: currentIdToken, accessToken: '' };
  },
};

export const isCancelledResponse = (response: any) => response?.type === 'cancelled';
export const isSuccessResponse = (response: any) => response?.type === 'success';
export const isErrorWithCode = (error: any) => Boolean(error?.code);
export const statusCodes = {
  SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
  IN_PROGRESS: 'IN_PROGRESS',
  PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
};
