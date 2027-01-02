import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Platform,
  ScrollView,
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
import { getSurfaces } from '../../theme/surfaces';
import { useWalletTheme as useTheme } from '../../theme/useWalletTheme';
import { invalidateAllSocialViews } from '../../hooks/useGroupsQueries';
import { normalizePhoneE164 } from '../../services/whatsapp';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { PhoneNumberInput } from '../common/PhoneNumberInput';
import { AppIcon } from '../icons/AppIcon';
import { makeSharedGroupStyles } from './GroupsSharedUI';
import { openBlankWebWindow, openInWebWindow } from '../../utils/webWindow';

const messages: Record<string, string> = {
  PHONE_MISMATCH:
    'Your Telegram number did not match. Enter the number linked to your Telegram account.',
  PHONE_NOT_VERIFIED:
    'Telegram did not provide a verified phone number. Allow phone access and try again.',
  INVALID_TOKEN: 'Telegram could not verify this sign-in. Start again.',
  PROVIDER_UNAVAILABLE: 'Telegram is unavailable. Try again later.',
  CODE_REJECTED: 'Telegram authorization failed. Please start again.',
  CANCELLED: 'Verification cancelled.',
  EXPIRED: 'Verification expired. Please start again.',
};

export function MobileVerification() {
  const { refreshProfile } = useAuth();
  const { colors: c, isDark } = useTheme();
  const s = makeSharedGroupStyles(c, isDark);
  const [profile, setProfile] = useState<PhoneProfile>();
  const [visible, show] = useState(false);
  const [editing, edit] = useState(false);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [foreground, setForeground] = useState(
    AppState.currentState === 'active',
  );
  const lock = useRef(false);
  const version = useRef(0);
  const autoConfirmedIdRef = useRef<string | null>(null);
  const session = profile?.session;
  const waiting =
    session?.status === 'PENDING' || session?.status === 'PROCESSING';
  const ready = session?.status === 'VERIFIED';
  const normalized = normalizePhoneE164(phone);

  const run = useCallback(async (label: string, task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    version.current++;
    setBusy(label);
    setError('');
    try {
      await task();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Check your internet connection and try again.',
      );
    } finally {
      lock.current = false;
      setBusy('');
    }
  }, []);

  const load = useCallback(async () => {
    const data = await api.profile();
    setProfile(data);
  }, []);
  const reload = useCallback(
    () => run('Checking verification…', load),
    [run, load],
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', state =>
      setForeground(state === 'active'),
    );
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (foreground) void reload();
  }, [foreground, reload]);
  // PWA: also re-check when the window regains focus (closing the Telegram tab).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const g = globalThis as {
      addEventListener?: (type: string, fn: () => void) => void;
      removeEventListener?: (type: string, fn: () => void) => void;
    };
    const onFocus = () => void reload();
    g.addEventListener?.('focus', onFocus);
    g.addEventListener?.('pageshow', onFocus);
    return () => {
      g.removeEventListener?.('focus', onFocus);
      g.removeEventListener?.('pageshow', onFocus);
    };
  }, [reload]);

  const setSession = useCallback((next: PhoneSession | null) => {
    setProfile(old => (old ? { ...old, session: next } : old));
  }, []);

  useEffect(() => {
    if (!session || !foreground || !visible || !(waiting || ready)) return;
    const id = session.sessionId;
    // The server also checks expiry during callback and confirmation.
    const expiry = setTimeout(() => {
      version.current++;
      setSession({ ...session, status: 'EXPIRED', verifiedPhone: null });
    }, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    let count = 0,
      stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    // PWA: keep checking until expiry; returning from the Telegram tab is not
    // always reported as coming back to the foreground (iOS shows it over the app).
    const maxPolls = Platform.OS === 'web' ? Number.POSITIVE_INFINITY : 20;
    const poll = async () => {
      if (stopped || ++count > maxPolls) return;
      const seq = version.current;
      if (!lock.current) {
        try {
          const next = await api.status(id);
          if (stopped) return;
          if (seq !== version.current) return;
          setError('');
          if (next.status !== session.status) {
            setSession(next);
            return;
          }
        } catch {
          if (!stopped && seq === version.current)
            setError(
              'Could not check Telegram. Check your connection and retry.',
            );
        }
      }
      if (!stopped && count < maxPolls) timer = setTimeout(poll, 4000);
    };
    if (waiting) timer = setTimeout(poll, 4000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(expiry);
    };
  }, [session, waiting, ready, foreground, visible, setSession]);

  const finish = useCallback(async (message: string) => {
    setPhone('');
    edit(false);
    setSession(null);
    setNotice(message);
    invalidateAllSocialViews();
    await Promise.all([load(), refreshProfile()]);
  }, [load, refreshProfile, setSession]);

  // Auto-confirm immediately once Telegram marks the session VERIFIED.
  useEffect(() => {
    if (!foreground || !ready || !session) return;
    if (autoConfirmedIdRef.current === session.sessionId) return;
    autoConfirmedIdRef.current = session.sessionId;
    void run('Confirming…', async () => {
      await api.confirm(session.sessionId);
      await finish('Mobile number verified.');
    });
  }, [foreground, ready, session, run, finish]);
  const start = () => {
    // PWA: browsers (iOS Safari above all) only allow a new window during the
    // tap itself, not after the await below, so open it now and point it at
    // Telegram once the server has made the session. Native apps use Linking.
    if (lock.current) return; // run() would skip it and leave a blank tab
    const webWindow = openBlankWebWindow();
    run('Opening Telegram…', async () => {
      try {
        if (!normalized) {
          webWindow?.close();
          return;
        }
        setNotice('');
        const { authorizationUrl, ...pending } = await api.start(normalized);
        setSession(pending);
        try {
          if (!authorizationUrl.startsWith('https://oauth.telegram.org/auth?'))
            throw new Error();
          if (!openInWebWindow(webWindow, authorizationUrl))
            await Linking.openURL(authorizationUrl);
        } catch {
          await api.cancel(pending.sessionId);
          setSession(null);
          throw new Error('Unable to open Telegram in your browser. Try again.');
        }
      } catch (err) {
        webWindow?.close();
        throw err;
      }
    });
  };
  const button = (
    label: string,
    action: () => void,
    primary = false,
    disabled = false,
  ) => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!!busy || disabled}
      onPress={action}
      style={[
        primary ? s.primaryBtn : s.secondaryBtn,
        {
          opacity: busy || disabled ? 0.55 : 1,
          flexDirection: 'row',
          gap: 8,
          justifyContent: 'center',
          alignItems: 'center',
        },
      ]}
    >
      {label === 'Verify with Telegram' && (
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <Path
            fill={c.onAccent}
            d="M21.9 3.4 18.7 20c-.2 1-1 1.2-1.8.6l-5.4-4-2.6 2.5c-.3.3-.5.5-1 .5l.4-5.6 10.2-9.2c.5-.4-.1-.6-.7-.2L5.2 12.5.1 10.9c-.9-.3-.9-1 .2-1.4L20.4 2c1-.4 1.7.2 1.5 1.4Z"
          />
        </Svg>
      )}
      <Text style={primary ? s.primaryBtnText : s.secondaryBtnText}>
        {label}
      </Text>
    </TouchableOpacity>
  );
  const body = { color: c.textSecondary, lineHeight: 20 };
  const summary = profile
    ? [profile.maskedPhoneNumber, profile.verified ? 'Verified' : 'Unverified']
        .filter(Boolean)
        .join(' · ')
    : 'Mobile number';
  const feedback = error && (
    <Text accessibilityRole="alert" style={{ color: c.negative }}>
      {error}
    </Text>
  );
  const fieldBg = getSurfaces(isDark).card;
  const fieldBorder = getSurfaces(isDark).cardBorder;
  const verifiedColor = isDark ? '#4ADE80' : '#15803D';
  const verifiedBg = isDark ? 'rgba(34,197,94,0.14)' : '#DCFCE7';

  return (
    <View style={{ gap: 6 }}>
      <Text
        style={{
          fontSize: 12.5,
          fontWeight: '700',
          color: c.textSecondary,
          marginLeft: 4,
        }}
      >
        Mobile Number
      </Text>
      <TouchableOpacity
        accessibilityRole="button"
        delayPressIn={0}
        activeOpacity={0.78}
        onPress={() => {
          show(true);
          edit(false);
          setNotice('');
          void reload();
        }}
        style={{
          height: 48,
          borderRadius: 999,
          backgroundColor: fieldBg,
          borderWidth: 1,
          borderColor: fieldBorder,
          paddingHorizontal: 16,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <Text
          style={{
            flex: 1,
            fontSize: 14.5,
            fontWeight: '600',
            color: profile?.maskedPhoneNumber ? c.textPrimary : c.textMuted,
          }}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {profile?.maskedPhoneNumber || 'Add mobile number'}
        </Text>
        {profile?.verified ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 999,
              backgroundColor: verifiedBg,
              flexShrink: 0,
            }}
          >
            <AppIcon name="BadgeCheck" size={13} color={verifiedColor} />
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: verifiedColor }}>
              Verified
            </Text>
          </View>
        ) : (
          <Text style={{ fontSize: 12.5, fontWeight: '700', color: c.accent, flexShrink: 0 }}>
            {waiting || ready ? 'Continue' : 'Verify'}
          </Text>
        )}
      </TouchableOpacity>
      {!visible ? feedback : null}

      <BottomSheetModal
        visible={visible}
        onClose={() => show(false)}
        maxHeight="72%"
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 16, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 28 }}
        >
          {/* Compact centered header */}
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Text
              style={{
                fontSize: 20,
                fontWeight: '800',
                color: c.textPrimary,
                letterSpacing: -0.3,
              }}
            >
              Mobile number
            </Text>
          </View>

          {!!notice && (
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: verifiedColor, fontSize: 13.5, fontWeight: '600', textAlign: 'center' }}
            >
              {notice}
            </Text>
          )}
          {!!busy && (
            <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center' }}>
              <ActivityIndicator size="small" color={c.accent} />
              <Text style={[body, { fontSize: 13 }]}>{busy}</Text>
            </View>
          )}
          {feedback}

          {(waiting || ready) && session ? (
            <View style={{ gap: 14 }}>
              {ready && session.verifiedPhone ? (
                <>
                  <View
                    style={{
                      height: 48,
                      borderRadius: 999,
                      backgroundColor: fieldBg,
                      borderWidth: 1,
                      borderColor: fieldBorder,
                      paddingHorizontal: 18,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                    }}
                  >
                    <AppIcon name="BadgeCheck" size={16} color={verifiedColor} />
                    <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}>
                      {session.verifiedPhone}
                    </Text>
                  </View>
                  {button(
                    'Confirm number',
                    () =>
                      run('Confirming…', async () => {
                        await api.confirm(session.sessionId);
                        await finish('Mobile number verified.');
                      }),
                    true,
                  )}
                </>
              ) : (
                <>
                  <Text style={[body, { textAlign: 'center', fontSize: 13.5 }]}>
                    {session.status === 'PROCESSING'
                      ? 'Checking Telegram verification…'
                      : 'Waiting for Telegram verification…'}
                  </Text>
                  {button('Check status', reload, true)}
                </>
              )}
              <TouchableOpacity
                accessibilityRole="button"
                delayPressIn={0}
                disabled={!!busy}
                onPress={() =>
                  run('Cancelling…', async () => {
                    await api.cancel(session.sessionId);
                    setSession(null);
                    setNotice('Verification cancelled.');
                  })
                }
                style={{ alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 14 }}
              >
                <Text style={{ fontSize: 13.5, fontWeight: '600', color: c.textSecondary }}>
                  Cancel verification
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ gap: 14 }}>
              {!!session && (
                <Text style={[body, { textAlign: 'center', fontSize: 13 }]}>
                  {messages[session.failureReason || session.status] ||
                    'Start verification again.'}
                </Text>
              )}

              {profile?.verified && !editing ? (
                <View style={{ gap: 12, alignItems: 'center' }}>
                  {/* Non-editable verified number pill */}
                  <View
                    style={{
                      width: '100%',
                      height: 50,
                      borderRadius: 999,
                      backgroundColor: fieldBg,
                      borderWidth: 1,
                      borderColor: fieldBorder,
                      paddingHorizontal: 18,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <Text
                      style={{
                        flex: 1,
                        fontSize: 15,
                        fontWeight: '700',
                        color: c.textPrimary,
                      }}
                      numberOfLines={1}
                    >
                      {profile.maskedPhoneNumber}
                    </Text>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 999,
                        backgroundColor: verifiedBg,
                      }}
                    >
                      <AppIcon name="BadgeCheck" size={13} color={verifiedColor} />
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: verifiedColor }}>
                        Verified
                      </Text>
                    </View>
                  </View>

                  {/* Text-like change phone number button */}
                  <TouchableOpacity
                    accessibilityRole="button"
                    delayPressIn={0}
                    disabled={!!busy}
                    onPress={() => {
                      setNotice('');
                      edit(true);
                    }}
                    style={{ paddingVertical: 8, paddingHorizontal: 16 }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '700', color: c.accent }}>
                      Change phone number
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : profile ? (
                <View style={{ gap: 14 }}>
                  <PhoneNumberInput value={phone} onChangeText={setPhone} />
                  {!!phone && !normalized && (
                    <Text style={{ color: c.negative, fontSize: 12.5, textAlign: 'center' }}>
                      Enter a valid mobile number.
                    </Text>
                  )}
                  {!profile.enabled && (
                    <Text style={[body, { fontSize: 12.5, textAlign: 'center' }]}>
                      Telegram verification is currently unavailable.
                    </Text>
                  )}
                  {button(
                    'Verify with Telegram',
                    start,
                    true,
                    !normalized || !profile.enabled,
                  )}
                  {editing && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      delayPressIn={0}
                      disabled={!!busy}
                      onPress={() => edit(false)}
                      style={{ alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 14 }}
                    >
                      <Text style={{ fontSize: 13.5, fontWeight: '600', color: c.textSecondary }}>
                        Keep current number
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : null}

              {!!error && button('Retry', reload)}
            </View>
          )}
        </ScrollView>
      </BottomSheetModal>
    </View>
  );
}
