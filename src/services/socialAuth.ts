import { Platform } from 'react-native';
import {
  GoogleSignin,
  isCancelledResponse,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { appleAuth } from '@invertase/react-native-apple-authentication';
import { APP_CONFIG } from '../config/env';

export interface SocialTokenResult {
  cancelled: boolean;
  token?: string;
  fullName?: string | null;
  email?: string | null;
  photoUrl?: string | null;
  errorMessage?: string;
}

let configuredWebClientId: string | null = null;
let configuredIosClientId: string | null = null;
let inFlightGoogleSignInPromise: Promise<SocialTokenResult> | null = null;

function isPlaceholderClientId(value: string): boolean {
  const trimmed = value.trim();
  return (
    !trimmed ||
    trimmed.startsWith('your-') ||
    trimmed.includes('placeholder') ||
    !trimmed.endsWith('.apps.googleusercontent.com')
  );
}

function logSocialAuthDebug(reason: string, details?: unknown): void {
  const isJest = Boolean((globalThis as Record<string, unknown>).jest);
  if (typeof __DEV__ !== 'undefined' && __DEV__ && !isJest) {
    console.warn(`[Artha SocialAuth] ${reason}`, details ?? '');
  }
}

const GOOGLE_SIGN_IN_FAILED = 'Google Sign-In Failed';

function ensureGoogleConfigured(): { ok: boolean; errorMessage?: string } {
  const webClientId = (APP_CONFIG.GOOGLE_WEB_CLIENT_ID || '').trim();
  const iosClientId = (APP_CONFIG.GOOGLE_IOS_CLIENT_ID || '').trim();

  if (isPlaceholderClientId(webClientId)) {
    logSocialAuthDebug(
      'Missing or placeholder ARTHA_GOOGLE_WEB_CLIENT_ID in environment.',
    );
    return {
      ok: false,
      errorMessage: GOOGLE_SIGN_IN_FAILED,
    };
  }

  if (Platform.OS === 'ios' && isPlaceholderClientId(iosClientId)) {
    logSocialAuthDebug(
      'Missing or placeholder ARTHA_GOOGLE_IOS_CLIENT_ID on iOS.',
    );
    return {
      ok: false,
      errorMessage: GOOGLE_SIGN_IN_FAILED,
    };
  }

  if (
    configuredWebClientId === webClientId &&
    configuredIosClientId === iosClientId
  ) {
    return { ok: true };
  }

  try {
    GoogleSignin.configure({
      webClientId,
      iosClientId: !isPlaceholderClientId(iosClientId)
        ? iosClientId
        : undefined,
      offlineAccess: false,
      scopes: ['openid', 'profile', 'email'],
    });

    configuredWebClientId = webClientId;
    configuredIosClientId = iosClientId;
    return { ok: true };
  } catch (err) {
    logSocialAuthDebug(
      'Native RNGoogleSignin module not linked in current binary. Rebuild native app (run-ios / run-android).',
      err,
    );
    return {
      ok: false,
      errorMessage: GOOGLE_SIGN_IN_FAILED,
    };
  }
}

export async function requestGoogleIdToken(): Promise<SocialTokenResult> {
  if (inFlightGoogleSignInPromise) {
    return inFlightGoogleSignInPromise;
  }

  inFlightGoogleSignInPromise = executeGoogleSignIn().finally(() => {
    inFlightGoogleSignInPromise = null;
  });

  return inFlightGoogleSignInPromise;
}

async function executeGoogleSignIn(): Promise<SocialTokenResult> {
  const configCheck = ensureGoogleConfigured();
  if (!configCheck.ok) {
    return {
      cancelled: false,
      errorMessage: configCheck.errorMessage,
    };
  }

  try {
    if (Platform.OS === 'android') {
      await GoogleSignin.hasPlayServices({
        showPlayServicesUpdateDialog: true,
      });
    }

    const response = await GoogleSignin.signIn();

    if (isCancelledResponse(response)) {
      return { cancelled: true };
    }

    if (isSuccessResponse(response)) {
      const idToken = response.data?.idToken;
      const gUser = response.data?.user;
      if (!idToken) {
        logSocialAuthDebug(
          'Google Sign-In succeeded without returning an idToken.',
        );
        return {
          cancelled: false,
          errorMessage: GOOGLE_SIGN_IN_FAILED,
        };
      }
      return {
        cancelled: false,
        token: idToken,
        fullName: gUser?.name ?? null,
        email: gUser?.email ?? null,
        photoUrl: gUser?.photo ?? null,
      };
    }

    // Fallback for legacy/custom mock shapes
    const rawData = response as unknown as {
      data?: {
        idToken?: string;
        user?: { name?: string; email?: string; photo?: string };
      };
      idToken?: string;
      user?: { name?: string; email?: string; photo?: string };
    };
    const fallbackIdToken = rawData?.data?.idToken ?? rawData?.idToken;
    const fallbackUser = rawData?.data?.user ?? rawData?.user;

    if (!fallbackIdToken) {
      logSocialAuthDebug(
        'Google Sign-In fallback response did not include an idToken.',
      );
      return {
        cancelled: false,
        errorMessage: GOOGLE_SIGN_IN_FAILED,
      };
    }

    return {
      cancelled: false,
      token: fallbackIdToken,
      fullName: fallbackUser?.name ?? null,
      email: fallbackUser?.email ?? null,
      photoUrl: fallbackUser?.photo ?? null,
    };
  } catch (err: unknown) {
    if (isErrorWithCode(err)) {
      if (
        err.code === statusCodes.SIGN_IN_CANCELLED ||
        err.code === statusCodes.IN_PROGRESS
      ) {
        return { cancelled: true };
      }
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        logSocialAuthDebug(
          'Google Play Services not available or outdated.',
          err,
        );
        return {
          cancelled: false,
          errorMessage: GOOGLE_SIGN_IN_FAILED,
        };
      }
    }
    logSocialAuthDebug('Google Sign-In exception.', err);
    // The reason (SDK code / message) is in the debug log above; users only
    // ever see the generic title, never configuration or SDK internals.
    return {
      cancelled: false,
      errorMessage: GOOGLE_SIGN_IN_FAILED,
    };
  }
}

/**
 * PWA only: Google sign-in on the web leaves the page and comes back with the
 * ID token. True on that return visit, so the auth screen can finish signing in.
 * Always false in the native app.
 */
export function hasPendingGoogleRedirect(): boolean {
  if (Platform.OS !== 'web') return false;
  const webGoogle = GoogleSignin as unknown as { hasPendingRedirect?: () => boolean };
  return typeof webGoogle.hasPendingRedirect === 'function' && webGoogle.hasPendingRedirect();
}

export async function signOutGoogleSilently(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {
    // Ignore if user was not signed in via Google
  }
}

export interface GooglePhoneFetchResult {
  phoneNumber: string | null;
  error?: string;
}

/**
 * Attempts to read the user's primary phone number from their Google account
 * via the Google People API (if signed in with Google and permission is granted).
 * Returns { phoneNumber, error } so callers can surface the exact reason on failure.
 */
export async function fetchGoogleAccountPhoneNumber(
  promptForScope = false,
): Promise<GooglePhoneFetchResult> {
  try {
    const configCheck = ensureGoogleConfigured();
    if (!configCheck.ok) {
      return { phoneNumber: null, error: configCheck.errorMessage || 'Google Sign-In is not configured.' };
    }

    let currentUser = GoogleSignin.getCurrentUser();
    if (!currentUser) {
      if (!promptForScope) {
        return { phoneNumber: null };
      }
      await GoogleSignin.signInSilently().catch(() => null);
      currentUser = GoogleSignin.getCurrentUser();
    }

    if (promptForScope) {
      await GoogleSignin.addScopes({
        scopes: ['https://www.googleapis.com/auth/user.phonenumbers.read'],
      });
    }

    const tokens = await GoogleSignin.getTokens();
    if (!tokens?.accessToken) {
      return { phoneNumber: null, error: 'No Google access token available.' };
    }

    const res = await fetch(
      'https://people.googleapis.com/v1/people/me?personFields=phoneNumbers',
      {
        headers: {
          Authorization: `Bearer ${tokens.accessToken}`,
        },
      },
    );
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      return {
        phoneNumber: null,
        error: `Google People API error (${res.status}): ${bodyText || res.statusText || 'Request failed'}`,
      };
    }

    const data = (await res.json()) as {
      phoneNumbers?: Array<{
        value?: string;
        canonicalForm?: string;
        metadata?: { primary?: boolean };
      }>;
    };
    const list = data?.phoneNumbers ?? [];
    const primary = list.find((p) => p.metadata?.primary) ?? list[0];
    const value = primary?.canonicalForm || primary?.value || null;
    if (!value) {
      return {
        phoneNumber: null,
        error: 'Google returned no phone number on this account.',
      };
    }
    return { phoneNumber: value.trim() };
  } catch (err: any) {
    logSocialAuthDebug('Google phone number fetch failed.', err);
    const msg =
      err?.message ||
      (typeof err === 'string' ? err : 'Failed to fetch phone number from Google.');
    return { phoneNumber: null, error: msg };
  }
}

export async function requestAppleIdentityToken(): Promise<SocialTokenResult> {
  if (Platform.OS !== 'ios' || !appleAuth.isSupported) {
    logSocialAuthDebug('Apple Sign-In not supported on current platform/device.');
    return {
      cancelled: false,
      errorMessage: 'Apple Sign-In Failed',
    };
  }

  try {
    const appleAuthRequestResponse = await appleAuth.performRequest({
      requestedOperation: appleAuth.Operation.LOGIN,
      requestedScopes: [appleAuth.Scope.FULL_NAME, appleAuth.Scope.EMAIL],
    });

    if (!appleAuthRequestResponse.identityToken) {
      logSocialAuthDebug('Apple Sign-In did not return an identityToken.');
      return {
        cancelled: false,
        errorMessage: 'Apple Sign-In Failed',
      };
    }

    const given = appleAuthRequestResponse.fullName?.givenName ?? '';
    const family = appleAuthRequestResponse.fullName?.familyName ?? '';
    const fullName = `${given} ${family}`.trim() || null;

    return {
      cancelled: false,
      token: appleAuthRequestResponse.identityToken,
      fullName,
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === appleAuth.Error.CANCELED) {
      return { cancelled: true };
    }
    logSocialAuthDebug('Apple Sign-In exception.', err);
    return {
      cancelled: false,
      errorMessage: 'Apple Sign-In Failed',
    };
  }
}
