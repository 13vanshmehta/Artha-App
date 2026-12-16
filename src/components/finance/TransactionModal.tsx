import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Keyboard,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { TRANSACTION_TYPE_LABELS, transactionTypeLabel } from '../../utils/transactionLabels';
import { describeApiError } from '../../utils/apiErrors';
import { Modal } from '../common/Modal';
import { CompactListSkeleton } from '../common/Skeleton';
import { AppIcon } from '../icons/AppIcon';
import { getCategoryIconConfig } from '../icons/categoryIcons';
import { useTheme } from '../../context/ThemeContext';
import { colors } from '../../theme/colors';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import {
  Account,
  AccountType,
  AdjustmentDirection,
  Category,
  CreateTransactionDto,
  Transaction,
  TransactionType,
  UpdateTransactionDto,
} from '../../api/types';
import { accountsApi } from '../../api/accounts';
import { categoriesApi } from '../../api/categories';
import { queryClient } from '../../state/queryClient';
import { generateClientTransactionId } from '../../utils/idempotency';
import { decimalInputToPaiseMinor, formatPaise, paiseMinorToDecimal, toPaiseBigInt } from '../../utils/money';
import { transactionsApi } from '../../api/transactions';
import { notificationService } from '../../services/notificationService';
import { useKeepFocusedInputVisible } from '../../hooks/useKeepFocusedInputVisible';
import { CalendarPickerModal } from '../common/CalendarPickerModal';
import {
  describeTransactionDay,
  formatTransactionTime,
  isSameLocalDay,
  startOfLocalDay,
  toLocalDateKey,
} from '../../utils/date';

/** The expense a refund is for, as shown in the "Refund for" card. */
interface RefundTarget {
  id: string;
  payee: string | null;
  amountMinor: string;
  occurredAt: string;
  /** Unknown when editing an existing refund whose expense was not loaded. */
  refundableMinor: string | null;
}
import type { ScrollViewInstance } from 'react-native';

export interface TransactionModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (
    dto: CreateTransactionDto | UpdateTransactionDto,
    existingId?: string,
  ) => Promise<void> | void;
  onDelete?: (id: string, merchant?: string) => Promise<void> | void;
  initialData?: Transaction | null;
  defaultType?: TransactionType;
  /** Day a new transaction is recorded on (e.g. the day picked in PE Tracker). Defaults to today. */
  defaultDate?: Date;
  /** Earliest day the date picker allows (the user's join day). */
  minDate?: Date;
}

export const BANK_PAYMENT_METHOD_OPTIONS: { key: string; label: string }[] = [
  { key: 'UPI', label: 'UPI' },
  { key: 'DEBIT_CARD', label: 'Debit Card' },
  { key: 'CREDIT_CARD', label: 'Credit Card' },
  { key: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { key: 'OTHER', label: 'Other' },
];

const DEFAULT_EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Transport',
  'Shopping',
  'Bills & Utilities',
];

const DEFAULT_INCOME_CATEGORIES = [
  'Salary',
  'Freelance',
  'Investments',
  'Gift',
];


export const getAccountEmoji = (type: AccountType | string) => {
  switch (type) {
    case AccountType.CASH:
      return '💵';
    case AccountType.BANK:
      return '🏦';
    case AccountType.WALLET:
      return '👛';
    case AccountType.CREDIT_CARD:
      return '💳';
    default:
      return '💰';
  }
};

export const TransactionModal: React.FC<TransactionModalProps> = ({
  visible,
  onClose,
  onSave,
  onDelete,
  initialData,
  defaultType = TransactionType.EXPENSE,
  defaultDate,
  minDate,
}) => {
  const { isDark, colors: themeColors } = useTheme();
  const styles = useMemo(() => createStyles(themeColors, isDark), [themeColors, isDark]);

  const [type, setType] = useState<TransactionType>(defaultType);
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [category, setCategory] = useState('Food & Dining');
  const [categoryId, setCategoryId] = useState<string | undefined>(undefined);
  const [accountId, setAccountId] = useState<string>('');
  const [destinationAccountId, setDestinationAccountId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<string>('UPI');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [adjustmentDirection, setAdjustmentDirection] = useState<AdjustmentDirection>(
    AdjustmentDirection.DECREASE,
  );
  const [originalTransactionId, setOriginalTransactionId] = useState('');

  // Accounts & Categories list
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  // New Category inline creation & long-press delete state
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCategoryLoading, setCreatingCategoryLoading] = useState(false);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId),
    [accounts, accountId],
  );

  // Sync paymentMethod automatically when Cash or Wallet account is chosen
  useEffect(() => {
    if (!selectedAccount) return;
    if (selectedAccount.type === AccountType.CASH) {
      setPaymentMethod('CASH');
    } else if (selectedAccount.type === AccountType.WALLET) {
      setPaymentMethod('WALLET');
    } else if (paymentMethod === 'CASH' || paymentMethod === 'WALLET') {
      setPaymentMethod('UPI');
    }
    // Only an account change should coerce the method; the user's own pick of
    // a bank method must not re-trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccount?.id, selectedAccount?.type]);

  // Add Account Modal State
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const [addAccountTarget, setAddAccountTarget] = useState<'source' | 'destination'>('source');
  const [newAccountName, setNewAccountName] = useState('');
  const [newAccountType, setNewAccountType] = useState<AccountType>(AccountType.BANK);
  const [newAccountBalance, setNewAccountBalance] = useState('');
  const [addingAccountLoading, setAddingAccountLoading] = useState(false);

  // Submitting state and idempotency key
  const [submitting, setSubmitting] = useState(false);
  // The day the transaction happened. Time of day is filled in on save.
  const [txDate, setTxDate] = useState<Date>(() => startOfLocalDay());
  // Which calendar is open: the transaction's date, or the day browsed for refunds.
  const [datePickerTarget, setDatePickerTarget] = useState<'tx' | 'refundBrowse' | null>(null);

  // REFUND: pick the expense being refunded, one day of expenses at a time.
  const [refundTarget, setRefundTarget] = useState<RefundTarget | null>(null);
  const [refundBrowseDate, setRefundBrowseDate] = useState<Date>(() => startOfLocalDay());
  const [refundDayExpenses, setRefundDayExpenses] = useState<Transaction[]>([]);
  const [refundDayLoading, setRefundDayLoading] = useState(false);
  const [refundDayError, setRefundDayError] = useState<string | null>(null);
  const clientTxIdRef = useRef<string>(generateClientTransactionId());
  const bodyScrollRef = useRef<ScrollViewInstance>(null);
  useKeepFocusedInputVisible(bodyScrollRef);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Load accounts and categories from backend
  const loadMetadata = useCallback(async () => {
    try {
      const [fetchedAccounts, fetchedCategories] = await Promise.allSettled([
        accountsApi.getAccounts(),
        categoriesApi.getCategories(),
      ]);

      if (!isMountedRef.current) return;

      if (fetchedAccounts.status === 'fulfilled' && fetchedAccounts.value.length > 0) {
        setAccounts(fetchedAccounts.value);
        setAccountId((curr) => {
          if (curr) return curr;
          const defaultAcc =
            fetchedAccounts.value.find((a) => a.isDefault) || fetchedAccounts.value[0];
          return defaultAcc.id;
        });
      } else {
        setAccounts([]);
      }

      if (fetchedCategories.status === 'fulfilled' && fetchedCategories.value.length > 0) {
        setCategories(fetchedCategories.value);
      }
    } catch {
      // Fallback defaults in place
    }
  }, []);

  useEffect(() => {
    if (visible) {
      loadMetadata();
    }
  }, [visible, loadMetadata]);

  // Sync initialData or reset on open
  useEffect(() => {
    if (!visible) return;

    const today = startOfLocalDay();
    if (initialData?.incurredAt && !Number.isNaN(new Date(initialData.incurredAt).getTime())) {
      setTxDate(startOfLocalDay(new Date(initialData.incurredAt)));
    } else if (defaultDate && startOfLocalDay(defaultDate).getTime() <= today.getTime()) {
      setTxDate(startOfLocalDay(defaultDate));
    } else {
      setTxDate(today);
    }
    setDatePickerTarget(null);
    setRefundBrowseDate(
      initialData?.refundOf
        ? startOfLocalDay(new Date(initialData.refundOf.occurredAt))
        : defaultDate && startOfLocalDay(defaultDate).getTime() <= today.getTime()
        ? startOfLocalDay(defaultDate)
        : today,
    );
    setRefundTarget(
      initialData?.refundOf
        ? {
            id: initialData.refundOf.id,
            payee: initialData.refundOf.payee,
            amountMinor: initialData.refundOf.amountMinor,
            occurredAt: initialData.refundOf.occurredAt,
            refundableMinor: null,
          }
        : null,
    );

    if (initialData) {
      const initType = initialData.type || TransactionType.EXPENSE;
      setType(initType);
      setAmount(initialData.amount ? String(initialData.amount) : '');
      setMerchant(initialData.merchant || '');
      setCategory(initialData.category || 'Food & Dining');
      setCategoryId(initialData.categoryId || undefined);

      const fallbackAccId = accounts[0]?.id || '';
      if (initType === TransactionType.TRANSFER) {
        setAccountId(initialData.accountId || fallbackAccId);
        setDestinationAccountId(initialData.destinationAccountId || '');
      } else if (initType === TransactionType.INCOME || initType === TransactionType.REFUND) {
        setAccountId(initialData.destinationAccountId || initialData.accountId || fallbackAccId);
        setDestinationAccountId('');
      } else if (initType === TransactionType.ADJUSTMENT) {
        setAccountId(initialData.accountId || fallbackAccId);
        setAdjustmentDirection(initialData.adjustmentDirection || AdjustmentDirection.DECREASE);
      } else {
        setAccountId(initialData.accountId || fallbackAccId);
      }

      setPaymentMethod(initialData.paymentMethod || 'UPI');
      setNotes(initialData.notes || '');
      setReason(initialData.notes || '');
      setOriginalTransactionId(initialData.originalTransactionId || '');
    } else {
      setType(defaultType);
      setAmount('');
      setMerchant('');

      const isIncome = defaultType === TransactionType.INCOME;
      const initialCatName =
        isIncome
          ? 'Salary'
          : defaultType === TransactionType.REFUND
          ? 'Refund'
          : 'Food & Dining';
      setCategory(initialCatName);
      const catMatch = categories.find(
        (c) =>
          c.name.toLowerCase() === initialCatName.toLowerCase() &&
          (isIncome ? c.type === 'INCOME' : c.type === 'EXPENSE'),
      );
      setCategoryId(catMatch?.id);

      setAccountId((curr) => {
        if (curr && accounts.some((a) => a.id === curr)) return curr;
        const defaultAcc = accounts.find((a) => a.isDefault) || accounts[0];
        return defaultAcc?.id || '';
      });
      setDestinationAccountId('');
      setPaymentMethod('UPI');
      setNotes('');
      setReason('');
      setAdjustmentDirection(AdjustmentDirection.DECREASE);
      setOriginalTransactionId('');
      // Fresh idempotency key for new transaction
      clientTxIdRef.current = generateClientTransactionId();
    }
    setIsCreatingCategory(false);
    setNewCategoryName('');
    setDeletingCategoryId(null);
    setIsAddingAccount(false);
    setNewAccountName('');
    // Resets the form when it opens or its target changes. Accounts/categories
    // are deliberately not deps: a background reload must not wipe user input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData, defaultType, defaultDate, visible]);

  const handleTypeSelect = (selected: TransactionType) => {
    setType(selected);
    if (selected === TransactionType.REFUND && !refundTarget) {
      setRefundBrowseDate(txDate);
    }
    const isIncome = selected === TransactionType.INCOME;
    const catName =
      isIncome
        ? 'Salary'
        : selected === TransactionType.REFUND
        ? 'Refund'
        : selected === TransactionType.TRANSFER
        ? 'Transfer'
        : selected === TransactionType.ADJUSTMENT
        ? 'Adjustment'
        : 'Food & Dining';
    setCategory(catName);
    const match = categories.find(
      (c) =>
        c.name.toLowerCase() === catName.toLowerCase() &&
        (isIncome ? c.type === 'INCOME' : c.type === 'EXPENSE'),
    );
    setCategoryId(match?.id);
  };

  const availableCategories = useMemo(() => {
    // A refund gives back money from an expense, so it uses expense categories.
    const isIncomeType = type === TransactionType.INCOME;
    const backendMatching = categories.filter((c) =>
      isIncomeType ? c.type === 'INCOME' || c.type === 'ALL' : c.type === 'EXPENSE' || c.type === 'ALL',
    );

    if (backendMatching.length > 0) {
      // The server already returns exactly the user's list: the broad
      // defaults they have not hidden plus their own categories, in order.
      return backendMatching.map((c) => ({
        id: c.id,
        name: c.name,
        isCustom: Boolean(c.isCustom),
      }));
    }

    const defaultNames = isIncomeType ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
    return defaultNames.map((name) => ({ id: `default-${name}`, name, isCustom: false }));
  }, [categories, type]);

  const handleDeleteCategory = async (cat: { id: string; name: string; isCustom: boolean }) => {
    // Placeholder chips (shown only while offline) have no server id.
    if (cat.id.startsWith('default-')) {
      setDeletingCategoryId(null);
      return;
    }
    try {
      await categoriesApi.deleteCategory(cat.id);
      setCategories((prev) => prev.filter((c) => c.id !== cat.id));
      if (category === cat.name) {
        const fallback = availableCategories.find((c) => c.id !== cat.id);
        setCategory(fallback?.name || '');
        setCategoryId(fallback && !fallback.id.startsWith('default-') ? fallback.id : undefined);
      }
      setDeletingCategoryId(null);
      toast.success(`Deleted "${cat.name}"`);
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'remove the category');
      toast.error(message, title);
      setDeletingCategoryId(null);
    }
  };

  const handleCreateCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      toast.error('Please enter a category name.', 'Category Required');
      return;
    }

    setCreatingCategoryLoading(true);
    try {
      const created = await categoriesApi.createCategory({
        name: trimmed,
        icon: 'Tag',
        color: colors.bluePrimary,
        type: type === TransactionType.INCOME ? 'INCOME' : 'EXPENSE',
      });
      setCategories((prev) => [
        ...prev.filter((c) => c.id !== created.id),
        { ...created, isCustom: true },
      ]);
      setCategory(created.name);
      setCategoryId(created.id);
      setIsCreatingCategory(false);
      setNewCategoryName('');
      toast.success(`Category "${created.name}" created.`, 'Category Added');
    } catch (err: any) {
      // Never pretend it worked: an unsaved category cannot be recorded later.
      const { title, message } = describeApiError(err, 'create the category');
      toast.error(message, title);
    } finally {
      setCreatingCategoryLoading(false);
    }
  };

  const handleOpenAddAccount = (target: 'source' | 'destination') => {
    setAddAccountTarget(target);
    setNewAccountName('');
    setNewAccountType(AccountType.BANK);
    setNewAccountBalance('');
    setIsAddingAccount(true);
  };

  const handleCreateAccount = async () => {
    const trimmedName = newAccountName.trim();
    if (!trimmedName) {
      toast.error('Please enter an account name.', 'Account Name Required');
      return;
    }

    setAddingAccountLoading(true);
    try {
      const initBal = parseFloat(newAccountBalance.trim());
      const newAcc = await accountsApi.createAccount({
        name: trimmedName,
        type: newAccountType,
        initialBalance: isNaN(initBal) ? 0 : initBal,
      });

      queryClient.invalidateQueries(['accounts']);
      queryClient.invalidateQueries(['home']);

      setAccounts((prev) => [...prev, newAcc]);
      if (addAccountTarget === 'destination') {
        setDestinationAccountId(newAcc.id);
      } else {
        setAccountId(newAcc.id);
      }

      setIsAddingAccount(false);
      toast.success(`Account "${newAcc.name}" created.`, 'Account Added');
      notificationService.addNotification({
        title: 'Account Linked',
        message: `New account "${newAcc.name}" has been created.`,
        iconName: 'Wallet',
        iconColor: '#084887',
        iconBg: '#E0F2FE',
        payload: { accountId: newAcc.id },
      });
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'create the account');
      toast.error(message, title);
    } finally {
      setAddingAccountLoading(false);
    }
  };

  const handleSave = async () => {
    const numAmount = parseFloat(amount.trim());
    if (isNaN(numAmount) || numAmount <= 0) {
      toast.error('Please enter a valid amount greater than 0.', 'Invalid Amount');
      return;
    }

    if (!accountId) {
      const accountLabel =
        type === TransactionType.INCOME || type === TransactionType.REFUND
          ? 'Received Into'
          : type === TransactionType.EXPENSE
          ? 'Paid From'
          : type === TransactionType.TRANSFER
          ? 'Transfer From'
          : 'Account';
      toast.error(`Please select an account for ${accountLabel}.`, 'Account Required');
      return;
    }

    const effectivePaymentMethod =
      selectedAccount?.type === AccountType.CASH
        ? 'CASH'
        : selectedAccount?.type === AccountType.WALLET
        ? 'WALLET'
        : paymentMethod || 'UPI';

    if (type === TransactionType.EXPENSE) {
      if (!category) {
        toast.error('Please select a category.', 'Category Required');
        return;
      }
      if (!merchant.trim()) {
        toast.error('Please enter who you paid (Merchant / Person).', 'Paid To Required');
        return;
      }
    } else if (type === TransactionType.INCOME) {
      if (!category) {
        toast.error('Please select a category.', 'Category Required');
        return;
      }
      if (!merchant.trim()) {
        toast.error('Please enter where the income came from.', 'Source Required');
        return;
      }
    } else if (type === TransactionType.TRANSFER) {
      if (!destinationAccountId) {
        toast.error('Please select a destination account for the transfer.', 'Transfer Destination');
        return;
      }
      if (destinationAccountId === accountId) {
        toast.error('Source and destination accounts cannot be the same.', 'Invalid Transfer');
        return;
      }
    } else if (type === TransactionType.REFUND) {
      if (!refundTarget || !originalTransactionId) {
        toast.error('Choose the expense this refund/cashback is for.', 'Expense Required');
        return;
      }
      if (refundExpenseDay && txDate.getTime() < refundExpenseDay.getTime()) {
        toast.error('A refund/cashback cannot be dated before its expense.', 'Check the Date');
        return;
      }
    } else if (type === TransactionType.ADJUSTMENT) {
      if (!reason.trim()) {
        toast.error('Please provide a reason for the adjustment.', 'Reason Required');
        return;
      }
    }

    let defaultTitle = category;
    if (type === TransactionType.EXPENSE) {
      defaultTitle = merchant.trim() || category;
    } else if (type === TransactionType.INCOME) {
      defaultTitle = merchant.trim() || 'Income Deposit';
    } else if (type === TransactionType.TRANSFER) {
      const fromAcc = accounts.find((a) => a.id === accountId)?.name || 'Account';
      const toAcc = accounts.find((a) => a.id === destinationAccountId)?.name || 'Account';
      defaultTitle = `Transfer: ${fromAcc} → ${toAcc}`;
    } else if (type === TransactionType.REFUND) {
      defaultTitle = merchant.trim() || refundTarget?.payee || 'Refund/Cashback';
    } else if (type === TransactionType.ADJUSTMENT) {
      defaultTitle = `Balance Adjustment (${adjustmentDirection === AdjustmentDirection.INCREASE ? '+' : '-'})`;
    }

    const payload: CreateTransactionDto = {
      clientTransactionId: clientTxIdRef.current,
      type,
      amount: Math.round(numAmount * 100) / 100,
      amountMinor: decimalInputToPaiseMinor(amount.trim()),
      category: type === TransactionType.TRANSFER || type === TransactionType.ADJUSTMENT ? '' : category,
      categoryId: type === TransactionType.TRANSFER || type === TransactionType.ADJUSTMENT ? undefined : categoryId,
      accountId,
      destinationAccountId:
        type === TransactionType.TRANSFER
          ? destinationAccountId
          : type === TransactionType.INCOME || type === TransactionType.REFUND
          ? accountId
          : undefined,
      paymentMethod:
        type === TransactionType.EXPENSE || type === TransactionType.INCOME
          ? effectivePaymentMethod
          : undefined,
      merchant: merchant.trim() || defaultTitle,
      notes: type === TransactionType.ADJUSTMENT ? reason.trim() : (notes.trim() || undefined),
      reason: type === TransactionType.ADJUSTMENT ? reason.trim() : undefined,
      adjustmentDirection: type === TransactionType.ADJUSTMENT ? adjustmentDirection : undefined,
      originalTransactionId: type === TransactionType.REFUND && originalTransactionId.trim() ? originalTransactionId.trim() : undefined,
      incurredAt: resolveIncurredAt(),
    };

    setSubmitting(true);
    try {
      await onSave(payload, initialData?.id);
      onClose();
    } catch {
      // Retain clientTxIdRef on error for idempotent retry!
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!initialData?.id || !onDelete) return;
    const confirmed = await alert.confirm({
      title: 'Delete Transaction',
      message: `Are you sure you want to delete this ${initialData.amount ? `₹${initialData.amount} ` : ''}transaction? This will reverse any account balance changes.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      isDestructive: true,
      icon: 'Trash2',
    });
    if (!confirmed) return;

    try {
      await onDelete(initialData.id, initialData.merchant || undefined);
      onClose();
    } catch {}
  };

  const isEditing = Boolean(initialData);

  // Load only the browsed day's expenses (light on the phone and the database).
  const showRefundBrowser = visible && type === TransactionType.REFUND && !refundTarget;
  const refundBrowseKey = toLocalDateKey(refundBrowseDate);
  useEffect(() => {
    if (!showRefundBrowser) return;
    let cancelled = false;
    setRefundDayLoading(true);
    setRefundDayError(null);
    transactionsApi
      .getTransactions({
        type: TransactionType.EXPENSE,
        startDate: refundBrowseKey,
        endDate: refundBrowseKey,
        limit: 50,
        sort: 'date_desc',
      })
      .then((res) => {
        if (!cancelled) setRefundDayExpenses(res.items || []);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setRefundDayExpenses([]);
          setRefundDayError(err?.message || 'Could not load expenses for this day.');
        }
      })
      .finally(() => {
        if (!cancelled) setRefundDayLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showRefundBrowser, refundBrowseKey]);

  const todayStart = startOfLocalDay();
  const refundBrowseMin = minDate ? startOfLocalDay(minDate) : new Date(2000, 0, 1);
  const canBrowseBack = refundBrowseDate.getTime() > refundBrowseMin.getTime();
  const canBrowseForward = refundBrowseDate.getTime() < todayStart.getTime();
  const shiftRefundBrowseDay = (days: number) => {
    const next = new Date(refundBrowseDate);
    next.setDate(next.getDate() + days);
    if (next.getTime() > todayStart.getTime() || next.getTime() < refundBrowseMin.getTime()) return;
    setRefundBrowseDate(startOfLocalDay(next));
  };

  const selectRefundExpense = (expense: Transaction) => {
    const refundable = expense.refundableMinor ?? expense.amountMinor ?? '0';
    setRefundTarget({
      id: expense.id,
      payee: expense.merchant ?? null,
      amountMinor: expense.amountMinor ?? '0',
      occurredAt: expense.incurredAt,
      refundableMinor: refundable,
    });
    setOriginalTransactionId(expense.id);
    setMerchant(expense.merchant || '');
    if (expense.category) setCategory(expense.category);
    setCategoryId(expense.categoryId || undefined);
    // Money usually comes back to the account it was paid from.
    if (accounts.some((a) => a.id === expense.accountId)) setAccountId(expense.accountId);
    // Suggest what is not yet refunded (or the full amount); the user can
    // enter any amount, less or more.
    if (!amount.trim()) {
      const suggested = toPaiseBigInt(refundable) > 0n ? refundable : expense.amountMinor ?? '0';
      setAmount(String(paiseMinorToDecimal(suggested)));
    }
    // A refund cannot be dated before its expense.
    const expenseDay = startOfLocalDay(new Date(expense.incurredAt));
    if (txDate.getTime() < expenseDay.getTime()) setTxDate(expenseDay);
  };

  const clearRefundTarget = () => {
    if (refundTarget) setRefundBrowseDate(startOfLocalDay(new Date(refundTarget.occurredAt)));
    setRefundTarget(null);
    setOriginalTransactionId('');
  };

  /**
   * Today → now. Another day → that day at the current time of day, so entries
   * keep a natural order. Editing without changing the day keeps the original
   * timestamp.
   */
  function resolveIncurredAt(): string {
    const original = initialData?.incurredAt ? new Date(initialData.incurredAt) : null;
    if (original && !Number.isNaN(original.getTime()) && isSameLocalDay(original, txDate)) {
      return original.toISOString();
    }
    const now = new Date();
    if (isSameLocalDay(txDate, now)) return now.toISOString();
    const at = new Date(txDate);
    at.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
    return at.toISOString();
  }

  // Never hide the transaction's own day, even if it predates the join day.
  const refundExpenseDay =
    type === TransactionType.REFUND && refundTarget
      ? startOfLocalDay(new Date(refundTarget.occurredAt))
      : null;
  const pickerMinDate =
    refundExpenseDay ??
    startOfLocalDay(
      new Date(Math.min((minDate ?? new Date(2000, 0, 1)).getTime(), txDate.getTime())),
    );

  const txDateLabel = (() => {
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const dayMonth = txDate.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: txDate.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
    });
    if (isSameLocalDay(txDate, now)) return `Today, ${dayMonth}`;
    if (isSameLocalDay(txDate, yesterday)) return `Yesterday, ${dayMonth}`;
    return `${txDate.toLocaleDateString('en-IN', { weekday: 'short' })}, ${dayMonth}`;
  })();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        // Android draws edge-to-edge, so the window no longer shrinks for the
        // keyboard: pad on both platforms or the form sits behind it.
        behavior="padding"
        style={styles.overlay}
      >
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={onClose}
        />

        <View style={styles.sheetContainer}>
          {/* Handle indicator */}
          <View style={styles.handleBar} />

          {/* Header */}
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>
              {isEditing ? 'Edit Transaction' : 'Record Transaction'}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.closeBtn}
            >
              <AppIcon name="X" size={18} color={isDark ? '#FFFFFF' : '#0F172A'} />
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={bodyScrollRef}
            style={styles.bodyScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {/* 1. Transaction Type Selector Tabs */}
            {!isEditing && (
              <View style={styles.typeTabsContainer}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.typeTabsScroll}>
                  {[
                    { key: TransactionType.EXPENSE, label: 'Expense', icon: 'ArrowDown' },
                    { key: TransactionType.INCOME, label: 'Income', icon: 'ArrowUp' },
                    { key: TransactionType.TRANSFER, label: 'Transfer', icon: 'ArrowRight' },
                    { key: TransactionType.REFUND, label: TRANSACTION_TYPE_LABELS[TransactionType.REFUND], icon: 'ArrowDownLeft' },
                    { key: TransactionType.ADJUSTMENT, label: 'Adjustment', icon: 'SlidersHorizontal' },
                  ].map((tab) => {
                    const isSelected = type === tab.key;
                    return (
                      <TouchableOpacity
                        key={tab.key}
                        style={[
                          styles.typeTab,
                          isSelected && styles.typeTabActive,
                          isSelected && tab.key === TransactionType.EXPENSE && styles.typeTabExpense,
                          isSelected && tab.key === TransactionType.INCOME && styles.typeTabIncome,
                          isSelected && tab.key === TransactionType.TRANSFER && styles.typeTabTransfer,
                          isSelected && tab.key === TransactionType.REFUND && styles.typeTabRefund,
                          isSelected && tab.key === TransactionType.ADJUSTMENT && styles.typeTabAdjustment,
                        ]}
                        onPress={() => handleTypeSelect(tab.key)}
                        activeOpacity={0.8}
                      >
                        <AppIcon
                          name={tab.icon as any}
                          size={14}
                          color={isSelected ? '#FFFFFF' : isDark ? '#A1A1AA' : '#64748B'}
                        />
                        <Text
                          style={[
                            styles.typeTabText,
                            isSelected && styles.typeTabTextActive,
                          ]}
                        >
                          {tab.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* 2. Amount-First Fast Entry */}
            <View style={styles.amountContainer}>
              <View style={styles.amountHeaderRow}>
                <Text style={[styles.amountLabel, { marginBottom: 0 }]}>AMOUNT</Text>
                <TouchableOpacity
                  style={styles.dateChip}
                  onPress={() => {
                    Keyboard.dismiss();
                    setDatePickerTarget('tx');
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Date: ${txDateLabel}. Tap to change`}
                  testID="transaction-date-chip"
                >
                  <AppIcon name="Calendar" size={13} color={isDark ? '#A1A1AA' : '#475569'} />
                  <Text style={styles.dateChipText}>{txDateLabel}</Text>
                  <AppIcon name="ChevronDown" size={13} color={isDark ? '#A1A1AA' : '#475569'} />
                </TouchableOpacity>
              </View>
              <View style={styles.amountInputRow}>
                <Text style={styles.currencySymbol}>₹</Text>
                <TextInput
                  style={styles.amountInput}
                  placeholder="0.00"
                  placeholderTextColor={isDark ? '#52525B' : '#94A3B8'}
                  keyboardType="numeric"
                  value={amount}
                  onChangeText={setAmount}
                  autoFocus={!isEditing}
                />
              </View>
            </View>

            {/* 3. Type-Specific Form Sections */}

            {/* Concise Helper Hint for Transfer / Refund / Adjustment */}
            {type === TransactionType.TRANSFER && (
              <View style={styles.typeHintBox}>
                <Text style={styles.typeHintText}>
                  Moves money between your own accounts (e.g. Bank → Cash or Wallet). Does not count as spending or income.
                </Text>
              </View>
            )}
            {type === TransactionType.REFUND && (
              <View style={styles.typeHintBox}>
                <Text style={styles.typeHintText}>
                  Money back for a past purchase: a refund or cashback, of any amount. Credits your selected account and lowers net spending.
                </Text>
              </View>
            )}
            {type === TransactionType.ADJUSTMENT && (
              <View style={styles.typeHintBox}>
                <Text style={styles.typeHintText}>
                  Reconciles an account to match your real-world balance (e.g. unlogged cash or bank interest).
                </Text>
              </View>
            )}

            {/* ======================================================== */}
            {/* 1. EXPENSE FORM                                          */}
            {/* ======================================================== */}
            {type === TransactionType.EXPENSE && (
              <>
                {/* Category (Required) */}
                <View style={styles.formGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.inputLabel}>Category</Text>
                    <Text style={styles.labelHint}>Hold a category to remove</Text>
                  </View>
                  <View style={styles.categoryPillsWrap}>
                    {availableCategories.map((cat) => {
                      const isSelected = category === cat.name;
                      const isDeleting = deletingCategoryId === cat.id;
                      const iconCfg = getCategoryIconConfig(cat.name, isDark);
                      return (
                        <View key={cat.id} style={styles.categoryChipOuter}>
                          <TouchableOpacity
                            style={[styles.categoryChip, isSelected && styles.categoryChipActive]}
                            onPress={() => {
                              setDeletingCategoryId(null);
                              setCategory(cat.name);
                              setCategoryId(cat.id.startsWith('default-') ? undefined : cat.id);
                            }}
                            onLongPress={() => {
                              // Any category can be removed: custom ones are archived,
                              // built-in ones hidden for this user. History keeps them.
                              if (!cat.id.startsWith('default-')) {
                                setDeletingCategoryId(isDeleting ? null : cat.id);
                              }
                            }}
                            delayLongPress={350}
                          >
                            <AppIcon
                              name={iconCfg.iconName}
                              size={13}
                              color={isSelected ? '#FFFFFF' : iconCfg.iconColor}
                            />
                            <Text style={[styles.categoryChipText, isSelected && styles.categoryChipTextActive]}>
                              {cat.name}
                            </Text>
                          </TouchableOpacity>
                          {isDeleting && (
                            <TouchableOpacity
                              style={styles.categoryDeleteBadge}
                              onPress={() => handleDeleteCategory(cat)}
                              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            >
                              <AppIcon name="X" size={10} color="#FFFFFF" strokeWidth={3} />
                            </TouchableOpacity>
                          )}
                        </View>
                      );
                    })}
                    <TouchableOpacity
                      style={styles.createCatBtn}
                      onPress={() => {
                        setDeletingCategoryId(null);
                        setIsCreatingCategory(true);
                      }}
                    >
                      <AppIcon name="Plus" size={13} color={colors.bluePrimary} />
                      <Text style={styles.createCatBtnText}>New Category</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Paid From (User Accounts) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Paid From</Text>
                  <View style={styles.pillSelectorRow}>
                    {accounts.map((acc) => (
                      <TouchableOpacity
                        key={acc.id}
                        style={[styles.accountPill, accountId === acc.id && styles.accountPillActive]}
                        onPress={() => setAccountId(acc.id)}
                      >
                        <Text style={styles.accountEmoji}>{getAccountEmoji(acc.type)}</Text>
                        <Text style={[styles.accountPillText, accountId === acc.id && styles.accountPillTextActive]}>
                          {acc.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                    <TouchableOpacity
                      style={styles.addAccountBtn}
                      onPress={() => handleOpenAddAccount('source')}
                    >
                      <AppIcon name="Plus" size={13} color={colors.bluePrimary} />
                      <Text style={styles.addAccountBtnText}>Add Account</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Payment Method: hidden for Cash and Wallet accounts; shown for Bank/Card */}
                {selectedAccount?.type !== AccountType.CASH &&
                  selectedAccount?.type !== AccountType.WALLET && (
                    <View style={styles.formGroup}>
                      <Text style={styles.inputLabel}>Payment Method</Text>
                      <View style={styles.pillSelectorRow}>
                        {BANK_PAYMENT_METHOD_OPTIONS.map((method) => {
                          const isSelected = paymentMethod === method.key;
                          return (
                            <TouchableOpacity
                              key={method.key}
                              style={[styles.smallPill, isSelected && styles.smallPillActive]}
                              onPress={() => setPaymentMethod(method.key)}
                            >
                              <Text style={[styles.smallPillText, isSelected && styles.smallPillTextActive]}>
                                {method.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}

                {/* Paid To / Merchant (Required) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Paid To (Merchant / Person) *</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g. Starbucks, Swiggy, Amazon, Rent"
                    placeholderTextColor={isDark ? '#52525B' : '#94A3B8'}
                    value={merchant}
                    onChangeText={setMerchant}
                  />
                </View>

                {/* Notes (Optional) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Note (Optional)</Text>
                  <TextInput
                    style={[styles.textInput, styles.notesInput]}
                    placeholder="Add contextual note or reference..."
                    placeholderTextColor={isDark ? '#52525B' : '#94A3B8'}
                    value={notes}
                    onChangeText={setNotes}
                    multiline
                    numberOfLines={2}
                  />
                </View>
              </>
            )}

            {/* ======================================================== */}
            {/* 2. INCOME FORM                                           */}
            {/* ======================================================== */}
            {type === TransactionType.INCOME && (
              <>
                {/* Category (Required) */}
                <View style={styles.formGroup}>
                  <View style={styles.labelRow}>
                    <Text style={styles.inputLabel}>Category</Text>
                    <Text style={styles.labelHint}>Hold a category to remove</Text>
                  </View>
                  <View style={styles.categoryPillsWrap}>
                    {availableCategories.map((cat) => {
                      const isSelected = category === cat.name;
                      const isDeleting = deletingCategoryId === cat.id;
                      return (
                        <View key={cat.id} style={styles.categoryChipOuter}>
                          <TouchableOpacity
                            style={[styles.categoryChip, isSelected && styles.categoryChipIncomeActive]}
                            onPress={() => {
                              setDeletingCategoryId(null);
                              setCategory(cat.name);
                              setCategoryId(cat.id.startsWith('default-') ? undefined : cat.id);
                            }}
                            onLongPress={() => {
                              // Any category can be removed: custom ones are archived,
                              // built-in ones hidden for this user. History keeps them.
                              if (!cat.id.startsWith('default-')) {
                                setDeletingCategoryId(isDeleting ? null : cat.id);
                              }
                            }}
                            delayLongPress={350}
                          >
                            <Text style={[styles.categoryChipText, isSelected && styles.categoryChipTextActive]}>
                              {cat.name}
                            </Text>
                          </TouchableOpacity>
                          {isDeleting && (
                            <TouchableOpacity
                              style={styles.categoryDeleteBadge}
                              onPress={() => handleDeleteCategory(cat)}
                              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            >
                              <AppIcon name="X" size={10} color="#FFFFFF" strokeWidth={3} />
                            </TouchableOpacity>
                          )}
                        </View>
                      );
                    })}
                    <TouchableOpacity
                      style={styles.createCatBtn}
                      onPress={() => {
                        setDeletingCategoryId(null);
                        setIsCreatingCategory(true);
                      }}
                    >
                      <AppIcon name="Plus" size={13} color="#16A34A" />
                      <Text style={[styles.createCatBtnText, { color: '#16A34A' }]}>New Category</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Received Into (User Accounts) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Received Into</Text>
                  <View style={styles.pillSelectorRow}>
                    {accounts.map((acc) => (
                      <TouchableOpacity
                        key={acc.id}
                        style={[styles.accountPill, accountId === acc.id && styles.accountPillIncomeActive]}
                        onPress={() => setAccountId(acc.id)}
                      >
                        <Text style={styles.accountEmoji}>{getAccountEmoji(acc.type)}</Text>
                        <Text style={[styles.accountPillText, accountId === acc.id && styles.accountPillTextActive]}>
                          {acc.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                    <TouchableOpacity
                      style={styles.addAccountBtn}
                      onPress={() => handleOpenAddAccount('source')}
                    >
                      <AppIcon name="Plus" size={13} color="#16A34A" />
                      <Text style={[styles.addAccountBtnText, { color: '#16A34A' }]}>Add Account</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Payment Method for Bank/Card accounts */}
                {selectedAccount?.type !== AccountType.CASH &&
                  selectedAccount?.type !== AccountType.WALLET && (
                    <View style={styles.formGroup}>
                      <Text style={styles.inputLabel}>Received Via</Text>
                      <View style={styles.pillSelectorRow}>
                        {BANK_PAYMENT_METHOD_OPTIONS.map((method) => {
                          const isSelected = paymentMethod === method.key;
                          return (
                            <TouchableOpacity
                              key={method.key}
                              style={[styles.smallPill, isSelected && styles.smallPillActive]}
                              onPress={() => setPaymentMethod(method.key)}
                            >
                              <Text style={[styles.smallPillText, isSelected && styles.smallPillTextActive]}>
                                {method.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}

                {/* Received From (Required) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Received From (Source / Payer) *</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g. Employer, Client Name, Dividend"
                    placeholderTextColor={isDark ? '#52525B' : '#94A3B8'}
                    value={merchant}
                    onChangeText={setMerchant}
                  />
                </View>

                {/* Note (Optional) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Note (Optional)</Text>
                  <TextInput
                    style={[styles.textInput, styles.notesInput]}
                    placeholder="Add contextual note or reference..."
                    placeholderTextColor={isDark ? '#52525B' : '#94A3B8'}
                    value={notes}
                    onChangeText={setNotes}
                    multiline
                    numberOfLines={2}
                  />
                </View>
              </>
            )}

            {/* ======================================================== */}
            {/* 3. TRANSFER FORM (NO Category, NO Payment Method)        */}
            {/* ======================================================== */}
            {type === TransactionType.TRANSFER && (
              <>
                <View style={styles.transferFlowCard}>
                  {/* Transfer From */}
                  <View style={styles.formGroup}>
                    <Text style={styles.inputLabel}>Transfer From</Text>
                    <View style={styles.pillSelectorRow}>
                      {accounts.map((acc) => (
                        <TouchableOpacity
                          key={acc.id}
                          style={[styles.accountPill, accountId === acc.id && styles.accountPillTransferActive]}
                          onPress={() => setAccountId(acc.id)}
                        >
                          <Text style={styles.accountEmoji}>{getAccountEmoji(acc.type)}</Text>
                          <Text style={[styles.accountPillText, accountId === acc.id && styles.accountPillTextActive]}>
                            {acc.name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                      <TouchableOpacity
                        style={styles.addAccountBtn}
                        onPress={() => handleOpenAddAccount('source')}
                      >
                        <AppIcon name="Plus" size={13} color={colors.navyPrimary} />
                        <Text style={[styles.addAccountBtnText, { color: colors.navyPrimary }]}>Add Account</Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={styles.transferArrowRow}>
                    <View style={styles.transferArrowBadge}>
                      <AppIcon name="ArrowDown" size={16} color={colors.navyPrimary} />
                    </View>
                  </View>

                  {/* Transfer To */}
                  <View style={styles.formGroup}>
                    <Text style={styles.inputLabel}>Transfer To</Text>
                    <View style={styles.pillSelectorRow}>
                      {accounts.map((acc) => {
                        const isSource = acc.id === accountId;
                        const isSelected = destinationAccountId === acc.id;
                        return (
                          <TouchableOpacity
                            key={acc.id}
                            disabled={isSource}
                            style={[
                              styles.accountPill,
                              isSelected && styles.accountPillTransferActive,
                              isSource && styles.accountPillDisabled,
                            ]}
                            onPress={() => setDestinationAccountId(acc.id)}
                          >
                            <Text style={styles.accountEmoji}>{getAccountEmoji(acc.type)}</Text>
                            <Text
                              style={[
                                styles.accountPillText,
                                isSelected && styles.accountPillTextActive,
                                isSource && styles.accountPillTextDisabled,
                              ]}
                            >
                              {acc.name} {isSource ? '(Source)' : ''}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                      <TouchableOpacity
                        style={styles.addAccountBtn}
                        onPress={() => handleOpenAddAccount('destination')}
                      >
                        <AppIcon name="Plus" size={13} color={colors.navyPrimary} />
                        <Text style={[styles.addAccountBtnText, { color: colors.navyPrimary }]}>Add Account</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>

                {/* Note (Optional) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Note (Optional)</Text>
                  <TextInput
                    style={[styles.textInput, styles.notesInput]}
                    placeholder="Add contextual note or reference..."
                    placeholderTextColor={isDark ? '#52525B' : '#94A3B8'}
                    value={notes}
                    onChangeText={setNotes}
                    multiline
                    numberOfLines={2}
                  />
                </View>
              </>
            )}

            {/* ======================================================== */}
            {/* 4. REFUND FORM (NO Payment Method)                       */}
            {/* ======================================================== */}
            {type === TransactionType.REFUND && (
              <>
                {/* Received Into */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Received Into</Text>
                  <View style={styles.pillSelectorRow}>
                    {accounts.map((acc) => (
                      <TouchableOpacity
                        key={acc.id}
                        style={[styles.accountPill, accountId === acc.id && styles.accountPillRefundActive]}
                        onPress={() => setAccountId(acc.id)}
                      >
                        <Text style={styles.accountEmoji}>{getAccountEmoji(acc.type)}</Text>
                        <Text style={[styles.accountPillText, accountId === acc.id && styles.accountPillTextActive]}>
                          {acc.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                    <TouchableOpacity
                      style={styles.addAccountBtn}
                      onPress={() => handleOpenAddAccount('source')}
                    >
                      <AppIcon name="Plus" size={13} color="#0284C7" />
                      <Text style={[styles.addAccountBtnText, { color: '#0284C7' }]}>Add Account</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Refund For: the expense being refunded (required) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Refund/Cashback For *</Text>
                  {refundTarget ? (
                    <View style={styles.refundTargetCard} testID="refund-target-card">
                      <View style={{ flex: 1 }}>
                        <Text style={styles.refundTargetTitle} numberOfLines={1}>
                          {refundTarget.payee || 'Expense'}
                        </Text>
                        <Text style={styles.refundTargetMeta}>
                          {formatPaise(refundTarget.amountMinor)} spent{' '}
                          {describeTransactionDay(refundTarget.occurredAt)}
                          {refundTarget.refundableMinor !== null &&
                          refundTarget.refundableMinor !== refundTarget.amountMinor
                            ? ` · ${formatPaise(refundTarget.refundableMinor)} not yet refunded`
                            : ''}
                        </Text>
                      </View>
                      {!isEditing && (
                        <TouchableOpacity
                          onPress={clearRefundTarget}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          style={styles.refundChangeBtn}
                        >
                          <Text style={styles.refundChangeText}>Change</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ) : (
                    <View style={styles.refundBrowser}>
                      <View style={styles.refundDayNav}>
                        <TouchableOpacity
                          style={[styles.refundDayArrow, !canBrowseBack && styles.refundDayArrowDisabled]}
                          onPress={() => shiftRefundBrowseDay(-1)}
                          disabled={!canBrowseBack}
                          accessibilityLabel="Previous day"
                          testID="refund-day-prev"
                        >
                          <AppIcon name="ChevronLeft" size={16} color={isDark ? '#E4E4E7' : '#0F172A'} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.refundDayLabelBtn}
                          onPress={() => {
                            Keyboard.dismiss();
                            setDatePickerTarget('refundBrowse');
                          }}
                          accessibilityLabel="Pick a day"
                          testID="refund-day-label"
                        >
                          <AppIcon name="Calendar" size={13} color={isDark ? '#A1A1AA' : '#475569'} />
                          <Text style={styles.refundDayLabel}>
                            {refundBrowseDate.toLocaleDateString('en-IN', {
                              weekday: 'short',
                              day: 'numeric',
                              month: 'short',
                              year:
                                refundBrowseDate.getFullYear() !== todayStart.getFullYear()
                                  ? 'numeric'
                                  : undefined,
                            })}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.refundDayArrow, !canBrowseForward && styles.refundDayArrowDisabled]}
                          onPress={() => shiftRefundBrowseDay(1)}
                          disabled={!canBrowseForward}
                          accessibilityLabel="Next day"
                          testID="refund-day-next"
                        >
                          <AppIcon name="ChevronRight" size={16} color={isDark ? '#E4E4E7' : '#0F172A'} />
                        </TouchableOpacity>
                      </View>

                      {refundDayLoading ? (
                        <CompactListSkeleton count={2} />
                      ) : refundDayError ? (
                        <Text style={styles.refundEmptyText}>{refundDayError}</Text>
                      ) : refundDayExpenses.length === 0 ? (
                        <Text style={styles.refundEmptyText}>
                          No expenses on this day. Use the arrows or the date to look on another day.
                        </Text>
                      ) : (
                        refundDayExpenses.map((exp) => {
                          const refundable = exp.refundableMinor ?? exp.amountMinor ?? '0';
                          const fullyRefunded = toPaiseBigInt(refundable) <= 0n;
                          const partly = !fullyRefunded && refundable !== exp.amountMinor;
                          return (
                            <TouchableOpacity
                              key={exp.id}
                              style={styles.refundExpenseRow}
                              onPress={() => selectRefundExpense(exp)}
                              testID={`refund-expense-${exp.id}`}
                            >
                              <View style={{ flex: 1 }}>
                                <Text style={styles.refundTargetTitle} numberOfLines={1}>
                                  {exp.merchant || exp.category}
                                </Text>
                                <Text style={styles.refundTargetMeta} numberOfLines={1}>
                                  {exp.category} · {formatTransactionTime(exp.incurredAt)}
                                  {exp.accountName ? ` · ${exp.accountName}` : ''}
                                </Text>
                              </View>
                              <View style={{ alignItems: 'flex-end' }}>
                                <Text style={styles.refundExpenseAmount}>{formatPaise(exp.amountMinor)}</Text>
                                {(fullyRefunded || partly) && (
                                  <Text style={styles.refundTargetMeta}>
                                    {fullyRefunded ? 'Refunded' : `${formatPaise(refundable)} not refunded`}
                                  </Text>
                                )}
                              </View>
                            </TouchableOpacity>
                          );
                        })
                      )}
                    </View>
                  )}
                </View>

                {/* Original Merchant / Payee (Required) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Received From</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="e.g. Amazon, Paytm Cashback, Airline"
                    placeholderTextColor={isDark ? '#52525B' : '#94A3B8'}
                    value={merchant}
                    onChangeText={setMerchant}
                  />
                </View>

                {/* Note (Optional) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Note (Optional)</Text>
                  <TextInput
                    style={[styles.textInput, styles.notesInput]}
                    placeholder="Add contextual note or reference..."
                    placeholderTextColor={isDark ? '#52525B' : '#94A3B8'}
                    value={notes}
                    onChangeText={setNotes}
                    multiline
                    numberOfLines={2}
                  />
                </View>
              </>
            )}

            {/* ======================================================== */}
            {/* 5. ADJUSTMENT FORM (NO Category, NO Payment Method)      */}
            {/* ======================================================== */}
            {type === TransactionType.ADJUSTMENT && (
              <>
                {/* Account */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Account</Text>
                  <View style={styles.pillSelectorRow}>
                    {accounts.map((acc) => (
                      <TouchableOpacity
                        key={acc.id}
                        style={[styles.accountPill, accountId === acc.id && styles.accountPillAdjustmentActive]}
                        onPress={() => setAccountId(acc.id)}
                      >
                        <Text style={styles.accountEmoji}>{getAccountEmoji(acc.type)}</Text>
                        <Text style={[styles.accountPillText, accountId === acc.id && styles.accountPillTextActive]}>
                          {acc.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                    <TouchableOpacity
                      style={styles.addAccountBtn}
                      onPress={() => handleOpenAddAccount('source')}
                    >
                      <AppIcon name="Plus" size={13} color="#D97706" />
                      <Text style={[styles.addAccountBtnText, { color: '#D97706' }]}>Add Account</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Direction */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Direction</Text>
                  <View style={styles.directionRow}>
                    <TouchableOpacity
                      style={[
                        styles.directionBtn,
                        adjustmentDirection === AdjustmentDirection.INCREASE && styles.directionIncreaseActive,
                      ]}
                      onPress={() => setAdjustmentDirection(AdjustmentDirection.INCREASE)}
                    >
                      <AppIcon
                        name="Plus"
                        size={16}
                        color={adjustmentDirection === AdjustmentDirection.INCREASE ? '#FFFFFF' : '#16A34A'}
                      />
                      <Text
                        style={[
                          styles.directionBtnText,
                          adjustmentDirection === AdjustmentDirection.INCREASE && styles.directionBtnTextActive,
                        ]}
                      >
                        Increase (+)
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.directionBtn,
                        adjustmentDirection === AdjustmentDirection.DECREASE && styles.directionDecreaseActive,
                      ]}
                      onPress={() => setAdjustmentDirection(AdjustmentDirection.DECREASE)}
                    >
                      <AppIcon
                        name="Minus"
                        size={16}
                        color={adjustmentDirection === AdjustmentDirection.DECREASE ? '#FFFFFF' : '#DC2626'}
                      />
                      <Text
                        style={[
                          styles.directionBtnText,
                          adjustmentDirection === AdjustmentDirection.DECREASE && styles.directionBtnTextActive,
                        ]}
                      >
                        Decrease (-)
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Reason (Required for Adjustment!) */}
                <View style={styles.formGroup}>
                  <Text style={styles.inputLabel}>Reason (Required)</Text>
                  <TextInput
                    style={[styles.textInput, styles.notesInput]}
                    placeholder="e.g. Cash count reconciliation, bank fee correction..."
                    placeholderTextColor={isDark ? '#52525B' : '#94A3B8'}
                    value={reason}
                    onChangeText={setReason}
                    multiline
                    numberOfLines={2}
                  />
                </View>
              </>
            )}

            {/* Inline New Category Creator */}
            {isCreatingCategory && (
              <View style={styles.inlineCreateCatBox}>
                <Text style={styles.inlineCreateCatTitle}>+ New Custom Category</Text>
                <View style={styles.inlineCreateCatRow}>
                  <TextInput
                    style={styles.inlineCatInput}
                    placeholder="Category name..."
                    placeholderTextColor={isDark ? '#71717A' : '#94A3B8'}
                    value={newCategoryName}
                    onChangeText={setNewCategoryName}
                    autoFocus
                  />
                  <TouchableOpacity
                    style={styles.inlineCatSaveBtn}
                    onPress={handleCreateCategory}
                    disabled={creatingCategoryLoading}
                  >
                    {creatingCategoryLoading ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.inlineCatSaveBtnText}>Add</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.inlineCatCancelBtn}
                    onPress={() => {
                      setIsCreatingCategory(false);
                      setNewCategoryName('');
                    }}
                  >
                    <AppIcon name="X" size={16} color={isDark ? '#A1A1AA' : '#64748B'} />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Inline Add Account Creator */}
            {isAddingAccount && (
              <View style={styles.inlineAddAccountBox}>
                <View style={styles.inlineAddAccountHeader}>
                  <Text style={styles.inlineAddAccountTitle}>
                    + Add New Account ({addAccountTarget === 'destination' ? 'Transfer To' : 'Account'})
                  </Text>
                  <TouchableOpacity
                    onPress={() => setIsAddingAccount(false)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <AppIcon name="X" size={16} color={isDark ? '#A1A1AA' : '#64748B'} />
                  </TouchableOpacity>
                </View>

                <TextInput
                  style={styles.inlineAccInput}
                  placeholder="Account name (e.g. HDFC Savings, Paytm Wallet)"
                  placeholderTextColor={isDark ? '#71717A' : '#94A3B8'}
                  value={newAccountName}
                  onChangeText={setNewAccountName}
                  autoFocus
                />

                <View style={styles.accountTypeRow}>
                  {[
                    { type: AccountType.BANK, label: 'Bank', emoji: '🏦' },
                    { type: AccountType.CASH, label: 'Cash', emoji: '💵' },
                    { type: AccountType.WALLET, label: 'Wallet', emoji: '👛' },
                    { type: AccountType.CREDIT_CARD, label: 'Card', emoji: '💳' },
                  ].map((t) => (
                    <TouchableOpacity
                      key={t.type}
                      style={[
                        styles.accTypePill,
                        newAccountType === t.type && styles.accTypePillActive,
                      ]}
                      onPress={() => setNewAccountType(t.type)}
                    >
                      <Text style={styles.accTypeEmoji}>{t.emoji}</Text>
                      <Text
                        style={[
                          styles.accTypeLabel,
                          newAccountType === t.type && styles.accTypeLabelActive,
                        ]}
                      >
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <TextInput
                  style={styles.inlineAccInput}
                  placeholder="Initial balance (optional, ₹)"
                  placeholderTextColor={isDark ? '#71717A' : '#94A3B8'}
                  keyboardType="numeric"
                  value={newAccountBalance}
                  onChangeText={setNewAccountBalance}
                />

                <TouchableOpacity
                  style={styles.inlineAccSaveBtn}
                  onPress={handleCreateAccount}
                  disabled={addingAccountLoading}
                >
                  {addingAccountLoading ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.inlineAccSaveBtnText}>Create Account</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}

            <View style={{ height: 24 }} />
          </ScrollView>

          {/* Action Footer */}
          <View style={styles.sheetFooter}>
            {isEditing && onDelete && (
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={handleDelete}
                activeOpacity={0.8}
              >
                <AppIcon name="Trash2" size={18} color="#EF4444" />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.saveBtn,
                submitting && styles.saveBtnDisabled,
                type === TransactionType.INCOME && styles.saveBtnIncome,
                type === TransactionType.TRANSFER && styles.saveBtnTransfer,
                type === TransactionType.REFUND && styles.saveBtnRefund,
                type === TransactionType.ADJUSTMENT && styles.saveBtnAdjustment,
              ]}
              onPress={handleSave}
              disabled={submitting}
              activeOpacity={0.85}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.saveBtnText}>
                  {isEditing ? 'Save Changes' : `Save ${transactionTypeLabel(type)}`}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      <CalendarPickerModal
        visible={datePickerTarget !== null}
        selectedDate={datePickerTarget === 'refundBrowse' ? refundBrowseDate : txDate}
        minDate={datePickerTarget === 'refundBrowse' ? refundBrowseMin : pickerMinDate}
        maxDate={startOfLocalDay()}
        onSelectDate={(d) => {
          if (datePickerTarget === 'refundBrowse') setRefundBrowseDate(startOfLocalDay(d));
          else setTxDate(startOfLocalDay(d));
          setDatePickerTarget(null);
        }}
        onClose={() => setDatePickerTarget(null)}
      />
    </Modal>
  );
};

const createStyles = (themeColors: typeof colors, isDark: boolean) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
    },
    backdrop: {
      flex: 1,
    },
    sheetContainer: {
      backgroundColor: isDark ? '#121214' : '#FFFFFF',
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      maxHeight: '88%',
      paddingBottom: Platform.OS === 'ios' ? 24 : 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'transparent',
    },
    handleBar: {
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: isDark ? '#3F3F46' : '#CBD5E1',
      alignSelf: 'center',
      marginTop: 10,
      marginBottom: 6,
    },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
    },
    sheetTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      letterSpacing: -0.3,
    },
    closeBtn: {
      padding: 4,
    },
    bodyScroll: {
      paddingHorizontal: 20,
      paddingTop: 14,
    },
    typeTabsContainer: {
      marginBottom: 16,
    },
    typeTabsScroll: {
      flexDirection: 'row',
      gap: 8,
    },
    typeTab: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 14,
      backgroundColor: isDark ? '#1C1C1E' : '#F1F5F9',
    },
    typeTabActive: {
      backgroundColor: colors.bluePrimary,
    },
    typeTabExpense: {
      backgroundColor: colors.bluePrimary,
    },
    typeTabIncome: {
      backgroundColor: '#16A34A',
    },
    typeTabTransfer: {
      backgroundColor: colors.navyPrimary,
    },
    typeTabRefund: {
      backgroundColor: '#0284C7',
    },
    typeTabAdjustment: {
      backgroundColor: '#D97706',
    },
    typeTabText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    typeTabTextActive: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    amountContainer: {
      backgroundColor: isDark ? '#1C1C1E' : '#F8FAFC',
      borderRadius: 18,
      padding: 16,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
    },
    amountHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    dateChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0',
    },
    dateChipText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#E4E4E7' : '#0F172A',
    },
    amountLabel: {
      fontSize: 10.5,
      fontWeight: '700',
      color: isDark ? '#A1A1AA' : '#64748B',
      letterSpacing: 1.1,
      marginBottom: 6,
    },
    amountInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    currencySymbol: {
      fontSize: 32,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginRight: 6,
    },
    amountInput: {
      flex: 1,
      fontSize: 34,
      fontWeight: '900',
      color: isDark ? '#FFFFFF' : '#0F172A',
      padding: 0,
    },
    formGroup: {
      marginBottom: 16,
    },
    refundTargetCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 12,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(45, 212, 191, 0.35)' : '#99F6E4',
      backgroundColor: isDark ? 'rgba(13, 148, 136, 0.12)' : '#F0FDFA',
    },
    refundTargetTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    refundTargetMeta: {
      marginTop: 2,
      fontSize: 11.5,
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    refundChangeBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#FFFFFF',
    },
    refundChangeText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#0D9488',
    },
    refundBrowser: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#E2E8F0',
      backgroundColor: isDark ? '#1C1C1E' : '#F8FAFC',
      padding: 8,
    },
    refundDayNav: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    refundDayArrow: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#FFFFFF',
    },
    refundDayArrowDisabled: {
      opacity: 0.35,
    },
    refundDayLabelBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    refundDayLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: isDark ? '#E4E4E7' : '#0F172A',
    },
    refundEmptyText: {
      fontSize: 12,
      color: isDark ? '#A1A1AA' : '#64748B',
      textAlign: 'center',
      paddingVertical: 14,
      paddingHorizontal: 8,
    },
    refundExpenseRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 10,
      paddingVertical: 10,
      borderRadius: 12,
      marginTop: 4,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#FFFFFF',
    },
    refundExpenseAmount: {
      fontSize: 13.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    inputLabel: {
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#E4E4E7' : '#1E293B',
      marginBottom: 8,
    },
    textInput: {
      backgroundColor: isDark ? '#1C1C1E' : '#F8FAFC',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#E2E8F0',
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 14,
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    notesInput: {
      minHeight: 56,
      textAlignVertical: 'top',
    },
    pillSelectorRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      alignItems: 'center',
    },
    accountPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 12,
      backgroundColor: isDark ? '#1C1C1E' : '#F1F5F9',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
    },
    accountEmoji: {
      fontSize: 14,
    },
    accountPillActive: {
      backgroundColor: colors.bluePrimary,
      borderColor: colors.bluePrimary,
    },
    accountPillIncomeActive: {
      backgroundColor: '#16A34A',
      borderColor: '#16A34A',
    },
    accountPillTransferActive: {
      backgroundColor: colors.navyPrimary,
      borderColor: colors.navyPrimary,
    },
    accountPillRefundActive: {
      backgroundColor: '#0284C7',
      borderColor: '#0284C7',
    },
    accountPillAdjustmentActive: {
      backgroundColor: '#D97706',
      borderColor: '#D97706',
    },
    accountPillDisabled: {
      opacity: 0.4,
    },
    accountPillText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: isDark ? '#E4E4E7' : '#334155',
    },
    accountPillTextActive: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    accountPillTextDisabled: {
      color: isDark ? '#71717A' : '#94A3B8',
    },
    addAccountBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 11,
      paddingVertical: 8,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: isDark ? '#52525B' : '#94A3B8',
    },
    addAccountBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.bluePrimary,
    },
    categoryPillsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    labelHint: {
      fontSize: 11,
      color: isDark ? '#71717A' : '#94A3B8',
      fontWeight: '500',
    },
    categoryChipOuter: {
      position: 'relative',
    },
    categoryDeleteBadge: {
      position: 'absolute',
      top: -5,
      right: -5,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: '#EF4444',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: isDark ? '#18181B' : '#FFFFFF',
    },
    typeHintBox: {
      backgroundColor: isDark ? 'rgba(59, 130, 246, 0.12)' : '#EFF6FF',
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(59, 130, 246, 0.25)' : '#DBEAFE',
    },
    typeHintText: {
      fontSize: 12,
      lineHeight: 17,
      color: isDark ? '#93C5FD' : '#1E40AF',
      fontWeight: '500',
    },
    categoryChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 12,
      backgroundColor: isDark ? '#1C1C1E' : '#F1F5F9',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
    },
    categoryChipActive: {
      backgroundColor: colors.bluePrimary,
      borderColor: colors.bluePrimary,
    },
    categoryChipIncomeActive: {
      backgroundColor: '#16A34A',
      borderColor: '#16A34A',
    },
    categoryChipText: {
      fontSize: 11.5,
      fontWeight: '600',
      color: isDark ? '#D4D4D8' : '#334155',
    },
    categoryChipTextActive: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    createCatBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.bluePrimary,
    },
    createCatBtnText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.bluePrimary,
    },
    smallPill: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: isDark ? '#1C1C1E' : '#F1F5F9',
    },
    smallPillActive: {
      backgroundColor: colors.bluePrimary,
    },
    smallPillText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    smallPillTextActive: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    transferFlowCard: {
      backgroundColor: isDark ? '#1C1C1E' : '#F8FAFC',
      borderRadius: 16,
      padding: 14,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
    },
    transferArrowRow: {
      alignItems: 'center',
      marginVertical: 4,
    },
    transferArrowBadge: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: isDark ? '#27272A' : '#E2E8F0',
      alignItems: 'center',
      justifyContent: 'center',
    },
    directionRow: {
      flexDirection: 'row',
      gap: 10,
    },
    directionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0',
      backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
    },
    directionIncreaseActive: {
      backgroundColor: '#16A34A',
      borderColor: '#16A34A',
    },
    directionDecreaseActive: {
      backgroundColor: '#DC2626',
      borderColor: '#DC2626',
    },
    directionBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    directionBtnTextActive: {
      color: '#FFFFFF',
    },
    inlineCreateCatBox: {
      backgroundColor: isDark ? '#1C1C1E' : '#F1F5F9',
      borderRadius: 14,
      padding: 12,
      marginTop: 8,
    },
    inlineCreateCatTitle: {
      fontSize: 11,
      fontWeight: '700',
      color: isDark ? '#D4D4D8' : '#334155',
      marginBottom: 6,
    },
    inlineCreateCatRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    inlineCatInput: {
      flex: 1,
      height: 38,
      backgroundColor: isDark ? '#27272A' : '#FFFFFF',
      borderRadius: 10,
      paddingHorizontal: 10,
      fontSize: 13,
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    inlineCatSaveBtn: {
      backgroundColor: colors.bluePrimary,
      paddingHorizontal: 14,
      height: 38,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    inlineCatSaveBtnText: {
      color: '#FFFFFF',
      fontWeight: '700',
      fontSize: 12.5,
    },
    inlineCatCancelBtn: {
      padding: 6,
    },
    // Inline Add Account Box
    inlineAddAccountBox: {
      backgroundColor: isDark ? '#18181B' : '#F1F5F9',
      borderRadius: 16,
      padding: 14,
      marginTop: 10,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#CBD5E1',
      gap: 10,
    },
    inlineAddAccountHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    inlineAddAccountTitle: {
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    inlineAccInput: {
      backgroundColor: isDark ? '#27272A' : '#FFFFFF',
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 13,
      color: isDark ? '#FFFFFF' : '#0F172A',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
    },
    accountTypeRow: {
      flexDirection: 'row',
      gap: 6,
    },
    accTypePill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: isDark ? '#27272A' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
    },
    accTypePillActive: {
      backgroundColor: colors.bluePrimary,
      borderColor: colors.bluePrimary,
    },
    accTypeEmoji: {
      fontSize: 12,
    },
    accTypeLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: isDark ? '#A1A1AA' : '#64748B',
    },
    accTypeLabelActive: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    inlineAccSaveBtn: {
      backgroundColor: colors.bluePrimary,
      paddingVertical: 10,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    inlineAccSaveBtnText: {
      color: '#FFFFFF',
      fontWeight: '700',
      fontSize: 13,
    },
    sheetFooter: {
      flexDirection: 'row',
      paddingHorizontal: 20,
      paddingTop: 12,
      gap: 10,
      borderTopWidth: 1,
      borderTopColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
    },
    deleteBtn: {
      width: 48,
      height: 48,
      borderRadius: 14,
      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEE2E2',
      alignItems: 'center',
      justifyContent: 'center',
    },
    saveBtn: {
      flex: 1,
      height: 50,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#EDEFFD',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(165, 180, 252, 0.38)' : '#D7DCFA',
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: isDark ? '#000000' : '#4F46E5',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0 : 0.12,
      shadowRadius: 10,
      elevation: isDark ? 0 : 2,
    },
    saveBtnIncome: {
      backgroundColor: isDark ? '#000000' : '#E8F7F0',
      borderColor: isDark ? 'rgba(52, 211, 153, 0.4)' : '#C8EBDC',
    },
    saveBtnTransfer: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : '#DCE3F0',
    },
    saveBtnRefund: {
      backgroundColor: '#0284C7',
    },
    saveBtnAdjustment: {
      backgroundColor: '#D97706',
    },
    saveBtnDisabled: {
      opacity: 0.6,
    },
    saveBtnText: {
      color: isDark ? '#E0E7FF' : '#312E81',
      fontSize: 15,
      fontWeight: '700',
      letterSpacing: -0.2,
    },
  });
