import React, { useEffect, useState } from 'react';
import { Image, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { getSurfaces } from '../../theme/surfaces';
import { AppIcon, AppIconName } from '../icons/AppIcon';

const SIZE = 48;

interface ScreenHeaderProps {
  title: string;
  /** Small line above the title. */
  eyebrow: string;
  /** Photo (or first letter) on the left. Only Home has it. */
  avatar?: { url?: string | null; name?: string | null; onPress?: () => void };
  /** Round buttons on the right. */
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** The top of every main screen. */
export const ScreenHeader: React.FC<ScreenHeaderProps> = ({ title, eyebrow, avatar, children, style }) => {
  const { isDark } = useTheme();
  const s = getSurfaces(isDark);
  const [photoFailed, setPhotoFailed] = useState(false);
  useEffect(() => setPhotoFailed(false), [avatar?.url]);

  return (
    <View style={[styles.row, style]}>
      {avatar ? (
        <TouchableOpacity
          style={[styles.avatar, { backgroundColor: s.control }]}
          delayPressIn={0}
          activeOpacity={0.85}
          onPress={avatar.onPress}
          disabled={!avatar.onPress}
          accessibilityRole="button"
          accessibilityLabel="Your profile"
          testID="header-avatar"
        >
          {avatar.url && !photoFailed ? (
            <Image
              source={{ uri: avatar.url }}
              style={styles.photo}
              resizeMode="cover"
              onError={() => setPhotoFailed(true)}
            />
          ) : (
            <Text style={[styles.letter, { color: s.ink }]}>
              {(avatar.name?.trim()[0] || 'A').toUpperCase()}
            </Text>
          )}
        </TouchableOpacity>
      ) : null}
      <View style={styles.text}>
        <Text style={[styles.eyebrow, { color: s.muted }]} numberOfLines={1}>
          {eyebrow}
        </Text>
        <Text style={[styles.title, { color: s.ink }]} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
      </View>
      <View style={styles.actions}>{children}</View>
    </View>
  );
};

interface HeaderButtonProps {
  icon: AppIconName;
  label: string;
  onPress: () => void;
  /** Words beside the icon, when the icon alone doesn't say what it opens. */
  text?: string;
  /** Slimmer, for a button with words. */
  small?: boolean;
  /** Filled: the screen's main action. */
  solid?: boolean;
  badge?: number;
  expanded?: boolean;
  /** After the words, e.g. the arrow of a button that opens a menu. */
  trailing?: React.ReactNode;
  ref?: React.Ref<React.ComponentRef<typeof TouchableOpacity>>;
}

export const HeaderButton: React.FC<HeaderButtonProps> = ({
  icon,
  label,
  onPress,
  text,
  small,
  solid,
  badge = 0,
  expanded,
  trailing,
  ref,
}) => {
  const { isDark } = useTheme();
  const s = getSurfaces(isDark);
  return (
    <TouchableOpacity
      ref={ref}
      style={[styles.button, text ? styles.buttonWithText : null, small ? styles.buttonSmall : null, { backgroundColor: solid ? s.solid : s.control }]}
      hitSlop={small ? 4 : undefined}
      delayPressIn={0}
      activeOpacity={0.75}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
    >
      <AppIcon name={icon} size={small ? 18 : 21} color={solid ? s.onSolid : s.ink} />
      {text ? (
        <Text style={[styles.buttonText, small ? styles.buttonTextSmall : null, { color: solid ? s.onSolid : s.ink }]} numberOfLines={1}>
          {text}
        </Text>
      ) : null}
      {trailing}
      {badge > 0 ? (
        <View style={[styles.badge, { borderColor: s.page }]}>
          <Text style={styles.badgeText}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50 },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photo: { width: 50, height: 50, borderRadius: 25 },
  letter: { fontSize: 20, fontWeight: '700' },
  text: { flex: 1, minWidth: 0 },
  eyebrow: { fontSize: 13.5 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.5 },
  actions: { flexDirection: 'row', gap: 8 },
  button: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  buttonWithText: { width: 'auto', flexDirection: 'row', gap: 8, paddingLeft: 15, paddingRight: 18 },
  buttonSmall: { height: 40, borderRadius: 20, gap: 6, paddingLeft: 12, paddingRight: 12 },
  buttonText: { fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  buttonTextSmall: { fontSize: 14 },
  badge: {
    position: 'absolute',
    top: -1,
    right: -1,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#D9392B',
    borderWidth: 2,
  },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: '700', color: '#FFFFFF' },
});
