import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { AppIcon, AppIconName } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { ConnectionStatus, FriendDetailView } from '../../api/groupsTypes';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { Avatar } from './GroupsSharedUI';

const AVATAR = 100;
const RING = AVATAR + 16;

interface FriendHeroProps {
  friend: FriendDetailView;
  expenseCount: number;
  onBack: () => void;
  /** Shown under the balance, only when they owe you. */
  onRemind: () => void;
  /** Add this friend to one of your groups. Only for connected friends. */
  onAddToGroup?: () => void;
  onSplit: () => void;
  onSettleUp: (amountMinor: string | undefined, currency: string) => void;
  /** Only for connected friends (chat needs a connection). */
  onMessage?: () => void;
  onAddFriend: () => void;
}

const abs = (minor: string) => (minor.startsWith('-') ? minor.slice(1) : minor);

/**
 * Top of the friend screen: centred photo with a gradient ring, name, three
 * numbers (shared groups, expenses, who owes whom), primary action (Split
 * expense), then Settle up and Message. Nothing scrolls sideways and nothing is
 * said twice.
 */
export const FriendHero: React.FC<FriendHeroProps> = ({
  friend,
  expenseCount,
  onBack,
  onRemind,
  onAddToGroup,
  onSplit,
  onSettleUp,
  onMessage,
  onAddFriend,
}) => {
  const { colors: c, isDark } = useTheme();
  const u = friend.user;
  const isFriend = u.connectionStatus === ConnectionStatus.CONNECTED;

  // Gentle fade-and-rise when the screen opens.
  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(appear, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [appear]);

  const nets = (friend.netAcrossAllByCurrency ?? []).filter((b) => b.direction !== 'SETTLED');
  const main = nets[0];
  const owedToMe = main?.direction === 'YOU_ARE_OWED';
  const currency = main?.currency ?? 'INR';
  const money = (minor: string, cur: string) => formatPaise(abs(minor), { currencySymbol: getCurrencySymbol(cur) });

  // Where the balance comes from, in a few words.
  const sources: string[] = [];
  if ((friend.directBalancesByCurrency ?? []).some((b) => b.direction !== 'SETTLED')) sources.push('direct expenses');
  for (const gb of friend.groupBalances ?? []) {
    if ((gb.balancesByCurrency ?? []).some((b) => b.direction !== 'SETTLED')) sources.push(gb.groupName);
  }
  const sourceLine = !sources.length
    ? null
    : sources.length <= 2
      ? `From ${sources.join(' and ')}`
      : `From ${sources[0]} and ${sources.length - 1} more`;

  const groupsCount = (friend.groupBalances ?? []).length;
  const stats: Array<{ value: string; label: string; color?: string }> = [
    { value: String(groupsCount), label: groupsCount === 1 ? 'Shared group' : 'Shared groups' },
    { value: String(expenseCount), label: expenseCount === 1 ? 'Expense' : 'Expenses' },
    main
      ? { value: money(main.netMinor, main.currency), label: owedToMe ? 'Owes you' : 'You owe', color: owedToMe ? c.positive : c.negative }
      : { value: 'Settled', label: 'Balance' },
  ];

  const glass = isDark ? 'rgba(255,255,255,0.07)' : '#FFFFFF';
  const glassBorder = isDark ? 'rgba(255,255,255,0.12)' : '#DCE3F0';
  const primaryBg = isDark ? '#FFFFFF' : '#031D44';
  const primaryText = isDark ? '#0F172A' : '#FFFFFF';
  const iconTint = isDark ? '#F9AB55' : '#084887';

  const round = (size: number) => ({
    width: size,
    height: size,
    borderRadius: size / 2,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: glass,
    borderWidth: 1,
    borderColor: glassBorder,
  });

  const settle = () => onSettleUp(main ? abs(main.netMinor) : undefined, currency);

  const primaryPill = (testID: string, icon: AppIconName, text: string, onPress: () => void, filled: boolean) => (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      activeOpacity={0.85}
      style={{
        flex: 1,
        height: 48,
        borderRadius: 24,
        flexDirection: 'row',
        gap: 7,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 10,
        backgroundColor: filled ? primaryBg : glass,
        borderWidth: filled ? 0 : 1,
        borderColor: filled ? 'transparent' : glassBorder,
      }}
      delayPressIn={0}
    >
      <AppIcon name={icon} size={17} color={filled ? primaryText : iconTint} strokeWidth={2.3} />
      <Text
        style={{ fontSize: 15, fontWeight: '700', color: filled ? primaryText : c.textPrimary }}
        numberOfLines={1}
      >
        {text}
      </Text>
    </TouchableOpacity>
  );

  const tile = (testID: string, icon: AppIconName, text: string, onPress: () => void, label?: string) => (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      activeOpacity={0.85}
      style={{ flex: 1, height: 50, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: glass, borderWidth: 1, borderColor: glassBorder }}
      delayPressIn={0}
    >
      <AppIcon name={icon} size={17} color={iconTint} />
      <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }}>{text}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 14 }}>
      {/* Soft glow: fades to nothing before every edge, so no visible box */}
      <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <RadialGradient id="friendGlowCool" cx="50%" cy="42%" r="50%">
            <Stop offset="0" stopColor={isDark ? '#3B4A5E' : '#D6E4F5'} stopOpacity={isDark ? 0.55 : 0.95} />
            <Stop offset="1" stopColor={isDark ? '#3B4A5E' : '#D6E4F5'} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="friendGlowWarm" cx="64%" cy="30%" r="28%">
            <Stop offset="0" stopColor={isDark ? '#F9AB55' : '#FBE3CC'} stopOpacity={isDark ? 0.12 : 0.7} />
            <Stop offset="1" stopColor={isDark ? '#F9AB55' : '#FBE3CC'} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#friendGlowCool)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#friendGlowWarm)" />
      </Svg>

      {/* Top bar */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <TouchableOpacity testID="friend-back" onPress={onBack} accessibilityRole="button" accessibilityLabel="Go back" style={round(48)} delayPressIn={0}>
          <AppIcon name="ChevronLeft" size={22} color={c.textPrimary} />
        </TouchableOpacity>
        <Text style={{ fontSize: 17, fontWeight: '700', color: c.textPrimary }}>Friend</Text>
        {isFriend && onAddToGroup ? (
          <TouchableOpacity
            testID="friend-add-to-group"
            onPress={onAddToGroup}
            accessibilityRole="button"
            accessibilityLabel={`Add ${u.displayName} to a group`}
            style={round(48)}
            delayPressIn={0}
          >
            <AppIcon name="Users" size={20} color={c.textPrimary} />
            <View
              style={{
                position: 'absolute',
                right: 6,
                bottom: 6,
                width: 17,
                height: 17,
                borderRadius: 9,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: primaryBg,
                borderWidth: 1.5,
                borderColor: isDark ? '#0B0B0D' : '#FFFFFF',
              }}
            >
              <AppIcon name="Plus" size={10} color={primaryText} strokeWidth={3} />
            </View>
          </TouchableOpacity>
        ) : (
          <View style={{ width: 48, height: 48 }} />
        )}
      </View>

      <Animated.View
        style={{
          alignItems: 'center',
          opacity: appear,
          transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
        }}
      >
        {/* Photo with a gradient ring */}
        <View style={{ width: RING, height: RING, marginTop: 10, alignItems: 'center', justifyContent: 'center' }}>
          <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width={RING} height={RING}>
            <Defs>
              <LinearGradient id="friendRing" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={isDark ? '#F9AB55' : '#084887'} />
                <Stop offset="1" stopColor={isDark ? '#7DD3FC' : '#7FB5EA'} />
              </LinearGradient>
            </Defs>
            <Circle cx={RING / 2} cy={RING / 2} r={RING / 2 - 2} stroke="url(#friendRing)" strokeWidth={2.5} fill="none" />
          </Svg>
          <Avatar name={u.displayName} avatarUrl={u.avatarUrl} size={AVATAR} />
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 14, paddingHorizontal: 24 }}>
          <Text style={{ fontSize: 24, fontWeight: '800', color: c.textPrimary, letterSpacing: -0.4, flexShrink: 1 }} numberOfLines={1}>
            {u.displayName}
          </Text>
          {isFriend ? <AppIcon name="BadgeCheck" size={20} color={iconTint} /> : null}
        </View>
        {u.username ? <Text style={{ fontSize: 15, color: c.textSecondary, marginTop: 2 }}>@{u.username}</Text> : null}

        {/* Three numbers */}
        <View style={{ flexDirection: 'row', alignSelf: 'stretch', marginTop: 20 }}>
          {stats.map((st, i) => (
            <View
              key={st.label}
              style={{ flex: 1, alignItems: 'center', gap: 3, borderLeftWidth: i === 0 ? 0 : StyleSheet.hairlineWidth, borderLeftColor: glassBorder }}
            >
              <Text style={{ fontSize: 20, fontWeight: '800', color: st.color ?? c.textPrimary }} numberOfLines={1} adjustsFontSizeToFit>
                {st.value}
              </Text>
              <Text style={{ fontSize: 13, color: c.textSecondary }}>{st.label}</Text>
            </View>
          ))}
        </View>
        {sourceLine ? (
          <Text style={{ fontSize: 13, color: c.textMuted, marginTop: 10 }} numberOfLines={1}>
            {sourceLine}
          </Text>
        ) : null}
        {owedToMe ? (
          <TouchableOpacity
            testID="friend-remind"
            onPress={onRemind}
            accessibilityRole="button"
            accessibilityLabel={`Remind ${u.displayName} to pay`}
            activeOpacity={0.8}
            style={{
              marginTop: 10,
              height: 34,
              paddingHorizontal: 14,
              borderRadius: 17,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: isDark ? 'rgba(74,222,128,0.10)' : '#ECFDF3',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(74,222,128,0.28)' : '#BBF7D0',
            }}
            delayPressIn={0}
          >
            <AppIcon name="Bell" size={14} color={c.positive} />
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: c.positive }}>Send a reminder</Text>
          </TouchableOpacity>
        ) : null}

        {/* Main action */}
        {isFriend ? (
          <View style={{ flexDirection: 'row', alignSelf: 'stretch', gap: 10, marginTop: 18 }}>
            {primaryPill('friend-primary-action', 'Plus', 'Split expense', onSplit, true)}
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignSelf: 'stretch', marginTop: 18 }}>
            {u.connectionStatus === ConnectionStatus.REQUEST_SENT ? (
              <View style={{ flex: 1, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: glass, borderWidth: 1, borderColor: glassBorder }}>
                <Text style={{ fontSize: 15.5, fontWeight: '700', color: c.textSecondary }}>Request sent</Text>
              </View>
            ) : (
              primaryPill('friend-primary-action', 'UserPlus', 'Add Friend', onAddFriend, true)
            )}
          </View>
        )}

        {/* Then settle up and chat */}
        <View style={{ flexDirection: 'row', alignSelf: 'stretch', gap: 10, marginTop: 10 }}>
          {tile('friend-action-settle', 'Check', 'Settle up', settle)}
          {isFriend && onMessage
            ? tile('friend-message', 'MessageSquare', 'Message', onMessage, `Message ${u.displayName}`)
            : null}
        </View>
      </Animated.View>
    </View>
  );
};
