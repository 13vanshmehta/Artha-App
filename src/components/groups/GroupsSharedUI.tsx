import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
} from 'react-native';
import { SkeletonBox } from '../common/Skeleton';
import { AppIcon, AppIconName } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { Palette } from '../../theme/colors';
import { BalanceDirection, GroupCategory } from '../../api/groupsTypes';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';

// ---------------------------------------------------------------------------
// Avatar
// ---------------------------------------------------------------------------

interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: number;
  isGuest?: boolean;
}

export const Avatar: React.FC<AvatarProps> = React.memo(({
  name,
  avatarUrl,
  size = 40,
  isGuest = false,
}) => {
  const { colors: c, isDark } = useTheme();
  const initials = useMemo(() => {
    const cleaned = (name || '?').replace(/\s*\(You\)\s*$/i, '').trim() || '?';
    const parts = cleaned.split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
  }, [name]);

  if (avatarUrl) {
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }}>
        <Image
          source={{ uri: avatarUrl }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
        />
      </View>
    );
  }

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: isGuest
          ? isDark
            ? 'rgba(245, 158, 11, 0.2)'
            : 'rgba(245, 158, 11, 0.14)'
          : isDark
          ? '#2B1F17'
          : '#EAF1FA',
        borderWidth: 1,
        borderColor: isGuest ? c.warning : isDark ? '#5C3B24' : '#CFE0F2',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityLabel={name}
    >
      <Text
        style={{
          color: isGuest ? c.warning : isDark ? '#FFB774' : '#031D44',
          fontSize: Math.max(11, Math.round(size * 0.36)),
          fontWeight: '700',
        }}
      >
        {initials}
      </Text>
    </View>
  );
});

// ---------------------------------------------------------------------------
// Group Category Metadata
// ---------------------------------------------------------------------------

export const GROUP_CATEGORY_META: Record<
  GroupCategory,
  { label: string; icon: AppIconName }
> = {
  [GroupCategory.TRIP]: { label: 'Trip', icon: 'Plane' },
  [GroupCategory.HOME]: { label: 'Home', icon: 'Home' },
  [GroupCategory.COUPLE]: { label: 'Couple', icon: 'Heart' },
  [GroupCategory.FRIENDS]: { label: 'Friends', icon: 'Users' },
  [GroupCategory.FAMILY]: { label: 'Family', icon: 'Users' },
  [GroupCategory.EVENT]: { label: 'Event', icon: 'Calendar' },
  [GroupCategory.OTHER]: { label: 'Other', icon: 'Tag' },
};

export const GroupCategoryBadge: React.FC<{ category: GroupCategory }> = React.memo(({ category }) => {
  const { colors: c, isDark } = useTheme();
  const meta = GROUP_CATEGORY_META[category] ?? GROUP_CATEGORY_META[GroupCategory.OTHER];

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
      }}
    >
      <AppIcon name={meta.icon} size={12} color={c.textMuted} />
      <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>{meta.label}</Text>
    </View>
  );
});

// ---------------------------------------------------------------------------
// Balance Pill / Text (never color-only)
// ---------------------------------------------------------------------------

export const BalanceSummaryText: React.FC<{
  amountMinor: string;
  currency: string;
  direction: BalanceDirection;
  compact?: boolean;
  variant?: 'default' | 'lentBorrowed';
}> = React.memo(({ amountMinor, currency, direction, compact = false, variant = 'default' }) => {
  const { colors: c, isDark } = useTheme();
  const sym = getCurrencySymbol(currency);
  const formatted = formatPaise(amountMinor.startsWith('-') ? amountMinor.slice(1) : amountMinor, {
    currencySymbol: sym,
  });

  if (direction === 'SETTLED') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <AppIcon name="CheckCircle2" size={14} color={c.textMuted} />
        <Text style={{ fontSize: compact ? 12 : 12.5, fontWeight: '600', color: c.textMuted }}>
          {variant === 'lentBorrowed' ? 'settled up' : 'Settled up'}
        </Text>
      </View>
    );
  }

  const isOwed = direction === 'YOU_ARE_OWED';
  const color = isOwed
    ? isDark
      ? '#6BDFB9'
      : '#059669'
    : isDark
      ? '#FB7185'
      : '#E11D48';
  const label =
    variant === 'lentBorrowed'
      ? isOwed
        ? 'you lent'
        : 'you borrowed'
      : isOwed
        ? "You'll get back"
        : 'You need to pay';

  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Text style={{ fontSize: 11, fontWeight: '600', color }}>{label}</Text>
      <Text style={{ fontSize: compact ? 14 : 15, fontWeight: '700', color }}>{formatted}</Text>
    </View>
  );
});

// ---------------------------------------------------------------------------
// Modal / Nested Screen Header
// ---------------------------------------------------------------------------

interface GroupsModalHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightElement?: React.ReactNode;
}

export const GroupsModalHeader: React.FC<GroupsModalHeaderProps> = ({
  title,
  onBack,
  rightElement,
}) => {
  const { colors: c, isDark } = useTheme();

  return (
    <View
      style={{
        paddingTop: 8,
        paddingBottom: 10,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: isDark ? '#000000' : '#FAFCFF',
      }}
    >
      <TouchableOpacity
        delayPressIn={0}
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel="Go back"
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: isDark ? '#000000' : 'rgba(111, 181, 238, 0.16)',
          borderWidth: 1,
          borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'transparent',
        }}
      >
        <AppIcon name="ChevronLeft" size={18} color={isDark ? '#FFFFFF' : c.navyPrimary} />
      </TouchableOpacity>
      <Text
        style={{
          flex: 1,
          textAlign: 'center',
          paddingHorizontal: 10,
          fontSize: 17,
          fontWeight: '800',
          color: isDark ? '#FFFFFF' : c.navyDeep,
          letterSpacing: -0.3,
        }}
        numberOfLines={1}
      >
        {title}
      </Text>
      {rightElement ? (
        <View style={{ minWidth: 36, alignItems: 'flex-end' }}>{rightElement}</View>
      ) : (
        <View style={{ width: 36 }} />
      )}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Empty / Error / Loading Cards
// ---------------------------------------------------------------------------

export const GroupsEmptyState: React.FC<{
  icon: AppIconName;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon, title, description, actionLabel, onAction }) => {
  const { colors: c, isDark } = useTheme();
  return (
    <View
      style={{
        padding: 24,
        borderRadius: 20,
        backgroundColor: isDark ? c.midnightCard : c.surface,
        borderWidth: 1,
        borderColor: c.border,
        alignItems: 'center',
        gap: 10,
      }}
    >
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: 24,
          backgroundColor: isDark ? c.midnightSubtle : c.bluePale,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <AppIcon name={icon} size={22} color={c.accent} />
      </View>
      <Text style={{ fontSize: 16, fontWeight: '700', color: c.textPrimary, textAlign: 'center' }}>
        {title}
      </Text>
      <Text style={{ fontSize: 13, color: c.textMuted, textAlign: 'center', lineHeight: 19 }}>
        {description}
      </Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          delayPressIn={0}
          onPress={onAction}
          activeOpacity={0.78}
          style={{
            marginTop: 6,
            paddingHorizontal: 18,
            paddingVertical: 10,
            borderRadius: 999,
            backgroundColor: isDark ? '#000000' : '#EDF3FA',
            borderWidth: 1,
            borderColor: isDark ? 'rgba(245, 138, 7, 0.4)' : '#CFE0F2',
            shadowColor: isDark ? '#000000' : c.navyPrimary,
            shadowOffset: { width: 0, height: 3 },
            shadowOpacity: isDark ? 0 : 0.1,
            shadowRadius: 8,
            elevation: isDark ? 0 : 2,
          }}
        >
          <Text
            style={{
              color: isDark ? '#F9AB55' : c.navyPrimary,
              fontWeight: '700',
              fontSize: 13.5,
            }}
          >
            {actionLabel}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

export const GroupsErrorState: React.FC<{
  message: string;
  onRetry: () => void;
}> = ({ message, onRetry }) => {
  const { colors: c, isDark } = useTheme();
  return (
    <View
      style={{
        padding: 20,
        borderRadius: 18,
        backgroundColor: isDark ? c.midnightCard : c.surface,
        borderWidth: 1,
        borderColor: c.negative,
        alignItems: 'center',
        gap: 10,
      }}
    >
      <AppIcon name="AlertTriangle" size={24} color={c.negative} />
      <Text style={{ fontSize: 14, color: c.textPrimary, textAlign: 'center', fontWeight: '600' }}>
        {message}
      </Text>
      <TouchableOpacity
        delayPressIn={0}
        onPress={onRetry}
        activeOpacity={0.78}
        style={{
          paddingHorizontal: 18,
          paddingVertical: 9,
          borderRadius: 999,
          backgroundColor: isDark ? '#000000' : '#EDF3FA',
          borderWidth: 1,
          borderColor: isDark ? 'rgba(245, 138, 7, 0.4)' : '#CFE0F2',
        }}
      >
        <Text
          style={{
            color: isDark ? '#F9AB55' : c.navyPrimary,
            fontWeight: '700',
            fontSize: 13.5,
          }}
        >
          Retry
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const SKELETON_TITLE_WIDTHS: Array<`${number}%`> = ['58%', '46%', '62%', '50%'];

export const GroupsSkeletonList: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const { isDark } = useTheme();
  const cardBg = isDark ? '#141416' : '#FFFFFF';
  const hairline = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(3,29,68,0.08)';
  return (
    <View
      style={{
        backgroundColor: cardBg,
        borderRadius: 23,
        borderWidth: 1,
        borderColor: isDark ? '#29292C' : '#DCE3F0',
        paddingHorizontal: 17,
        overflow: 'hidden',
      }}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={{
            paddingVertical: 14,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 11,
            ...(idx > 0
              ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }
              : {}),
          }}
        >
          <SkeletonBox width={42} height={42} borderRadius={13} />
          <View style={{ gap: 6, flex: 1 }}>
            <SkeletonBox
              width={SKELETON_TITLE_WIDTHS[idx % SKELETON_TITLE_WIDTHS.length]}
              height={15}
              borderRadius={6}
            />
            <SkeletonBox width="38%" height={11} borderRadius={5} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <SkeletonBox width={50} height={10} borderRadius={4} />
              <SkeletonBox width={58} height={15} borderRadius={5} />
            </View>
            <SkeletonBox width={8} height={13} borderRadius={3} />
          </View>
        </View>
      ))}
    </View>
  );
};

export type GroupsSkeletonVariant =
  | 'list'
  | 'profile'
  | 'groupDetail'
  | 'expenseDetail'
  | 'insights'
  | 'smartSettle';

export const GroupsLoadingBlock: React.FC<{
  label?: string;
  variant?: GroupsSkeletonVariant;
}> = ({ variant = 'list' }) => {
  const { colors: c, isDark } = useTheme();
  const cardStyle = {
    padding: 14,
    borderRadius: 18,
    backgroundColor: isDark ? c.midnightCard : c.surface,
    borderWidth: 1,
    borderColor: c.border,
  };

  if (variant === 'profile') {
    return (
      <View style={{ gap: 14, paddingTop: 4 }}>
        <SkeletonBox width={72} height={72} borderRadius={36} />
        <SkeletonBox width="48%" height={20} borderRadius={7} />
        <SkeletonBox width="30%" height={12} borderRadius={5} />
        <SkeletonBox width="64%" height={15} borderRadius={6} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <SkeletonBox width={92} height={36} borderRadius={18} />
          <SkeletonBox width={88} height={36} borderRadius={18} />
          <SkeletonBox width={110} height={36} borderRadius={18} />
        </View>
        <SkeletonBox width={110} height={12} borderRadius={5} style={{ marginTop: 6 }} />
        <GroupsSkeletonList count={3} />
      </View>
    );
  }

  if (variant === 'groupDetail') {
    return (
      <View style={{ gap: 12, paddingTop: 4 }}>
        <View style={[cardStyle, { gap: 10 }]}>
          <SkeletonBox width="42%" height={12} borderRadius={5} />
          <SkeletonBox width="55%" height={24} borderRadius={8} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <SkeletonBox width="48%" height={38} borderRadius={12} />
            <SkeletonBox width="48%" height={38} borderRadius={12} />
          </View>
        </View>
        <GroupsSkeletonList count={4} />
      </View>
    );
  }

  if (variant === 'expenseDetail') {
    return (
      <View style={{ gap: 12, paddingTop: 4 }}>
        <View style={[cardStyle, { gap: 10 }]}>
          <SkeletonBox width="35%" height={12} borderRadius={5} />
          <SkeletonBox width="50%" height={28} borderRadius={8} />
          <SkeletonBox width="65%" height={12} borderRadius={5} />
        </View>
        <View style={[cardStyle, { gap: 10 }]}>
          <SkeletonBox width="40%" height={13} borderRadius={5} />
          <SkeletonBox width="100%" height={36} borderRadius={10} />
          <SkeletonBox width="100%" height={36} borderRadius={10} />
        </View>
      </View>
    );
  }

  if (variant === 'insights') {
    return (
      <View style={{ gap: 12, paddingTop: 4 }}>
        <View style={[cardStyle, { gap: 10 }]}>
          <SkeletonBox width="45%" height={12} borderRadius={5} />
          <SkeletonBox width="55%" height={24} borderRadius={8} />
        </View>
        <View style={[cardStyle, { gap: 12 }]}>
          {Array.from({ length: 4 }).map((_, i) => (
            <View key={i} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <SkeletonBox width="36%" height={12} borderRadius={5} />
                <SkeletonBox width="20%" height={12} borderRadius={5} />
              </View>
              <SkeletonBox width="100%" height={8} borderRadius={4} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (variant === 'smartSettle') {
    return (
      <View style={{ gap: 12, paddingTop: 4 }}>
        <View style={[cardStyle, { gap: 10 }]}>
          <SkeletonBox width="50%" height={13} borderRadius={6} />
          <SkeletonBox width="72%" height={22} borderRadius={7} />
        </View>
        <GroupsSkeletonList count={3} />
      </View>
    );
  }

  return (
    <View style={{ paddingVertical: 8 }}>
      <GroupsSkeletonList count={4} />
    </View>
  );
};

export const makeSharedGroupStyles = (c: Palette, isDark: boolean) =>
  StyleSheet.create({
    modalContainer: {
      flex: 1,
      backgroundColor: isDark ? '#000000' : c.background,
    },
    card: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 24,
      padding: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#334155',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 18,
      elevation: isDark ? 0 : 4,
    },
    input: {
      backgroundColor: isDark ? '#000000' : 'rgba(241, 245, 249, 0.95)',
      borderWidth: 1,
      borderColor: isDark
        ? 'rgba(255, 255, 255, 0.2)'
        : 'rgba(255, 255, 255, 0.95)',
      borderRadius: 24,
      paddingHorizontal: 18,
      paddingVertical: 13,
      fontSize: 14.5,
      color: c.textPrimary,
      shadowColor: isDark ? '#000000' : '#64748B',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0 : 0.12,
      shadowRadius: 8,
      elevation: isDark ? 0 : 2,
    },
    primaryBtn: {
      backgroundColor: isDark ? '#000000' : '#EDF3FA',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(245, 138, 7, 0.4)' : '#CFE0F2',
      borderRadius: 999,
      paddingVertical: 13,
      paddingHorizontal: 20,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 8,
      shadowColor: isDark ? '#000000' : c.navyPrimary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 8,
      elevation: isDark ? 0 : 2,
    },
    primaryBtnText: {
      color: isDark ? '#F9AB55' : c.navyPrimary,
      fontWeight: '700',
      fontSize: 14,
    },
    secondaryBtn: {
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#DCE3F0',
      borderRadius: 999,
      paddingVertical: 13,
      paddingHorizontal: 18,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 6,
    },
    secondaryBtnText: {
      color: c.textPrimary,
      fontSize: 14,
      fontWeight: '600',
    },
    sectionTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginBottom: 8,
    },
  });
