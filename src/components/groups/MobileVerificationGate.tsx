import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Easing,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  phoneVerificationApi as api,
  PhoneProfile,
  PhoneSession,
} from '../../api/phoneVerification';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { toast } from '../../context/ToastContext';
import { invalidateAllSocialViews } from '../../hooks/useGroupsQueries';
import { normalizePhoneE164 } from '../../services/whatsapp';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { PhoneNumberInput } from '../common/PhoneNumberInput';
import { openBlankWebWindow, openInWebWindow } from '../../utils/webWindow';

const FAILURE_DETAILS: Record<string, { title: string; message: string }> = {
  PHONE_MISMATCH: {
    title: 'Number does not match',
    message: 'Enter the mobile number linked to your Telegram account.',
  },
  PHONE_NOT_VERIFIED: {
    title: 'Number not shared',
    message: 'Allow Telegram to share your verified phone number and try again.',
  },
  INVALID_TOKEN: {
    title: 'Verification failed',
    message: 'Telegram could not verify this sign-in. Please try again.',
  },
  PROVIDER_UNAVAILABLE: {
    title: 'Telegram unavailable',
    message: 'Could not reach Telegram right now. Please try again shortly.',
  },
  CODE_REJECTED: {
    title: 'Authorization failed',
    message: 'Telegram rejected this request. Please start again.',
  },
  CANCELLED: {
    title: 'Verification cancelled',
    message: 'You cancelled verification. Please verify your number to continue.',
  },
  EXPIRED: {
    title: 'Verification expired',
    message: 'Your session expired. Please verify your number again.',
  },
};

const FAILURE_MESSAGES: Record<string, string> = Object.fromEntries(
  Object.entries(FAILURE_DETAILS).map(([k, v]) => [k, v.message]),
);

const VerifiedSealIcon: React.FC<{ size?: number; color?: string }> = ({
  size = 54,
  color = '#084887',
}) => (
  <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
    <Path
      fill={color}
      d="M32 4c3.3 0 6.1 2.2 7.2 5.2 3-1 6.4-.1 8.6 2.2 2.2 2.2 3.1 5.6 2.1 8.6 3.1 1.1 5.2 3.9 5.2 7.2s-2.1 6.1-5.2 7.2c1 3 .1 6.4-2.1 8.6-2.2 2.3-5.6 3.2-8.6 2.2-1.1 3-3.9 5.2-7.2 5.2s-6.1-2.2-7.2-5.2c-3 1-6.4.1-8.6-2.2-2.2-2.2-3.1-5.6-2.1-8.6-3.1-1.1-5.2-3.9-5.2-7.2s2.1-6.1 5.2-7.2c-1-3-.1-6.4 2.1-8.6 2.2-2.3 5.6-3.2 8.6-2.2C25.9 6.2 28.7 4 32 4Z"
    />
    <Path
      d="M22.5 32.5l6.2 6.2 12.8-13.4"
      stroke="#FFFFFF"
      strokeWidth={5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

const TelegramPlaneIcon: React.FC<{ size?: number; color?: string }> = ({
  size = 18,
  color = '#FFFFFF',
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path
      fill={color}
      d="M21.9 3.4 18.7 20c-.2 1-1 1.2-1.8.6l-5.4-4-2.6 2.5c-.3.3-.5.5-1 .5l.4-5.6 10.2-9.2c.5-.4-.1-.6-.7-.2L5.2 12.5.1 10.9c-.9-.3-.9-1 .2-1.4L20.4 2c1-.4 1.7.2 1.5 1.4Z"
    />
  </Svg>
);

const AnimatedPath = Animated.createAnimatedComponent(Path);

const CONFETTI_BURST: Array<{
  angle: number;
  distance: number;
  size: number;
  kind: 'dot' | 'ring' | 'dash';
  color: string;
}> = [
  { angle: -90, distance: 78, size: 7, kind: 'dash', color: '#10B981' },
  { angle: -52, distance: 86, size: 8, kind: 'dot', color: '#F59E0B' },
  { angle: -18, distance: 76, size: 9, kind: 'ring', color: '#38BDF8' },
  { angle: 16, distance: 84, size: 7, kind: 'dash', color: '#34D399' },
  { angle: 50, distance: 78, size: 8, kind: 'dot', color: '#10B981' },
  { angle: 88, distance: 80, size: 8, kind: 'ring', color: '#F59E0B' },
  { angle: 128, distance: 86, size: 7, kind: 'dash', color: '#38BDF8' },
  { angle: 162, distance: 76, size: 8, kind: 'dot', color: '#34D399' },
  { angle: -162, distance: 84, size: 9, kind: 'ring', color: '#10B981' },
  { angle: -126, distance: 78, size: 7, kind: 'dot', color: '#F59E0B' },
];

const VerifiedCelebration: React.FC<{
  phoneNumber?: string | null;
  isDark: boolean;
  onComplete: () => void;
}> = ({ phoneNumber, isDark, onComplete }) => {
  const outerOpacity = useRef(new Animated.Value(0)).current;
  const circleScale = useRef(new Animated.Value(0.15)).current;
  const rippleScale = useRef(new Animated.Value(0.75)).current;
  const rippleOpacity = useRef(new Animated.Value(0)).current;
  const burstProgress = useRef(new Animated.Value(0)).current;
  const burstOpacity = useRef(new Animated.Value(0)).current;
  const checkProgress = useRef(new Animated.Value(0)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const textTranslateY = useRef(new Animated.Value(12)).current;

  useEffect(() => {
    const checkAnim = Animated.sequence([
      Animated.delay(340),
      Animated.timing(checkProgress, {
        toValue: 1,
        duration: 520,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]);
    checkAnim.start();

    const anim = Animated.sequence([
      Animated.parallel([
        Animated.timing(outerOpacity, {
          toValue: 1,
          duration: 240,
          useNativeDriver: true,
        }),
        Animated.spring(circleScale, {
          toValue: 1,
          friction: 6,
          tension: 65,
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(160),
          Animated.parallel([
            Animated.timing(rippleOpacity, {
              toValue: 0.45,
              duration: 180,
              useNativeDriver: true,
            }),
            Animated.timing(rippleScale, {
              toValue: 1.68,
              duration: 780,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(rippleOpacity, {
              toValue: 0,
              duration: 780,
              useNativeDriver: true,
            }),
            Animated.timing(burstOpacity, {
              toValue: 1,
              duration: 160,
              useNativeDriver: true,
            }),
            Animated.timing(burstProgress, {
              toValue: 1,
              duration: 760,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
          ]),
        ]),
      ]),
      Animated.parallel([
        Animated.timing(burstOpacity, {
          toValue: 0,
          duration: 320,
          useNativeDriver: true,
        }),
        Animated.timing(textOpacity, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.timing(textTranslateY, {
          toValue: 0,
          duration: 300,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.delay(950),
      Animated.timing(outerOpacity, {
        toValue: 0,
        duration: 280,
        useNativeDriver: true,
      }),
    ]);
    anim.start(() => onComplete());
    return () => {
      checkAnim.stop();
      anim.stop();
    };
  }, [
    outerOpacity,
    circleScale,
    rippleScale,
    rippleOpacity,
    burstProgress,
    burstOpacity,
    checkProgress,
    textOpacity,
    textTranslateY,
    onComplete,
  ]);

  const checkDashOffset = checkProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [28, 0],
  });

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent>
      <Animated.View
        style={[
          styles.celebrationOverlay,
          {
            backgroundColor: isDark ? 'rgba(0,0,0,0.94)' : 'rgba(244,247,252,0.97)',
            opacity: outerOpacity,
          },
        ]}
      >
        <View style={[styles.celebrationCircleWrap, { width: 196, height: 196 }]}>
          {/* Radiating confetti dots, rings & dashes */}
          {CONFETTI_BURST.map((p, idx) => {
            const rad = (p.angle * Math.PI) / 180;
            const tx = Math.cos(rad) * p.distance;
            const ty = Math.sin(rad) * p.distance;
            return (
              <Animated.View
                key={idx}
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  width: p.kind === 'dash' ? 12 : p.size,
                  height: p.kind === 'dash' ? 4 : p.size,
                  borderRadius: 999,
                  backgroundColor: p.kind === 'ring' ? 'transparent' : p.color,
                  borderWidth: p.kind === 'ring' ? 2.2 : 0,
                  borderColor: p.color,
                  opacity: burstOpacity,
                  transform: [
                    {
                      translateX: burstProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, tx],
                      }),
                    },
                    {
                      translateY: burstProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, ty],
                      }),
                    },
                    { rotate: `${p.angle}deg` },
                    {
                      scale: burstProgress.interpolate({
                        inputRange: [0, 0.35, 1],
                        outputRange: [0.4, 1.15, 0.75],
                      }),
                    },
                  ],
                }}
              />
            );
          })}

          <Animated.View
            style={[
              styles.celebrationRipple,
              {
                opacity: rippleOpacity,
                transform: [{ scale: rippleScale }],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.celebrationCircle,
              { transform: [{ scale: circleScale }] },
            ]}
          >
            <Svg width={46} height={46} viewBox="0 0 24 24" fill="none">
              <AnimatedPath
                d="M20 6 9 17l-5-5"
                stroke="#FFFFFF"
                strokeWidth={3.3}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="28"
                strokeDashoffset={checkDashOffset}
              />
            </Svg>
          </Animated.View>
        </View>

        <Animated.View
          style={{
            alignItems: 'center',
            gap: 8,
            marginTop: 22,
            opacity: textOpacity,
            transform: [{ translateY: textTranslateY }],
          }}
        >
          <Text
            style={[
              styles.celebrationTitle,
              { color: isDark ? '#F8FAFC' : '#0F172A' },
            ]}
          >
            Mobile Verified
          </Text>
          {phoneNumber ? (
            <View
              style={[
                styles.celebrationPill,
                {
                  backgroundColor: isDark ? 'rgba(34,197,94,0.16)' : '#DCFCE7',
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 13.5,
                  fontWeight: '700',
                  color: isDark ? '#4ADE80' : '#15803D',
                }}
              >
                {phoneNumber}
              </Text>
            </View>
          ) : null}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
};

const FailedCelebration: React.FC<{
  title: string;
  message: string;
  isDark: boolean;
  onComplete: () => void;
}> = ({ title, message, isDark, onComplete }) => {
  const outerOpacity = useRef(new Animated.Value(0)).current;
  const circleScale = useRef(new Animated.Value(0.2)).current;
  const shakeX = useRef(new Animated.Value(0)).current;
  const rippleScale = useRef(new Animated.Value(0.75)).current;
  const rippleOpacity = useRef(new Animated.Value(0)).current;
  const crossProgress = useRef(new Animated.Value(0)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const textTranslateY = useRef(new Animated.Value(12)).current;

  useEffect(() => {
    const crossAnim = Animated.sequence([
      Animated.delay(300),
      Animated.timing(crossProgress, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]);
    crossAnim.start();

    const anim = Animated.sequence([
      Animated.parallel([
        Animated.timing(outerOpacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.spring(circleScale, {
          toValue: 1,
          friction: 6,
          tension: 70,
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(140),
          Animated.parallel([
            Animated.timing(rippleOpacity, {
              toValue: 0.45,
              duration: 160,
              useNativeDriver: true,
            }),
            Animated.timing(rippleScale, {
              toValue: 1.6,
              duration: 720,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(rippleOpacity, {
              toValue: 0,
              duration: 720,
              useNativeDriver: true,
            }),
          ]),
        ]),
      ]),
      Animated.sequence([
        Animated.timing(shakeX, { toValue: -7, duration: 55, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: 7, duration: 55, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: -4, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: 0, duration: 50, useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.timing(textOpacity, {
          toValue: 1,
          duration: 260,
          useNativeDriver: true,
        }),
        Animated.timing(textTranslateY, {
          toValue: 0,
          duration: 260,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.delay(950),
      Animated.timing(outerOpacity, {
        toValue: 0,
        duration: 260,
        useNativeDriver: true,
      }),
    ]);
    anim.start(() => onComplete());
    return () => {
      crossAnim.stop();
      anim.stop();
    };
  }, [outerOpacity, circleScale, shakeX, rippleScale, rippleOpacity, crossProgress, textOpacity, textTranslateY, onComplete]);

  const dashOffset = crossProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [18, 0],
  });

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent>
      <Animated.View
        style={[
          styles.celebrationOverlay,
          {
            backgroundColor: isDark ? 'rgba(0,0,0,0.94)' : 'rgba(244,247,252,0.97)',
            opacity: outerOpacity,
          },
        ]}
      >
        <View style={[styles.celebrationCircleWrap, { width: 148, height: 148 }]}>
          <Animated.View
            style={[
              styles.celebrationRipple,
              {
                borderColor: '#DC2626',
                opacity: rippleOpacity,
                transform: [{ scale: rippleScale }],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.celebrationCircle,
              {
                backgroundColor: '#DC2626',
                shadowColor: '#DC2626',
                transform: [{ scale: circleScale }, { translateX: shakeX }],
              },
            ]}
          >
            <Svg width={42} height={42} viewBox="0 0 24 24" fill="none">
              <AnimatedPath
                d="M18 6 6 18"
                stroke="#FFFFFF"
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeDasharray="18"
                strokeDashoffset={dashOffset}
              />
              <AnimatedPath
                d="m6 6 12 12"
                stroke="#FFFFFF"
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeDasharray="18"
                strokeDashoffset={dashOffset}
              />
            </Svg>
          </Animated.View>
        </View>

        <Animated.View
          style={{
            alignItems: 'center',
            gap: 8,
            marginTop: 18,
            maxWidth: 300,
            opacity: textOpacity,
            transform: [{ translateY: textTranslateY }],
          }}
        >
          <Text
            style={[
              styles.celebrationTitle,
              { color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center' },
            ]}
          >
            {title}
          </Text>
          <Text
            style={{
              fontSize: 13.5,
              lineHeight: 20,
              color: isDark ? '#A1A1AA' : '#475569',
              textAlign: 'center',
            }}
          >
            {message}
          </Text>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
};

/**
 * Mandatory mobile verification gate powered by Telegram OIDC.
 * Waits briefly after app launch to check verification status before showing,
 * so already-verified users never see a flash.
 */
export function MobileVerificationGate() {
  const { user, logout, refreshProfile } = useAuth();
  const { colors: c, isDark } = useTheme();
  const [checked, setChecked] = useState(false);
  const [profile, setProfile] = useState<PhoneProfile | null>(null);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [celebratingPhone, setCelebratingPhone] = useState<string | null>(null);
  const [failedState, setFailedState] = useState<{ title: string; message: string } | null>(null);
  const [justVerified, setJustVerified] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const lockRef = useRef(false);
  const versionRef = useRef(0);
  const autoConfirmedIdRef = useRef<string | null>(null);
  const notifiedFailureIdRef = useRef<string | null>(null);

  const session = profile?.session ?? null;
  const waiting = session?.status === 'PENDING' || session?.status === 'PROCESSING';
  const ready = session?.status === 'VERIFIED';
  const normalized = normalizePhoneE164(phone);

  const setSession = useCallback((next: PhoneSession | null) => {
    setProfile(old => (old ? { ...old, session: next } : old));
  }, []);

  const fetchProfile = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.profile();
      setProfile(data);
      setError('');
    } catch (err) {
      // If user is known to be unverified locally, still show the gate with an error
      // instead of silently letting them past verification.
      const fallbackUnverified = !(user as { phoneVerifiedAt?: string | null }).phoneVerifiedAt;
      if (fallbackUnverified) {
        setProfile(old =>
          old ?? {
            enabled: true,
            verified: false,
            maskedPhoneNumber: null,
            discoverableByPhone: true,
            session: null,
          },
        );
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to check verification status. Please retry.',
        );
      }
    } finally {
      setChecked(true);
    }
  }, [user]);

  // Re-check whenever an account logs in, signs up, switches, or the app opens.
  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId) {
      setChecked(false);
      setProfile(null);
      setPhone('');
      setError('');
      setJustVerified(false);
      return;
    }
    setChecked(false);
    setProfile(null);
    setError('');
    setJustVerified(false);
    const timer = setTimeout(() => {
      void fetchProfile();
    }, 850);
    return () => clearTimeout(timer);
  }, [userId, fetchProfile]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      const active = state === 'active';
      setForeground(active);
      if (active && user) {
        void fetchProfile();
      }
    });
    return () => sub.remove();
  }, [user, fetchProfile]);

  // PWA: also re-check when the window regains focus (closing the Telegram tab).
  useEffect(() => {
    if (Platform.OS !== 'web' || !user) return;
    const g = globalThis as {
      addEventListener?: (type: string, fn: () => void) => void;
      removeEventListener?: (type: string, fn: () => void) => void;
    };
    const onFocus = () => void fetchProfile();
    g.addEventListener?.('focus', onFocus);
    g.addEventListener?.('pageshow', onFocus);
    return () => {
      g.removeEventListener?.('focus', onFocus);
      g.removeEventListener?.('pageshow', onFocus);
    };
  }, [user, fetchProfile]);

  // Poll Telegram verification status while waiting and active in foreground.
  useEffect(() => {
    if (!session || !foreground || !waiting) return;
    const id = session.sessionId;
    const expiry = setTimeout(() => {
      versionRef.current++;
      setSession({ ...session, status: 'EXPIRED', verifiedPhone: null });
    }, Math.max(0, Date.parse(session.expiresAt) - Date.now()));

    let stopped = false;
    let count = 0;
    let timer: ReturnType<typeof setTimeout>;
    // PWA: coming back from the Telegram tab is not always reported as a return
    // to the foreground (iOS shows it over the app), so keep checking until the
    // session expires instead of giving up after ~90 seconds.
    const maxPolls = Platform.OS === 'web' ? Number.POSITIVE_INFINITY : 25;
    const poll = async () => {
      if (stopped || ++count > maxPolls) return;
      const seq = versionRef.current;
      if (!lockRef.current) {
        try {
          const next = await api.status(id);
          if (stopped || seq !== versionRef.current) return;
          setError('');
          if (next.status !== session.status) {
            setSession(next);
            return;
          }
        } catch {
          // Keep polling quietly on transient errors.
        }
      }
      if (!stopped && count < maxPolls) timer = setTimeout(poll, 3500);
    };
    timer = setTimeout(poll, 3000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(expiry);
    };
  }, [session, waiting, foreground, setSession]);

  const runTask = async (task: () => Promise<void>) => {
    if (lockRef.current) return;
    lockRef.current = true;
    versionRef.current++;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Check your connection and try again.',
      );
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  };

  const handleStart = () => {
    if (lockRef.current) return; // runTask would skip it and leave a blank tab
    // PWA: open the tab during the tap, or the browser blocks it (see webWindow.ts).
    const webWindow = openBlankWebWindow();
    runTask(async () => {
      try {
        if (!normalized) {
          webWindow?.close();
          return;
        }
        const { authorizationUrl, ...pending } = await api.start(normalized);
        setSession(pending);
        try {
          if (!authorizationUrl.startsWith('https://oauth.telegram.org/auth?')) {
            throw new Error('Invalid Telegram authorization URL.');
          }
          if (!openInWebWindow(webWindow, authorizationUrl))
            await Linking.openURL(authorizationUrl);
        } catch {
          await api.cancel(pending.sessionId).catch(() => {});
          setSession(null);
          throw new Error('Unable to open Telegram. Please try again.');
        }
      } catch (err) {
        webWindow?.close();
        throw err;
      }
    });
  };

  const handleConfirm = useCallback(
    async (targetSession: PhoneSession) => {
      if (lockRef.current) return;
      lockRef.current = true;
      versionRef.current++;
      setBusy(true);
      setError('');
      try {
        const verifiedLabel = targetSession.verifiedPhone || targetSession.maskedPhoneNumber;
        await api.confirm(targetSession.sessionId);
        setJustVerified(true);
        setProfile(old => (old ? { ...old, verified: true, session: null } : old));
        setPhone('');
        invalidateAllSocialViews();
        setCelebratingPhone(verifiedLabel);
      } catch (err) {
        autoConfirmedIdRef.current = null;
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to finish verification. Please try another number.';
        const isAlreadyUsed = /already|in use|exists|linked/i.test(message);
        const title = isAlreadyUsed ? 'Number already linked' : 'Verification failed';
        void api.cancel(targetSession.sessionId).catch(() => {});
        setSession(null);
        setError(message);
        setFailedState({ title, message });
        toast.error(message, title);
      } finally {
        lockRef.current = false;
        setBusy(false);
      }
    },
    [fetchProfile, refreshProfile, setSession],
  );

  // Auto-confirm immediately once Telegram verifies the number — no extra Confirm screen.
  useEffect(() => {
    if (!foreground || !ready || !session) return;
    if (autoConfirmedIdRef.current === session.sessionId) return;
    autoConfirmedIdRef.current = session.sessionId;
    void handleConfirm(session);
  }, [foreground, ready, session, handleConfirm]);

  const handleCancel = () =>
    runTask(async () => {
      if (!session) return;
      await api.cancel(session.sessionId).catch(() => {});
      setSession(null);
    });

  const handleCelebrationDone = useCallback(() => {
    void Promise.all([fetchProfile(), refreshProfile()]).finally(() => {
      setCelebratingPhone(null);
    });
  }, [fetchProfile, refreshProfile]);

  // Show failure animation + real toast error when a verification session fails, expires, or cancels.
  useEffect(() => {
    if (!foreground || !session || justVerified) return;
    if (
      session.status !== 'FAILED' &&
      session.status !== 'EXPIRED' &&
      session.status !== 'CANCELLED'
    ) {
      return;
    }
    if (notifiedFailureIdRef.current === session.sessionId) return;
    notifiedFailureIdRef.current = session.sessionId;
    const key = session.failureReason || session.status;
    const detail = FAILURE_DETAILS[key] || {
      title: 'Verification failed',
      message: 'Could not verify your mobile number. Please try again.',
    };
    setError(detail.message);
    setFailedState(detail);
    toast.error(detail.message, detail.title);
  }, [foreground, session, justVerified]);

  const handleFailedDone = useCallback(() => {
    setFailedState(null);
    setSession(null);
  }, [setSession]);

  if (celebratingPhone) {
    return (
      <VerifiedCelebration
        phoneNumber={celebratingPhone}
        isDark={isDark}
        onComplete={handleCelebrationDone}
      />
    );
  }

  if (failedState) {
    return (
      <FailedCelebration
        title={failedState.title}
        message={failedState.message}
        isDark={isDark}
        onComplete={handleFailedDone}
      />
    );
  }

  // Only show once checked AND account is confirmed unverified (never re-flash after confirming).
  const locallyUnverified = !(user as { phoneVerifiedAt?: string | null } | null)?.phoneVerifiedAt;
  if (justVerified || !user || !checked || profile?.verified || (!profile && !locallyUnverified)) {
    return null;
  }
  const activeProfile: PhoneProfile = profile ?? {
    enabled: true,
    verified: false,
    maskedPhoneNumber: null,
    discoverableByPhone: true,
    session: null,
  };

  const fieldBg = isDark ? '#141418' : '#F4F7FC';
  const fieldBorder = isDark ? 'rgba(255,255,255,0.12)' : '#DCE3F0';
  const accentBg = isDark ? '#2563EB' : '#084887';
  const verifiedBg = isDark ? 'rgba(34,197,94,0.14)' : '#DCFCE7';
  const verifiedColor = isDark ? '#4ADE80' : '#15803D';

  return (
    <BottomSheetModal
      visible
      onClose={() => {}}
      dismissible={false}
      avoidKeyboard={!(ready && session?.verifiedPhone)}
      backdropColor={isDark ? '#000000' : '#0F172A'}
      backdropMaxOpacity={isDark ? 0.65 : 0.42}
      maxHeight="72%"
    >
      <View style={styles.container}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          <VerifiedSealIcon size={54} color={isDark ? '#3B82F6' : '#084887'} />
          <Text style={[styles.title, { color: c.textPrimary }]}>
            Verify your mobile number
          </Text>
        </View>

        {error ? (
          <Text
            accessibilityRole="alert"
            style={{
              color: c.negative,
              fontSize: 12.5,
              fontWeight: '600',
              textAlign: 'center',
            }}
          >
            {error}
          </Text>
        ) : null}

        {ready && session?.verifiedPhone ? (
          <View style={{ gap: 12, alignItems: 'center', paddingVertical: 8 }}>
            <ActivityIndicator size="small" color={verifiedColor} />
            <Text style={{ fontSize: 14, fontWeight: '600', color: c.textSecondary }}>
              Finishing verification…
            </Text>
          </View>
        ) : waiting && session ? (
          <View style={{ gap: 12 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <ActivityIndicator size="small" color={c.accent} />
              <Text style={{ fontSize: 13.5, color: c.textSecondary, fontWeight: '600' }}>
                Waiting for verification…
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              delayPressIn={0}
              disabled={busy}
              onPress={() => void fetchProfile()}
              style={[styles.primaryPill, { backgroundColor: accentBg, opacity: busy ? 0.65 : 1 }]}
            >
              <Text style={styles.primaryPillText}>Check status</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              delayPressIn={0}
              disabled={busy}
              onPress={handleCancel}
              style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 14 }}
            >
              <Text style={{ fontSize: 13.5, fontWeight: '600', color: c.textSecondary }}>
                Change number
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {session ? (
              <Text
                style={{
                  fontSize: 12.5,
                  color: c.textSecondary,
                  textAlign: 'center',
                }}
              >
                {FAILURE_MESSAGES[session.failureReason || session.status] ||
                  'Start verification again.'}
              </Text>
            ) : null}
            <PhoneNumberInput value={phone} onChangeText={setPhone} />
            {!!phone && !normalized ? (
              <Text
                style={{
                  color: c.negative,
                  fontSize: 12,
                  textAlign: 'center',
                }}
              >
                Enter a valid mobile number.
              </Text>
            ) : null}
            <TouchableOpacity
              accessibilityRole="button"
              delayPressIn={0}
              disabled={busy || !normalized || !activeProfile.enabled}
              onPress={handleStart}
              style={[
                styles.primaryPill,
                {
                  backgroundColor: accentBg,
                  opacity: busy || !normalized || !activeProfile.enabled ? 0.5 : 1,
                },
              ]}
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <TelegramPlaneIcon size={17} color="#FFFFFF" />
                  <Text style={styles.primaryPillText}>Verify with Telegram</Text>
                </>
              )}
            </TouchableOpacity>
            {!activeProfile.enabled ? (
              <Text
                style={{
                  fontSize: 12,
                  color: c.textMuted,
                  textAlign: 'center',
                }}
              >
                Telegram verification is currently unavailable.
              </Text>
            ) : null}
          </View>
        )}

        <TouchableOpacity
          accessibilityRole="button"
          delayPressIn={0}
          disabled={busy}
          onPress={() => void logout()}
          style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 14 }}
        >
          <Text style={{ fontSize: 13.5, fontWeight: '600', color: c.textMuted }}>
            Sign out
          </Text>
        </TouchableOpacity>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 22,
    paddingTop: 6,
    paddingBottom: 28,
    gap: 18,
  },
  title: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  primaryPill: {
    height: 50,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryPillText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  verifiedPill: {
    height: 50,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  celebrationOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  celebrationCircleWrap: {
    width: 112,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
  },
  celebrationRipple: {
    position: 'absolute',
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 3,
    borderColor: '#16A34A',
  },
  celebrationCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 8,
  },
  celebrationTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  celebrationPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
});
