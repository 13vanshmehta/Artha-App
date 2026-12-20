import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  Path,
  Stop,
} from 'react-native-svg';

export type LogoVariant = 'navy' | 'white';

interface LogoProps {
  size?: number;
  variant?: LogoVariant;
  /** Plays a smooth GPU-only entrance animation once on mount (used on splash/welcome). */
  animated?: boolean;
  /** Override the knockout-gap color; defaults to #F7F5FB on light, #000000 on dark */
  knockoutColor?: string;
}

/**
 * Artha Mobile Brand Mark: "New Ascending Arrow 'A' Logo"
 *
 * Uses static SVG layers animated strictly via GPU transforms/opacity
 * (`useNativeDriver: true`) instead of JS-driven `strokeDashoffset` so cold
 * start and splash transitions stay locked at 60/120 FPS.
 */
export const Logo: React.FC<LogoProps> = ({
  size = 155,
  variant = 'navy',
  animated = false,
  knockoutColor,
}) => {
  const isJest =
    typeof jest !== 'undefined' ||
    Boolean((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.JEST_WORKER_ID) ||
    Boolean((globalThis as Record<string, unknown>).jest);

  const shouldAnimate = animated && !isJest;
  const archAnim = useRef(new Animated.Value(shouldAnimate ? 0 : 1)).current;
  const shaftAnim = useRef(new Animated.Value(shouldAnimate ? 0 : 1)).current;
  const headAnim = useRef(new Animated.Value(shouldAnimate ? 0 : 1)).current;

  useEffect(() => {
    if (!shouldAnimate) return;

    const anim = Animated.parallel([
      Animated.timing(archAnim, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      // Fast, crisp flowing shaft draw (120 -> 440ms, 320ms total)
      Animated.sequence([
        Animated.delay(120),
        Animated.timing(shaftAnim, {
          toValue: 1,
          duration: 320,
          easing: Easing.bezier(0.22, 0.9, 0.32, 1),
          useNativeDriver: true,
        }),
      ]),
      // Arrowhead completes seamlessly right after shaft (400 -> 560ms, 160ms total)
      Animated.sequence([
        Animated.delay(400),
        Animated.timing(headAnim, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [shouldAnimate, archAnim, shaftAnim, headAnim]);

  const isDark = variant === 'white';
  const gapColor = knockoutColor ?? (isDark ? '#000000' : '#F7F5FB');

  const archScale = archAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
  });

  // Counter-translated clip-wipe window: outer shifts left->right, inner shifts equally right->left
  // so the SVG arrow stays pixel-locked while visibly drawing from tail to tip on the GPU.
  const shaftMaskX = shaftAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-size, 0],
  });
  const shaftCounterX = shaftAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [size, 0],
  });

  const headMaskX = headAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-size, 0],
  });
  const headCounterX = headAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [size, 0],
  });

  if (!shouldAnimate) {
    return (
      <View
        style={{
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Svg width={size} height={size} viewBox="0 0 240 240">
          <Defs>
            <LinearGradient id="blueGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor="#031D44" />
              <Stop offset="100%" stopColor="#084887" />
            </LinearGradient>
            <LinearGradient id="orangeGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor="#F58A07" />
              <Stop offset="100%" stopColor="#F9AB55" />
            </LinearGradient>
          </Defs>

          <Path
            d="M 52 196 L 100 54 C 108 32, 132 32, 140 54 L 188 196 L 148 196 L 120 106 L 92 196 Z"
            fill={isDark ? '#FFFFFF' : 'url(#blueGrad)'}
            strokeLinejoin="round"
          />
          <Path
            d="M 42 162 Q 115 152 186 92"
            fill="none"
            stroke={gapColor}
            strokeWidth={26}
            strokeLinecap="round"
          />
          <Path
            d="M 46 166 Q 115 156 184 94"
            fill="none"
            stroke="url(#orangeGrad)"
            strokeWidth={18}
            strokeLinecap="round"
          />
          <Path
            d="M 156 86 L 194 84 L 188 122"
            fill="none"
            stroke="url(#orangeGrad)"
            strokeWidth={18}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </View>
    );
  }

  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* Layer 1: Main 'A' arch + knockout gap (GPU fade + scale) */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: archAnim,
            transform: [{ scale: archScale }],
          },
        ]}
      >
        <Svg width={size} height={size} viewBox="0 0 240 240">
          <Defs>
            <LinearGradient id="blueGradAnim" x1="0%" y1="100%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor="#031D44" />
              <Stop offset="100%" stopColor="#084887" />
            </LinearGradient>
          </Defs>
          <Path
            d="M 52 196 L 100 54 C 108 32, 132 32, 140 54 L 188 196 L 148 196 L 120 106 L 92 196 Z"
            fill={isDark ? '#FFFFFF' : 'url(#blueGradAnim)'}
            strokeLinejoin="round"
          />
          <Path
            d="M 42 162 Q 115 152 186 92"
            fill="none"
            stroke={gapColor}
            strokeWidth={26}
            strokeLinecap="round"
          />
        </Svg>
      </Animated.View>

      {/* Layer 2: Orange arrow shaft — true flowing draw-in via GPU clip-wipe */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            overflow: 'hidden',
            transform: [{ translateX: shaftMaskX }],
          },
        ]}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              transform: [{ translateX: shaftCounterX }],
            },
          ]}
        >
          <Svg width={size} height={size} viewBox="0 0 240 240">
            <Defs>
              <LinearGradient id="orangeShaftGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                <Stop offset="0%" stopColor="#F58A07" />
                <Stop offset="100%" stopColor="#F9AB55" />
              </LinearGradient>
            </Defs>
            <Path
              d="M 46 166 Q 115 156 184 94"
              fill="none"
              stroke="url(#orangeShaftGrad)"
              strokeWidth={18}
              strokeLinecap="round"
            />
          </Svg>
        </Animated.View>
      </Animated.View>

      {/* Layer 3: Arrowhead — pure translateX clip-wipe (zero offscreen alpha pass) */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            overflow: 'hidden',
            transform: [{ translateX: headMaskX }],
          },
        ]}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              transform: [{ translateX: headCounterX }],
            },
          ]}
        >
          <Svg width={size} height={size} viewBox="0 0 240 240">
            <Defs>
              <LinearGradient id="orangeHeadGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                <Stop offset="0%" stopColor="#F58A07" />
                <Stop offset="100%" stopColor="#F9AB55" />
              </LinearGradient>
            </Defs>
            <Path
              d="M 156 86 L 194 84 L 188 122"
              fill="none"
              stroke="url(#orangeHeadGrad)"
              strokeWidth={18}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </Animated.View>
      </Animated.View>
    </View>
  );
};
