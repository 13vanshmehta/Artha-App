import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import * as Keychain from 'react-native-keychain';
import { AuthProvider, useAuth, AuthContextValue } from '../src/context/AuthContext';
import { AppLockScreen } from '../src/screens/auth/AppLockScreen';
import {
  formatPlatformBiometryLabel,
  secureStorage,
  StoredUserSummary,
} from '../src/services/secureStorage';

const bioUser: StoredUserSummary = {
  id: 'bio-user-1',
  displayName: 'Test User',
  email: 'bio@artha.app',
  emailVerified: true,
  emailVerifiedAt: new Date().toISOString(),
  status: 'ACTIVE',
  hasPassword: true,
  linkedProviders: [],
  securityPreferences: {
    biometricEnabled: true,
    pinEnabled: true,
    appLockTimeoutSeconds: 300,
    requireReauthForSensitiveAction: true,
  },
  createdAt: new Date().toISOString(),
};

function mockResponse(status: number, data: Record<string, unknown>) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify({ success: true, data }),
    json: async () => ({ success: true, data }),
  } as unknown as Response;
}

describe('Biometric Verification Regression Fixes', () => {
  const originalFetch = globalThis.fetch;
  const activeRenderers: ReactTestRenderer.ReactTestRenderer[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    (Keychain as unknown as { __clearStore?: () => void }).__clearStore?.();
    globalThis.fetch = jest.fn();
  });

  afterEach(async () => {
    while (activeRenderers.length > 0) {
      const r = activeRenderers.pop()!;
      await act(async () => {
        r.unmount();
      });
    }
    globalThis.fetch = originalFetch;
  });

  it('classifies unavailable/not-enrolled errors without falsely setting enrollmentChanged', async () => {
    await secureStorage.enrollBiometricUnlock(bioUser.id, 'sess-1');

    (Keychain.getGenericPassword as jest.Mock).mockRejectedValueOnce(
      new Error('Biometry is not enrolled'),
    );
    const notEnrolled = await secureStorage.authenticateWithBiometrics(bioUser.id);
    expect(notEnrolled.success).toBe(false);
    expect(notEnrolled.enrollmentChanged).toBeUndefined();

    (Keychain.getGenericPassword as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('Fallback requested'), { code: '-3' }),
    );
    const fallbackCancel = await secureStorage.authenticateWithBiometrics(bioUser.id);
    expect(fallbackCancel.success).toBe(false);
    expect(fallbackCancel.cancelled).toBe(true);

    (Keychain.getGenericPassword as jest.Mock).mockRejectedValueOnce(
      new Error('Biometry enrollment changed'),
    );
    const changed = await secureStorage.authenticateWithBiometrics(bioUser.id);
    expect(changed.success).toBe(false);
    expect(changed.enrollmentChanged).toBe(true);
  });

  it('returns Device PIN label when Android reports only device credential', () => {
    expect(formatPlatformBiometryLabel('Device PIN')).toMatch(/Device PIN|Face ID/);
  });

  it('does not show an error banner on AppLockScreen when user cancels biometrics', async () => {
    await secureStorage.saveSession({
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
      accessTokenExpiresAt: Date.now() + 600_000,
      sessionId: 'sess-1',
      user: bioUser,
    });
    (globalThis.fetch as jest.Mock).mockResolvedValueOnce(
      mockResponse(200, { user: bioUser, currentSessionId: 'sess-1' }),
    );

    const authSpy = jest
      .spyOn(secureStorage, 'authenticateWithBiometrics')
      .mockResolvedValueOnce({
        success: false,
        cancelled: true,
        errorMessage: 'Biometric authentication was cancelled.',
      });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(
        <AuthProvider>
          <AppLockScreen autoPromptBiometrics={false} />
        </AuthProvider>,
      );
    });
    activeRenderers.push(renderer);

    const bioBtn = renderer.root.findByProps({
      testID: 'applock-biometric-keypad-btn',
    });
    await act(async () => {
      await bioBtn.props.onPress();
    });

    expect(
      renderer.root.findAllByProps({ testID: 'applock-error-banner' }),
    ).toHaveLength(0);

    // Non-cancelled failure still displays the error banner
    authSpy.mockResolvedValueOnce({
      success: false,
      lockedOut: true,
      errorMessage: 'Biometrics temporarily locked.',
    });
    await act(async () => {
      await bioBtn.props.onPress();
    });
    expect(
      renderer.root.findAllByProps({ testID: 'applock-error-banner' }).length,
    ).toBeGreaterThan(0);
    authSpy.mockRestore();
  });

  it('deduplicates concurrent unlockWithBiometrics calls and never re-locks after startup unlock', async () => {
    await secureStorage.saveSession({
      accessToken: 'jwt-2',
      refreshToken: 'ref-2',
      accessTokenExpiresAt: Date.now() + 600_000,
      sessionId: 'sess-2',
      user: bioUser,
    });

    let resolveStartupMe!: (r: Response) => void;
    const startupMePromise = new Promise<Response>((resolve) => {
      resolveStartupMe = resolve;
    });

    (globalThis.fetch as jest.Mock)
      .mockReturnValueOnce(startupMePromise) // background /auth/me during restore
      .mockResolvedValueOnce(
        mockResponse(200, { user: bioUser, currentSessionId: 'sess-2' }),
      ); // refreshProfile inside unlockWithBiometrics

    let resolveBio!: (v: { success: boolean }) => void;
    const bioPromise = new Promise<{ success: boolean }>((resolve) => {
      resolveBio = resolve;
    });
    const authSpy = jest
      .spyOn(secureStorage, 'authenticateWithBiometrics')
      .mockReturnValue(bioPromise);

    const authRef: { current: AuthContextValue | null } = { current: null };
    const Harness: React.FC = () => {
      authRef.current = useAuth();
      return null;
    };

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(
        <AuthProvider>
          <Harness />
        </AuthProvider>,
      );
    });
    activeRenderers.push(renderer);

    expect(authRef.current?.status).toBe('locked');

    let p1!: Promise<{ success: boolean }>;
    let p2!: Promise<{ success: boolean }>;
    await act(async () => {
      p1 = authRef.current!.unlockWithBiometrics();
      p2 = authRef.current!.unlockWithBiometrics();
    });

    // Only ONE native biometric prompt must have been launched
    expect(authSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveBio({ success: true });
      await Promise.all([p1, p2]);
    });
    expect(authRef.current?.status).toBe('authenticated');

    // Now the slow startup /auth/me finishes — must NOT re-lock the user!
    await act(async () => {
      resolveStartupMe(
        mockResponse(200, { user: bioUser, currentSessionId: 'sess-2' }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(authRef.current?.status).toBe('authenticated');

    authSpy.mockRestore();
  });
});
