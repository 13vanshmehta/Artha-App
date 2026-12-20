import React, {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { Icon, IconName } from './Icon';
import {
  ToastItem,
  ToastType,
  toastManager,
} from '../../context/ToastContext';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { Palette } from '../../theme/colors';
import { spacing } from '../../theme/spacing';

interface ToastThemeVisuals {
  accentColor: string;
  iconName: IconName;
}

const TOAST_VISUALS: Record<ToastType, ToastThemeVisuals> = {
  success: {
    accentColor: '#22C55E',
    iconName: 'check',
  },
  info: {
    accentColor: '#0A66FF',
    iconName: 'info',
  },
  warning: {
    accentColor: '#EA8C00',
    iconName: 'warning',
  },
  error: {
    accentColor: '#EF4444',
    iconName: 'error',
  },
};

interface RenderedToastItem extends ToastItem {
  exiting?: boolean;
}

interface ToastCardProps {
  item: RenderedToastItem;
  onDismiss: (id: string) => void;
  onExited: (id: string) => void;
}

export const ToastCard: React.FC<ToastCardProps> = ({
  item,
  onDismiss,
  onExited,
}) => {
  const { isDark } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const visuals = TOAST_VISUALS[item.type];
  const entranceAnim = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(1)).current;
  const reduceMotionRef = useRef(false);

  useEffect(() => {
    if (item.duration && item.duration > 0) {
      progressAnim.setValue(1);
      Animated.timing(progressAnim, {
        toValue: 0,
        duration: item.duration,
        easing: Easing.linear,
        useNativeDriver: false,
      }).start();
    }
  }, [item.duration, progressAnim]);

  // Latest "is leaving" flag, read by the async entrance below.
  const exitingRef = useRef(!!item.exiting);
  exitingRef.current = !!item.exiting;

  useEffect(() => {
    if (exitingRef.current) return; // mounted while already leaving: no entrance
    entranceAnim.setValue(0);

    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.())
      .then((reduceMotion) => {
        reduceMotionRef.current = !!reduceMotion;
        // The toast may have been dismissed while we waited: never animate it
        // back in, that would cancel its exit and leave it stuck on screen.
        if (exitingRef.current) return;
        if (reduceMotion) {
          entranceAnim.setValue(1);
        } else {
          Animated.timing(entranceAnim, {
            toValue: 1,
            duration: 200,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }
      })
      .catch(() => {
        entranceAnim.setValue(1);
      });
  }, [entranceAnim, item.createdAt]);

  useEffect(() => {
    if (!item.exiting) {
      return;
    }
    if (reduceMotionRef.current) {
      onExited(item.id);
      return;
    }
    const animation = Animated.timing(entranceAnim, {
      toValue: 0,
      duration: 180,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    // Remove the card when the exit ends, even if something interrupted the
    // animation: a leaving toast must never stay on screen.
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onExited(item.id);
    };
    animation.start(finish);
    return () => {
      animation.stop();
      finish();
    };
  }, [item.exiting, entranceAnim, item.id, onExited]);

  const translateY = entranceAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-60, 0],
  });

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <Animated.View
      style={[
        styles.card,
        {
          opacity: entranceAnim,
          transform: [{ translateY }],
        },
      ]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={`toast-card-${item.type}`}
    >
      <View style={styles.cardBody}>
        {/* Left circular status icon */}
        <View
          style={[
            styles.statusCircle,
            { backgroundColor: visuals.accentColor },
          ]}
          testID={`toast-icon-${item.type}`}
        >
          <Icon name={visuals.iconName} size={15} color="#FFFFFF" />
        </View>

        {/* Center text block */}
        <View style={styles.textColumn}>
          {item.title ? (
            <Text
              style={styles.titleText}
              numberOfLines={1}
              testID={`toast-title-${item.type}`}
            >
              {item.title}
            </Text>
          ) : null}
          {item.message && item.message !== item.title ? (
            <Text
              style={styles.messageText}
              numberOfLines={2}
              testID={`toast-message-${item.type}`}
            >
              {item.message}
            </Text>
          ) : null}

          {/* Optional inline Toast Action button */}
          {item.action ? (
            <TouchableOpacity
              style={styles.actionButton}
              onPress={() => {
                onDismiss(item.id);
                item.action?.onPress();
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={item.action.label}
              testID={`toast-action-${item.id}`}
              delayPressIn={0}
            >
              <Text style={styles.actionButtonText}>{item.action.label}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Right close button */}
        <TouchableOpacity
          style={styles.closeButton}
          onPress={() => onDismiss(item.id)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Dismiss ${item.title || item.type} notification`}
          testID={`toast-close-${item.id}`}
          delayPressIn={0}
        >
          <Icon name="close" size={13} color={isDark ? 'rgba(255, 255, 255, 0.64)' : '#64748B'} />
        </TouchableOpacity>
      </View>

      {/* Bottom progress bar track */}
      <View style={styles.progressTrack} testID={`toast-progress-track-${item.id}`}>
        <Animated.View
          style={[
            styles.progressBarFill,
            {
              width: progressWidth,
              backgroundColor: visuals.accentColor,
            },
          ]}
          testID={`toast-progress-fill-${item.id}`}
        />
      </View>
    </Animated.View>
  );
};

/*
 * Several ToastHosts can be mounted at once: one at the app root and one inside
 * every open Modal (see ./Modal). Only the most recently mounted one draws the
 * toasts, so they always appear in the top-most window.
 */
let nextHostId = 0;
const hostStack: number[] = [];
const hostStackListeners = new Set<() => void>();

function useIsTopToastHost(): boolean {
  const [hostId] = useState(() => ++nextHostId);
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  useLayoutEffect(() => {
    hostStack.push(hostId);
    hostStackListeners.add(rerender);
    hostStackListeners.forEach((l) => l());
    return () => {
      const index = hostStack.indexOf(hostId);
      if (index !== -1) hostStack.splice(index, 1);
      hostStackListeners.delete(rerender);
      hostStackListeners.forEach((l) => l());
    };
  }, [hostId]);

  return hostStack[hostStack.length - 1] === hostId;
}

export const ToastHost: React.FC = () => {
  const isTopHost = useIsTopToastHost();
  const styles = useThemedStyles(makeStyles);
  const insets = useContext(SafeAreaInsetsContext) ?? {
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  };
  const [renderedToasts, setRenderedToasts] = useState<RenderedToastItem[]>(
    () => toastManager.getSnapshot().visible,
  );
  const isTopHostRef = useRef(isTopHost);
  isTopHostRef.current = isTopHost;

  useEffect(() => {
    return toastManager.subscribe((snapshot) => {
      setRenderedToasts((prev) => {
        const nextMap = new Map(snapshot.visible.map((t) => [t.id, t]));
        const existingIds = new Set(prev.map((t) => t.id));
        // Only the visible host animates toasts out; a hidden host has no
        // card to finish the exit, so it forgets dismissed toasts right away.
        const stillPresent = isTopHostRef.current
          ? prev.map((t) => nextMap.get(t.id) ?? { ...t, exiting: true })
          : prev.filter((t) => nextMap.has(t.id)).map((t) => nextMap.get(t.id)!);
        const newOnes = snapshot.visible.filter((t) => !existingIds.has(t.id));
        return [...stillPresent, ...newOnes];
      });
    });
  }, []);

  // Becoming the visible host: start from the manager's current toasts, so
  // nothing half-dismissed elsewhere shows up here.
  useEffect(() => {
    if (!isTopHost) return;
    const live = new Map(toastManager.getSnapshot().visible.map((t) => [t.id, t]));
    setRenderedToasts((prev) => {
      const kept = prev.filter((t) => live.has(t.id) && !t.exiting).map((t) => live.get(t.id)!);
      const keptIds = new Set(kept.map((t) => t.id));
      return [...kept, ...[...live.values()].filter((t) => !keptIds.has(t.id))];
    });
  }, [isTopHost]);

  const handleDismiss = useCallback((id: string) => {
    toastManager.dismiss(id);
    // Also leave locally, in case the manager no longer knows this toast.
    setRenderedToasts((prev) => prev.map((t) => (t.id === id ? { ...t, exiting: true } : t)));
  }, []);

  const handleExited = useCallback((id: string) => {
    setRenderedToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  if (!isTopHost || renderedToasts.length === 0) {
    return null;
  }

  const topOffset = Math.max(insets.top, Platform.OS === 'ios' ? 44 : 16) + 8;

  return (
    <View
      style={[styles.hostContainer, { top: topOffset }]}
      pointerEvents="box-none"
      testID="global-toast-host"
    >
      {renderedToasts.map((item) => (
        <ToastCard
          key={item.id}
          item={item}
          onDismiss={handleDismiss}
          onExited={handleExited}
        />
      ))}
    </View>
  );
};

const makeStyles = (c: Palette, isDark: boolean) =>
  StyleSheet.create({
    hostContainer: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      zIndex: 100000,
      elevation: 1000,
      alignItems: 'center',
      gap: spacing.xs,
    },
    card: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: isDark ? '#141419' : c.white,
      borderRadius: 13,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.08)',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0.3 : 0.08,
      shadowRadius: 12,
      elevation: isDark ? 4 : 6,
    },
    cardBody: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: 12,
      paddingRight: 8,
      paddingVertical: 10,
      gap: 10,
    },
    statusCircle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textColumn: {
      flex: 1,
      justifyContent: 'center',
    },
    titleText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: isDark ? '#FFFFFF' : '#1E293B',
      lineHeight: 18,
    },
    messageText: {
      fontSize: 12,
      fontWeight: '400',
      color: isDark ? 'rgba(255, 255, 255, 0.65)' : '#475569',
      lineHeight: 16,
      marginTop: 2,
    },
    closeButton: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionButton: {
      alignSelf: 'flex-start',
      backgroundColor: isDark ? '#F58A07' : '#0F172A',
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 6,
      marginTop: 5,
    },
    actionButtonText: {
      color: isDark ? '#000000' : '#FFFFFF',
      fontSize: 11,
      fontWeight: '600',
      letterSpacing: 0.2,
    },
    progressTrack: {
      height: 2.5,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.10)' : '#F1F5F9',
      width: '100%',
      overflow: 'hidden',
    },
    progressBarFill: {
      height: '100%',
    },
  });
