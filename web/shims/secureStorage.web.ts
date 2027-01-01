export interface StoredUserSummary {
  id: string; displayName: string; email: string; phoneNumber?: string | null;
  phoneVerified?: boolean; phoneVerifiedAt?: string | null; upiId?: string | null;
  avatarUrl?: string | null; provider?: string; emailVerified: boolean;
  emailVerifiedAt: string | null; status: string; hasPassword: boolean;
  linkedProviders: Array<'GOOGLE' | 'APPLE'>;
  securityPreferences: { biometricEnabled: boolean; pinEnabled: boolean; appLockTimeoutSeconds: number; requireReauthForSensitiveAction: boolean };
  createdAt: string;
}
export interface StoredAuthSession { accessToken: string; refreshToken: string; accessTokenExpiresAt: number; sessionId: string; user: StoredUserSummary; }
export interface LocalAppLockState { userId: string; biometricEnabled: boolean; pinEnabled: boolean; pinSalt: string | null; pinVerifier: string | null; failedAttempts: number; lockedUntil: number | null; appLockTimeoutSeconds: number; }
export type BiometricOnboardingDecision = 'not_asked' | 'enabled' | 'skipped' | 'unavailable';
export interface BiometricOnboardingRecord { userId: string; decision: BiometricOnboardingDecision; updatedAt: number; }
export const MAX_LOCAL_PIN_ATTEMPTS = 5;
export const LOCAL_PIN_LOCKOUT_MS = 15 * 60 * 1000;

export function formatPlatformBiometryLabel(): string { return 'Biometric unlock is unavailable on web'; }

/* eslint-disable no-bitwise */
export function computePinVerifier(pin: string, salt: string): string {
  const input = `artha-pin-v1:${salt}:${pin}`;
  let h1 = 0xdeadbeef ^ input.length; let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) { const ch = input.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  for (let round = 0; round < 1024; round += 1) { h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909); }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}
/* eslint-enable no-bitwise */

type EncryptedRecord = { iv: ArrayBuffer; ciphertext: ArrayBuffer };
const DB_NAME = 'artha-web-secure';
const DB_VERSION = 1;
const VALUE_STORE = 'values';
const KEY_ID = 'artha-aes-gcm-key';
const memory = new Map<string, string>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let keyPromise: Promise<CryptoKey | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (!('indexedDB' in window)) return Promise.resolve(null);
  dbPromise = new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(VALUE_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  return dbPromise;
}

async function getKey(): Promise<CryptoKey | null> {
  if (keyPromise) return keyPromise;
  keyPromise = (async () => {
    if (!crypto?.subtle) return null;
    const db = await openDb();
    if (db) {
      const stored = await new Promise<CryptoKey | undefined>((resolve) => {
        const tx = db.transaction(VALUE_STORE, 'readonly'); const req = tx.objectStore(VALUE_STORE).get(KEY_ID);
        req.onsuccess = () => resolve(req.result); req.onerror = () => resolve(undefined);
      });
      if (stored) return stored;
    }
    const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    if (db) await new Promise<void>((resolve) => { const tx = db.transaction(VALUE_STORE, 'readwrite'); tx.objectStore(VALUE_STORE).put(generated, KEY_ID); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); });
    return generated;
  })().catch(() => null);
  return keyPromise;
}

function b64(data: any): string { const bytes = new Uint8Array(data); let out = ''; bytes.forEach((byte) => { out += String.fromCharCode(byte); }); return btoa(out); }
function unb64(value: string): ArrayBuffer { const raw = atob(value); const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0)); return bytes.buffer; }

async function writeValue(service: string, value: string): Promise<void> {
  const key = await getKey();
  if (!key) { memory.set(service, value); return; }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, new TextEncoder().encode(value));
  const db = await openDb();
  if (!db) { memory.set(service, JSON.stringify({ iv: b64(iv), ciphertext: b64(ciphertext) })); return; }
  await new Promise<void>((resolve) => { const tx = db.transaction(VALUE_STORE, 'readwrite'); tx.objectStore(VALUE_STORE).put({ iv: iv.buffer, ciphertext }, service); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); });
}

async function readValue(service: string): Promise<string | null> {
  const db = await openDb(); const key = await getKey();
  if (!db || !key) return memory.get(service) ?? null;
  const record = await new Promise<EncryptedRecord | undefined>((resolve) => { const req = db.transaction(VALUE_STORE, 'readonly').objectStore(VALUE_STORE).get(service); req.onsuccess = () => resolve(req.result); req.onerror = () => resolve(undefined); });
  if (!record) return null;
  try { const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(record.iv) }, key, record.ciphertext); return new TextDecoder().decode(plaintext); } catch { return null; }
}

async function deleteValue(service: string): Promise<void> {
  memory.delete(service); const db = await openDb();
  if (db) await new Promise<void>((resolve) => { const tx = db.transaction(VALUE_STORE, 'readwrite'); tx.objectStore(VALUE_STORE).delete(service); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); });
}

const SESSION = 'session'; const APPLOCK = 'applock'; const PREFERENCES = 'preferences'; const THEME = 'theme';
const bioKey = (userId: string) => `bio:${userId}`;

export type PaymentMethodType = 'UPI' | 'Cash' | 'Debit Card' | 'Credit Card' | 'Net Banking';
export interface SavedPaymentMethodItem { id: string; label: string; type: PaymentMethodType; upiHandle?: string; isPreferred: boolean; isBuiltIn: boolean; }
export interface StoredUserPreferences { appearanceMode: 'System' | 'Light' | 'Dark'; language: 'English'; currency: 'INR'; paymentMethods: SavedPaymentMethodItem[]; notifications: { pushExpenseReminders: boolean; pushGroupUpdates: boolean; pushSettlementUpdates: boolean; pushBudgetAlerts: boolean; emailActivitySummaries: boolean; }; }
export const DEFAULT_USER_PREFERENCES: StoredUserPreferences = { appearanceMode: 'Light', language: 'English', currency: 'INR', paymentMethods: [
  { id: 'pm-upi-default', label: 'UPI', type: 'UPI', isPreferred: true, isBuiltIn: true },
  { id: 'pm-cash-default', label: 'Cash', type: 'Cash', isPreferred: false, isBuiltIn: true },
  { id: 'pm-debit-default', label: 'Debit Card', type: 'Debit Card', isPreferred: false, isBuiltIn: true },
  { id: 'pm-credit-default', label: 'Credit Card', type: 'Credit Card', isPreferred: false, isBuiltIn: true },
  { id: 'pm-netbanking-default', label: 'Net Banking', type: 'Net Banking', isPreferred: false, isBuiltIn: true },
], notifications: { pushExpenseReminders: true, pushGroupUpdates: true, pushSettlementUpdates: true, pushBudgetAlerts: true, emailActivitySummaries: true } };

export class SecureStorageService {
  async saveSession(session: StoredAuthSession) { await writeValue(SESSION, JSON.stringify(session)); }
  async loadSession(): Promise<StoredAuthSession | null> { try { const raw = await readValue(SESSION); if (!raw) return null; const parsed = JSON.parse(raw) as StoredAuthSession; return parsed.refreshToken && parsed.accessToken && parsed.user?.id ? parsed : null; } catch { return null; } }
  async clearSession() { await deleteValue(SESSION); }
  async getSupportedBiometryType(): Promise<string | null> { return null; }
  async enrollBiometricUnlock() { throw new Error('Biometric unlock is not available on web. Use your PIN instead.'); }
  async authenticateWithBiometrics() { return { success: false, cancelled: true, errorMessage: 'Biometric unlock is not available on web. Use your PIN instead.' }; }
  async clearBiometricUnlock() { await deleteValue('biometric'); }
  async getBiometricOnboardingStatus(userId: string): Promise<BiometricOnboardingDecision> { const raw = await readValue(bioKey(userId)); if (raw) { try { return (JSON.parse(raw) as BiometricOnboardingRecord).decision; } catch { /* continue */ } } return 'unavailable'; }
  async setBiometricOnboardingStatus(userId: string, decision: BiometricOnboardingDecision) { await writeValue(bioKey(userId), JSON.stringify({ userId, decision, updatedAt: Date.now() })); }
  async saveAppLockState(state: LocalAppLockState) { await writeValue(APPLOCK, JSON.stringify(state)); }
  async loadAppLockState(userId: string): Promise<LocalAppLockState | null> { try { const raw = await readValue(APPLOCK); const parsed = raw ? JSON.parse(raw) as LocalAppLockState : null; return parsed?.userId === userId ? parsed : null; } catch { return null; } }
  async configureLocalPin(userId: string, pin: string): Promise<LocalAppLockState> { const existing = await this.loadAppLockState(userId); const pinSalt = `${userId}:${Date.now()}:${Math.random().toString(36).slice(2)}`; const next = { userId, biometricEnabled: false, pinEnabled: true, pinSalt, pinVerifier: computePinVerifier(pin, pinSalt), failedAttempts: 0, lockedUntil: null, appLockTimeoutSeconds: existing?.appLockTimeoutSeconds ?? 60 }; await this.saveAppLockState(next); return next; }
  async verifyLocalPin(userId: string, candidatePin: string) { const state = await this.loadAppLockState(userId); if (!state?.pinEnabled || !state.pinSalt || !state.pinVerifier) return { valid: false, remainingAttempts: 0, lockedUntil: null, errorMessage: 'App PIN is not configured on this device.' }; const now = Date.now(); if (state.lockedUntil && state.lockedUntil > now) return { valid: false, remainingAttempts: 0, lockedUntil: state.lockedUntil, errorMessage: `Too many failed attempts. Try again in ${Math.ceil((state.lockedUntil - now) / 1000)}s.` }; if (computePinVerifier(candidatePin, state.pinSalt) === state.pinVerifier) { await this.saveAppLockState({ ...state, failedAttempts: 0, lockedUntil: null }); return { valid: true, remainingAttempts: MAX_LOCAL_PIN_ATTEMPTS, lockedUntil: null }; } const failedAttempts = state.failedAttempts + 1; const lockedUntil = failedAttempts >= MAX_LOCAL_PIN_ATTEMPTS ? now + LOCAL_PIN_LOCKOUT_MS : null; await this.saveAppLockState({ ...state, failedAttempts, lockedUntil }); const remainingAttempts = Math.max(0, MAX_LOCAL_PIN_ATTEMPTS - failedAttempts); return { valid: false, remainingAttempts, lockedUntil, errorMessage: lockedUntil ? 'Maximum PIN attempts reached. App PIN is locked for 15 minutes.' : `Incorrect PIN. ${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining.` } };
  async loadUserPreferences(): Promise<StoredUserPreferences> { try { const raw = await readValue(PREFERENCES); const parsed = raw ? JSON.parse(raw) as Partial<StoredUserPreferences> : {}; return { ...DEFAULT_USER_PREFERENCES, ...parsed, notifications: { ...DEFAULT_USER_PREFERENCES.notifications, ...(parsed.notifications || {}) }, paymentMethods: parsed.paymentMethods?.length ? parsed.paymentMethods : DEFAULT_USER_PREFERENCES.paymentMethods }; } catch { return DEFAULT_USER_PREFERENCES; } }
  async saveUserPreferences(prefs: StoredUserPreferences) { await writeValue(PREFERENCES, JSON.stringify(prefs)); return prefs; }
  async saveStoredTheme(theme: 'system' | 'light' | 'dark') { await writeValue(THEME, JSON.stringify({ theme })); }
  async clearStoredTheme() { await deleteValue(THEME); }
  async loadStoredTheme(): Promise<'system' | 'light' | 'dark' | null> { try { const raw = await readValue(THEME); const theme = raw ? JSON.parse(raw).theme : null; return ['system', 'light', 'dark'].includes(theme) ? theme : null; } catch { return null; } }
  async clearAll() { await Promise.all([this.clearSession(), this.clearBiometricUnlock(), deleteValue(APPLOCK)]); }
}

export const secureStorage = new SecureStorageService();

/** Generic encrypted values for other web shims (e.g. the chat identity). */
export const secureWebGet = (name: string) => readValue(name);
export const secureWebSet = (name: string, value: string) => writeValue(name, value);
export const secureWebDelete = (name: string) => deleteValue(name);
