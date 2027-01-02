import React from 'react';
import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { getSurfaces } from '../../theme/surfaces';
import { AppIcon } from '../icons/AppIcon';

interface DateNavBarProps {
  isDark: boolean;
  label: string;
  /** What one step is, for screen readers: "day", "week", "month" or "year". */
  unit: string;
  canGoPrev: boolean;
  canGoNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onOpenCalendar: () => void;
  style?: StyleProp<ViewStyle>;
}

/** The short calendar pill: previous, the chosen dates (opens the calendar), next. */
export const DateNavBar: React.FC<DateNavBarProps> = ({
  isDark,
  label,
  unit,
  canGoPrev,
  canGoNext,
  onPrev,
  onNext,
  onOpenCalendar,
  style,
}) => {
  const s = getSurfaces(isDark);
  const arrow = (name: 'ChevronLeft' | 'ChevronRight', enabled: boolean, onPress: () => void, hint: string) => (
    <TouchableOpacity
      style={[styles.arrow, { backgroundColor: s.panel }, !enabled && styles.arrowDisabled]}
      onPress={onPress}
      disabled={!enabled}
      activeOpacity={0.7}
      delayPressIn={0}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={hint}
    >
      <AppIcon name={name} size={18} color={enabled ? s.ink : s.muted} />
    </TouchableOpacity>
  );
  return (
    <View style={[styles.bar, { backgroundColor: s.control }, style]}>
      {arrow('ChevronLeft', canGoPrev, onPrev, `Previous ${unit}`)}
      <TouchableOpacity
        style={styles.center}
        onPress={onOpenCalendar}
        activeOpacity={0.75}
        delayPressIn={0}
        accessibilityRole="button"
        accessibilityLabel={`Choose ${unit} from calendar, ${label}`}
      >
        <AppIcon name="Calendar" size={15} color={s.ink} />
        <Text style={[styles.text, { color: s.ink }]} numberOfLines={1}>
          {label}
        </Text>
        <AppIcon name="ChevronDown" size={14} color={s.muted} />
      </TouchableOpacity>
      {arrow('ChevronRight', canGoNext, onNext, `Next ${unit}`)}
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    maxWidth: '100%',
    gap: 4,
    height: 48,
    borderRadius: 24,
    paddingHorizontal: 5,
    marginBottom: 16,
  },
  arrow: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  arrowDisabled: { opacity: 0.4 },
  center: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
    gap: 7,
    height: 42,
    paddingHorizontal: 8,
  },
  text: { fontSize: 15, fontWeight: '600' },
});
