import React, { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import {
  BackHandler,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { useAlert, ActiveAlert } from '../../context/AlertContext';
import { AppIcon, AppIconName } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { Palette } from '../../theme/colors';

// Track mounted AlertHost instances so only the top-most window renders the alert.
// Mirrors ToastHost so iOS/Android never hide alerts behind an open native Modal.
const mountedAlertHosts: symbol[] = [];
const alertHostListeners = new Set<() => void>();
const notifyAlertHosts = () => {
  alertHostListeners.forEach((fn) => fn());
};

export const AlertHost: React.FC = () => {
  const { isDark } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { activeAlert, dismiss } = useAlert();

  const hostIdRef = useRef<symbol>(Symbol('AlertHost'));
  const [, forceUpdate] = useReducer((x: number) => x + 1, 0);

  useLayoutEffect(() => {
    const id = hostIdRef.current;
    mountedAlertHosts.push(id);
    alertHostListeners.add(forceUpdate);
    notifyAlertHosts();
    return () => {
      alertHostListeners.delete(forceUpdate);
      const idx = mountedAlertHosts.indexOf(id);
      if (idx !== -1) mountedAlertHosts.splice(idx, 1);
      notifyAlertHosts();
    };
  }, []);

  const isTopHost =
    mountedAlertHosts.length === 0 ||
    mountedAlertHosts[mountedAlertHosts.length - 1] === hostIdRef.current;

  const [visible, setVisible] = useState(false);
  const [current, setCurrent] = useState<ActiveAlert | null>(null);
  const [loading, setLoading] = useState(false);

  const backdropAnim = useRef(new Animated.Value(0)).current;
  const cardScaleAnim = useRef(new Animated.Value(0.88)).current;
  const cardOpacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (activeAlert) {
      setCurrent(activeAlert);
      setVisible(true);
      setLoading(false);

      Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.spring(cardScaleAnim, {
          toValue: 1,
          damping: 20,
          stiffness: 220,
          mass: 0.8,
          useNativeDriver: true,
        }),
        Animated.timing(cardOpacityAnim, {
          toValue: 1,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (visible) {
      Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: 150,
          useNativeDriver: true,
        }),
        Animated.timing(cardOpacityAnim, {
          toValue: 0,
          duration: 140,
          useNativeDriver: true,
        }),
        Animated.timing(cardScaleAnim, {
          toValue: 0.9,
          duration: 140,
          useNativeDriver: true,
        }),
      ]).start(() => {
        setVisible(false);
        setCurrent(null);
        setLoading(false);
      });
    }
  }, [activeAlert, visible, backdropAnim, cardScaleAnim, cardOpacityAnim]);

  useEffect(() => {
    if (!visible || !isTopHost) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (loading) return true;
      current?.onCancel?.();
      dismiss();
      return true;
    });
    return () => sub.remove();
  }, [visible, isTopHost, loading, current, dismiss]);

  if (!isTopHost || !visible || !current) {
    return null;
  }

  const isDanger = current.type === 'danger' || current.isDestructive;
  const isWarning = current.type === 'warning';
  const isSuccess = current.type === 'success';

  // Resolve icon
  const iconName: AppIconName =
    current.icon || (isDanger ? 'Trash2' : isWarning ? 'CircleAlert' : isSuccess ? 'Check' : 'Bell');
  let iconColor = isDanger ? '#EF4444' : isWarning ? '#F59E0B' : isSuccess ? '#10B981' : '#F59E0B';
  if (current.icon && !isDanger && !isWarning && !isSuccess) {
    iconColor = isDark ? '#FFFFFF' : '#0F172A';
  }

  const handleConfirm = async () => {
    if (loading) return;
    try {
      if (current.onConfirm) {
        const res = current.onConfirm();
        if (res && typeof (res as Promise<void>).then === 'function') {
          setLoading(true);
          await res;
        }
      }
    } finally {
      dismiss();
    }
  };

  const handleCancel = () => {
    if (loading) return;
    current.onCancel?.();
    dismiss();
  };

  return (
    <View style={styles.overlay} pointerEvents="auto">
        {/* Animated backdrop (dimmed frosted tone so background text cannot clash with alert) */}
        <Animated.View
          style={[styles.backdrop, { opacity: backdropAnim }]}
          pointerEvents="auto"
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={current.dismissOnBackdropPress !== false ? handleCancel : undefined}
          />
        </Animated.View>

        {/* Liquid Glass Dialog Card */}
        <Animated.View
          style={[
            styles.card,
            {
              opacity: cardOpacityAnim,
              transform: [{ scale: cardScaleAnim }],
            },
          ]}
          testID="in-app-alert-card"
        >
          {/* Glass Circular Icon Ring */}
          <View style={styles.iconRing}>
            <AppIcon
              name={iconName}
              size={32}
              color={iconColor}
              strokeWidth={2.4}
            />
            {iconName === 'Bell' && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>1</Text>
              </View>
            )}
          </View>

          {/* Title */}
          <Text style={styles.title} testID="in-app-alert-title">
            {current.title}
          </Text>

          {/* Message */}
          {Boolean(current.message) && (
            <Text style={styles.message} testID="in-app-alert-message">
              {current.message}
            </Text>
          )}

          {/* Action Buttons: Liquid Glass Capsules */}
          <View style={styles.actionsRow}>
            {/* Cancel Button */}
            {Boolean(current.cancelText) && (
              <TouchableOpacity
                style={styles.pillButton}
                activeOpacity={0.7}
                onPress={handleCancel}
                disabled={loading}
                testID="in-app-alert-cancel-btn"
                delayPressIn={0}
              >
                <Text style={styles.cancelBtnText}>{current.cancelText}</Text>
              </TouchableOpacity>
            )}

            {/* Confirm Button */}
            <TouchableOpacity
              style={styles.pillButton}
              activeOpacity={0.7}
              onPress={handleConfirm}
              disabled={loading}
              testID="in-app-alert-confirm-btn"
              delayPressIn={0}
            >
              {loading ? (
                <ActivityIndicator
                  size="small"
                  color={isDanger ? '#DC2626' : '#2563EB'}
                />
              ) : (
                <Text
                  style={[
                    styles.confirmBtnText,
                    isDanger && styles.confirmBtnTextDanger,
                    isWarning && styles.confirmBtnTextWarning,
                    isSuccess && styles.confirmBtnTextSuccess,
                  ]}
                >
                  {current.confirmText}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
  );
};

const makeStyles = (c: Palette, isDark: boolean) =>
  StyleSheet.create({
    overlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 9999,
      elevation: 9999,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 24,
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: isDark ? 'rgba(0, 0, 0, 0.6)' : 'rgba(15, 23, 42, 0.62)',
    },
    card: {
      width: 310,
      maxWidth: '92%',
      backgroundColor: isDark ? '#000000' : 'rgba(255, 255, 255, 0.88)',
      borderRadius: 28,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.95)',
      paddingTop: 26,
      paddingBottom: 22,
      paddingHorizontal: 20,
      alignItems: 'center',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 16 },
      shadowOpacity: isDark ? 0 : 0.2,
      shadowRadius: 36,
      elevation: isDark ? 0 : 20,
    },
    iconRing: {
      width: 74,
      height: 74,
      borderRadius: 37,
      backgroundColor: isDark ? '#000000' : 'rgba(255, 255, 255, 0.65)',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.95)',
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 16,
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0 : 0.08,
      shadowRadius: 10,
      elevation: 0,
    },
    bellBadge: {
      position: 'absolute',
      top: 13,
      right: 14,
      width: 17,
      height: 17,
      borderRadius: 8.5,
      backgroundColor: '#EF4444',
      borderWidth: 1.5,
      borderColor: isDark ? '#000000' : '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    bellBadgeText: {
      color: '#FFFFFF',
      fontSize: 9.5,
      fontWeight: '800',
      lineHeight: 12,
    },
    title: {
      fontSize: 22,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      textAlign: 'center',
      letterSpacing: -0.4,
      marginBottom: 6,
    },
    message: {
      fontSize: 15,
      fontWeight: '500',
      color: isDark ? 'rgba(255, 255, 255, 0.64)' : '#334155',
      textAlign: 'center',
      lineHeight: 21,
      marginBottom: 24,
      paddingHorizontal: 6,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: 12,
      width: '100%',
      alignItems: 'center',
    },
    pillButton: {
      flex: 1,
      height: 48,
      borderRadius: 24,
      backgroundColor: isDark ? '#000000' : 'rgba(255, 255, 255, 0.65)',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.95)',
      justifyContent: 'center',
      alignItems: 'center',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0 : 0.06,
      shadowRadius: 6,
      elevation: 0,
    },
    cancelBtnText: {
      fontSize: 16,
      fontWeight: '700',
      color: isDark ? '#F58A07' : '#EA580C',
      letterSpacing: -0.2,
    },
    confirmBtnText: {
      fontSize: 16,
      fontWeight: '700',
      color: isDark ? '#F9AB55' : '#2563EB',
      letterSpacing: -0.2,
    },
    confirmBtnTextDanger: {
      color: '#EF4444',
    },
    confirmBtnTextWarning: {
      color: '#F59E0B',
    },
    confirmBtnTextSuccess: {
      color: '#10B981',
    },
  });
