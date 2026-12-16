import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

const isTestEnv = () =>
  (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env
    ?.NODE_ENV === 'test';

interface TabTransitionViewProps {
  /** Incremented every time the user switches TO this tab. */
  visitCount: number;
  /** Skeleton component rendered briefly while the tab refreshes on revisit. */
  skeleton: React.ReactNode;
  backgroundColor: string;
  children: React.ReactNode;
}

/**
 * Keeps the screen mounted (preserving state/scroll) while replaying a smooth
 * fade + upward slide and showing a brief skeleton shimmer on every tab visit.
 */
export const TabTransitionView: React.FC<TabTransitionViewProps> = ({
  visitCount,
  skeleton,
  backgroundColor,
  children,
}) => {
  // Start at 0 so the FIRST visit (visitCount=1) also plays the skeleton & entrance animation
  const prevVisitRef = useRef(0);
  const [showSkeleton, setShowSkeleton] = useState(
    () => !isTestEnv() && visitCount > 0,
  );
  const contentAnim = useRef(new Animated.Value(isTestEnv() ? 1 : 0)).current;
  const skeletonOpacity = useRef(
    new Animated.Value(isTestEnv() ? 0 : visitCount > 0 ? 1 : 0),
  ).current;

  useEffect(() => {
    if (isTestEnv()) return;
    if (visitCount <= 0 || visitCount === prevVisitRef.current) return;
    prevVisitRef.current = visitCount;

    setShowSkeleton(true);
    skeletonOpacity.setValue(1);
    contentAnim.setValue(0);

    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      Animated.parallel([
        Animated.timing(skeletonOpacity, {
          toValue: 0,
          duration: 140,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(contentAnim, {
          toValue: 1,
          duration: 220,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(() => {
        if (active) setShowSkeleton(false);
      });
    }, 140);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [visitCount, contentAnim, skeletonOpacity]);

  const scale = contentAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.965, 1],
  });

  return (
    <View style={styles.root}>
      <Animated.View
        style={[
          styles.content,
          { opacity: contentAnim, transform: [{ scale }] },
        ]}
      >
        {children}
      </Animated.View>

      {showSkeleton && (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.skeletonOverlay,
            { backgroundColor, opacity: skeletonOpacity },
          ]}
        >
          {skeleton}
        </Animated.View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  skeletonOverlay: {
    zIndex: 10,
  },
});
