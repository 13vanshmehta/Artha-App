/**
 * Smart Settle v2 insight components: strategy choice, optimality proof,
 * "your part" summary, relationship chips, per-group bookings and zero-cash
 * netting. All tolerate plans saved by v1 (missing v2 fields → hidden).
 */
import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { AppIcon } from '../icons/AppIcon';
import { useWalletTheme as useTheme } from '../../theme/useWalletTheme';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import {
  SmartSettleBookingLeg,
  SmartSettleEdge,
  SmartSettleNettingEntry,
  SmartSettlePlanView,
  SmartSettleRelationship,
  SmartSettleStrategy,
} from '../../api/smartSettleTypes';
import { makeSharedGroupStyles } from './GroupsSharedUI';

const useStyles = () => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  return { c, isDark, s };
};

// ---------------------------------------------------------------------------
// Strategy selector
// ---------------------------------------------------------------------------

export const StrategySelector: React.FC<{
  value: SmartSettleStrategy;
  onChange: (s: SmartSettleStrategy) => void;
  minTransfers?: number;
  directOnly?: number;
  disabled?: boolean;
}> = ({ value, onChange, minTransfers, directOnly, disabled }) => {
  const { c, isDark } = useStyles();
  const options: Array<{ key: SmartSettleStrategy; title: string; hint: string; count?: number }> = [
    {
      key: 'MIN_TRANSFERS',
      title: 'Fewest payments',
      hint: 'May route money between people in your groups',
      count: minTransfers,
    },
    {
      key: 'DIRECT_ONLY',
      title: 'Only people I owe',
      hint: 'Everyone pays only the people they owe',
      count: directOnly,
    },
  ];
  return (
    <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
      {options.map((o) => {
        const active = value === o.key;
        return (
          <TouchableOpacity
            key={o.key}
            disabled={disabled}
            onPress={() => onChange(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active, disabled }}
            accessibilityLabel={`${o.title}${o.count !== undefined ? `, ${o.count} payments` : ''}`}
            style={{
              flex: 1,
              padding: 10,
              borderRadius: 14,
              borderWidth: 1.5,
              borderColor: active ? c.accent : 'transparent',
              backgroundColor: isDark ? c.midnightCard : c.backgroundSecondary,
              gap: 2,
            }}
            delayPressIn={0}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: active ? c.accent : c.textPrimary }}>
                {o.title}
              </Text>
              {o.count !== undefined ? (
                <Text style={{ fontSize: 12, fontWeight: '800', color: c.textPrimary }}>{o.count}</Text>
              ) : null}
            </View>
            <Text style={{ fontSize: 11, color: c.textMuted, lineHeight: 15 }}>{o.hint}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Optimality card
// ---------------------------------------------------------------------------

export const OptimalityCard: React.FC<{ plan: SmartSettlePlanView }> = ({ plan }) => {
  const { c, s } = useStyles();
  const m = plan.metrics;
  if (!m.optimality) return null;
  const count = plan.optimizedEdges.length;
  const proven = m.optimality === 'OPTIMAL' && m.strategy !== 'DIRECT_ONLY';
  const saved =
    m.baselineGreedyTransferCount !== undefined ? m.baselineGreedyTransferCount - count : 0;

  return (
    <View style={[s.card, { gap: 8 }]} testID="smart-settle-optimality">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <AppIcon name={proven ? 'CheckCircle2' : 'Sparkles'} size={18} color={proven ? c.positive : c.accent} />
        <Text style={{ fontSize: 14, fontWeight: '800', color: c.textPrimary, flex: 1 }}>
          {count === 0
            ? 'No payments needed'
            : proven
            ? `${count} ${count === 1 ? 'payment' : 'payments'}: the fewest possible`
            : `${count} ${count === 1 ? 'payment' : 'payments'}`}
        </Text>
      </View>
      {proven && count > 0 ? (
        <Text style={{ fontSize: 12, color: c.textMuted, lineHeight: 17 }}>
          Verified against every possible way to settle up. No plan can do it in fewer payments.
        </Text>
      ) : m.strategy === 'DIRECT_ONLY' ? (
        <Text style={{ fontSize: 12, color: c.textMuted, lineHeight: 17 }}>
          Everyone pays only the people they owe.
          {m.lowerBoundTransferCount !== undefined && m.lowerBoundTransferCount < count
            ? ` "Fewest payments" needs only ${m.lowerBoundTransferCount}.`
            : ''}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {saved > 0 ? (
          <Pill tone="positive" text={`${saved} fewer than the standard method`} />
        ) : null}
        {m.newConnectionPaymentCount ? (
          <Pill tone="warning" text={`${m.newConnectionPaymentCount} with someone new`} />
        ) : m.strategy !== 'DIRECT_ONLY' && count > 0 ? (
          <Pill tone="positive" text="Only people you know" />
        ) : null}
        {m.contextCount && m.contextCount > 1 ? (
          <Pill tone="neutral" text={`Across ${m.contextCount} groups`} />
        ) : null}
      </View>
    </View>
  );
};

const Pill: React.FC<{ tone: 'positive' | 'warning' | 'neutral'; text: string }> = ({ tone, text }) => {
  const { c, isDark } = useStyles();
  const bg = tone === 'positive' ? c.positiveBg : tone === 'warning' ? c.warningBg : isDark ? c.midnightSubtle : c.backgroundSecondary;
  const fg = tone === 'positive' ? c.positive : tone === 'warning' ? c.warning : c.textMuted;
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: bg }}>
      <Text style={{ fontSize: 11, fontWeight: '700', color: fg }}>{text}</Text>
    </View>
  );
};

// ---------------------------------------------------------------------------
// Your part
// ---------------------------------------------------------------------------

export const MyPartCard: React.FC<{ plan: SmartSettlePlanView; currentUserId?: string | null }> = ({
  plan,
  currentUserId,
}) => {
  const { c, s } = useStyles();
  if (!currentUserId) return null;
  const sym = getCurrencySymbol(plan.currency);
  const pays = plan.optimizedEdges.filter((e) => e.fromUserId === currentUserId);
  const gets = plan.optimizedEdges.filter((e) => e.toUserId === currentUserId);
  const bridged = plan.optimizedEdges.filter(
    (e) =>
      e.fromUserId !== currentUserId &&
      e.toUserId !== currentUserId &&
      (e.bookings ?? []).some(
        (b) => b.fromMemberId === `u:${currentUserId}` || b.toMemberId === `u:${currentUserId}`,
      ),
  );
  const netting = (plan.nettingEntries ?? []).filter((n) => n.participantUserIds.includes(currentUserId));
  if (pays.length + gets.length + bridged.length + netting.length === 0) return null;

  return (
    <View style={[s.card, { gap: 8 }]} testID="smart-settle-my-part">
      <Text style={s.sectionTitle}>Your part</Text>
      {pays.map((e) => (
        <Row key={`p-${e.id}`} icon="Send" color={c.negative} text={`Pay ${e.toDisplayName}`} amount={formatPaise(e.remainingAmountMinor, { currencySymbol: sym })} />
      ))}
      {gets.map((e) => (
        <Row key={`g-${e.id}`} icon="Wallet" color={c.positive} text={`Receive from ${e.fromDisplayName}`} amount={formatPaise(e.remainingAmountMinor, { currencySymbol: sym })} />
      ))}
      {bridged.length > 0 ? (
        <Text style={{ fontSize: 12, color: c.textMuted, lineHeight: 17 }}>
          Your balances are passed along in {bridged.length} payment{bridged.length === 1 ? '' : 's'}. You don't
          send or receive any money for {bridged.length === 1 ? 'it' : 'them'}, but your group balances clear.
        </Text>
      ) : null}
      {netting.length > 0 ? (
        <Text style={{ fontSize: 12, color: c.positive, fontWeight: '600', lineHeight: 17 }}>
          {netting.length} cross-group debt{netting.length === 1 ? '' : 's'} involving you cancel{netting.length === 1 ? 's' : ''} out with no money moving.
        </Text>
      ) : null}
      {pays.length === 0 && gets.length === 0 ? (
        <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>You don't need to send or receive any money.</Text>
      ) : null}
    </View>
  );
};

const Row: React.FC<{ icon: 'Send' | 'Wallet'; color: string; text: string; amount: string }> = ({ icon, color, text, amount }) => {
  const { c } = useStyles();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <AppIcon name={icon} size={16} color={color} />
      <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: c.textPrimary }}>{text}</Text>
      <Text style={{ fontSize: 14, fontWeight: '800', color }}>{amount}</Text>
    </View>
  );
};

// ---------------------------------------------------------------------------
// Relationship chip & booking breakdown
// ---------------------------------------------------------------------------

const RELATIONSHIP_COPY: Record<SmartSettleRelationship, { label: string; tone: 'positive' | 'neutral' | 'warning' }> = {
  DIRECT_HISTORY: { label: 'You share expenses', tone: 'positive' },
  SHARED_CONTEXT: { label: 'Same group', tone: 'neutral' },
  NEW_CONNECTION: { label: 'New connection', tone: 'warning' },
};

export const RelationshipChip: React.FC<{ relationship?: SmartSettleRelationship | null }> = ({ relationship }) => {
  if (!relationship) return null;
  const copy = RELATIONSHIP_COPY[relationship];
  return <Pill tone={copy.tone} text={copy.label} />;
};

/** Shown when a payment clears balances in more than one place or via a bridge member. */
export const BookingsBreakdown: React.FC<{ edge: SmartSettleEdge; compact?: boolean }> = ({ edge, compact }) => {
  const { c } = useStyles();
  const bookings: SmartSettleBookingLeg[] = edge.bookings ?? edge.explanation?.bookings ?? [];
  const isSimple =
    bookings.length <= 1 &&
    bookings.every((b) => b.fromMemberId === edge.fromMemberId && b.toMemberId === edge.toMemberId);
  if (bookings.length === 0 || (compact && isSimple)) return null;
  const sym = getCurrencySymbol(edge.currency);
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 11, fontWeight: '700', color: c.textMuted }}>THIS PAYMENT CLEARS</Text>
      {bookings.map((b, i) => {
        const isCash = b.fromMemberId === edge.fromMemberId;
        return (
          <View key={`${b.contextKey}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <AppIcon name={isCash ? 'Send' : 'ArrowLeftRight'} size={12} color={isCash ? c.accent : c.textMuted} />
            <Text style={{ flex: 1, fontSize: 12, color: c.textPrimary }}>
              {b.contextLabel}: {b.fromDisplayName} → {b.toDisplayName}
              {isCash ? '' : ' (no money moves)'}
            </Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.textPrimary }}>
              {formatPaise(b.amountMinor, { currencySymbol: sym })}
            </Text>
          </View>
        );
      })}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Zero-cash netting
// ---------------------------------------------------------------------------

export const NettingCard: React.FC<{
  entries: SmartSettleNettingEntry[];
  currency: string;
  appliedAt?: string | null;
  canApply: boolean;
  busy?: boolean;
  onApply: () => void;
  applyHint?: string | null;
}> = ({ entries, currency, appliedAt, canApply, busy, onApply, applyHint }) => {
  const { c, s } = useStyles();
  if (entries.length === 0) return null;
  const sym = getCurrencySymbol(currency);
  const total = entries.reduce((acc, e) => acc + BigInt(e.amountMinor), 0n).toString();

  return (
    <View style={[s.card, { gap: 10, borderColor: c.positive }]} testID="smart-settle-netting">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <AppIcon name="ArrowLeftRight" size={18} color={c.positive} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: c.textPrimary }}>
            {formatPaise(total, { currencySymbol: sym })} cancels out across groups
          </Text>
          <Text style={{ fontSize: 12, color: c.textMuted }}>
            These debts cancel each other out. They clear without anyone sending money.
          </Text>
        </View>
      </View>
      {entries.map((e) => (
        <View key={e.id} style={{ gap: 3 }}>
          {e.legs.map((l, i) => (
            <Text key={i} style={{ fontSize: 12, color: c.textPrimary }}>
              • {l.contextLabel}: {l.fromDisplayName} owes {l.toDisplayName}{' '}
              <Text style={{ fontWeight: '700' }}>{formatPaise(l.amountMinor, { currencySymbol: sym })}</Text>
            </Text>
          ))}
        </View>
      ))}
      {appliedAt ? (
        <Text style={{ fontSize: 12, fontWeight: '700', color: c.positive }}>✓ Cleared in every group</Text>
      ) : canApply ? (
        <TouchableOpacity
          onPress={onApply}
          disabled={busy}
          style={[s.primaryBtn, { paddingVertical: 10 }]}
          accessibilityLabel="Clear cancelling debts without moving money"
          delayPressIn={0}
        >
          <Text style={s.primaryBtnText}>{busy ? 'Clearing…' : 'Clear without moving money'}</Text>
        </TouchableOpacity>
      ) : applyHint ? (
        <Text style={{ fontSize: 12, color: c.textMuted }}>{applyHint}</Text>
      ) : null}
    </View>
  );
};
