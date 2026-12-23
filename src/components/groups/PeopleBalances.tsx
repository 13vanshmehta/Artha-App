import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Share,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import {useRequests} from './RequestSheet';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { balancesAndSettlementsApi } from '../../api/balancesAndSettlements';
import { paymentRequestsApi } from '../../api/paymentRequests';
import { PersonBalanceView, SettlementPaymentMethod } from '../../api/groupsTypes';
import { invalidateAllGroupsFinancialViews, usePeopleBalances } from '../../hooks/useGroupsQueries';
import { describeApiError } from '../../utils/apiErrors';
import { generateClientTransactionId } from '../../utils/idempotency';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { buildPaymentRequestMessage, isValidUpiId } from '../../utils/upi';
import { Avatar, makeSharedGroupStyles } from './GroupsSharedUI';
import { PayPersonRequest, PayPersonSheet } from './PayPersonSheet';

/** One row per person and currency. */
export interface PersonRow {
  key: string;
  person: PersonBalanceView;
  currency: string;
  netMinor: bigint;
  /** Contexts where the balance runs the same way as the net. */
  sameDirMinor: bigint;
  /** Contexts running the other way: cleared by offset on a full settle. */
  offsetMinor: bigint;
  contextNames: string[];
}

const abs = (v: bigint) => (v < 0n ? -v : v);

export function buildPersonRows(people: PersonBalanceView[]): PersonRow[] {
  const rows: PersonRow[] = [];
  for (const person of people) {
    for (const b of person.balancesByCurrency) {
      const net = BigInt(b.netMinor);
      if (net === 0n) continue;
      const parts = person.breakdown.filter((x) => x.currency === b.currency);
      let same = 0n;
      let opposite = 0n;
      for (const x of parts) {
        const v = BigInt(x.netMinor);
        if (v > 0n === net > 0n) same += abs(v);
        else opposite += abs(v);
      }
      rows.push({
        key: `${person.counterpartyKey}:${b.currency}`,
        person,
        currency: b.currency,
        netMinor: net,
        sameDirMinor: same,
        offsetMinor: opposite,
        contextNames: parts.map((x) =>
          x.contextType === 'DIRECT' ? 'Direct' : (x.groupName ?? 'Group'),
        ),
      });
    }
  }
  return rows;
}

export function describeContexts(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length <= 2) return names.join(' · ');
  return `${names[0]} · ${names[1]} +${names.length - 2} more`;
}

/**
 * "People" on the Groups home: what you owe each person and what they owe you,
 * netted across every group and direct expense you share. Paying a person
 * settles all of it in one payment.
 */
export const PeopleBalancesSection: React.FC<{
  onOpenFriend?: (userId: string) => void;
  onHorizontalScrollLock?: (locked: boolean) => void;
  initialCount?: number;
}> = React.memo(({ onOpenFriend, onHorizontalScrollLock }) => {
  const requests=useRequests();
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const { user } = useAuth();
  const { data, isLoading, refetch } = usePeopleBalances();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [active, setActive] = useState<{ row: PersonRow; direction: 'YOU_PAY' | 'THEY_PAY' } | null>(
    null,
  );

  const rows = useMemo(() => buildPersonRows(data?.people ?? []), [data?.people]);
  const [deckWidth, setDeckWidth] = useState(() => Math.max(280, Dimensions.get('window').width - 32));
  const scrollX = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<any>(null);

  useEffect(() => {
    if (rows.length > 0 && currentIndex >= rows.length) {
      setCurrentIndex(0);
      scrollRef.current?.scrollTo({ x: 0, animated: false });
    }
  }, [rows.length, currentIndex]);

  const goToIndex = (idx: number) => {
    if (rows.length === 0) return;
    const clamped = ((idx % rows.length) + rows.length) % rows.length;
    setCurrentIndex(clamped);
    scrollRef.current?.scrollTo({ x: clamped * deckWidth, animated: true });
  };

  const handleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (deckWidth <= 0 || rows.length <= 1) return;
    const idx = Math.round(e.nativeEvent.contentOffset.x / deckWidth);
    const clamped = Math.max(0, Math.min(rows.length - 1, idx));
    if (clamped !== currentIndex) {
      setCurrentIndex(clamped);
    }
  };

  if (isLoading && rows.length === 0) return null;
  if (rows.length === 0) return null;

  const safeIndex = currentIndex % rows.length;

  const request: PayPersonRequest | null = active
    ? {
        direction: active.direction,
        counterpartyName: active.row.person.displayName,
        counterpartyAvatarUrl: active.row.person.avatarUrl,
        isGuest: active.row.person.isGuest,
        upiId: active.direction === 'YOU_PAY' ? active.row.person.upiId : null,
        amountMinor: abs(active.row.netMinor).toString(),
        currency: active.row.currency,
        contextLabel: describeContexts(active.row.contextNames),
        allowPartial: true,
        footnote:
          active.row.offsetMinor > 0n
            ? `Settling in full also clears ${formatPaise(active.row.offsetMinor.toString(), {
                currencySymbol: getCurrencySymbol(active.row.currency),
              })} that cancels out across groups, so only the net amount moves.`
            : undefined,
      }
    : null;

  const record = async (p: {
    amountMinor: string;
    paymentMethod: SettlementPaymentMethod;
    isFull: boolean;
  }) => {
    if (!active) return;
    // Debtor paying a real Artha user asks the owner to confirm instead of settling unilaterally.
    if (
      active.direction === 'YOU_PAY' &&
      !active.row.person.isGuest &&
      active.row.person.userId
    ) {
      try {
        await paymentRequestsApi.reportPaidForPerson({
          creditorId: active.row.person.userId,
          currency: active.row.currency,
        });
        setActive(null);
        invalidateAllGroupsFinancialViews(undefined, active.row.person.userId);
        toast.success(
          `We have asked ${active.row.person.displayName} to confirm your payment.`,
          'Confirmation requested',
        );
      } catch (err: any) {
        const { message } = describeApiError(err, 'ask for confirmation');
        throw new Error(message);
      }
      return;
    }
    try {
      const result = await balancesAndSettlementsApi.settleWithPerson({
        clientRequestId: generateClientTransactionId(),
        counterpartyKey: active.row.person.counterpartyKey,
        currency: active.row.currency,
        expectedNetMinor: active.row.netMinor.toString(),
        ...(p.isFull ? {} : { amountMinor: p.amountMinor }),
        paymentMethod: p.paymentMethod,
        settledAt: new Date().toISOString(),
      });
      setActive(null);
      invalidateAllGroupsFinancialViews(undefined, active.row.person.userId ?? undefined);
      const label = formatPaise(result.cashAmountMinor, {
        currencySymbol: getCurrencySymbol(result.currency),
      });
      toast.success(
        result.isFullSettle
          ? `Settled up with ${active.row.person.displayName} (${label}).`
          : `Recorded ${label} with ${active.row.person.displayName}.`,
        'Payment recorded',
      );
    } catch (err: any) {
      if (err?.statusCode === 409 || err?.errorCode === 'BALANCE_CHANGED') {
        setActive(null);
        refetch();
        throw new Error('Your balance with this person just changed. Check the new amount.');
      }
      const { message } = describeApiError(err, 'record payment');
      throw new Error(message);
    }
  };

  const requestMoney = async (
    row: PersonRow,
    anchor?: { x: number; y: number; width?: number; height?: number },
  ) => {
    if (row.person.userId)
      return requests.open({ debtorId: row.person.userId, currency: row.currency }, anchor);
    const amountLabel = formatPaise(abs(row.netMinor).toString(), {
      currencySymbol: getCurrencySymbol(row.currency),
    });
    const myUpi = user?.upiId ?? null;
    try {
      await Share.share({
        message: buildPaymentRequestMessage({
          requesterName: user?.displayName ?? 'me',
          requesterUpiId: myUpi,
          amountLabel,
          amountMinor: abs(row.netMinor).toString(),
          currency: row.currency,
          context: describeContexts(row.contextNames),
        }),
      });
      if (row.currency === 'INR' && !isValidUpiId(myUpi)) {
        toast.info(
          'Add your UPI ID in Account → Profile so friends can pay you in one tap.',
          'Tip',
        );
      }
    } catch {
      // Share sheet dismissed.
    }
  };

  const renderCardContent = (row: PersonRow) => {
    const iOwe = row.netMinor < 0n;
    const sym = getCurrencySymbol(row.currency);
    const amount = formatPaise(abs(row.netMinor).toString(), { currencySymbol: sym });
    const savesPayments = row.offsetMinor > 0n;
    return (
      <>
        <TouchableOpacity
          activeOpacity={0.8}
          disabled={!row.person.userId || !onOpenFriend}
          onPress={() => row.person.userId && onOpenFriend?.(row.person.userId)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
          delayPressIn={0}
        >
          <Avatar
            name={row.person.displayName}
            avatarUrl={row.person.avatarUrl}
            isGuest={row.person.isGuest}
            size={40}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }} numberOfLines={1}>
              {row.person.displayName}
              {row.person.isGuest ? ' (guest)' : ''}
            </Text>
            <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
              {describeContexts(row.contextNames)}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
              {iOwe ? 'You owe' : 'Owes you'}
            </Text>
            <Text
              style={{
                fontSize: 16,
                fontWeight: '800',
                color: iOwe
                  ? isDark
                    ? '#FB7185'
                    : '#E11D48'
                  : isDark
                    ? '#6BDFB9'
                    : '#059669',
                fontVariant: ['tabular-nums'],
              }}
            >
              {amount}
            </Text>
          </View>
        </TouchableOpacity>

        {savesPayments ? (
          <Text style={{ fontSize: 12, color: c.textSecondary }}>
            Balances in different groups cancel out: one {amount} payment settles all of them.
          </Text>
        ) : null}

        <View style={{ flexDirection: 'row', gap: 8 }}>
          {iOwe ? (
            <TouchableOpacity
              testID={`person-pay-${row.key}`}
              delayPressIn={0}
              activeOpacity={0.78}
              onPress={() => setActive({ row, direction: 'YOU_PAY' })}
              style={[s.primaryBtn, { flex: 1, paddingVertical: 10 }]}
            >
              <Text style={s.primaryBtnText}>Pay {amount}</Text>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity
                testID={`person-request-${row.key}`}
                delayPressIn={0}
                activeOpacity={0.78}
                onPress={(e) => {
                  const target = e.currentTarget as any;
                  if (typeof target?.measureInWindow === 'function') {
                    target.measureInWindow((x: number, y: number, width: number, height: number) => {
                      void requestMoney(row, { x, y, width, height });
                    });
                  } else {
                    void requestMoney(row, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
                  }
                }}
                style={[
                  s.secondaryBtn,
                  {
                    flex: 1,
                    paddingVertical: 10,
                    paddingHorizontal: 14,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: c.border,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  },
                ]}
              >
                <Text style={s.secondaryBtnText}>Request</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID={`person-received-${row.key}`}
                delayPressIn={0}
                activeOpacity={0.78}
                onPress={() => setActive({ row, direction: 'THEY_PAY' })}
                style={[s.primaryBtn, { flex: 1, paddingVertical: 10 }]}
              >
                <Text style={s.primaryBtnText}>Mark received</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </>
    );
  };

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text
            style={{
              fontSize: 19,
              fontWeight: '700',
              color: isDark ? '#F8F8FA' : '#031D44',
              letterSpacing: -0.4,
            }}
          >
            People
          </Text>
          <Text style={{ fontSize: 12, color: isDark ? '#8F8F9A' : '#64748B' }}>
            Across all groups
          </Text>
        </View>
        {rows.length > 1 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              delayPressIn={0}
              onPress={() => goToIndex(safeIndex - 1)}
              hitSlop={8}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: isDark ? '#141416' : '#FFFFFF',
                borderWidth: 1,
                borderColor: isDark ? '#29292C' : '#DCE3F0',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronLeft size={15} color={isDark ? '#F8F8FA' : '#031D44'} />
            </TouchableOpacity>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: isDark ? '#B9B9C1' : '#475569',
                minWidth: 34,
                textAlign: 'center',
                fontVariant: ['tabular-nums'],
              }}
            >
              {safeIndex + 1} / {rows.length}
            </Text>
            <TouchableOpacity
              delayPressIn={0}
              onPress={() => goToIndex(safeIndex + 1)}
              hitSlop={8}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: isDark ? '#141416' : '#FFFFFF',
                borderWidth: 1,
                borderColor: isDark ? '#29292C' : '#DCE3F0',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronRight size={15} color={isDark ? '#F8F8FA' : '#031D44'} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <View
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (w > 0 && w !== deckWidth) setDeckWidth(w);
        }}
        onTouchStart={() => onHorizontalScrollLock?.(true)}
        onTouchEnd={() => onHorizontalScrollLock?.(false)}
        onTouchCancel={() => onHorizontalScrollLock?.(false)}
        style={{ position: 'relative' }}
      >
        <Animated.ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          directionalLockEnabled
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          scrollEnabled={rows.length > 1}
          scrollEventThrottle={16}
          onScroll={Animated.event(
            [{ nativeEvent: { contentOffset: { x: scrollX } } }],
            { useNativeDriver: true },
          )}
          onMomentumScrollEnd={handleScrollEnd}
          onScrollEndDrag={(e) => {
            onHorizontalScrollLock?.(false);
            handleScrollEnd(e);
          }}
          style={{ overflow: 'hidden', borderRadius: 23 }}
        >
          {rows.map((row) => {
            const cardBg = isDark ? '#141416' : '#FFFFFF';
            const cardBorder = isDark ? '#29292C' : '#DCE3F0';

            return (
              <View key={row.key} style={{ width: deckWidth, overflow: 'hidden' }}>
                <View
                  testID={`person-row-${row.key}`}
                  style={[
                    s.card,
                    {
                      backgroundColor: cardBg,
                      borderColor: cardBorder,
                      borderRadius: 23,
                      minHeight: 144,
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: 16,
                    },
                  ]}
                >
                  {renderCardContent(row)}
                </View>
              </View>
            );
          })}
        </Animated.ScrollView>
      </View>

      {rows.length > 1 ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: 2 }}>
          {rows.map((r, idx) => {
            const isActive = idx === safeIndex;
            return (
              <TouchableOpacity
                key={r.key}
                onPress={() => goToIndex(idx)}
                hitSlop={6}
                style={{
                  width: isActive ? 18 : 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: isActive ? c.accent : c.border,
                }}
                              delayPressIn={0}
/>
            );
          })}
        </View>
      ) : null}

      {requests.sheet}
      <PayPersonSheet
        visible={Boolean(request)}
        request={request}
        onClose={() => setActive(null)}
        onRecord={record}
      />
    </View>
  );
});
