import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { getSurfaces } from '../../theme/surfaces';
import { useWalletTheme as useTheme } from '../../theme/useWalletTheme';
import { useAlert } from '../../context/AlertContext';
import { toast } from '../../context/ToastContext';
import { balancesAndSettlementsApi } from '../../api/balancesAndSettlements';
import { paymentRequestsApi, PaymentRequestView } from '../../api/paymentRequests';
import { invalidateAllGroupsFinancialViews } from '../../hooks/useGroupsQueries';
import { useQuery } from '../../hooks/useQuery';
import { describeApiError } from '../../utils/apiErrors';
import { generateClientTransactionId } from '../../utils/idempotency';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { Avatar, makeSharedGroupStyles } from './GroupsSharedUI';

/**
 * "Confirmations" on the Groups home — same card/deck tile style as "People".
 * Shows payments where someone tapped "I've paid" and is waiting for you to
 * confirm whether you received the money. Confirming settles it immediately.
 */
export const ConfirmationsSection: React.FC<{
  onOpenFriend?: (userId: string) => void;
  onHorizontalScrollLock?: (locked: boolean) => void;
}> = React.memo(({ onOpenFriend, onHorizontalScrollLock }) => {
  const { colors: c, isDark } = useTheme();
  const alert = useAlert();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deckWidth, setDeckWidth] = useState(() =>
    Math.max(280, Dimensions.get('window').width - 32),
  );
  const scrollX = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<any>(null);

  const { data, isLoading, refetch } = useQuery(
    ['paymentConfirmations'],
    async () => {
      const res = await paymentRequestsApi.listOutgoing();
      return (res.paymentRequests ?? []).filter(
        (r) => r.status === 'ACTIVE' && Boolean(r.paidReportedAt),
      );
    },
    { staleTime: 10_000 },
  );

  const items: PaymentRequestView[] = data ?? [];

  useEffect(() => {
    if (items.length > 0 && currentIndex >= items.length) {
      setCurrentIndex(0);
      scrollRef.current?.scrollTo({ x: 0, animated: false });
    }
  }, [items.length, currentIndex]);

  const goToIndex = (idx: number) => {
    if (items.length === 0) return;
    const clamped = ((idx % items.length) + items.length) % items.length;
    setCurrentIndex(clamped);
    scrollRef.current?.scrollTo({ x: clamped * deckWidth, animated: true });
  };

  const handleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (deckWidth <= 0 || items.length <= 1) return;
    const idx = Math.round(e.nativeEvent.contentOffset.x / deckWidth);
    const clamped = Math.max(0, Math.min(items.length - 1, idx));
    if (clamped !== currentIndex) {
      setCurrentIndex(clamped);
    }
  };

  if (isLoading && items.length === 0) return null;
  if (items.length === 0) return null;

  const safeIndex = currentIndex % items.length;

  const handleConfirm = async (row: PaymentRequestView) => {
    if (busyId) return;
    const sym = getCurrencySymbol(row.currency);
    const amountLabel = formatPaise(row.amountMinor, { currencySymbol: sym });
    const name = row.debtor?.displayName ?? 'this person';

    const ok = await alert.confirm({
      title: 'Confirm payment received?',
      message: `Confirm you received ${amountLabel} from ${name}. This will settle the balance.`,
      confirmText: 'Confirm & settle',
      cancelText: 'Cancel',
      type: 'info',
    });
    if (!ok) return;

    setBusyId(row.id);
    try {
      const counterpartyKey = `u:${row.debtorId}`;
      const personRes = await balancesAndSettlementsApi.getPersonBalance(counterpartyKey);
      const currencyEntry = personRes.balancesByCurrency.find(
        (b) => b.currency === row.currency,
      );
      const currentNet = BigInt(currencyEntry?.netMinor ?? '0');

      if (currentNet > 0n) {
        const reqMinor = BigInt(row.amountMinor);
        const isFull = reqMinor >= currentNet;
        await balancesAndSettlementsApi.settleWithPerson({
          clientRequestId: generateClientTransactionId(),
          counterpartyKey,
          currency: row.currency,
          expectedNetMinor: currentNet.toString(),
          ...(isFull ? {} : { amountMinor: row.amountMinor }),
          paymentMethod: row.currency === 'INR' ? 'UPI' : 'BANK_TRANSFER',
          settledAt: new Date().toISOString(),
        });
        toast.success(`Settled ${amountLabel} with ${name}.`, 'Payment confirmed');
      } else {
        await paymentRequestsApi.cancel(row.id).catch(() => {});
        toast.info(`Balance with ${name} is already settled.`, 'Already settled');
      }

      invalidateAllGroupsFinancialViews(row.groupId ?? undefined, row.debtorId);
      await refetch();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'confirm payment');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const handleDecline = async (row: PaymentRequestView) => {
    if (busyId) return;
    const sym = getCurrencySymbol(row.currency);
    const amountLabel = formatPaise(row.amountMinor, { currencySymbol: sym });
    const name = row.debtor?.displayName ?? 'this person';

    const ok = await alert.confirm({
      title: 'Payment not received?',
      message: `Let ${name} know you haven't received ${amountLabel} yet.`,
      confirmText: 'Not received',
      cancelText: 'Cancel',
      type: 'warning',
    });
    if (!ok) return;

    setBusyId(row.id);
    try {
      await paymentRequestsApi.dismissPaid(row.id);
      invalidateAllGroupsFinancialViews(row.groupId ?? undefined, row.debtorId);
      await refetch();
      toast.info(`We let ${name} know the payment wasn't received.`, 'Declined');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'decline confirmation');
      toast.error(message, title);
    } finally {
      setBusyId(null);
    }
  };

  const renderCardContent = (row: PaymentRequestView) => {
    const sym = getCurrencySymbol(row.currency);
    const amount = formatPaise(row.amountMinor, { currencySymbol: sym });
    const name = row.debtor?.displayName ?? 'Friend';
    const isBusy = busyId === row.id;

    return (
      <>
        <TouchableOpacity
          activeOpacity={0.8}
          disabled={!row.debtorId || !onOpenFriend}
          onPress={() => row.debtorId && onOpenFriend?.(row.debtorId)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
          delayPressIn={0}
        >
          <Avatar name={name} avatarUrl={row.debtor?.avatarUrl} size={40} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary }} numberOfLines={1}>
              {name}
            </Text>
            <Text style={{ fontSize: 12, color: c.textMuted }} numberOfLines={1}>
              {row.contextLabel || 'Direct'} · says they paid
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text
              style={{
                fontSize: 11,
                fontWeight: '600',
                color: isDark ? '#FF9D43' : '#D97706',
              }}
            >
              Confirm
            </Text>
            <Text
              style={{
                fontSize: 16,
                fontWeight: '800',
                color: getSurfaces(isDark).green,
                fontVariant: ['tabular-nums'],
              }}
            >
              {amount}
            </Text>
          </View>
        </TouchableOpacity>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            testID={`confirm-decline-${row.id}`}
            delayPressIn={0}
            activeOpacity={0.78}
            disabled={isBusy}
            onPress={() => void handleDecline(row)}
            style={[
              s.secondaryBtn,
              {
                flex: 1,
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: c.border,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: isBusy ? 0.55 : 1,
              },
            ]}
          >
            <Text style={s.secondaryBtnText}>Not received</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID={`confirm-accept-${row.id}`}
            delayPressIn={0}
            activeOpacity={0.78}
            disabled={isBusy}
            onPress={() => void handleConfirm(row)}
            style={[
              s.primaryBtn,
              {
                flex: 1,
                paddingVertical: 10,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: isBusy ? 0.65 : 1,
              },
            ]}
          >
            {isBusy ? (
              <ActivityIndicator size="small" color={c.onAccent} />
            ) : (
              <Text style={s.primaryBtnText}>Confirm & settle</Text>
            )}
          </TouchableOpacity>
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
              color: getSurfaces(isDark).ink,
              letterSpacing: -0.4,
            }}
          >
            Confirmations
          </Text>
          <Text style={{ fontSize: 12, color: getSurfaces(isDark).muted }}>
            {items.length} pending
          </Text>
        </View>
        {items.length > 1 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              delayPressIn={0}
              onPress={() => goToIndex(safeIndex - 1)}
              hitSlop={8}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: getSurfaces(isDark).card,
                borderWidth: 1,
                borderColor: getSurfaces(isDark).cardBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronLeft size={15} color={getSurfaces(isDark).ink} />
            </TouchableOpacity>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: getSurfaces(isDark).muted,
                minWidth: 34,
                textAlign: 'center',
                fontVariant: ['tabular-nums'],
              }}
            >
              {safeIndex + 1} / {items.length}
            </Text>
            <TouchableOpacity
              delayPressIn={0}
              onPress={() => goToIndex(safeIndex + 1)}
              hitSlop={8}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: getSurfaces(isDark).card,
                borderWidth: 1,
                borderColor: getSurfaces(isDark).cardBorder,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronRight size={15} color={getSurfaces(isDark).ink} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <View
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (w > 0 && Math.abs(w - deckWidth) > 1) setDeckWidth(w);
        }}
      >
        <Animated.ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          nestedScrollEnabled
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScrollBeginDrag={() => onHorizontalScrollLock?.(true)}
          onScrollEndDrag={() => onHorizontalScrollLock?.(false)}
          onMomentumScrollEnd={(e) => {
            onHorizontalScrollLock?.(false);
            handleScrollEnd(e);
          }}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
            useNativeDriver: true,
          })}
          style={{ width: deckWidth }}
        >
          {items.map((row) => (
            <View key={row.id} style={{ width: deckWidth }}>
              <View
                style={{
                  backgroundColor: getSurfaces(isDark).card,
                  borderRadius: 20,
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(255,157,67,0.3)' : 'rgba(217,119,6,0.28)',
                  padding: 16,
                  gap: 12,
                }}
              >
                {renderCardContent(row)}
              </View>
            </View>
          ))}
        </Animated.ScrollView>
      </View>
    </View>
  );
});
