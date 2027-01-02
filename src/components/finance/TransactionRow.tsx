import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Transaction, TransactionType } from '../../api/types';
import { getSurfaces } from '../../theme/surfaces';
import { formatTransactionTime, startOfLocalDay } from '../../utils/date';
import { transactionTypeLabel } from '../../utils/transactionLabels';
import { CategoryBadge, InitialsBadge } from '../icons/CategoryBadge';
import { findCategoryIcon, initialsOf, isPersonCategory } from '../icons/categoryIcons';

const ICON_SIZE = 46;

const MONEY_IN: TransactionType[] = [
  TransactionType.INCOME,
  TransactionType.REFUND,
  TransactionType.REIMBURSEMENT,
  TransactionType.CASHBACK,
];

const HALF_YEAR_MS = 183 * 24 * 60 * 60 * 1000;

/** Short enough to never be cut off: "6:09 pm" today, then "Yesterday", "27 Dec", "27 Dec 2025". */
export function whenLine(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = startOfLocalDay(date).getTime();
  const today = startOfLocalDay();
  if (day === today.getTime()) return formatTransactionTime(iso);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (day === yesterday.getTime()) return 'Yesterday';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: Math.abs(today.getTime() - day) > HALF_YEAR_MS ? 'numeric' : undefined,
  });
}

/** A person's initials, else the category's symbol, else the title's initials. */
export const TransactionIcon: React.FC<{ tx: Transaction; isDark: boolean; size?: number }> = ({
  tx,
  isDark,
  size = ICON_SIZE,
}) => {
  const isPayback = tx.type === TransactionType.REIMBURSEMENT || isPersonCategory(tx.category);
  const named = tx.merchant && tx.merchant !== tx.category && tx.merchant !== tx.refundOf?.payee ? tx.merchant : '';
  const person = (!tx.sharedOrigin?.groupName && tx.sharedOrigin?.counterpartyName) || (isPayback && named) || '';
  const category =
    tx.type === TransactionType.TRANSFER
      ? 'Transfer'
      : tx.type === TransactionType.ADJUSTMENT
        ? 'Adjustment'
        : tx.category;
  const initials =
    initialsOf(person) || (findCategoryIcon(category, isDark) ? '' : initialsOf(tx.merchant || tx.category));
  return initials ? (
    <InitialsBadge initials={initials} isDark={isDark} size={size} />
  ) : (
    <CategoryBadge category={category} isDark={isDark} size={size} quiet />
  );
};

interface TransactionRowProps {
  transaction: Transaction;
  isDark: boolean;
  onPress: (transaction: Transaction) => void;
  /** Set in lists that already have a heading for each day. */
  timeOnly?: boolean;
}

/**
 * One transaction as a slim rounded bar: name, category, time and amount.
 * Account, note and money-back details are in the menu that opens on tap.
 */
const TransactionRowComponent: React.FC<TransactionRowProps> = ({ transaction: tx, isDark, onPress, timeOnly }) => {
  const s = getSurfaces(isDark);
  const title = tx.merchant || tx.category || 'Transaction';
  const isMoneyIn = MONEY_IN.includes(tx.type);
  const isExpense = tx.type === TransactionType.EXPENSE;
  const category = tx.category && tx.category !== title ? tx.category : '';
  const kind = isExpense
    ? category || 'Paid'
    : tx.type === TransactionType.INCOME
      ? category || 'Received'
      : transactionTypeLabel(tx.type);
  const when = timeOnly ? formatTransactionTime(tx.incurredAt) : whenLine(tx.incurredAt);
  const amountColor = isMoneyIn ? s.green : isExpense ? (isDark ? '#F79A8D' : '#B3261E') : s.ink;

  return (
    <TouchableOpacity
      style={[TRANSACTION_BAR, { backgroundColor: s.card, borderColor: s.cardBorder }]}
      activeOpacity={0.7}
      delayPressIn={0}
      delayLongPress={300}
      onPress={() => onPress(tx)}
      onLongPress={() => onPress(tx)}
      accessibilityRole="button"
      accessibilityHint="Opens details and options for this transaction"
    >
      <TransactionIcon tx={tx} isDark={isDark} />
      <View style={styles.middle}>
        <Text style={[styles.title, { color: s.ink }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.sub, { color: s.muted }]} numberOfLines={1}>
          {[kind, when].filter(Boolean).join('  •  ')}
        </Text>
      </View>
      <Text style={[styles.amount, { color: amountColor }]} numberOfLines={1}>
        {isExpense ? '-' : ''}₹{tx.amount.toLocaleString('en-IN')}
      </Text>
    </TouchableOpacity>
  );
};

export const TransactionRow = React.memo(TransactionRowComponent);

/** The bar's shape, shared with the groups list. */
export const TRANSACTION_BAR: ViewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 14,
  borderWidth: 1,
  borderRadius: 34,
  paddingLeft: 14,
  paddingRight: 18,
  paddingVertical: 13,
};

/** Space between bars in a list. */
export const TRANSACTION_ROW_GAP = 10;

const styles = StyleSheet.create({
  middle: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  sub: { fontSize: 13, marginTop: 3 },
  amount: { fontSize: 17, fontWeight: '600', letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
});
