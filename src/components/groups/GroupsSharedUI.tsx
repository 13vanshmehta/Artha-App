import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
} from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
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
// Default Group Banner & Icon (cohesive warm editorial palettes, no flat blue)
// ---------------------------------------------------------------------------

interface GroupCategoryVisual {
  darkBaseStart: string;
  darkBaseEnd: string;
  darkGlow: string;
  darkAccent: string;
  darkTileStart: string;
  darkTileEnd: string;
  darkTileBorder: string;
  lightBaseStart: string;
  lightBaseEnd: string;
  lightGlow: string;
  lightAccent: string;
  lightTileStart: string;
  lightTileEnd: string;
  lightTileBorder: string;
}

const GROUP_CATEGORY_VISUALS: Record<GroupCategory, GroupCategoryVisual> = {
  [GroupCategory.TRIP]: {
    darkBaseStart: '#231A14',
    darkBaseEnd: '#141416',
    darkGlow: '#7C3A16',
    darkAccent: '#FDBA74',
    darkTileStart: '#3A2316',
    darkTileEnd: '#231610',
    darkTileBorder: 'rgba(253, 186, 116, 0.28)',
    lightBaseStart: '#FFFDF9',
    lightBaseEnd: '#FAF4EC',
    lightGlow: '#FED7AA',
    lightAccent: '#C2410C',
    lightTileStart: '#FFF1E3',
    lightTileEnd: '#FDE4C8',
    lightTileBorder: 'rgba(194, 65, 12, 0.16)',
  },
  [GroupCategory.HOME]: {
    darkBaseStart: '#141F1C',
    darkBaseEnd: '#141416',
    darkGlow: '#17594A',
    darkAccent: '#6EE7B7',
    darkTileStart: '#163029',
    darkTileEnd: '#111F1C',
    darkTileBorder: 'rgba(110, 231, 183, 0.25)',
    lightBaseStart: '#FCFFFE',
    lightBaseEnd: '#F1F8F5',
    lightGlow: '#A7F3D0',
    lightAccent: '#0F766E',
    lightTileStart: '#E6F7F1',
    lightTileEnd: '#D1EFE5',
    lightTileBorder: 'rgba(15, 118, 110, 0.16)',
  },
  [GroupCategory.COUPLE]: {
    darkBaseStart: '#24151A',
    darkBaseEnd: '#141416',
    darkGlow: '#7A233A',
    darkAccent: '#FDA4AF',
    darkTileStart: '#3A1A25',
    darkTileEnd: '#241219',
    darkTileBorder: 'rgba(253, 164, 175, 0.26)',
    lightBaseStart: '#FFFCFD',
    lightBaseEnd: '#FDF2F4',
    lightGlow: '#FECDD3',
    lightAccent: '#BE123C',
    lightTileStart: '#FFE9EE',
    lightTileEnd: '#FDD5DE',
    lightTileBorder: 'rgba(190, 18, 60, 0.16)',
  },
  [GroupCategory.FRIENDS]: {
    darkBaseStart: '#211A14',
    darkBaseEnd: '#141416',
    darkGlow: '#6E3C16',
    darkAccent: '#FF9D43',
    darkTileStart: '#352315',
    darkTileEnd: '#221710',
    darkTileBorder: 'rgba(255, 157, 67, 0.28)',
    lightBaseStart: '#FFFEFC',
    lightBaseEnd: '#FBF5EC',
    lightGlow: '#FFE4C2',
    lightAccent: '#B45309',
    lightTileStart: '#FFF1DE',
    lightTileEnd: '#FBE2C2',
    lightTileBorder: 'rgba(180, 83, 9, 0.16)',
  },
  [GroupCategory.FAMILY]: {
    darkBaseStart: '#211D13',
    darkBaseEnd: '#141416',
    darkGlow: '#6B4C14',
    darkAccent: '#FCD34D',
    darkTileStart: '#332A14',
    darkTileEnd: '#201B10',
    darkTileBorder: 'rgba(252, 211, 77, 0.26)',
    lightBaseStart: '#FFFEFA',
    lightBaseEnd: '#FAF6E9',
    lightGlow: '#FDE68A',
    lightAccent: '#A16207',
    lightTileStart: '#FEF5D6',
    lightTileEnd: '#FBE9B4',
    lightTileBorder: 'rgba(161, 98, 7, 0.16)',
  },
  [GroupCategory.EVENT]: {
    darkBaseStart: '#1D1824',
    darkBaseEnd: '#141416',
    darkGlow: '#4C2875',
    darkAccent: '#C4B5FD',
    darkTileStart: '#2B1E3D',
    darkTileEnd: '#1B1526',
    darkTileBorder: 'rgba(196, 181, 253, 0.26)',
    lightBaseStart: '#FDFCFF',
    lightBaseEnd: '#F6F3FC',
    lightGlow: '#DDD6FE',
    lightAccent: '#6D28D9',
    lightTileStart: '#F0EBFE',
    lightTileEnd: '#E3DAFC',
    lightTileBorder: 'rgba(109, 40, 217, 0.15)',
  },
  [GroupCategory.OTHER]: {
    darkBaseStart: '#1C1C1F',
    darkBaseEnd: '#141416',
    darkGlow: '#3F3A36',
    darkAccent: '#D6D3D1',
    darkTileStart: '#292725',
    darkTileEnd: '#1D1B1A',
    darkTileBorder: 'rgba(214, 211, 209, 0.22)',
    lightBaseStart: '#FFFFFF',
    lightBaseEnd: '#F6F5F2',
    lightGlow: '#E7E5E4',
    lightAccent: '#57534E',
    lightTileStart: '#F2F0EC',
    lightTileEnd: '#E7E4DE',
    lightTileBorder: 'rgba(87, 83, 78, 0.15)',
  },
};

export function getGroupCategoryVisual(category: GroupCategory): GroupCategoryVisual {
  return GROUP_CATEGORY_VISUALS[category] ?? GROUP_CATEGORY_VISUALS[GroupCategory.OTHER];
}

export const GroupDefaultBanner: React.FC<{ category: GroupCategory }> = React.memo(
  ({ category }) => {
    const { isDark } = useTheme();
    const v = getGroupCategoryVisual(category);
    const idSuffix = `${category}_${isDark ? 'd' : 'l'}`;
    const ringColor = isDark ? v.darkAccent : v.lightAccent;

    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      >
        <Svg
          style={StyleSheet.absoluteFill}
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          viewBox="0 0 360 180"
        >
          <Defs>
            <LinearGradient id={`grpBannerBase_${idSuffix}`} x1="0" y1="0" x2="0.2" y2="1">
              <Stop offset="0" stopColor={isDark ? v.darkBaseStart : v.lightBaseStart} stopOpacity="1" />
              <Stop offset="1" stopColor={isDark ? v.darkBaseEnd : v.lightBaseEnd} stopOpacity="1" />
            </LinearGradient>
            <RadialGradient
              id={`grpBannerGlow_${idSuffix}`}
              cx="320"
              cy="12"
              r="210"
              fx="320"
              fy="12"
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0" stopColor={isDark ? v.darkGlow : v.lightGlow} stopOpacity={isDark ? '0.68' : '0.72'} />
              <Stop offset="1" stopColor={isDark ? v.darkBaseStart : v.lightBaseStart} stopOpacity="0" />
            </RadialGradient>
            <RadialGradient
              id={`grpBannerSoft_${idSuffix}`}
              cx="28"
              cy="170"
              r="140"
              fx="28"
              fy="170"
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0" stopColor={isDark ? v.darkGlow : v.lightGlow} stopOpacity={isDark ? '0.28' : '0.32'} />
              <Stop offset="1" stopColor={isDark ? v.darkBaseEnd : v.lightBaseEnd} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="360" height="180" fill={`url(#grpBannerBase_${idSuffix})`} />
          <Rect x="0" y="0" width="360" height="180" fill={`url(#grpBannerGlow_${idSuffix})`} />
          <Rect x="0" y="0" width="360" height="180" fill={`url(#grpBannerSoft_${idSuffix})`} />
          <Circle
            cx="326"
            cy="18"
            r="62"
            fill="none"
            stroke={ringColor}
            strokeWidth="1"
            strokeOpacity={isDark ? '0.13' : '0.14'}
          />
          <Circle
            cx="326"
            cy="18"
            r="104"
            fill="none"
            stroke={ringColor}
            strokeWidth="1"
            strokeOpacity={isDark ? '0.08' : '0.09'}
          />
          <Circle
            cx="326"
            cy="18"
            r="146"
            fill="none"
            stroke={ringColor}
            strokeWidth="1"
            strokeOpacity={isDark ? '0.045' : '0.05'}
          />
        </Svg>
      </View>
    );
  },
);

export const GroupDefaultIcon: React.FC<{
  category: GroupCategory;
  size?: number;
  borderRadius?: number;
  iconSize?: number;
  bordered?: boolean;
}> = React.memo(({ category, size = 42, borderRadius = 13, iconSize, bordered = true }) => {
  const { isDark } = useTheme();
  const meta = GROUP_CATEGORY_META[category] ?? GROUP_CATEGORY_META[GroupCategory.OTHER];
  const v = getGroupCategoryVisual(category);
  const gradId = `grpTile_${category}_${isDark ? 'd' : 'l'}_${size}`;
  const computedIconSize = iconSize ?? Math.round(size * 0.45);

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: bordered ? 1 : 0,
        borderColor: isDark ? v.darkTileBorder : v.lightTileBorder,
      }}
    >
      <Svg
        style={StyleSheet.absoluteFill}
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        viewBox="0 0 100 100"
      >
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={isDark ? v.darkTileStart : v.lightTileStart} stopOpacity="1" />
            <Stop offset="1" stopColor={isDark ? v.darkTileEnd : v.lightTileEnd} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradId})`} />
      </Svg>
      <AppIcon
        name={meta.icon}
        size={computedIconSize}
        color={isDark ? v.darkAccent : v.lightAccent}
      />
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
          borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : 'transparent',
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
  const borderColor = isDark ? '#29292C' : '#DCE3F0';
  return (
    <View style={{ gap: 10 }}>
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={{
            backgroundColor: cardBg,
            borderRadius: 18,
            borderWidth: 1,
            borderColor,
            paddingHorizontal: 14,
            paddingVertical: 13,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 11,
          }}
        >
          <SkeletonBox width={42} height={42} borderRadius={13} />
          <View style={{ gap: 6, flex: 1 }}>
            <SkeletonBox
              width={SKELETON_TITLE_WIDTHS[idx % SKELETON_TITLE_WIDTHS.length]}
              height={15}
              borderRadius={6}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {[0, 1, 2].map((avatarIdx) => (
                <View
                  key={avatarIdx}
                  style={{
                    marginLeft: avatarIdx === 0 ? 0 : -7,
                    borderRadius: 12,
                    borderWidth: 1.5,
                    borderColor: cardBg,
                  }}
                >
                  <SkeletonBox width={19} height={19} borderRadius={9.5} />
                </View>
              ))}
            </View>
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
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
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
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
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
