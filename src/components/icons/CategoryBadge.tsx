import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from './AppIcon';
import { getCategoryIcon, quietIconColors } from './categoryIcons';

interface CategoryBadgeProps {
  category: string | null | undefined;
  isDark: boolean;
  size?: number;
  /** Circle colour to use instead of the category's own, e.g. to match a chart. */
  color?: string;
  /** Outline symbol on a quiet circle instead of the category's colour. */
  quiet?: boolean;
}

/** A solid round icon for a category. */
export const CategoryBadge: React.FC<CategoryBadgeProps> = ({ category, isDark, size = 50, color, quiet }) => {
  const icon = getCategoryIcon(category, isDark);
  if (quiet) {
    const { background, ink } = quietIconColors(isDark);
    return (
      <View style={[styles.circle, circle(size), { backgroundColor: background }]}>
        <AppIcon name={icon.name} size={Math.round(size * 0.46)} color={ink} strokeWidth={1.8} />
      </View>
    );
  }
  return (
    <View style={[styles.circle, circle(size), { backgroundColor: color ?? icon.background }]}>
      <AppIcon
        name={icon.name}
        size={Math.round(size * 0.48)}
        color={color ? '#17181A' : icon.ink}
        fill={color ? 'none' : icon.fill}
        strokeWidth={2.1}
      />
    </View>
  );
};

/** A quiet round icon with a person's or shop's initials. */
export const InitialsBadge: React.FC<{ initials: string; isDark: boolean; size?: number }> = ({
  initials,
  isDark,
  size = 50,
}) => {
  const { background, ink } = quietIconColors(isDark);
  return (
    <View style={[styles.circle, circle(size), { backgroundColor: background }]}>
      <Text style={[styles.initials, { color: ink, fontSize: Math.round(size * 0.34) }]} allowFontScaling={false}>
        {initials}
      </Text>
    </View>
  );
};

const circle = (size: number) => ({ width: size, height: size, borderRadius: size / 2 });

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  initials: { fontWeight: '600', letterSpacing: 0.2 },
});
