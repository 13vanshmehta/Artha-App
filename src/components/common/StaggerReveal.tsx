import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleProp, ViewStyle } from 'react-native';

const isTestEnv = () =>
  (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env
    ?.NODE_ENV === 'test';

interface StaggerRevealProps {
  /** Stagger index (e.g. row/card position). Automatically capped so long lists stay snappy. */
  index?: number;
  /** Delay step in ms between items. Defaults to 45ms. */
  stepMs?: number;
  /** Duration in ms. Defaults to 340ms. */
  durationMs?: number;
  /** Vertical slide distance in px. Defaults to 14px. */
  offsetY?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Lightweight, native-driver entrance reveal (fade + gentle upward slide)
 * inspired by the smooth staggered transaction rendering in the Zenith reference.
 */
export const StaggerReveal: React.FC<StaggerRevealProps> = ({
  index = 0,
  stepMs = 45,
  durationMs = 340,
  offsetY = 14,
  style,
  children,
}) => {
  const skipAnimation = isTestEnv() || index >= 8;
  const anim = useRef(new Animated.Value(skipAnimation ? 1 : 0)).current;

  useEffect(() => {
    if (skipAnimation) {
      anim.setValue(1);
      return;
    }
    const cappedDelay = index * stepMs;
    const animation = Animated.timing(anim, {
      toValue: 1,
      duration: durationMs,
      delay: cappedDelay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => {
      animation.stop();
    };
  }, [anim, index, stepMs, durationMs, skipAnimation]);

  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1],
  });

  return (
    <Animated.View style={[style, { opacity: anim, transform: [{ scale }] }]}>
      {children}
    </Animated.View>
  );
};
