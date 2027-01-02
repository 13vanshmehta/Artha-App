import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, LayoutChangeEvent, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Account } from '../../api/types';
import { useBalancesHidden } from '../../services/balancePrivacy';
import { accountCardTint, getSurfaces } from '../../theme/surfaces';
import { splitINR } from '../../utils/rupees';
import { SkeletonBox } from '../common/Skeleton';
import { AppIcon } from '../icons/AppIcon';
import { RollingAmount } from './RollingAmount';
import { MAX_CARDS, TUCKED_TILT, walletLayout } from './walletLayout';
import {
  CARD_INSET,
  CardArt,
  CardFace,
  POCKET_HEIGHT,
  POCKET_SHOULDER,
  WalletBack,
  WalletPocket,
} from './walletShapes';

const CARD_HEIGHT = 190;
const CARD_RADIUS = 22;
/** Lean of the picked card, in degrees. */
const FOCUS_TILT = 2.2;
/** How far the back of the wallet shows above the pocket. */
const backAbove = (cardCount: number) => (cardCount > 1 ? 62 : 40);
/** Where a card waits inside the pocket before it slides out. */
const INSIDE = -POCKET_SHOULDER;

const isJestEnv = () => (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env?.NODE_ENV === 'test';

const TYPE_LABELS: Record<string, string> = {
  CASH: 'Cash',
  BANK: 'Bank account',
  WALLET: 'Wallet',
  CREDIT_CARD: 'Credit card',
};

interface AccountWalletProps {
  totalBalance: number;
  accountCount: number;
  accounts: Account[];
  isDark: boolean;
  /** Changes each time Home is opened or refreshed: closes the wallet and replays the entrance. */
  replayKey: number;
  onManageAccounts?: () => void;
  onOpenAccountHistory?: (account: Account) => void;
  onAddExpense?: (accountId?: string) => void;
  onAddIncome?: (accountId?: string) => void;
  onPressMore?: () => void;
}

interface CardMotion {
  lift: Animated.Value;
  tilt: Animated.Value;
  face: Animated.Value;
}

const spring = (value: Animated.Value, toValue: number, bounce = 9, useNativeDriver = true) =>
  Animated.spring(value, { toValue, tension: 62, friction: bounce, useNativeDriver });

const WalletPill: React.FC<{
  label: string;
  icon: 'ArrowUpRight' | 'ArrowDownLeft';
  accessibilityLabel: string;
  onPress?: () => void;
}> = ({ label, icon, accessibilityLabel, onPress }) => (
  <TouchableOpacity
    style={styles.walletPill}
    activeOpacity={0.75}
    delayPressIn={0}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
  >
    <View style={styles.walletPillIcon}>
      <AppIcon name={icon} size={12} color="#FFFFFF" strokeWidth={2.4} />
    </View>
    <Text style={styles.walletPillText} numberOfLines={1}>
      {label}
    </Text>
  </TouchableOpacity>
);

/**
 * Leather wallet with one card per account. Only the eye opens and closes it, and its choice is saved:
 * - Hidden: the amounts are dots, and just a strip of each card's colour and pattern peeks out.
 * - Shown: every card shows its account and balance. Tapping a card lifts it out, and the
 *   pocket then shows (and records on) that account.
 */
export const AccountWallet: React.FC<AccountWalletProps> = ({
  totalBalance,
  accountCount,
  accounts,
  isDark,
  replayKey,
  onManageAccounts,
  onOpenAccountHistory,
  onAddExpense,
  onAddIncome,
  onPressMore,
}) => {
  const s = getSurfaces(isDark);
  const [width, setWidth] = useState(358);
  const [hidden, toggleHidden] = useBalancesHidden();
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const still = reduceMotion || isJestEnv();

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((on) => mounted && setReduceMotion(Boolean(on)))
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const cards = useMemo(() => accounts.slice(0, MAX_CARDS), [accounts]);
  const found = hidden ? -1 : cards.findIndex((a) => a.id === focusedId);
  const focusedIndex = found >= 0 ? found : null;
  const focused = focusedIndex === null ? null : cards[focusedIndex];
  const tucked = cards.length > 0 && hidden;
  const layout = useMemo(() => walletLayout(cards.length, focusedIndex, tucked), [cards.length, focusedIndex, tucked]);
  const tiltOf = (index: number) => (tucked ? TUCKED_TILT : index === focusedIndex ? FOCUS_TILT : 0);

  const rise = useRef(new Animated.Value(layout.rise)).current;
  /** Same spring as `rise`, for the height: layout can't be animated natively, movement can. */
  const riseLayout = useRef(new Animated.Value(layout.rise)).current;
  const lastRise = useRef(layout.rise);
  /** Fades in the account names and balances. */
  const reveal = useRef(new Animated.Value(0)).current;
  const motions = useRef(new Map<string, CardMotion>()).current;
  const motionFor = (id: string, index: number): CardMotion => {
    let motion = motions.get(id);
    if (!motion) {
      motion = {
        lift: new Animated.Value(still ? layout.lifts[index] : INSIDE),
        tilt: new Animated.Value(tiltOf(index)),
        face: new Animated.Value(0),
      };
      motions.set(id, motion);
    }
    return motion;
  };

  const lastReplay = useRef<number | null>(null);
  const cardKey = cards.map((c) => c.id).join('|');
  useEffect(() => {
    const entering = lastReplay.current !== replayKey;
    // Opening Home again puts a picked card back first; this runs again once it is.
    if (entering && focusedIndex !== null) {
      setFocusedId(null);
      return undefined;
    }
    lastReplay.current = replayKey;
    const live = cards.map((card) => motions.get(card.id)).filter((m): m is CardMotion => Boolean(m));

    if (still) {
      rise.setValue(layout.rise);
      riseLayout.setValue(layout.rise);
      lastRise.current = layout.rise;
      reveal.setValue(tucked ? 0 : 1);
      live.forEach((m, i) => {
        m.lift.setValue(layout.lifts[i]);
        m.tilt.setValue(tiltOf(i));
        m.face.setValue(i === focusedIndex ? 1 : 0);
      });
      return undefined;
    }

    if (entering) {
      reveal.setValue(0);
      live.forEach((m) => {
        m.lift.setValue(INSIDE);
        m.tilt.setValue(0);
      });
    }
    // Back card first, one after another. Cards that stay hidden move with the one covering them.
    const lifts: Animated.CompositeAnimation[] = [];
    live.forEach((m, i) => {
      const move = spring(m.lift, layout.lifts[i], entering ? 8 : 9);
      const covered = i > 0 && layout.lifts[i] === layout.lifts[i - 1];
      if (covered) lifts[0] = Animated.parallel([lifts[0], move]);
      else lifts.unshift(move);
    });
    const gap = entering ? 95 : 28;
    // A press can take over one card mid-way; the others must still finish.
    const independent = { stopTogether: false };
    // Skipped when the height stays the same, which is every normal visit to Home.
    const resize =
      lastRise.current === layout.rise
        ? []
        : [spring(rise, layout.rise, 11), spring(riseLayout, layout.rise, 11, false)];
    lastRise.current = layout.rise;
    let settled = resize.length === 0;
    const settle = setTimeout(() => {
      settled = true;
    }, 1500);
    const run = Animated.parallel(
      [
        ...resize,
        Animated.timing(reveal, { toValue: tucked ? 0 : 1, duration: 220, useNativeDriver: true }),
        ...lifts.map((lift, i) => Animated.sequence([Animated.delay(i * gap), lift])),
        ...live.map((m, i) => spring(m.tilt, tiltOf(i), 6)),
        ...live.map((m, i) =>
          Animated.timing(m.face, {
            toValue: i === focusedIndex ? 1 : 0,
            duration: i === focusedIndex ? 240 : 110,
            delay: i === focusedIndex ? 130 : 0,
            useNativeDriver: true,
          }),
        ),
      ],
      independent,
    );
    run.start();
    return () => {
      clearTimeout(settle);
      // Cut short: the next run has to finish the resize, even to the same height.
      if (!settled) lastRise.current = NaN;
      run.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardKey, focusedIndex, tucked, replayKey, still]);

  const handleLayout = (e: LayoutChangeEvent) => {
    const next = Math.round(e.nativeEvent.layout.width);
    if (next > 0 && next !== width) setWidth(next);
  };

  const nudge = useCallback(
    (index: number, up: boolean) => {
      const motion = motions.get(cards[index].id);
      if (!still && motion && focusedIndex !== index) spring(motion.lift, layout.lifts[index] + (up ? 7 : 0)).start();
    },
    [cards, focusedIndex, layout, motions, still],
  );

  const moneyHeld = accounts.reduce((sum, a) => sum + Math.max(0, a.balance), 0);
  const describeShare = (account: Account) => {
    const type = TYPE_LABELS[account.type] ?? 'Account';
    if (account.balance <= 0 || moneyHeld <= 0) return type;
    const percent = Math.round((account.balance / moneyHeld) * 100);
    return `${type} · ${percent < 1 ? 'under 1' : percent}% of your money`;
  };

  const count = accountCount > 0 ? accountCount : accounts.length;
  const toggleWallet = () => {
    if (cards.length === 0) onManageAccounts?.();
    else setFocusedId(focused ? null : cards[0].id);
  };
  const pressEye = () => {
    toggleHidden();
    setFocusedId(null);
  };

  return (
    <Animated.View onLayout={handleLayout} style={{ height: Animated.add(riseLayout, POCKET_HEIGHT) }}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.layer,
          styles.walletShadow,
          { transform: [{ translateY: Animated.subtract(rise, backAbove(cards.length)) }] },
        ]}
      >
        <WalletBack width={width} height={POCKET_HEIGHT + backAbove(cards.length) - 2} isDark={isDark} />
      </Animated.View>

      {/* Drawn back to front, so the first account is the nearest card. */}
      {cards
        .map((account, index) => ({ account, index }))
        .reverse()
        .map(({ account, index }) => {
          const motion = motionFor(account.id, index);
          const tint = accountCardTint(index);
          const isFocused = index === focusedIndex;
          const covered = focusedIndex === null && index > 0 && layout.lifts[index] === layout.lifts[index - 1];
          const amount = splitINR(account.balance);
          const chipColor = tint.ink === '#FFFFFF' ? 'rgba(255,255,255,0.24)' : 'rgba(23,24,26,0.1)';
          return (
            <Animated.View
              key={account.id}
              pointerEvents={covered || tucked ? 'none' : 'auto'}
              accessibilityElementsHidden={covered || tucked}
              importantForAccessibility={covered || tucked ? 'no-hide-descendants' : 'auto'}
              style={[
                styles.card,
                {
                  transform: [
                    { translateY: Animated.subtract(rise, motion.lift) },
                    { rotate: motion.tilt.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '1deg'] }) },
                  ],
                },
              ]}
            >
              <CardFace id={`walletCard${index}`} from={tint.from} to={tint.to} radius={CARD_RADIUS} />
              <View pointerEvents="none" style={styles.cardArt}>
                <CardArt
                  id={`walletArt${index}`}
                  width={width - CARD_INSET * 2}
                  height={CARD_HEIGHT}
                  radius={CARD_RADIUS}
                  front={index === 0}
                />
              </View>
              <View pointerEvents="none" style={styles.cardEdge} />
              {tucked ? null : (
                <Animated.View style={{ opacity: reveal }}>
                  <TouchableOpacity
                    style={styles.cardTop}
                    activeOpacity={0.85}
                    delayPressIn={0}
                    onPressIn={() => nudge(index, true)}
                    onPressOut={() => nudge(index, false)}
                    onPress={() => setFocusedId(isFocused ? null : account.id)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isFocused }}
                    accessibilityLabel={`${account.name}, ${amount.sign}₹${amount.whole}.${amount.fraction}`}
                    accessibilityHint={
                      isFocused ? 'Puts the card back in the wallet' : 'Lifts the card out of the wallet'
                    }
                  >
                    <Text style={[styles.cardName, { color: tint.ink }]} numberOfLines={1}>
                      {account.name}
                    </Text>
                    <Text style={[styles.cardBalance, { color: tint.ink }]} numberOfLines={1}>
                      {`${amount.sign}₹${amount.whole}`}
                      <Text style={styles.cardPaise}>.{amount.fraction}</Text>
                    </Text>
                  </TouchableOpacity>
                </Animated.View>
              )}
              <Animated.View style={{ opacity: motion.face }} pointerEvents={isFocused ? 'auto' : 'none'}>
                {isFocused ? (
                  <>
                    <Text style={[styles.cardMeta, { color: tint.ink }]} numberOfLines={1}>
                      {describeShare(account)}
                    </Text>
                    <View style={styles.cardActions}>
                      <TouchableOpacity
                        style={[styles.cardChip, { backgroundColor: chipColor }]}
                        activeOpacity={0.7}
                        onPress={() => onOpenAccountHistory?.(account)}
                        accessibilityRole="button"
                        accessibilityLabel={`See ${account.name} transactions`}
                      >
                        <AppIcon name="ReceiptText" size={15} color={tint.ink} />
                        <Text style={[styles.cardChipText, { color: tint.ink }]}>Transactions</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.cardChip, { backgroundColor: chipColor }]}
                        activeOpacity={0.7}
                        onPress={onManageAccounts}
                        accessibilityRole="button"
                        accessibilityLabel="Manage accounts"
                      >
                        <AppIcon name="SlidersHorizontal" size={15} color={tint.ink} />
                        <Text style={[styles.cardChipText, { color: tint.ink }]}>Manage</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : null}
              </Animated.View>
            </Animated.View>
          );
        })}

      {cards.length === 0 ? (
        <TouchableOpacity
          style={[styles.addAccountCard, { backgroundColor: s.card, borderColor: s.track }]}
          activeOpacity={0.8}
          onPress={onManageAccounts}
          accessibilityRole="button"
          accessibilityLabel="Add an account"
        >
          <AppIcon name="Plus" size={15} color={s.ink} strokeWidth={2.4} />
          <Text style={[styles.addAccountText, { color: s.ink }]}>Add cash, bank or wallet</Text>
        </TouchableOpacity>
      ) : null}

      <Animated.View style={[styles.layer, styles.pocket, { transform: [{ translateY: rise }] }]}>
        <WalletPocket width={width} isDark={isDark} />
        <View style={styles.pocketContent}>
          <View style={styles.pocketTop}>
            <View style={styles.pocketBalance}>
              <TouchableOpacity
                style={styles.pocketLabelRow}
                activeOpacity={0.7}
                hitSlop={{ top: 12, bottom: 8, left: 10, right: 10 }}
                onPress={toggleWallet}
                disabled={tucked}
                accessibilityRole={tucked ? 'text' : 'button'}
                accessibilityLabel={
                  focused ? 'Close card and show total balance' : tucked ? undefined : 'Show account details'
                }
              >
                <Text style={styles.pocketLabel} numberOfLines={1}>
                  {focused
                    ? focused.name
                    : count > 0
                    ? `Total Balance · ${count} ${count === 1 ? 'account' : 'accounts'}`
                    : 'Total Balance'}
                </Text>
                {tucked ? null : (
                  <AppIcon name={focused ? 'ChevronDown' : 'ChevronUp'} size={15} color="rgba(255,255,255,0.72)" />
                )}
              </TouchableOpacity>
              <RollingAmount
                value={focused ? focused.balance : totalBalance}
                hidden={hidden}
                animate={!still}
                style={styles.pocketAmount}
                paiseStyle={styles.pocketPaise}
              />
            </View>
            <TouchableOpacity
              style={styles.eyeButton}
              activeOpacity={0.7}
              onPress={pressEye}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={hidden ? 'Show balances and cards' : 'Hide balances and cards'}
            >
              <AppIcon name={hidden ? 'EyeOff' : 'Eye'} size={21} color="rgba(255,255,255,0.82)" />
            </TouchableOpacity>
          </View>

          <View style={styles.pocketActions}>
            <WalletPill
              label="Expense"
              icon="ArrowUpRight"
              accessibilityLabel={focused ? `Add expense from ${focused.name}` : 'Add expense'}
              onPress={() => onAddExpense?.(focused?.id)}
            />
            <WalletPill
              label="Income"
              icon="ArrowDownLeft"
              accessibilityLabel={focused ? `Add income to ${focused.name}` : 'Add income'}
              onPress={() => onAddIncome?.(focused?.id)}
            />
            <TouchableOpacity
              style={styles.moreButton}
              activeOpacity={0.75}
              delayPressIn={0}
              onPress={onPressMore}
              accessibilityRole="button"
              accessibilityLabel="More actions"
            >
              <Svg width={18} height={18} viewBox="0 0 18 18">
                {[5, 13].map((x) =>
                  [5, 13].map((y) => <Circle key={`${x}${y}`} cx={x} cy={y} r={2.3} fill="#FFFFFF" />),
                )}
              </Svg>
            </TouchableOpacity>
          </View>
        </View>
      </Animated.View>
    </Animated.View>
  );
};

/** Same wallet with blank cards while balances load. */
export const AccountWalletSkeleton: React.FC<{ isDark: boolean; accountCount: number }> = ({
  isDark,
  accountCount,
}) => {
  const s = getSurfaces(isDark);
  const [width, setWidth] = useState(358);
  const layout = walletLayout(Math.min(Math.max(accountCount, 1), 3), null, true);
  return (
    <View
      style={{ height: layout.rise + POCKET_HEIGHT }}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width) || 358)}
    >
      <View style={[styles.layer, { top: layout.rise - backAbove(layout.lifts.length) }]}>
        <WalletBack width={width} height={POCKET_HEIGHT + backAbove(layout.lifts.length) - 2} isDark={isDark} />
      </View>
      {layout.lifts
        .map((lift, i) => (
          <View
            key={lift}
            style={[
              styles.card,
              styles.cardTucked,
              { top: layout.rise - lift, backgroundColor: i % 2 ? s.track : s.hairline },
            ]}
          />
        ))
        .reverse()}
      <View style={[styles.layer, styles.pocket, { top: layout.rise }]}>
        <WalletPocket width={width} isDark={isDark} />
        <View style={styles.pocketContent}>
          <View style={styles.pocketBalance}>
            <SkeletonBox width={130} height={14} borderRadius={7} tone="onDark" />
            <SkeletonBox width={196} height={38} borderRadius={12} tone="onDark" style={styles.skeletonAmount} />
          </View>
          <View style={styles.pocketActions}>
            <View style={styles.walletPill} />
            <View style={styles.walletPill} />
            <View style={styles.moreButton} />
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0, top: 0 },
  walletShadow: {
    borderRadius: 34,
    backgroundColor: '#17181A',
    shadowColor: '#17181A',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.2,
    shadowRadius: 22,
  },
  card: {
    position: 'absolute',
    top: 0,
    left: CARD_INSET,
    right: CARD_INSET,
    height: CARD_HEIGHT,
    borderRadius: CARD_RADIUS,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.16,
    shadowRadius: 7,
  },
  cardTucked: { transform: [{ rotate: `${TUCKED_TILT}deg` }] },
  cardArt: { ...StyleSheet.absoluteFill },
  cardEdge: {
    ...StyleSheet.absoluteFill,
    borderRadius: CARD_RADIUS,
    borderWidth: 1.2,
    borderColor: 'rgba(255,255,255,0.34)',
  },
  cardTop: {
    height: 44,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardName: { flex: 1, fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  cardBalance: { fontSize: 18, fontWeight: '600', letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
  cardPaise: { opacity: 0.62 },
  cardMeta: { paddingHorizontal: 18, fontSize: 13.5, fontWeight: '500', opacity: 0.86 },
  cardActions: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 9 },
  cardChip: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  cardChipText: { fontSize: 14, fontWeight: '600' },
  addAccountCard: {
    position: 'absolute',
    left: CARD_INSET,
    right: CARD_INSET,
    top: 4,
    height: 90,
    borderRadius: CARD_RADIUS,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 7,
    paddingTop: 15,
  },
  addAccountText: { fontSize: 14, fontWeight: '600' },
  pocket: { height: POCKET_HEIGHT },
  pocketContent: {
    height: POCKET_HEIGHT,
    paddingHorizontal: 24,
    paddingTop: 36,
    paddingBottom: 24,
    justifyContent: 'space-between',
  },
  pocketTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  pocketBalance: { flex: 1 },
  pocketLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  pocketLabel: { flexShrink: 1, fontSize: 14, fontWeight: '500', color: 'rgba(255,255,255,0.76)' },
  pocketAmount: {
    marginTop: 4,
    fontSize: 42,
    lineHeight: 50,
    fontWeight: '700',
    letterSpacing: -1.2,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  pocketPaise: { color: 'rgba(255,255,255,0.5)' },
  skeletonAmount: { marginTop: 10 },
  eyeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -6, marginRight: -6 },
  pocketActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  walletPill: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
  },
  walletPillIcon: {
    width: 21,
    height: 21,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletPillText: { fontSize: 15.5, fontWeight: '600', color: '#FFFFFF' },
  moreButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
  },
});
