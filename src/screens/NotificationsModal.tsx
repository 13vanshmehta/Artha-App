import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  Animated,
  Dimensions,
} from 'react-native';
import { BottomSheetModal } from '../components/common/BottomSheetModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSurfaces } from '../theme/surfaces';
import { useTheme } from '../context/ThemeContext';
import { AppIcon } from '../components/icons/AppIcon';
import { toast } from '../context/ToastContext';
import { NotificationItem, computeDateGroup } from '../services/notificationService';

declare const process: {
  env: Record<string, string | undefined>;
};

export type { NotificationItem };

export const INITIAL_NOTIFICATIONS: NotificationItem[] = [];

interface NotificationsModalProps {
  visible: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  onMarkAsRead: (id: string) => void;
  onDeleteNotification: (id: string) => void;
  onMarkAllAsRead: () => void;
  onClearAll: () => void;
  /** Tap on a notification: open what it is about (if anything). */
  onOpenNotification?: (item: NotificationItem) => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  visible,
  onClose,
  notifications,
  onMarkAsRead,
  onDeleteNotification,
  onMarkAllAsRead,
  onClearAll,
  onOpenNotification,
}) => {
  const { isDark } = useTheme();
  const s = getSurfaces(isDark);
  const insets = useSafeAreaInsets();
  const [isClearing, setIsClearing] = useState(false);

  // Seeing the list counts as reading it: everything is marked read on open.
  // What was unread keeps its "new" look until the screen closes.
  const [newThisVisit, setNewThisVisit] = useState<Set<string>>(() => new Set());
  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;
  useEffect(() => {
    if (!visible) {
      setNewThisVisit(new Set());
      return;
    }
    const unread = notificationsRef.current.filter((n) => !n.read).map((n) => n.id);
    setNewThisVisit(new Set(unread));
    if (unread.length > 0) onMarkAllAsRead();
    // Only when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const animMap = useRef<{
    [id: string]: { translateX: Animated.Value; opacity: Animated.Value };
  }>({}).current;

  const { width: windowWidth } = Dimensions.get('window');
  const SLIDE_OUT_DISTANCE = windowWidth > 0 ? windowWidth + 50 : 450;
  const USE_NATIVE_DRIVER = Platform.OS !== 'web' && process.env.NODE_ENV !== 'test';

  const getAnim = (id: string) => {
    if (!animMap[id]) {
      animMap[id] = {
        translateX: new Animated.Value(0),
        opacity: new Animated.Value(1),
      };
    }
    return animMap[id];
  };

  // Grouped by when they arrived, newest first. Worked out from the date, so
  // something saved yesterday as "Today" moves on.
  const groups = useMemo(() => {
    const byTitle = new Map<string, NotificationItem[]>();
    for (const n of [...notifications].sort((a, b) => b.createdAt - a.createdAt)) {
      const title = computeDateGroup(n.createdAt).split(',')[0];
      byTitle.set(title, [...(byTitle.get(title) ?? []), n]);
    }
    return [...byTitle].map(([title, items]) => ({ title, items }));
  }, [notifications]);

  // Animate single notification tile left to right off-screen
  const handleDeleteSingle = (id: string) => {
    if (isClearing) return;
    const anims = getAnim(id);

    Animated.parallel([
      Animated.timing(anims.translateX, {
        toValue: SLIDE_OUT_DISTANCE,
        duration: 240,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(anims.opacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start(() => {
      delete animMap[id];
      onDeleteNotification(id);
    });
  };

  // Animate all notification tiles left to right with smooth stagger
  const handleClearAll = () => {
    if (notifications.length === 0 || isClearing) return;
    setIsClearing(true);

    const animations: Animated.CompositeAnimation[] = [];

    notifications.forEach((item, index) => {
      const anims = getAnim(item.id);
      animations.push(
        Animated.sequence([
          Animated.delay(index * 35),
          Animated.parallel([
            Animated.timing(anims.translateX, {
              toValue: SLIDE_OUT_DISTANCE,
              duration: 240,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(anims.opacity, {
              toValue: 0,
              duration: 210,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]),
        ]),
      );
    });

    Animated.parallel(animations).start(() => {
      setIsClearing(false);
      onClearAll();
      toast.info('All notifications cleared', 'Notifications');
    });
  };

  const clearDisabled = notifications.length === 0 || isClearing;

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="88%" maxHeight="90%">
      <View style={[styles.container, { backgroundColor: s.page }]}>
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: s.ink }]} accessibilityRole="header">
            Notifications
          </Text>
          <TouchableOpacity
            style={[styles.backBtn, { backgroundColor: s.control }]}
            onPress={onClose}
            hitSlop={8}
            accessibilityLabel="Go Back"
            accessibilityRole="button"
            delayPressIn={0}
          >
            <AppIcon name="ChevronLeft" size={18} color={s.ink} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.clearAllBtn, { backgroundColor: s.control, opacity: clearDisabled ? 0.45 : 1 }]}
            onPress={handleClearAll}
            disabled={clearDisabled}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityLabel="Clear All Notifications"
            accessibilityRole="button"
            delayPressIn={0}
          >
            <Text style={[styles.clearAllText, { color: s.ink }]}>Clear all</Text>
          </TouchableOpacity>
        </View>

        {notifications.length === 0 ? (
          <View style={styles.emptyWrap}>
            <View style={[styles.empty, { backgroundColor: s.card, borderColor: s.cardBorder }]}>
              <View style={[styles.emptyIcon, { backgroundColor: s.panel }]}>
                <AppIcon name="Bell" size={24} color={s.ink} />
              </View>
              <Text style={[styles.emptyTitle, { color: s.ink }]}>No notifications yet</Text>
              <Text style={[styles.emptyText, { color: s.muted }]}>
                Updates about your expenses, groups and friends will appear here.
              </Text>
            </View>
          </View>
        ) : (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 28 }}
          >
            {groups.map((group) => (
              <View key={group.title}>
                <Text style={[styles.groupHeader, { color: s.ink }]} accessibilityRole="header">
                  {group.title}
                </Text>
                <View style={{ gap: 10 }}>
                  {group.items.map((item) => {
                    const anims = getAnim(item.id);
                    const isNew = !item.read || newThisVisit.has(item.id);
                    // Under "Earlier this week" and "Older" the day matters more than the time.
                    const when =
                      group.title === 'Today' || group.title === 'Yesterday'
                        ? item.timestamp
                        : new Date(item.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
                    return (
                      <Animated.View
                        key={item.id}
                        style={{ transform: [{ translateX: anims.translateX }], opacity: anims.opacity }}
                      >
                        <TouchableOpacity
                          style={[styles.bar, { backgroundColor: s.card, borderColor: s.cardBorder }]}
                          activeOpacity={0.7}
                          delayPressIn={0}
                          accessibilityRole="button"
                          onPress={() => {
                            if (!item.read) onMarkAsRead(item.id);
                            onOpenNotification?.(item);
                          }}
                        >
                          <View
                            style={[
                              styles.icon,
                              { backgroundColor: /^#[0-9a-f]{6}$/i.test(item.iconColor) ? `${item.iconColor}22` : s.control },
                            ]}
                          >
                            <AppIcon name={item.iconName} size={20} color={item.iconColor} />
                            {isNew ? (
                              <View
                                style={[styles.newDot, { borderColor: s.card }]}
                                accessibilityLabel="New"
                                testID={`notification-new-${item.id}`}
                              />
                            ) : null}
                          </View>

                          <View style={styles.middle}>
                            <Text
                              style={[styles.title, { color: s.ink, fontWeight: isNew ? '700' : '600' }]}
                              numberOfLines={2}
                            >
                              {item.title}
                            </Text>
                            {item.message ? (
                              <Text style={[styles.message, { color: s.muted }]} numberOfLines={2}>
                                {item.message}
                              </Text>
                            ) : null}
                          </View>

                          <View style={styles.side}>
                            <Text style={[styles.when, { color: s.muted }]}>{when}</Text>
                            <TouchableOpacity
                              onPress={() => handleDeleteSingle(item.id)}
                              hitSlop={12}
                              accessibilityRole="button"
                              accessibilityLabel="Delete notification"
                              delayPressIn={0}
                            >
                              <AppIcon name="Trash2" size={16} color={s.muted} />
                            </TouchableOpacity>
                          </View>
                        </TouchableOpacity>
                      </Animated.View>
                    );
                  })}
                </View>
              </View>
            ))}
          </ScrollView>
        )}
      </View>
    </BottomSheetModal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 8,
  },
  // Centred on the sheet, whatever the width of the buttons beside it.
  headerTitle: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  clearAllBtn: { height: 36, borderRadius: 18, paddingHorizontal: 14, justifyContent: 'center' },
  clearAllText: { fontSize: 13.5, fontWeight: '600' },
  groupHeader: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
    paddingHorizontal: 4,
    paddingTop: 16,
    paddingBottom: 10,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 1,
    borderRadius: 34,
    paddingLeft: 14,
    paddingRight: 18,
    paddingVertical: 13,
  },
  icon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  newDot: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    backgroundColor: '#D9392B',
  },
  middle: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, lineHeight: 20, letterSpacing: -0.2 },
  message: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  side: { alignItems: 'flex-end', gap: 10 },
  when: { fontSize: 12.5 },
  emptyWrap: { paddingHorizontal: 16, paddingTop: 12 },
  empty: { borderRadius: 28, borderWidth: 1, padding: 24, alignItems: 'center', gap: 8 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 17, fontWeight: '700', letterSpacing: -0.3 },
  emptyText: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
