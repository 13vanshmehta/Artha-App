import { Transaction, TransactionType } from '../api/types';
import { describeTransactionDay, formatTransactionTime } from './date';
import { formatPaise, toPaiseBigInt } from './money';
import { paymentMethodLabel } from './transactionLabels';

/**
 * One short phrase tying refunds to their expense, for transaction lists:
 * - a refund: "Refund/Cashback for Amazon Now on Mon, 1 Dec", or, when the row
 *   already shows that payee as its title, "Refund/Cashback · purchase on Mon, 1 Dec"
 * - a refunded expense: "₹50 refunded", or "Fully refunded" when exactly what was paid
 * Returns null when there is nothing to say.
 */
export function refundContextLine(tx: Transaction, rowTitle?: string | null): string | null {
  if (tx.type === TransactionType.REFUND) {
    if (!tx.refundOf) return null;
    const when = describeTransactionDay(tx.refundOf.occurredAt);
    const deleted = tx.refundOf.isDeleted ? ' (deleted)' : '';
    const payee = tx.refundOf.payee?.trim();
    if (!payee || (rowTitle && payee.toLowerCase() === rowTitle.trim().toLowerCase())) {
      return `Refund/Cashback · purchase ${when}${deleted}`;
    }
    return `Refund/Cashback for ${payee} ${when}${deleted}`;
  }
  if (tx.type === TransactionType.EXPENSE && tx.refundedMinor) {
    const refunded = toPaiseBigInt(tx.refundedMinor);
    if (refunded <= 0n) return null;
    // Exactly the amount paid → "Fully refunded"; otherwise the real total,
    // which may be less or (compensation) more than was paid.
    return refunded === toPaiseBigInt(tx.amountMinor)
      ? 'Fully refunded'
      : `${formatPaise(tx.refundedMinor)} refunded`;
  }
  return null;
}

/**
 * The grey second line of a transaction row, e.g.
 * "6:09 pm · State Bank of India · UPI · ₹50 refunded" or
 * "Refund/Cashback · purchase yesterday · 6:10 pm".
 */
export function transactionMetaLine(
  tx: Transaction,
  options: { title?: string | null; showTime?: boolean; showAccount?: boolean; showNotes?: boolean } = {},
): string {
  const { title, showTime = true, showAccount = false, showNotes = false } = options;
  const parts: string[] = [];
  const refundLine = refundContextLine(tx, title);
  if (tx.type === TransactionType.REFUND && refundLine) parts.push(refundLine);
  if (showTime) {
    const time = formatTransactionTime(tx.incurredAt);
    if (time) parts.push(time);
  }
  if (showAccount && tx.accountName) parts.push(tx.accountName);
  const method = paymentMethodLabel(tx.paymentMethod);
  if (method && tx.type !== TransactionType.REFUND) parts.push(method);
  if (tx.type !== TransactionType.REFUND && refundLine) parts.push(refundLine);
  if (showNotes && tx.notes) parts.push(`"${tx.notes}"`);
  return parts.join(' · ');
}
