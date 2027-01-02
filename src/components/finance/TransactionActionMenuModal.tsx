import React from 'react';
import { Transaction, TransactionType } from '../../api/types';
import { formatTransactionTime } from '../../utils/date';
import { formatPaise } from '../../utils/money';
import { refundContextLine, transactionQuietBadges } from '../../utils/refunds';
import { paymentMethodLabel, transactionTypeLabel } from '../../utils/transactionLabels';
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
  onOpenCollaborativeSource?: (tx: Transaction) => void;
}

export const TransactionActionMenuModal: React.FC<
  TransactionActionMenuModalProps
> = ({ transaction, onClose, onEdit, onDelete, onOpenCollaborativeSource }) => {
  const collab = transaction?.collaborativeMeta;

  const baseSubtitle = transaction
    ? `${
        transaction.type === TransactionType.INCOME ||
        transaction.type === TransactionType.REFUND ||
        transaction.type === TransactionType.REIMBURSEMENT ||
        transaction.type === TransactionType.CASHBACK
          ? `+₹${transaction.amount.toLocaleString('en-IN')}`
          : transaction.type === TransactionType.TRANSFER
          ? `₹${transaction.amount.toLocaleString('en-IN')}`
          : `-₹${transaction.amount.toLocaleString('en-IN')}`
      } · ${formatTransactionTime(transaction.incurredAt)} · ${
        paymentMethodLabel(transaction.paymentMethod) || transactionTypeLabel(transaction.type)
      }`
    : undefined;

  const collabParts: string[] = [];
  if (collab?.groupName) collabParts.push(`Group: ${collab.groupName}`);
  else if (collab?.friendDisplayName) collabParts.push(`With: ${collab.friendDisplayName}`);
  if (collab?.allocatedShareMinor) {
    collabParts.push(`Your share: ${formatPaise(collab.allocatedShareMinor)}`);
  }
  if (collab?.totalPaidMinor) {
    collabParts.push(`Outflow: ${formatPaise(collab.totalPaidMinor)}`);
  }
  if (collab?.isUnassignedAccount) {
    collabParts.push('Account unassigned');
  }

  // Lists keep their rows short, so everything else about the entry is shown here.
  const parts = transaction?.entryRows ?? [];
  const subtitle = transaction
    ? [
        baseSubtitle,
        parts.length > 1
          ? parts.map((p) => `${p.accountName || 'Account'} ${formatPaise(p.amountMinor ?? '0')}`).join(' + ')
          : transaction.accountName,
        collabParts.join(' · '),
        refundContextLine(transaction, transaction.merchant || transaction.category),
        collab ? '' : transactionQuietBadges(transaction).join(' · '),
        transaction.notes ? `"${transaction.notes}"` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : undefined;

  const items: LongPressMenuItem[] = [];
  if (transaction && collab && onOpenCollaborativeSource) {
    items.push({
      key: 'open-collab',
      label: collab.sharedExpenseId
        ? 'Open Shared Expense'
        : collab.groupId
        ? 'Open Group'
        : 'View in Groups',
      icon: 'Users',
      variant: 'primary',
      onPress: () => onOpenCollaborativeSource(transaction),
    });
  }
  if (transaction && onEdit) {
    items.push({
      key: 'edit',
      label: collab ? 'Assign Account / Edit Note' : 'Edit Transaction',
      icon: 'Pencil',
      variant: collab ? 'default' : 'primary',
      onPress: () => onEdit(transaction),
    });
  }
  // Collaborative-projected transactions must be deleted from their source group/expense
  if (transaction && onDelete && !collab) {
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
