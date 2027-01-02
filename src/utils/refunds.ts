import { Transaction, TransactionType } from '../api/types';
import { describeTransactionDay, formatTransactionTime } from './date';
import { formatPaise, toPaiseBigInt } from './money';
import { paymentMethodLabel, transactionTypeLabel } from './transactionLabels';

const MONEY_BACK_TYPES: TransactionType[] = [
  TransactionType.REFUND,
  TransactionType.REIMBURSEMENT,
  TransactionType.CASHBACK,
];

/**
 * One short phrase tying money back to its expense, for transaction lists:
 * - the money: "Reimbursement for Amazon Now on Mon, 1 Dec", or, when the row
 *   already shows that payee as its title, "Reimbursement · purchase on Mon, 1 Dec"
 * - the expense: "₹50 refunded", "₹50 paid back", "₹50 cashback", "₹50 came back" (mixed),
 *   or "Fully refunded" / "Fully paid back" once it cost nothing
 * Returns null when there is nothing to say.
 */
export function refundContextLine(tx: Transaction, rowTitle?: string | null): string | null {
  if (MONEY_BACK_TYPES.includes(tx.type)) {
    const label = transactionTypeLabel(tx.type);
    if (!tx.refundOf) return null;
    const when = describeTransactionDay(tx.refundOf.occurredAt);
    const deleted = tx.refundOf.isDeleted ? ' (deleted)' : '';
    const payee = tx.refundOf.payee?.trim();
    if (!payee || (rowTitle && payee.toLowerCase() === rowTitle.trim().toLowerCase())) {
      return `${label} · purchase ${when}${deleted}`;
    }
    return `${label} for ${payee} ${when}${deleted}`;
  }
  if (tx.type === TransactionType.EXPENSE && tx.refundedMinor) {
    const refunded = toPaiseBigInt(tx.refundedMinor);
    if (refunded <= 0n) return null;
    const reimbursed = toPaiseBigInt(tx.reimbursedMinor);
    const cashback = toPaiseBigInt(tx.cashbackMinor);
    const how =
      cashback >= refunded
        ? 'cashback'
        : reimbursed >= refunded
          ? 'paid back'
          : reimbursed + cashback <= 0n
            ? 'refunded'
            : 'came back';
    const paid = toPaiseBigInt(tx.amountMinor);
    if (refunded < paid) return `${formatPaise(tx.refundedMinor)} ${how}`;
    const fully = how === 'came back' || how === 'cashback' ? 'Fully recovered' : `Fully ${how}`;
    // More than was paid: say how much actually came back.
    return refunded === paid ? fully : `${fully} (${formatPaise(tx.refundedMinor)})`;
  }
  return null;
}

/**
 * The grey second line of a transaction row, e.g.
 * "6:09 pm · State Bank of India · UPI · ₹50 refunded" or
 * "Refund · purchase yesterday · 6:10 pm".
 */
export function transactionMetaLine(
  tx: Transaction,
  options: { title?: string | null; showTime?: boolean; showAccount?: boolean; showNotes?: boolean } = {},
): string {
  const { title, showTime = true, showAccount = false, showNotes = false } = options;
  const parts: string[] = [];
  if (tx.entryRows && tx.entryRows.length > 1) {
    const paymentParts = tx.entryRows
      .map((row) => `${row.accountName || 'Account'} ${formatPaise(row.amountMinor ?? '0')}`)
      .join(' + ');
    if (paymentParts) parts.push(paymentParts);
  }
  const refundLine = refundContextLine(tx, title);
  const isMoneyBack = MONEY_BACK_TYPES.includes(tx.type);
  if (isMoneyBack && refundLine) parts.push(refundLine);
  if (showTime) {
    const time = formatTransactionTime(tx.incurredAt);
    if (time) parts.push(time);
  }
  if (showAccount && tx.accountName) parts.push(tx.accountName);
  const method = paymentMethodLabel(tx.paymentMethod);
  if (method && !isMoneyBack) parts.push(method);
  if (!isMoneyBack && refundLine) parts.push(refundLine);
  if (showNotes && tx.notes) parts.push(`"${tx.notes}"`);
  return parts.join(' · ');
}

export function transactionQuietBadges(tx: Transaction): string[] {
  const badges: string[] = [];
  if (tx.sharedOrigin?.groupName) badges.push(`From group ${tx.sharedOrigin.groupName}`);
  else if (tx.sharedOrigin?.counterpartyName) badges.push(`With ${tx.sharedOrigin.counterpartyName}`);
  if (tx.pendingReimbursementMinor && toPaiseBigInt(tx.pendingReimbursementMinor) > 0n) {
    badges.push(`${formatPaise(tx.pendingReimbursementMinor)} still to come back`);
  }
  // Cashback on its own is already said by refundContextLine.
  if (toPaiseBigInt(tx.cashbackMinor) > 0n && tx.cashbackMinor !== tx.refundedMinor) {
    badges.push(`Cashback ${formatPaise(tx.cashbackMinor ?? '0')}`);
  }
  return badges;
}
