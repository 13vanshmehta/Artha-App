import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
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
        ? '#141418'
        : '#FFFFFF'
      : isDark
      ? '#222228'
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

export const TrackerSkeleton: React.FC = () => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#141418' : '#FFFFFF';
  return (
    <View style={styles.section}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={[styles.txCard, { backgroundColor: cardBg }]}>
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

export const HistorySkeleton: React.FC = () => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#141418' : '#FFFFFF';
  return (
    <View style={styles.section}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={[styles.txCard, { backgroundColor: cardBg }]}>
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

export const AccountsListSkeleton: React.FC = () => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#141418' : '#FFFFFF';
  return (
    <View style={styles.section}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[styles.txCard, { backgroundColor: cardBg }]}>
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
  const cardBg = isDark ? '#141418' : '#FFFFFF';
  return (
    <View style={{ gap: 14, paddingHorizontal: 16, paddingTop: 8 }}>
      <View style={[styles.blockCard, { backgroundColor: cardBg }]}>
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
      <View style={[styles.blockCard, { backgroundColor: cardBg }]}>
        <SkeletonBox width={120} height={14} borderRadius={7} />
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          <SkeletonBox width="48%" height={64} borderRadius={14} />
          <SkeletonBox width="48%" height={64} borderRadius={14} />
        </View>
      </View>
    </View>
  );
};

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
