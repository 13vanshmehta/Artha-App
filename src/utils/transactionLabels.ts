import { TransactionType } from '../api/types';

/** What each transaction type is called on screen. */
export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  [TransactionType.EXPENSE]: 'Expense',
  [TransactionType.INCOME]: 'Income',
  [TransactionType.TRANSFER]: 'Transfer',
  [TransactionType.REFUND]: 'Refund',
  [TransactionType.REIMBURSEMENT]: 'Reimbursement',
  [TransactionType.CASHBACK]: 'Cashback',
  [TransactionType.ADJUSTMENT]: 'Adjustment',
};

export function transactionTypeLabel(type: TransactionType | string | undefined): string {
  return TRANSACTION_TYPE_LABELS[type as TransactionType] ?? String(type ?? '');
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  DEBIT_CARD: 'Debit Card',
  CREDIT_CARD: 'Credit Card',
  BANK_TRANSFER: 'Bank Transfer',
  WALLET: 'Wallet',
  OTHER: 'Other method',
};

/** "DEBIT_CARD" → "Debit Card". Empty for no method. */
export function paymentMethodLabel(method: string | null | undefined): string {
  if (!method) return '';
  return (
    PAYMENT_METHOD_LABELS[method] ??
    method
      .toLowerCase()
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  );
}
