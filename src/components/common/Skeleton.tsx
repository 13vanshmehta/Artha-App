import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';

interface SkeletonBoxProps {
  width?: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  tone?: 'bone' | 'surface';
}

export const SkeletonBox: React.FC<SkeletonBoxProps> = ({
  width = '100%',
  height,
  borderRadius = 12,
  style,
  tone = 'bone',
}) => {
  const { isDark } = useTheme();
  const shimmer = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(shimmer, {
        toValue: 1,
        duration: 1300,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [shimmer]);

  const baseColor =
    tone === 'surface'
      ? isDark
        ? '#0D0D0D'
        : '#FFFFFF'
      : isDark
      ? '#1C1C1C'
      : '#E2E8F0';

  const highlightColor = isDark
    ? 'rgba(255, 255, 255, 0.08)'
    : 'rgba(255, 255, 255, 0.72)';

  const translateX = shimmer.interpolate({
    inputRange: [0, 1],
    outputRange: [-220, 260],
  });

  const gradId = useMemo(
    () => `sk-${Math.random().toString(36).slice(2, 8)}`,
    [],
  );

  return (
    <View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: baseColor,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            width: 180,
            transform: [{ translateX }],
          },
        ]}
      >
        <Svg width="180" height={height}>
          <Defs>
            <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="0.25">
              <Stop offset="0" stopColor={baseColor} stopOpacity="0" />
              <Stop offset="0.5" stopColor={highlightColor} stopOpacity="1" />
              <Stop offset="1" stopColor={baseColor} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="180" height={height} fill={`url(#${gradId})`} />
        </Svg>
      </Animated.View>
    </View>
  );
};

export const TrackerSkeleton: React.FC<{ count?: number }> = ({
  count = 5,
}) => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#0D0D0D' : '#FFFFFF';
  const cardBorder = isDark ? { borderWidth: 1, borderColor: '#1C1C1C' } : {};
  const rows = Array.from({ length: Math.min(Math.max(count, 1), 5) }, (_, i) => i);
  return (
    <View style={styles.section}>
      {rows.map((i) => (
        <View key={i} style={[styles.txCard, { backgroundColor: cardBg }, cardBorder]}>
          <SkeletonBox width={40} height={40} borderRadius={20} />
          <View style={styles.txMiddle}>
            <SkeletonBox width="58%" height={14} borderRadius={7} />
            <SkeletonBox width="36%" height={11} borderRadius={6} />
          </View>
          <SkeletonBox width={68} height={16} borderRadius={8} />
        </View>
      ))}
    </View>
  );
};

export const HistorySkeleton: React.FC<{ count?: number }> = ({
  count = 5,
}) => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#0D0D0D' : '#FFFFFF';
  const cardBorder = isDark ? { borderWidth: 1, borderColor: '#1C1C1C' } : {};
  const rows = Array.from({ length: Math.min(Math.max(count, 1), 6) }, (_, i) => i);
  return (
    <View style={styles.section}>
      {rows.map((i) => (
        <View key={i} style={[styles.txCard, { backgroundColor: cardBg }, cardBorder]}>
          <SkeletonBox width={38} height={38} borderRadius={19} />
          <View style={styles.txMiddle}>
            <SkeletonBox width="62%" height={13} borderRadius={7} />
            <SkeletonBox width="40%" height={10} borderRadius={5} />
          </View>
          <SkeletonBox width={64} height={15} borderRadius={7} />
        </View>
      ))}
    </View>
  );
};

export const AccountsListSkeleton: React.FC<{ count?: number }> = ({
  count = 2,
}) => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#0D0D0D' : '#FFFFFF';
  const cardBorder = isDark ? { borderWidth: 1, borderColor: '#1C1C1C' } : {};
  const rows = Array.from({ length: Math.min(Math.max(count, 1), 4) }, (_, i) => i);
  return (
    <View style={styles.section}>
      {rows.map((i) => (
        <View key={i} style={[styles.txCard, { backgroundColor: cardBg }, cardBorder]}>
          <SkeletonBox width={42} height={42} borderRadius={12} />
          <View style={styles.txMiddle}>
            <SkeletonBox width="52%" height={14} borderRadius={7} />
            <SkeletonBox width="28%" height={11} borderRadius={5} />
          </View>
          <SkeletonBox width={74} height={16} borderRadius={8} />
        </View>
      ))}
    </View>
  );
};

export const InsightsSkeleton: React.FC = () => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#0D0D0D' : '#FFFFFF';
  const cardBorder = isDark ? { borderWidth: 1, borderColor: '#1C1C1C' } : {};
  return (
    <View style={{ gap: 14, paddingHorizontal: 16, paddingTop: 8 }}>
      <View style={[styles.blockCard, { backgroundColor: cardBg }, cardBorder]}>
        <SkeletonBox width={140} height={14} borderRadius={7} />
        <SkeletonBox
          width={180}
          height={28}
          borderRadius={9}
          style={{ marginTop: 10 }}
        />
        <SkeletonBox
          width="100%"
          height={120}
          borderRadius={16}
          style={{ marginTop: 16 }}
        />
      </View>
      <View style={[styles.blockCard, { backgroundColor: cardBg }, cardBorder]}>
        <SkeletonBox width={120} height={14} borderRadius={7} />
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          <SkeletonBox width="48%" height={64} borderRadius={14} />
          <SkeletonBox width="48%" height={64} borderRadius={14} />
        </View>
      </View>
    </View>
  );
};

export const TrackerTabSkeleton: React.FC = () => {
  const { colors: c, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const cardBg = isDark ? c.midnightCard : c.surface;
  const cardBorder = { borderWidth: 1, borderColor: c.border };

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: isDark ? '#000000' : c.background,
        paddingTop: Math.max(insets.top, 14) + 12,
        paddingHorizontal: 16,
        gap: 16,
      }}
    >
      {/* Header */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ gap: 6 }}>
          <SkeletonBox width={90} height={11} borderRadius={5} />
          <SkeletonBox width={150} height={24} borderRadius={8} />
        </View>
        <SkeletonBox width={40} height={40} borderRadius={20} />
      </View>

      {/* 7-day Calendar Strip */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
        {Array.from({ length: 7 }).map((_, i) => (
          <SkeletonBox key={i} width={44} height={62} borderRadius={14} />
        ))}
      </View>

      {/* Summary Row (Income & Expense) */}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={[styles.blockCard, { flex: 1, backgroundColor: cardBg, gap: 8 }, cardBorder]}>
          <SkeletonBox width={64} height={11} borderRadius={5} />
          <SkeletonBox width="75%" height={20} borderRadius={7} />
        </View>
        <View style={[styles.blockCard, { flex: 1, backgroundColor: cardBg, gap: 8 }, cardBorder]}>
          <SkeletonBox width={64} height={11} borderRadius={5} />
          <SkeletonBox width="75%" height={20} borderRadius={7} />
        </View>
      </View>

      {/* Transaction Rows */}
      <View style={{ gap: 10 }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <View key={i} style={[styles.txCard, { backgroundColor: cardBg }, cardBorder]}>
            <SkeletonBox width={42} height={42} borderRadius={12} />
            <View style={styles.txMiddle}>
              <SkeletonBox width="52%" height={14} borderRadius={6} />
              <SkeletonBox width="30%" height={11} borderRadius={5} />
            </View>
            <SkeletonBox width={68} height={16} borderRadius={6} />
          </View>
        ))}
      </View>
    </View>
  );
};

export const GroupsTabSkeleton: React.FC = () => {
  const { colors: c, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const cardBg = isDark ? c.midnightCard : c.surface;
  const cardBorder = { borderWidth: 1, borderColor: c.border };

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: isDark ? '#000000' : c.background,
        paddingTop: Math.max(insets.top, 14) + 12,
        paddingHorizontal: 16,
        gap: 16,
      }}
    >
      {/* Header + New Group button */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ gap: 6 }}>
          <SkeletonBox width={96} height={10} borderRadius={5} />
          <SkeletonBox width={110} height={24} borderRadius={8} />
        </View>
        <SkeletonBox width={116} height={38} borderRadius={19} />
      </View>

      {/* Overall Balance Hero Card */}
      <View
        style={{
          borderRadius: 22,
          padding: 18,
          backgroundColor: isDark ? c.midnightCard : c.navyDeep,
          gap: 12,
        }}
      >
        <SkeletonBox width={120} height={12} borderRadius={6} />
        <SkeletonBox width={160} height={28} borderRadius={8} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <SkeletonBox width="48%" height={52} borderRadius={12} />
          <SkeletonBox width="48%" height={52} borderRadius={12} />
        </View>
      </View>

      {/* Quick Actions Row */}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <SkeletonBox width={88} height={36} borderRadius={18} />
        <SkeletonBox width={120} height={36} borderRadius={18} />
        <SkeletonBox width={110} height={36} borderRadius={18} />
      </View>

      {/* Your Groups List */}
      <View style={{ gap: 10 }}>
        <SkeletonBox width={100} height={14} borderRadius={6} />
        {Array.from({ length: 3 }).map((_, i) => (
          <View key={i} style={[styles.txCard, { backgroundColor: cardBg }, cardBorder]}>
            <View style={{ flex: 1, gap: 8 }}>
              <SkeletonBox width="55%" height={15} borderRadius={6} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <SkeletonBox width={22} height={22} borderRadius={11} />
                <SkeletonBox width={22} height={22} borderRadius={11} />
                <SkeletonBox width={64} height={11} borderRadius={5} />
              </View>
            </View>
            <SkeletonBox width={70} height={24} borderRadius={8} />
          </View>
        ))}
      </View>
    </View>
  );
};

export const AccountTabSkeleton: React.FC = () => {
  const { colors: c, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const cardBg = isDark ? c.midnightCard : c.surface;
  const cardBorder = { borderWidth: 1, borderColor: c.border };

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: isDark ? '#000000' : c.background,
        paddingTop: Math.max(insets.top, 14) + 12,
        paddingHorizontal: 16,
        gap: 18,
      }}
    >
      {/* Header */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ gap: 6 }}>
          <SkeletonBox width={80} height={10} borderRadius={5} />
          <SkeletonBox width={120} height={24} borderRadius={8} />
        </View>
        <SkeletonBox width={84} height={28} borderRadius={14} />
      </View>

      {/* Profile Card */}
      <View style={[styles.txCard, { backgroundColor: cardBg, padding: 18 }, cardBorder]}>
        <SkeletonBox width={58} height={58} borderRadius={29} />
        <View style={styles.txMiddle}>
          <SkeletonBox width="56%" height={16} borderRadius={6} />
          <SkeletonBox width="44%" height={12} borderRadius={5} />
        </View>
        <SkeletonBox width={34} height={34} borderRadius={17} />
      </View>

      {/* Settings Groups */}
      {Array.from({ length: 2 }).map((_, grpIdx) => (
        <View key={grpIdx} style={{ gap: 10 }}>
          <SkeletonBox width={90} height={13} borderRadius={5} />
          <View style={[styles.blockCard, { backgroundColor: cardBg, gap: 14 }, cardBorder]}>
            {Array.from({ length: 3 }).map((__, rowIdx) => (
              <View key={rowIdx} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <SkeletonBox width={36} height={36} borderRadius={18} />
                <View style={{ flex: 1, gap: 6 }}>
                  <SkeletonBox width="48%" height={13} borderRadius={6} />
                  <SkeletonBox width="68%" height={11} borderRadius={5} />
                </View>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
};

export const SessionsSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#0D0D0D' : '#FFFFFF';
  const cardBorder = isDark ? { borderWidth: 1, borderColor: '#1C1C1C' } : {};
  const rows = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={styles.section}>
      {rows.map((i) => (
        <View key={i} style={[styles.txCard, { backgroundColor: cardBg }, cardBorder]}>
          <SkeletonBox width={38} height={38} borderRadius={19} />
          <View style={styles.txMiddle}>
            <SkeletonBox width="52%" height={14} borderRadius={6} />
            <SkeletonBox width="68%" height={11} borderRadius={5} />
          </View>
          <SkeletonBox width={64} height={26} borderRadius={13} />
        </View>
      ))}
    </View>
  );
};

export const CompactListSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const rows = Array.from({ length: count }, (_, i) => i);
  return (
    <View style={{ gap: 10, paddingVertical: 6 }}>
      {rows.map((i) => (
        <View
          key={i}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }}
        >
          <SkeletonBox width={32} height={32} borderRadius={16} />
          <View style={{ flex: 1, gap: 6 }}>
            <SkeletonBox width="48%" height={13} borderRadius={6} />
            <SkeletonBox width="32%" height={10} borderRadius={5} />
          </View>
          <SkeletonBox width={54} height={24} borderRadius={12} />
        </View>
      ))}
    </View>
  );
};

export const LoadMoreSkeleton: React.FC<{ count?: number }> = ({ count = 2 }) => (
  <TrackerSkeleton count={count} />
);

const styles = StyleSheet.create({
  section: {
    gap: 10,
    paddingVertical: 6,
  },
  txCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
  },
  txMiddle: {
    flex: 1,
    gap: 7,
  },
  blockCard: {
    borderRadius: 20,
    padding: 16,
  },
});
