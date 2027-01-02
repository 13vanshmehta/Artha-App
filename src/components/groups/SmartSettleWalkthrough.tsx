import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Animated,
  AccessibilityInfo,
} from 'react-native';
import { AppIcon } from '../icons/AppIcon';
import { useWalletTheme as useTheme } from '../../theme/useWalletTheme';
import { SmartSettleTransformationStep } from '../../api/smartSettleTypes';

interface SmartSettleWalkthroughProps {
  steps: SmartSettleTransformationStep[];
  activeStepIndex: number | null;
  onStepIndexChange: (index: number | null) => void;
}

export const SmartSettleWalkthrough: React.FC<SmartSettleWalkthroughProps> = ({
  steps,
  activeStepIndex,
  onStepIndexChange,
}) => {
  const { colors: c, isDark } = useTheme();
  const [isPlaying, setIsPlaying] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => setReduceMotion(Boolean(enabled)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (reduceMotion || activeStepIndex === null) {
      fadeAnim.setValue(1);
      return;
    }
    fadeAnim.setValue(0.35);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 240,
      useNativeDriver: true,
    }).start();
  }, [activeStepIndex, reduceMotion, fadeAnim]);

  useEffect(() => {
    if (!isPlaying || activeStepIndex === null) return;
    if (activeStepIndex >= steps.length - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      onStepIndexChange(activeStepIndex + 1);
    }, reduceMotion ? 2600 : 2200);
    return () => clearTimeout(timer);
  }, [isPlaying, activeStepIndex, steps.length, reduceMotion, onStepIndexChange]);

  if (steps.length === 0) return null;

  if (activeStepIndex === null) {
    return (
      <TouchableOpacity
        onPress={() => {
          onStepIndexChange(0);
          setIsPlaying(!reduceMotion);
        }}
        activeOpacity={0.85}
        style={{
          padding: 14,
          borderRadius: 16,
          backgroundColor: isDark ? c.midnightCard : c.surface,
          borderWidth: 1,
          borderColor: c.accent,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
        delayPressIn={0}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: isDark ? c.midnightSubtle : c.bluePale,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AppIcon name="Sparkles" size={17} color={c.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
              Walkthrough: How Smart Settle Works
            </Text>
            <Text style={{ fontSize: 12, color: c.textMuted }}>
              Step-by-step visual explanation ({steps.length} steps)
            </Text>
          </View>
        </View>
        <AppIcon name="ChevronRight" size={18} color={c.accent} />
      </TouchableOpacity>
    );
  }

  const currentStep = steps[activeStepIndex] ?? steps[0];

  return (
    <Animated.View
      style={{
        opacity: fadeAnim,
        padding: 14,
        borderRadius: 18,
        backgroundColor: isDark ? c.midnightCard : c.surface,
        borderWidth: 1,
        borderColor: c.accent,
        gap: 10,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 11, fontWeight: '800', color: c.accent, letterSpacing: 0.5 }}>
          STEP {activeStepIndex + 1} OF {steps.length}
        </Text>
        <TouchableOpacity
          onPress={() => {
            setIsPlaying(false);
            onStepIndexChange(null);
          }}
          delayPressIn={0}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: c.textMuted }}>Skip</Text>
        </TouchableOpacity>
      </View>

      <Text style={{ fontSize: 15, fontWeight: '800', color: c.textPrimary }}>
        {currentStep.title}
      </Text>
      <Text style={{ fontSize: 13, color: c.textMuted, lineHeight: 19 }}>
        {currentStep.description}
      </Text>

      {/* Progress Dots */}
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {steps.map((st, idx) => (
          <View
            key={st.stepNumber}
            style={{
              flex: 1,
              height: 4,
              borderRadius: 2,
              backgroundColor:
                idx <= activeStepIndex
                  ? c.accent
                  : isDark
                  ? c.midnightSubtle
                  : c.backgroundSecondary,
            }}
          />
        ))}
      </View>

      {/* Controls */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
        <TouchableOpacity
          onPress={() => {
            setIsPlaying(false);
            onStepIndexChange(Math.max(0, activeStepIndex - 1));
          }}
          disabled={activeStepIndex === 0}
          style={{
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderRadius: 10,
            backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
            opacity: activeStepIndex === 0 ? 0.4 : 1,
          }}
          delayPressIn={0}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: c.textPrimary }}>Prev</Text>
        </TouchableOpacity>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            onPress={() => {
              onStepIndexChange(0);
              setIsPlaying(true);
            }}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 10,
              backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
            }}
            delayPressIn={0}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.textPrimary }}>Replay</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setIsPlaying((p) => !p)}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 7,
              borderRadius: 10,
              backgroundColor: c.accent,
            }}
            delayPressIn={0}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.onAccent }}>
              {isPlaying ? 'Pause' : 'Play'}
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          onPress={() => {
            setIsPlaying(false);
            if (activeStepIndex >= steps.length - 1) {
              onStepIndexChange(null);
            } else {
              onStepIndexChange(activeStepIndex + 1);
            }
          }}
          style={{
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderRadius: 10,
            backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
          }}
          delayPressIn={0}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: c.textPrimary }}>
            {activeStepIndex >= steps.length - 1 ? 'Done' : 'Next'}
          </Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
};
