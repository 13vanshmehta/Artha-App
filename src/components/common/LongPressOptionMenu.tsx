import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Modal } from './Modal';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../../context/ThemeContext';
import { AppIcon, AppIconName } from '../icons/AppIcon';

export interface LongPressMenuItem {
  key: string;
  label: string;
  icon: AppIconName;
  variant?: 'primary' | 'default' | 'danger';
  onPress: () => void;
}

interface LongPressOptionMenuProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  items: LongPressMenuItem[];
  onClose: () => void;
}

export const LongPressOptionMenu: React.FC<LongPressOptionMenuProps> = ({
  visible,
  title,
  subtitle,
  items,
  onClose,
}) => {
  const { isDark } = useTheme();
  const styles = useMemo(() => createStyles(isDark), [isDark]);

  const scaleAnim = useRef(new Animated.Value(0.92)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      scaleAnim.setValue(0.92);
      opacityAnim.setValue(0);
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          damping: 20,
          stiffness: 260,
          mass: 0.75,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, scaleAnim, opacityAnim]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Animated.View
          style={[
            styles.cardOuter,
            {
              opacity: opacityAnim,
              transform: [{ scale: scaleAnim }],
            },
          ]}
        >
          <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
            {/* Subtle Liquid Glass Diagonal Sheen (softened in dark mode) */}
            <View pointerEvents="none" style={styles.glassSheenWrap}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id="lg-sheen" x1="0" y1="0" x2="1" y2="1">
                    <Stop
                      offset="0"
                      stopColor="#FFFFFF"
                      stopOpacity={isDark ? '0.05' : '0.6'}
                    />
                    <Stop
                      offset="0.45"
                      stopColor="#FFFFFF"
                      stopOpacity={isDark ? '0.01' : '0.1'}
                    />
                    <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill="url(#lg-sheen)" />
              </Svg>
            </View>

            {/* Header: Title + Subtitle */}
            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <Text style={styles.title} numberOfLines={1}>
                  {title}
                </Text>
                {Boolean(subtitle) && (
                  <Text style={styles.subtitle} numberOfLines={1}>
                    {subtitle}
                  </Text>
                )}
              </View>
              <TouchableOpacity
                onPress={onClose}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.closeBtn}
              >
                <AppIcon
                  name="X"
                  size={15}
                  color={isDark ? '#D4D4D8' : '#475569'}
                />
              </TouchableOpacity>
            </View>

            <View style={styles.divider} />

            {/* Flat Uniform Option Rows (No Sub-Option Tree) */}
            <View style={styles.optionsList}>
              {items.map((item) => {
                const isPrimary = item.variant === 'primary';
                const isDanger = item.variant === 'danger';
                return (
                  <TouchableOpacity
                    key={item.key}
                    style={[
                      styles.optionRow,
                      isPrimary && styles.optionRowPrimary,
                      isDanger && styles.optionRowDanger,
                    ]}
                    activeOpacity={0.82}
                    onPress={() => {
                      onClose();
                      item.onPress();
                    }}
                  >
                    <AppIcon
                      name={item.icon}
                      size={17}
                      color={
                        isPrimary
                          ? isDark
                            ? '#0F172A'
                            : '#FFFFFF'
                          : isDanger
                          ? '#EF4444'
                          : isDark
                          ? '#E4E4E7'
                          : '#1E293B'
                      }
                    />
                    <Text
                      style={[
                        styles.optionText,
                        isPrimary && styles.optionTextPrimary,
                        isDanger && { color: '#EF4444' },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
};

const createStyles = (isDark: boolean) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: isDark ? 'rgba(0, 0, 0, 0.56)' : 'rgba(15, 23, 42, 0.28)',
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 24,
    },
    cardOuter: {
      width: '100%',
      maxWidth: 334,
      borderRadius: 26,
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 18 },
      shadowOpacity: isDark ? 0.45 : 0.18,
      shadowRadius: 32,
      elevation: 18,
    },
    card: {
      width: '100%',
      backgroundColor: isDark
        ? 'rgba(22, 22, 26, 0.96)'
        : 'rgba(246, 248, 252, 0.92)',
      borderRadius: 26,
      padding: 16,
      overflow: 'hidden',
      borderWidth: 1,
      borderTopColor: isDark
        ? 'rgba(255, 255, 255, 0.12)'
        : 'rgba(255, 255, 255, 0.95)',
      borderLeftColor: isDark
        ? 'rgba(255, 255, 255, 0.08)'
        : 'rgba(255, 255, 255, 0.82)',
      borderRightColor: isDark
        ? 'rgba(255, 255, 255, 0.05)'
        : 'rgba(226, 232, 240, 0.85)',
      borderBottomColor: isDark
        ? 'rgba(255, 255, 255, 0.04)'
        : 'rgba(203, 213, 225, 0.85)',
    },
    glassSheenWrap: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 2,
      paddingBottom: 12,
    },
    headerIconWrap: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: isDark
        ? 'rgba(255, 255, 255, 0.1)'
        : 'rgba(255, 255, 255, 0.85)',
      borderWidth: 1,
      borderColor: isDark
        ? 'rgba(255, 255, 255, 0.16)'
        : 'rgba(255, 255, 255, 0.95)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      fontSize: 15.5,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      letterSpacing: -0.2,
    },
    subtitle: {
      fontSize: 12,
      color: isDark ? '#A1A1AA' : '#64748B',
      marginTop: 1,
    },
    closeBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: isDark
        ? 'rgba(255, 255, 255, 0.08)'
        : 'rgba(15, 23, 42, 0.06)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    divider: {
      height: 1,
      backgroundColor: isDark
        ? 'rgba(255, 255, 255, 0.1)'
        : 'rgba(15, 23, 42, 0.07)',
      marginBottom: 12,
    },
    optionsList: {
      gap: 8,
    },
    optionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      paddingHorizontal: 15,
      paddingVertical: 12.5,
      borderRadius: 18,
      backgroundColor: isDark
        ? 'rgba(255, 255, 255, 0.05)'
        : 'rgba(255, 255, 255, 0.82)',
      borderWidth: 1,
      borderColor: isDark
        ? 'rgba(255, 255, 255, 0.08)'
        : 'rgba(255, 255, 255, 0.95)',
    },
    optionRowPrimary: {
      backgroundColor: isDark ? '#FFFFFF' : '#111827',
      borderColor: isDark ? '#FFFFFF' : '#111827',
    },
    optionRowDanger: {
      backgroundColor: isDark
        ? 'rgba(239, 68, 68, 0.12)'
        : 'rgba(254, 226, 226, 0.78)',
      borderColor: isDark
        ? 'rgba(239, 68, 68, 0.2)'
        : 'rgba(252, 165, 165, 0.55)',
    },
    optionText: {
      fontSize: 14.5,
      fontWeight: '700',
      color: isDark ? '#F4F4F5' : '#1E293B',
    },
    optionTextPrimary: {
      color: isDark ? '#0F172A' : '#FFFFFF',
    },
  });
