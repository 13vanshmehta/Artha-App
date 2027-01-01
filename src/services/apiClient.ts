import { APP_CONFIG } from '../config/env';
import {
  secureStorage,
  StoredAuthSession,
  StoredUserSummary,
} from './secureStorage';

export class ApiError extends Error {
  statusCode: number;
  errorCode: string;
  details?: Record<string, unknown>;

  constructor(params: {
    statusCode: number;
    errorCode: string;
    message: string;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.statusCode = params.statusCode;
    this.errorCode = params.errorCode;
    this.details = params.details;
  }
}

export interface AuthSessionApiPayload {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  session: {
    id: string;
    deviceName: string;
    platform: string;
    expiresAt: string;
  };
  user: StoredUserSummary;
}

/**
 * The backend's TransformInterceptor wraps every successful response as
 * `{ success: true, data, meta }`. Every caller that reads a 2xx body must go
 * through this helper — reading the raw body (as the token refresh path once
 * did) silently drops the payload.
 */
export function unwrapApiEnvelope<T>(parsedBody: unknown): T {
  if (
    parsedBody &&
    typeof parsedBody === 'object' &&
    'success' in parsedBody &&
    (parsedBody as Record<string, unknown>).success === true &&
    'data' in parsedBody &&
    (parsedBody as Record<string, unknown>).data !== undefined
  ) {
    const envelope = parsedBody as Record<string, unknown>;
    const payloadData = envelope.data;
    if (
      payloadData &&
      typeof payloadData === 'object' &&
      !Array.isArray(payloadData)
    ) {
      return {
        ...(payloadData as Record<string, unknown>),
        _meta: envelope.meta,
      } as T;
    }
    return payloadData as T;
  }
  return parsedBody as T;
}

function isAuthSessionPayload(value: unknown): value is AuthSessionApiPayload {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const session = v.session as Record<string, unknown> | undefined;
  const user = v.user as Record<string, unknown> | undefined;
  return (
    typeof v.accessToken === 'string' &&
    typeof v.refreshToken === 'string' &&
    typeof v.expiresIn === 'number' &&
    typeof session?.id === 'string' &&
    typeof user?.id === 'string'
  );
}

const NON_REFRESHABLE_AUTH_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/email/verification/send',
  '/auth/email/verification/confirm',
  '/auth/password/forgot',
  '/auth/password/reset',
  '/auth/oauth/google',
  '/auth/oauth/apple',
  '/auth/token/refresh',
  '/auth/re-authenticate',
]);

/** Refresh responses that mean "this refresh token will never work again". */
const REFRESH_REJECTION_STATUSES = new Set([400, 401, 403]);

const TERMINAL_SESSION_ERROR_CODES = new Set([
  'SESSION_REVOKED',
  'REFRESH_TOKEN_REUSED',
  'SESSION_EXPIRED_OR_REVOKED',
  'INVALID_REFRESH_TOKEN',
  'ACCOUNT_INACTIVE',
  'ACCOUNT_SUSPENDED_OR_DISABLED',
]);

type SessionInvalidatedListener = (reason: string) => void;
type SessionUpdatedListener = (session: StoredAuthSession) => void;

export class ArthaApiClient {
  private baseUrl: string = APP_CONFIG.API_BASE_URL;
  private inMemorySession: StoredAuthSession | null = null;
  private activeRefreshPromise: Promise<StoredAuthSession | null> | null = null;
  private onSessionInvalidated: SessionInvalidatedListener | null = null;
  private onSessionUpdated: SessionUpdatedListener | null = null;

  setSessionListeners(listeners: {
    onInvalidated?: SessionInvalidatedListener;
    onUpdated?: SessionUpdatedListener;
  }): void {
    this.onSessionInvalidated = listeners.onInvalidated ?? null;
    this.onSessionUpdated = listeners.onUpdated ?? null;
  }

  setInMemorySession(session: StoredAuthSession | null): void {
    this.inMemorySession = session;
  }

  getInMemorySession(): StoredAuthSession | null {
    return this.inMemorySession;
  }

  /**
   * True while the client still holds credentials. The client itself clears
   * them only on a definitive rejection (terminal 401 codes or a rejected
   * refresh), so callers can use this after a failed request to tell
   * "session is dead" apart from "server is temporarily unavailable".
   */
  hasActiveSession(): boolean {
    return this.inMemorySession !== null;
  }

  async persistSessionFromApi(
    payload: AuthSessionApiPayload,
  ): Promise<StoredAuthSession> {
    const stored: StoredAuthSession = {
      accessToken: payload.accessToken,
      refreshToken: payload.refreshToken,
      accessTokenExpiresAt: Date.now() + payload.expiresIn * 1000,
      sessionId: payload.session.id,
      user: payload.user,
    };
    this.inMemorySession = stored;
    await secureStorage.saveSession(stored);
    this.onSessionUpdated?.(stored);
    return stored;
  }

  async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      body?: unknown;
      authenticated?: boolean;
      timeoutMs?: number;
      /** Extra request headers (e.g. X-Chat-Device). */
      headers?: Record<string, string>;
      _retried?: boolean;
      _networkRetried?: boolean;
    } = {},
  ): Promise<T> {
    const method = options.method ?? 'GET';
    const authenticated = options.authenticated ?? true;
    const timeoutMs = options.timeoutMs ?? 15_000;

    let currentSession = this.inMemorySession;
    if (authenticated && !currentSession) {
      currentSession = await secureStorage.loadSession();
      this.inMemorySession = currentSession;
    }

    // Proactively refresh if access token is within 15s of expiry on an eligible endpoint
    if (
      authenticated &&
      currentSession &&
      !NON_REFRESHABLE_AUTH_PATHS.has(path) &&
      currentSession.accessTokenExpiresAt <= Date.now() + 15_000 &&
      !options._retried
    ) {
      const refreshed = await this.coordinateTokenRefresh();
      if (refreshed) {
        currentSession = refreshed;
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Artha-Client': 'artha-app',
      ...(APP_CONFIG.CLIENT_GATE_KEY
        ? { 'X-Artha-App-Key': APP_CONFIG.CLIENT_GATE_KEY }
        : {}),
      ...(options.headers ?? {}),
    };

    if (authenticated && currentSession?.accessToken) {
      headers.Authorization = `Bearer ${currentSession.accessToken}`;
    }

    const requestInit: RequestInit = {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    };

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    let response: Response | null = null;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...requestInit,
        signal: controller.signal,
      });
      clearTimeout(timer);
    } catch (primaryErr) {
      clearTimeout(timer);
      const isJest = Boolean((globalThis as Record<string, unknown>).jest);
      if (typeof __DEV__ !== 'undefined' && __DEV__ && !isJest && method==='GET') {
        const fallbackBaseUrls = [
          APP_CONFIG.API_BASE_URL,
          'http://localhost:3000/api/v1',
          'http://10.0.2.2:3000/api/v1',
        ].filter((candidate) => candidate !== this.baseUrl);

        for (const fallbackUrl of fallbackBaseUrls) {
          try {
            const fallbackController = new AbortController();
            const fallbackTimer = setTimeout(
              () => fallbackController.abort(),
              1_500,
            );
            const fallbackResp = await fetch(`${fallbackUrl}${path}`, {
              ...requestInit,
              signal: fallbackController.signal,
            });
            clearTimeout(fallbackTimer);
            this.baseUrl = fallbackUrl;
            response = fallbackResp;
            break;
          } catch {
            // Try next fallback candidate
          }
        }
      }

      if (!response) {
        const isAbort =
          Boolean(primaryErr) &&
          typeof primaryErr === 'object' &&
          (primaryErr as { name?: string }).name === 'AbortError';

        // Retry idempotent GET requests once on transient network / timeout errors
        if (method === 'GET' && !options._networkRetried && !isJest) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 400);
          });
          return this.request<T>(path, {
            ...options,
            _networkRetried: true,
          });
        }

        if (typeof __DEV__ !== 'undefined' && __DEV__ && !isJest) {
          console.warn(
            `[Artha ApiClient] ${isAbort ? 'Timeout' : 'Network request failed'} for ${method}:`,
            primaryErr,
          );
        }
        throw new ApiError({
          statusCode: 0,
          errorCode: isAbort ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
          message: isAbort
            ? 'The server is taking too long to respond. Please try again.'
            : 'Unable to reach Artha servers. Check your internet connection and try again.',
        });
      }
    }

    let parsedBody: Record<string, unknown> = {};
    try {
      const text = await response.text();
      parsedBody = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsedBody = {};
    }

    if (response.ok) {
      return unwrapApiEnvelope<T>(parsedBody);
    }

    const errorCode =
      typeof parsedBody.errorCode === 'string'
        ? parsedBody.errorCode
        : typeof (parsedBody.error as Record<string, unknown>)?.code === 'string'
          ? ((parsedBody.error as Record<string, unknown>).code as string)
          : 'REQUEST_FAILED';
    const rawMsg =
      parsedBody.message ??
      (parsedBody.error as Record<string, unknown>)?.message;
    const message = Array.isArray(rawMsg)
      ? rawMsg.join(' ')
      : typeof rawMsg === 'string'
        ? rawMsg
        : 'Request could not be completed.';
    const details =
      parsedBody.details && typeof parsedBody.details === 'object'
        ? (parsedBody.details as Record<string, unknown>)
        : undefined;

    // Coordinate single-flight refresh when 401 is due to an unusable access token
    // (expired, or invalid/malformed e.g. from a corrupted stored session) on an eligible route.
    // If the refresh token is also no good, performRefreshInternal() invalidates the local
    // session itself, so a broken session self-heals back to the login screen instead of
    // getting stuck throwing "Invalid access token" on every subsequent request.
    if (
      response.status === 401 &&
      authenticated &&
      !options._retried &&
      !NON_REFRESHABLE_AUTH_PATHS.has(path) &&
      (errorCode === 'TOKEN_EXPIRED' || errorCode === 'INVALID_ACCESS_TOKEN')
    ) {
      const refreshedSession = await this.coordinateTokenRefresh();
      if (refreshedSession) {
        return this.request<T>(path, {
          ...options,
          _retried: true,
        });
      }
    }

    if (
      response.status === 401 &&
      authenticated &&
      TERMINAL_SESSION_ERROR_CODES.has(errorCode)
    ) {
      await this.invalidateLocalSession(errorCode);
    }

    throw new ApiError({
      statusCode: response.status,
      errorCode,
      message,
      details,
    });
  }

  async coordinateTokenRefresh(): Promise<StoredAuthSession | null> {
    if (this.activeRefreshPromise) {
      return this.activeRefreshPromise;
    }

    this.activeRefreshPromise = this.performRefreshInternal().finally(() => {
      this.activeRefreshPromise = null;
    });

    return this.activeRefreshPromise;
  }

  private async performRefreshInternal(): Promise<StoredAuthSession | null> {
    const current =
      this.inMemorySession ?? (await secureStorage.loadSession());
    if (!current?.refreshToken) {
      await this.invalidateLocalSession('MISSING_REFRESH_TOKEN');
      return null;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);

    try {
      const response = await fetch(`${this.baseUrl}/auth/token/refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Artha-Client': 'artha-app',
          ...(APP_CONFIG.CLIENT_GATE_KEY
            ? { 'X-Artha-App-Key': APP_CONFIG.CLIENT_GATE_KEY }
            : {}),
        },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!response.ok) {
        // Only a definitive rejection of the refresh token ends the session.
        // 429 (rate limited) and 5xx (server/database trouble) are transient:
        // wiping credentials there would sign every user out during an outage.
        if (REFRESH_REJECTION_STATUSES.has(response.status)) {
          await this.invalidateLocalSession('REFRESH_REJECTED');
        }
        return null;
      }

      const payload = unwrapApiEnvelope<unknown>(await response.json());
      if (!isAuthSessionPayload(payload)) {
        // The server has already rotated (consumed) our refresh token, so keeping
        // the old one would only trigger reuse detection later. Fail loudly instead.
        if (typeof __DEV__ !== 'undefined' && __DEV__) {
          console.warn(
            '[Artha ApiClient] Token refresh returned an unexpected payload shape.',
          );
        }
        await this.invalidateLocalSession('REFRESH_PAYLOAD_INVALID');
        return null;
      }
      return await this.persistSessionFromApi(payload);
    } catch {
      clearTimeout(timer);
      // Transient network error during refresh: do not wipe stored credentials, return null for now
      return null;
    }
  }

  async invalidateLocalSession(reason: string): Promise<void> {
    this.inMemorySession = null;
    await secureStorage.clearSession();
    this.onSessionInvalidated?.(reason);
  }
}

export const apiClient = new ArthaApiClient();
