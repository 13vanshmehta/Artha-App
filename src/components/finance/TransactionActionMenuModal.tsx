import React from 'react';
import { Transaction, TransactionType } from '../../api/types';
import { formatTransactionTime } from '../../utils/date';
import {
  LongPressMenuItem,
  LongPressOptionMenu,
} from '../common/LongPressOptionMenu';

interface TransactionActionMenuModalProps {
  transaction: Transaction | null;
  onClose: () => void;
  onEdit?: (tx: Transaction) => void;
  onDuplicate?: (tx: Transaction) => void;
  onDelete?: (tx: Transaction) => void;
}

export const TransactionActionMenuModal: React.FC<
  TransactionActionMenuModalProps
> = ({ transaction, onClose, onEdit, onDuplicate, onDelete }) => {
  const subtitle = transaction
    ? `${
        transaction.type === TransactionType.INCOME ||
        transaction.type === TransactionType.REFUND
          ? `+₹${transaction.amount.toLocaleString('en-IN')}`
          : transaction.type === TransactionType.TRANSFER
          ? `₹${transaction.amount.toLocaleString('en-IN')}`
          : `-₹${transaction.amount.toLocaleString('en-IN')}`
      } · ${formatTransactionTime(transaction.incurredAt)} · ${
        transaction.paymentMethod || transaction.type
      }`
    : undefined;

  const items: LongPressMenuItem[] = [];
  if (transaction && onEdit) {
    items.push({
      key: 'edit',
      label: 'Edit Transaction',
      icon: 'Pencil',
      variant: 'primary',
      onPress: () => onEdit(transaction),
    });
  }
  if (transaction && onDuplicate) {
    items.push({
      key: 'duplicate',
      label: 'Duplicate (Log Again)',
      icon: 'Plus',
      variant: 'default',
      onPress: () => onDuplicate(transaction),
    });
  }
  if (transaction && onDelete) {
    items.push({
      key: 'delete',
      label: 'Delete Transaction',
      icon: 'Trash2',
      variant: 'danger',
      onPress: () => onDelete(transaction),
    });
  }

  return (
    <LongPressOptionMenu
      visible={Boolean(transaction)}
      title={transaction?.merchant || transaction?.category || 'Transaction'}
      subtitle={subtitle}
      items={items}
      onClose={onClose}
    />
  );
};
