import { Transaction, TransactionType } from '../api/types';
import { paiseMinorToDecimal, toPaiseBigInt } from './money';

/**
 * What a day's entries really cost, and the income among them.
 *
 * Money back (refund, reimbursement or cashback) belongs to the expense it repays, as on
 * the server: an expense counts net of everything that came back for it, and a
 * linked refund only counts here for what it exceeds that expense by.
 */
export function daySpendTotals(items: Transaction[]): { spentTotal: number; incomeTotal: number } {
  let spent = 0n;
  let income = 0n;
  for (const tx of items) {
    const amount = toPaiseBigInt(tx.amountMinor ?? String(Math.round(tx.amount * 100)));
    if (tx.type === TransactionType.EXPENSE) {
      const back = toPaiseBigInt(tx.refundedMinor ?? '0');
      spent += amount > back ? amount - back : 0n;
    } else if (
      tx.type === TransactionType.REFUND ||
      tx.type === TransactionType.REIMBURSEMENT ||
      tx.type === TransactionType.CASHBACK
    ) {
      const cost = tx.refundOf && !tx.refundOf.isDeleted ? toPaiseBigInt(tx.refundOf.amountMinor) : 0n;
      spent -= amount > cost ? amount - cost : 0n;
    } else if (tx.type === TransactionType.INCOME) {
      income += amount;
    }
  }
  return {
    spentTotal: spent > 0n ? paiseMinorToDecimal(spent.toString()) : 0,
    incomeTotal: paiseMinorToDecimal(income.toString()),
  };
}
