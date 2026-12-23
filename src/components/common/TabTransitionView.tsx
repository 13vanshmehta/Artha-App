import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

const isTestEnv = () =>
  (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env
    ?.NODE_ENV === 'test';

interface TabTransitionViewProps {
  /** Incremented every time the user switches TO this tab. */
  visitCount: number;
  /** Skeleton component kept for compatibility; screens render their own skeletons when empty. */
  skeleton: React.ReactNode;
  backgroundColor: string;
  /** When true, skips the initial overlay so the screen renders immediately without a double skeleton. */
  skipInitialSkeleton?: boolean;
  children: React.ReactNode;
}

/**
 * Keeps the screen mounted (preserving state/scroll) and runs a snappy
 * GPU-only fade-in on tab revisits — never hiding already-loaded content
 * behind a blocking skeleton overlay.
 */
export const TabTransitionView: React.FC<TabTransitionViewProps> = ({
  visitCount,
  children,
}) => {
  const prevVisitRef = useRef(visitCount);
  const contentAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (isTestEnv()) return;
    if (visitCount <= 0 || visitCount === prevVisitRef.current) return;
    prevVisitRef.current = visitCount;

    contentAnim.setValue(0.95);
    Animated.timing(contentAnim, {
      toValue: 1,
      duration: 130,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visitCount, contentAnim]);

  const scale = contentAnim.interpolate({
    inputRange: [0.95, 1],
    outputRange: [0.994, 1],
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
