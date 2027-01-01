import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Keyboard,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { TRANSACTION_TYPE_LABELS, transactionTypeLabel } from '../../utils/transactionLabels';
import { describeApiError } from '../../utils/apiErrors';
import { AccountPageSheetModal } from '../common/AccountPageSheetModal';
import { CompactListSkeleton, SkeletonBox } from '../common/Skeleton';
import { AppIcon, AppIconName } from '../icons/AppIcon';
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
  TransactionPayment,
  UpdateTransactionDto,
} from '../../api/types';
import { accountsApi } from '../../api/accounts';
import { categoriesApi } from '../../api/categories';
import { queryClient } from '../../state/queryClient';
import { generateClientTransactionId } from '../../utils/idempotency';
import {
  decimalInputToPaiseMinor,
  formatPaise,
  paiseMinorToDecimal,
  toPaiseBigInt,
} from '../../utils/money';
import { transactionsApi } from '../../api/transactions';
import { notificationService } from '../../services/notificationService';
import { useKeepFocusedInputVisible } from '../../hooks/useKeepFocusedInputVisible';
import { useSkeletonTransition } from '../../hooks/useSkeletonTransition';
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
  'Supplements',
  'Health & Medical',
  'Groceries',
  'Shopping',
  'Bills & Utilities',
];

const EXPENSE_BASE_ALIASES: Record<string, string[]> = {
  'Food & Dining': ['food & dining', 'food and dining', 'food'],
  Supplements: ['supplements', 'supplement'],
  'Health & Medical': ['health & medical', 'medicines & doctor', 'health & wellness', 'health', 'medical'],
  Groceries: ['groceries', 'grocery'],
  Shopping: ['shopping'],
  'Bills & Utilities': ['bills & utilities', 'bills'],
};

const DEFAULT_INCOME_CATEGORIES = [
  'Salary',
  'Freelance',
  'Investments',
  'Gift',
];

const MONEY_BACK_TYPES = [TransactionType.REFUND, TransactionType.REIMBURSEMENT, TransactionType.CASHBACK];

// Preserved for external callers (e.g. HomeScreen)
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

function getAccountIconName(type: AccountType | string): AppIconName {
  switch (type) {
    case AccountType.CASH:
      return 'Banknote';
    case AccountType.BANK:
      return 'Landmark';
    case AccountType.WALLET:
      return 'Wallet';
    default:
      return 'Tag';
  }
}

function getTypeAccent(type: TransactionType, isDark: boolean) {
  switch (type) {
    case TransactionType.INCOME:
      return {
        color: isDark ? '#6BDFB9' : '#059669',
        bg: isDark ? 'rgba(107, 223, 185, 0.12)' : '#ECFDF5',
        border: isDark ? 'rgba(107, 223, 185, 0.42)' : '#A7F3D0',
        pillBg: isDark ? '#000000' : '#ECFDF5',
      };
    case TransactionType.REFUND:
      return {
        color: isDark ? '#A5B4FC' : '#4F46E5',
        bg: isDark ? 'rgba(165, 180, 252, 0.14)' : '#EEF2FF',
        border: isDark ? 'rgba(165, 180, 252, 0.45)' : '#C7D2FE',
        pillBg: isDark ? 'rgba(165, 180, 252, 0.14)' : '#EEF2FF',
      };
    case TransactionType.REIMBURSEMENT:
      return {
        color: isDark ? '#2DD4BF' : '#0D9488',
        bg: isDark ? 'rgba(45, 212, 191, 0.14)' : '#F0FDFA',
        border: isDark ? 'rgba(45, 212, 191, 0.45)' : '#99F6E4',
        pillBg: isDark ? 'rgba(45, 212, 191, 0.14)' : '#F0FDFA',
      };
    case TransactionType.CASHBACK:
      return {
        color: isDark ? '#FBBF24' : '#D97706',
        bg: isDark ? 'rgba(251, 191, 36, 0.14)' : '#FFFBEB',
        border: isDark ? 'rgba(251, 191, 36, 0.45)' : '#FDE68A',
        pillBg: isDark ? 'rgba(251, 191, 36, 0.14)' : '#FFFBEB',
      };
    case TransactionType.TRANSFER:
      return {
        color: isDark ? '#38BDF8' : '#0284C7',
        bg: isDark ? 'rgba(56, 189, 248, 0.14)' : '#F0F9FF',
        border: isDark ? 'rgba(56, 189, 248, 0.45)' : '#BAE6FD',
        pillBg: isDark ? 'rgba(56, 189, 248, 0.14)' : '#F0F9FF',
      };
    case TransactionType.ADJUSTMENT:
      return {
        color: isDark ? '#FF9D43' : '#D97706',
        bg: isDark ? 'rgba(255, 157, 67, 0.12)' : '#FFFBEB',
        border: isDark ? 'rgba(255, 157, 67, 0.42)' : '#FDE68A',
        pillBg: isDark ? '#000000' : '#FFFBEB',
      };
    default:
      return {
        color: isDark ? '#FB7185' : '#E11D48',
        bg: isDark ? 'rgba(251, 113, 133, 0.12)' : '#FFF1F2',
        border: isDark ? 'rgba(251, 113, 133, 0.42)' : '#FECDD3',
        pillBg: isDark ? '#000000' : '#EDF3FA',
      };
  }
}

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
  const [amountFocused, setAmountFocused] = useState(false);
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
  const [splitMode, setSplitMode] = useState(false);
  const [splitPayments, setSplitPayments] = useState<TransactionPayment[]>([]);
  const [openMethodDropdownIdx, setOpenMethodDropdownIdx] = useState<number | null>(null);

  const typeTransition = useSkeletonTransition(145);

  // Accounts & Categories list — hydrate synchronously from cache for instant open
  const [accounts, setAccounts] = useState<Account[]>(() => {
    const cached = queryClient.getEntry<Account[]>(['accounts']);
    return Array.isArray(cached?.data) ? cached.data : [];
  });
  const [categories, setCategories] = useState<Category[]>(() => {
    const cached = queryClient.getEntry<Category[]>(['categories']);
    return Array.isArray(cached?.data) ? cached.data : [];
  });

  // New Category inline creation & long-press delete state
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCategoryLoading, setCreatingCategoryLoading] = useState(false);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId),
    [accounts, accountId],
  );
  const isMoneyBackType = MONEY_BACK_TYPES.includes(type);
  const splitAssignedMinor = useMemo(
    () => splitPayments.reduce((sum, p) => sum + toPaiseBigInt(p.amountMinor || '0'), 0n),
    [splitPayments],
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
  const [txDate, setTxDate] = useState<Date>(() => startOfLocalDay());
  const [datePickerTarget, setDatePickerTarget] = useState<'tx' | 'refundBrowse' | null>(null);

  // REFUND: pick the expense being refunded, one day of expenses at a time.
  const [refundTarget, setRefundTarget] = useState<RefundTarget | null>(null);
  const [refundBrowseDate, setRefundBrowseDate] = useState<Date>(() => startOfLocalDay());
  const [refundDayExpenses, setRefundDayExpenses] = useState<Transaction[]>([]);
  const [refundDayLoading, setRefundDayLoading] = useState(false);
  const [refundDayError, setRefundDayError] = useState<string | null>(null);
  const clientTxIdRef = useRef<string>(generateClientTransactionId());
  const bodyScrollRef = useRef<ScrollViewInstance>(null);
  const amountInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  useKeepFocusedInputVisible(bodyScrollRef);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadMetadata = useCallback(async () => {
    try {
      const [fetchedAccounts, fetchedCategories] = await Promise.allSettled([
        queryClient.fetchQuery<Account[]>(['accounts'], () => accountsApi.getAccounts(), {
          staleTime: 60_000,
        }),
        queryClient.fetchQuery<Category[]>(['categories'], () => categoriesApi.getCategories(), {
          staleTime: 60_000,
        }),
      ]);

      if (!isMountedRef.current) return;

      if (
        fetchedAccounts.status === 'fulfilled' &&
        Array.isArray(fetchedAccounts.value) &&
        fetchedAccounts.value.length > 0
      ) {
        setAccounts(fetchedAccounts.value);
        setAccountId((curr) => {
          if (curr) return curr;
          const defaultAcc =
            fetchedAccounts.value.find((a) => a.isDefault) || fetchedAccounts.value[0];
          return defaultAcc.id;
        });
      }

      if (
        fetchedCategories.status === 'fulfilled' &&
        Array.isArray(fetchedCategories.value) &&
        fetchedCategories.value.length > 0
      ) {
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
    setAmountFocused(false);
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
      } else if (initType === TransactionType.INCOME || MONEY_BACK_TYPES.includes(initType)) {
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
      setSplitPayments(
        (initialData.entryRows ?? []).map((row) => ({
          accountId: row.accountId,
          amountMinor: row.amountMinor ?? '0',
          paymentMethod: row.paymentMethod || undefined,
          paymentInstrumentId: row.paymentInstrumentId ?? null,
        })),
      );
      setSplitMode(Boolean(initialData.entryRows && initialData.entryRows.length > 1));
    } else {
      setType(defaultType);
      setAmount('');
      setMerchant('');

      const isIncome = defaultType === TransactionType.INCOME || defaultType === TransactionType.CASHBACK;
      const initialCatName = isIncome
        ? 'Salary'
        : defaultType === TransactionType.REFUND || defaultType === TransactionType.REIMBURSEMENT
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
      setSplitPayments([]);
      setSplitMode(false);
      clientTxIdRef.current = generateClientTransactionId();
    }
    setIsCreatingCategory(false);
    setNewCategoryName('');
    setDeletingCategoryId(null);
    setIsAddingAccount(false);
    setNewAccountName('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData, defaultType, defaultDate, visible]);

  const handleTypeSelect = (selected: TransactionType) => {
    if (selected === type) return;
    typeTransition.trigger(() => {
      setType(selected);
      setIsCreatingCategory(false);
      setDeletingCategoryId(null);
      if (MONEY_BACK_TYPES.includes(selected) && !refundTarget) {
        setRefundBrowseDate(txDate);
      }
      const isIncome = selected === TransactionType.INCOME || selected === TransactionType.CASHBACK;
      const catName = isIncome
        ? 'Salary'
        : selected === TransactionType.REFUND
          ? 'Refund'
          : selected === TransactionType.REIMBURSEMENT
            ? 'Other'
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
    });
  };

  const availableCategories = useMemo(() => {
    const isIncomeType = type === TransactionType.INCOME || type === TransactionType.CASHBACK;
    const backendMatching = categories.filter((c) =>
      isIncomeType
        ? c.type === 'INCOME' || c.type === 'ALL'
        : c.type === 'EXPENSE' || c.type === 'ALL',
    );

    if (!isIncomeType) {
      const usedIds = new Set<string>();
      const baseList: Array<{ id: string; name: string; isCustom: boolean }> = [];

      for (const baseName of DEFAULT_EXPENSE_CATEGORIES) {
        const aliases = EXPENSE_BASE_ALIASES[baseName] || [baseName.toLowerCase()];
        const match = backendMatching.find(
          (c) => aliases.includes(c.name.trim().toLowerCase()),
        );
        if (match) {
          usedIds.add(match.id);
          baseList.push({
            id: match.id,
            name: baseName,
            isCustom: Boolean(match.isCustom),
          });
        } else {
          baseList.push({
            id: `default-${baseName}`,
            name: baseName,
            isCustom: false,
          });
        }
      }

      const customList = backendMatching
        .filter((c) => Boolean(c.isCustom) && !usedIds.has(c.id))
        .map((c) => ({
          id: c.id,
          name: c.name,
          isCustom: true,
        }));

      return [...baseList, ...customList];
    }

    if (backendMatching.length > 0) {
      return backendMatching.map((c) => ({
        id: c.id,
        name: c.name,
        isCustom: Boolean(c.isCustom),
      }));
    }

    return DEFAULT_INCOME_CATEGORIES.map((name) => ({ id: `default-${name}`, name, isCustom: false }));
  }, [categories, type]);

  const handleDeleteCategory = async (cat: { id: string; name: string; isCustom: boolean }) => {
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
        type === TransactionType.INCOME || isMoneyBackType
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
    const amountMinor = decimalInputToPaiseMinor(amount.trim());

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
        toast.error(
          'Please select a destination account for the transfer.',
          'Transfer Destination',
        );
        return;
      }
      if (destinationAccountId === accountId) {
        toast.error('Source and destination accounts cannot be the same.', 'Invalid Transfer');
        return;
      }
    } else if (isMoneyBackType) {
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
    } else if (isMoneyBackType) {
      defaultTitle = merchant.trim() || refundTarget?.payee || 'Refund/Cashback';
    } else if (type === TransactionType.ADJUSTMENT) {
      defaultTitle = `Balance Adjustment (${
        adjustmentDirection === AdjustmentDirection.INCREASE ? '+' : '-'
      })`;
    }

    if (splitMode && (type === TransactionType.EXPENSE || type === TransactionType.INCOME)) {
      if (splitPayments.length < 2 || splitPayments.length > 5 || splitAssignedMinor !== toPaiseBigInt(amountMinor)) {
        toast.error('Split payment amounts must add up to the total.', 'Check split payment');
        return;
      }
      if (new Set(splitPayments.map((p) => p.accountId)).size !== splitPayments.length) {
        toast.error('Choose a different account for each part.', 'Check split payment');
        return;
      }
    }

    const payload: CreateTransactionDto = {
      clientTransactionId: clientTxIdRef.current,
      type,
      amount: Math.round(numAmount * 100) / 100,
      amountMinor: decimalInputToPaiseMinor(amount.trim()),
      category:
        type === TransactionType.TRANSFER || type === TransactionType.ADJUSTMENT ? '' : category,
      categoryId:
        type === TransactionType.TRANSFER || type === TransactionType.ADJUSTMENT
          ? undefined
          : categoryId,
      accountId,
      destinationAccountId:
        type === TransactionType.TRANSFER
          ? destinationAccountId
          : type === TransactionType.INCOME || isMoneyBackType
            ? accountId
            : undefined,
      paymentMethod:
        (type === TransactionType.EXPENSE || type === TransactionType.INCOME)
          ? effectivePaymentMethod
          : undefined,
      merchant: merchant.trim() || defaultTitle,
      notes: type === TransactionType.ADJUSTMENT ? reason.trim() : notes.trim() || undefined,
      reason: type === TransactionType.ADJUSTMENT ? reason.trim() : undefined,
      adjustmentDirection: type === TransactionType.ADJUSTMENT ? adjustmentDirection : undefined,
      originalTransactionId:
        isMoneyBackType && originalTransactionId.trim()
          ? originalTransactionId.trim()
          : undefined,
      incurredAt: resolveIncurredAt(),
      payments: splitMode ? splitPayments : undefined,
    };

    setSubmitting(true);
    try {
      await onSave(payload, initialData?.id);
      onClose();
    } catch {
      // Retain clientTxIdRef on error for idempotent retry
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!initialData?.id || !onDelete) return;
    const confirmed = await alert.confirm({
      title: 'Delete Transaction',
      message: `Are you sure you want to delete this ${
        initialData.amount ? `₹${initialData.amount} ` : ''
      }transaction? This will reverse any account balance changes.`,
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

  const showRefundBrowser = visible && isMoneyBackType && !refundTarget;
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
    if (accounts.some((a) => a.id === expense.accountId)) setAccountId(expense.accountId);
    if (!amount.trim()) {
      const suggested = toPaiseBigInt(refundable) > 0n ? refundable : expense.amountMinor ?? '0';
      setAmount(String(paiseMinorToDecimal(suggested)));
    }
    const expenseDay = startOfLocalDay(new Date(expense.incurredAt));
    if (txDate.getTime() < expenseDay.getTime()) setTxDate(expenseDay);
  };

  const clearRefundTarget = () => {
    if (refundTarget) setRefundBrowseDate(startOfLocalDay(new Date(refundTarget.occurredAt)));
    setRefundTarget(null);
    setOriginalTransactionId('');
  };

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

  const refundExpenseDay =
    isMoneyBackType && refundTarget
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

  const typeMeta = getTypeAccent(type, isDark);
  const pillBg = isDark ? '#000000' : '#EDF3FA';
  const pillBorder = isDark ? 'rgba(245, 138, 7, 0.4)' : '#CFE0F2';
  const pillTint = isDark ? '#F9AB55' : themeColors.navyPrimary;
  const cardBg = isDark ? '#141416' : '#FFFFFF';
  const cardBorder = isDark ? '#29292C' : '#DCE3F0';
  const heroBorder = isDark ? '#36302D' : '#DCE3F0';
  const hairline = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(3,29,68,0.08)';
  const textPrimary = isDark ? '#F8F8FA' : '#031D44';
  const textMuted = isDark ? '#8F8F9A' : '#64748B';
  const hasAmount = parseFloat(amount.trim()) > 0;
  const effectivePaymentMethodForUi =
    selectedAccount?.type === AccountType.CASH
      ? 'CASH'
      : selectedAccount?.type === AccountType.WALLET
        ? 'WALLET'
        : paymentMethod || 'UPI';

  const getDefaultMethodForAccount = (acc?: Account) =>
    acc?.paymentMethods?.default ??
    (acc?.type === AccountType.CASH
      ? 'CASH'
      : acc?.type === AccountType.WALLET
      ? 'WALLET'
      : 'UPI');

  const handleToggleMultiSourceAccount = (accId: string) => {
    const totalMinor = decimalInputToPaiseMinor(amount.trim() || '0');
    const targetAcc = accounts.find((a) => a.id === accId);
    const defaultMethod = getDefaultMethodForAccount(targetAcc);

    // Outside split mode a tap just picks that account. Splitting starts only
    // from the explicit "Split it" link, so nobody splits by accident.
    if (!splitMode) {
      setAccountId(accId);
      return;
    }

    const exists = splitPayments.some((p) => p.accountId === accId);
    if (exists) {
      const next = splitPayments.filter((p) => p.accountId !== accId);
      setOpenMethodDropdownIdx(null);
      if (next.length <= 1) {
        const remaining = next[0];
        setSplitMode(false);
        setSplitPayments([]);
        if (remaining?.accountId) {
          setAccountId(remaining.accountId);
          if (remaining.paymentMethod) {
            setPaymentMethod(remaining.paymentMethod as any);
          }
        }
      } else {
        setSplitPayments(next);
      }
      return;
    }

    if (splitPayments.length >= 5) return;
    const assigned = splitPayments.reduce((sum, p) => sum + toPaiseBigInt(p.amountMinor || '0'), 0n);
    const remaining = toPaiseBigInt(totalMinor) - assigned;
    setSplitPayments([
      ...splitPayments,
      {
        accountId: accId,
        amountMinor: remaining > 0n ? remaining.toString() : '0',
        paymentMethod: defaultMethod,
      },
    ]);
  };

  const renderAccountPills = (
    selectedId: string,
    onSelect: (id: string) => void,
    target: 'source' | 'destination',
    disableId?: string,
    multiSelect = false,
  ) => (
    <View style={styles.pillSelectorRow}>
      {accounts.map((acc) => {
        const isSource = Boolean(disableId && acc.id === disableId);
        const active =
          multiSelect && splitMode
            ? splitPayments.some((p) => p.accountId === acc.id)
            : selectedId === acc.id;
        return (
          <TouchableOpacity
            key={acc.id}
            delayPressIn={0}
            activeOpacity={0.8}
            disabled={isSource}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled: isSource }}
            style={[
              styles.accountPill,
              active && {
                backgroundColor: typeMeta.pillBg,
                borderColor: typeMeta.border,
              },
              isSource && styles.accountPillDisabled,
            ]}
            onPress={() => onSelect(acc.id)}
          >
            <AppIcon
              name={getAccountIconName(acc.type)}
              size={14}
              color={active ? typeMeta.color : textMuted}
            />
            <Text
              style={[
                styles.accountPillText,
                active && { color: typeMeta.color, fontWeight: '700' },
                isSource && styles.accountPillTextDisabled,
              ]}
            >
              {acc.name}
              {isSource ? ' (Source)' : ''}
            </Text>
          </TouchableOpacity>
        );
      })}
      <TouchableOpacity
        delayPressIn={0}
        activeOpacity={0.8}
        style={[styles.addAccountBtn, { borderColor: isDark ? 'rgba(245,138,7,0.4)' : '#CFE0F2' }]}
        onPress={() => handleOpenAddAccount(target)}
      >
        <AppIcon name="Plus" size={13} color={pillTint} />
        <Text style={[styles.addAccountBtnText, { color: pillTint }]}>Add Account</Text>
      </TouchableOpacity>
    </View>
  );

  const renderPaymentMethods = (label: string) => {
    if (
      selectedAccount?.type === AccountType.CASH ||
      selectedAccount?.type === AccountType.WALLET
    ) {
      return null;
    }
    return (
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionLabel}>{label}</Text>
        <View style={styles.pillSelectorRow}>
          {BANK_PAYMENT_METHOD_OPTIONS.map((method) => {
            const isSelected = paymentMethod === method.key;
            return (
              <TouchableOpacity
                key={method.key}
                delayPressIn={0}
                activeOpacity={0.8}
                style={[
                  styles.smallPill,
                  isSelected && {
                    backgroundColor: pillBg,
                    borderColor: pillBorder,
                  },
                ]}
                onPress={() => setPaymentMethod(method.key)}
              >
                <Text
                  style={[
                    styles.smallPillText,
                    isSelected && { color: pillTint, fontWeight: '700' },
                  ]}
                >
                  {method.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  };

  const startSplitPayment = () => {
    const firstAcc = accounts.find((a) => a.id === accountId);
    setOpenMethodDropdownIdx(null);
    setSplitMode(true);
    setSplitPayments([
      {
        accountId,
        amountMinor: decimalInputToPaiseMinor(amount.trim() || '0'),
        paymentMethod: firstAcc ? getDefaultMethodForAccount(firstAcc) : effectivePaymentMethodForUi,
      },
    ]);
  };

  const stopSplitPayment = () => {
    const first = splitPayments[0];
    setOpenMethodDropdownIdx(null);
    setSplitMode(false);
    setSplitPayments([]);
    if (first?.accountId) setAccountId(first.accountId);
  };

  const renderSplitPaymentEditor = () => {
    if (type !== TransactionType.EXPENSE && type !== TransactionType.INCOME) return null;
    if (!splitMode) {
      if (accounts.length < 2) return null;
      return (
        <TouchableOpacity
          testID="txn-split-start"
          onPress={startSplitPayment}
          accessibilityRole="button"
          style={{ minHeight: 44, justifyContent: 'center', marginTop: 2 }}
          delayPressIn={0}
        >
          <Text style={{ color: typeMeta.color, fontSize: 13.5, fontWeight: '700' }}>
            {type === TransactionType.INCOME ? 'Received in more than one account? Split it' : 'Paid from more than one account? Split it'}
          </Text>
        </TouchableOpacity>
      );
    }
    const splitHint = (
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text style={{ color: textMuted, fontSize: 12.5, flex: 1 }}>
          {splitPayments.length < 2 ? 'Tap another account above to add it.' : 'Tap an account above to add or remove it.'}
        </Text>
        <TouchableOpacity testID="txn-split-stop" onPress={stopSplitPayment} accessibilityRole="button" style={{ minHeight: 40, justifyContent: 'center' }} delayPressIn={0}>
          <Text style={{ color: typeMeta.color, fontSize: 13, fontWeight: '700' }}>Use one account</Text>
        </TouchableOpacity>
      </View>
    );

    const totalMinor = decimalInputToPaiseMinor(amount.trim() || '0');
    const left = toPaiseBigInt(totalMinor) - splitAssignedMinor;
    const isBalanced = left === 0n;
    const isOver = left < 0n;
    const statusColor = isBalanced
      ? isDark ? '#34D399' : '#059669'
      : isOver
      ? isDark ? '#F87171' : '#DC2626'
      : typeMeta.color;
    const statusBg = isBalanced
      ? isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5'
      : isOver
      ? isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2'
      : typeMeta.bg;
    const formatMethodLabel = (m: string) =>
      m
        .toLowerCase()
        .split('_')
        .map((w) => (w === 'upi' ? 'UPI' : w.charAt(0).toUpperCase() + w.slice(1)))
        .join(' ');

    return (
      <View
        style={{
          marginTop: 10,
          gap: 10,
          padding: 12,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: cardBorder,
          backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
        }}
      >
        {splitHint}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={{ color: textMuted, fontSize: 12.5, fontWeight: '600', flex: 1 }}>
            Amount & method per account
          </Text>
          {!isBalanced ? (
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: statusBg,
                borderWidth: 1,
                borderColor: statusColor,
              }}
            >
              <Text
                style={{
                  fontSize: 12.5,
                  fontWeight: '700',
                  color: statusColor,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {`${formatPaise((isOver ? -left : left).toString())} ${isOver ? 'over' : 'left to assign'}`}
              </Text>
            </View>
          ) : null}
        </View>

        {splitPayments.map((part, index) => {
          const partAccount = accounts.find((a) => a.id === part.accountId);
          const allowed =
            partAccount?.paymentMethods?.allowed ??
            (partAccount?.type === AccountType.CASH
              ? ['CASH']
              : partAccount?.type === AccountType.WALLET
              ? ['WALLET', 'UPI']
              : ['UPI', 'DEBIT_CARD', 'BANK_TRANSFER', 'OTHER']);
          const currentMethod = part.paymentMethod || allowed[0] || 'UPI';
          const dropdownOpen = openMethodDropdownIdx === index;

          return (
            <View
              key={`${part.accountId}-${index}`}
              style={{
                gap: 8,
                padding: 10,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: cardBorder,
                backgroundColor: cardBg,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <AppIcon
                    name={partAccount ? getAccountIconName(partAccount.type) : 'Wallet'}
                    size={16}
                    color={typeMeta.color}
                  />
                  <Text
                    style={{ fontSize: 14.5, fontWeight: '700', color: textPrimary, flexShrink: 1 }}
                    numberOfLines={1}
                  >
                    {partAccount?.name || 'Account'}
                  </Text>
                </View>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    minHeight: 44,
                    borderWidth: 1,
                    borderColor: cardBorder,
                    borderRadius: 10,
                    paddingHorizontal: 10,
                    backgroundColor: isDark ? '#0B0B0D' : '#F8FAFC',
                    width: 112,
                  }}
                >
                  <Text style={{ color: textMuted, fontSize: 15, fontWeight: '700', marginRight: 2 }}>
                    ₹
                  </Text>
                  <TextInput
                    value={part.amountMinor === '0' ? '' : String(paiseMinorToDecimal(part.amountMinor))}
                    onChangeText={(value) =>
                      setSplitPayments((prev) =>
                        prev.map((p, i) =>
                          i === index ? { ...p, amountMinor: decimalInputToPaiseMinor(value || '0') } : p,
                        ),
                      )
                    }
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={textMuted}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      fontSize: 16,
                      fontWeight: '700',
                      color: textPrimary,
                      textAlign: 'right',
                      fontVariant: ['tabular-nums'],
                    }}
                  />
                </View>

                <TouchableOpacity
                  delayPressIn={0}
                  onPress={() => handleToggleMultiSourceAccount(part.accountId)}
                  hitSlop={6}
                  accessibilityLabel={`Remove ${partAccount?.name || 'account'}`}
                  style={{ width: 32, height: 44, alignItems: 'center', justifyContent: 'center' }}
                >
                  <AppIcon name="X" size={16} color={textMuted} />
                </TouchableOpacity>
              </View>

              {allowed.length > 1 ? (
                <View style={{ gap: 6 }}>
                  <TouchableOpacity
                    delayPressIn={0}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: dropdownOpen }}
                    onPress={() =>
                      setOpenMethodDropdownIdx((prev) => (prev === index ? null : index))
                    }
                    style={{
                      minHeight: 40,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingHorizontal: 12,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: dropdownOpen ? typeMeta.border : cardBorder,
                      backgroundColor: isDark ? '#111113' : '#F8FAFC',
                    }}
                  >
                    <Text style={{ fontSize: 13.5, fontWeight: '600', color: textPrimary }}>
                      {formatMethodLabel(currentMethod)}
                    </Text>
                    <AppIcon
                      name={dropdownOpen ? 'ChevronUp' : 'ChevronDown'}
                      size={14}
                      color={textMuted}
                    />
                  </TouchableOpacity>

                  {dropdownOpen ? (
                    <View
                      style={{
                        borderRadius: 16,
                        padding: 5,
                        borderWidth: 1,
                        borderColor: cardBorder,
                        backgroundColor: isDark ? '#111113' : '#FFFFFF',
                        gap: 2,
                      }}
                    >
                      {allowed.map((method: string) => {
                        const active = currentMethod === method;
                        return (
                          <TouchableOpacity
                            key={method}
                            delayPressIn={0}
                            activeOpacity={0.75}
                            onPress={() => {
                              setSplitPayments((prev) =>
                                prev.map((p, i) => (i === index ? { ...p, paymentMethod: method } : p)),
                              );
                              setOpenMethodDropdownIdx(null);
                            }}
                            style={{
                              minHeight: 40,
                              justifyContent: 'center',
                              paddingHorizontal: 12,
                              borderRadius: 11,
                              backgroundColor: active ? typeMeta.bg : 'transparent',
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: active ? '700' : '500',
                                color: active ? typeMeta.color : textPrimary,
                              }}
                            >
                              {formatMethodLabel(method)}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <AccountPageSheetModal
      visible={visible}
      onClose={onClose}
      topLabel={isEditing ? 'EDIT' : 'RECORD'}
      title={isEditing ? 'Edit Transaction' : 'Record Transaction'}
      closeButtonTestID="tx-modal-close-btn"
      testID="transaction-modal-sheet"
    >
      <View style={{ flex: 1 }}>
        <ScrollView
          ref={bodyScrollRef}
          style={styles.bodyScroll}
          contentContainerStyle={styles.bodyContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {/* 1. Transaction Type Selector Pills */}
          {!isEditing ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.typeTabsScroll}
            >
              {(
                [
                  { key: TransactionType.EXPENSE, label: 'Expense', icon: 'ArrowUpRight' as AppIconName },
                  { key: TransactionType.INCOME, label: 'Income', icon: 'ArrowDownLeft' as AppIconName },
                  { key: TransactionType.REFUND, label: 'Refund', icon: 'RotateCcw' as AppIconName },
                  { key: TransactionType.CASHBACK, label: 'Cashback', icon: 'Tag' as AppIconName },
                  { key: TransactionType.REIMBURSEMENT, label: 'Reimbursement', icon: 'ArrowDownLeft' as AppIconName },
                  { key: TransactionType.TRANSFER, label: 'Transfer', icon: 'ArrowLeftRight' as AppIconName },
                ]
              ).map((tab) => {
                const isSelected = type === tab.key;
                const tabAccent = getTypeAccent(tab.key, isDark);
                return (
                  <TouchableOpacity
                    key={tab.key}
                    delayPressIn={0}
                    style={[
                      styles.typeTab,
                      isSelected && {
                        backgroundColor: tabAccent.pillBg,
                        borderColor: tabAccent.border,
                      },
                    ]}
                    onPress={() => handleTypeSelect(tab.key)}
                    activeOpacity={0.8}
                  >
                    <AppIcon
                      name={tab.icon}
                      size={14}
                      color={isSelected ? tabAccent.color : textMuted}
                      strokeWidth={2.2}
                    />
                    <Text
                      style={[
                        styles.typeTabText,
                        isSelected && { color: tabAccent.color, fontWeight: '700' },
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}

          {/* 2. Amount-First Hero Card with SVG Corner Glow */}
          <View
            style={[
              styles.heroCard,
              { borderColor: amountFocused ? typeMeta.border : heroBorder },
            ]}
          >
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { borderRadius: 23, overflow: 'hidden' }]}
            >
              <Svg
                style={StyleSheet.absoluteFill}
                width="100%"
                height="100%"
                preserveAspectRatio="none"
                viewBox="0 0 100 100"
              >
                <Defs>
                  <LinearGradient id="txHeroGrad" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={isDark ? '#1D1918' : '#FFFFFF'} stopOpacity="1" />
                    <Stop offset="1" stopColor={isDark ? '#141416' : '#F7FAFE'} stopOpacity="1" />
                  </LinearGradient>
                  <RadialGradient
                    id="txHeroGlow"
                    cx="98"
                    cy="0"
                    r="82"
                    fx="98"
                    fy="0"
                    gradientUnits="userSpaceOnUse"
                  >
                    <Stop
                      offset="0"
                      stopColor={isDark ? '#4A2C19' : '#FFEAD1'}
                      stopOpacity={isDark ? '0.62' : '0.78'}
                    />
                    <Stop offset="1" stopColor={isDark ? '#1D1918' : '#FFFFFF'} stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="100" height="100" fill="url(#txHeroGrad)" />
                <Rect x="0" y="0" width="100" height="100" fill="url(#txHeroGlow)" />
              </Svg>
            </View>

            <View style={styles.amountHeaderRow}>
              <Text style={styles.amountLabel}>AMOUNT</Text>
              <TouchableOpacity
                delayPressIn={0}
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
                <AppIcon name="Calendar" size={12.5} color={pillTint} />
                <Text style={styles.dateChipText}>{txDateLabel}</Text>
                <AppIcon name="ChevronDown" size={12.5} color={textMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.amountInputRow}>
              <Text
                style={[
                  styles.currencySymbol,
                  { color: hasAmount ? typeMeta.color : textMuted },
                ]}
              >
                ₹
              </Text>
              <View style={styles.amountInputWrap}>
                {!amount ? (
                  <Text
                    pointerEvents="none"
                    style={[
                      styles.amountPlaceholder,
                      { color: isDark ? 'rgba(255,255,255,0.22)' : '#CBD5E1' },
                    ]}
                  >
                    0.00
                  </Text>
                ) : null}
                <TextInput
                  ref={amountInputRef}
                  style={[
                    styles.amountInput,
                    hasAmount && { color: typeMeta.color },
                  ]}
                  keyboardType="numeric"
                  value={amount}
                  onChangeText={setAmount}
                  onFocus={() => setAmountFocused(true)}
                  onBlur={() => setAmountFocused(false)}
                  accessibilityLabel="Transaction amount"
                />
              </View>
            </View>

            {(type === TransactionType.EXPENSE ||
              type === TransactionType.INCOME ||
              isMoneyBackType) ? (
              <View
                style={[
                  styles.heroPayeeRow,
                  {
                    borderTopWidth: 1,
                    borderTopColor: isDark ? 'rgba(255,255,255,0.22)' : '#CBD5E1',
                  },
                ]}
              >
                <View style={styles.heroPayeeInputWrap}>
                  {!merchant ? (
                    <Text
                      pointerEvents="none"
                      numberOfLines={1}
                      style={[
                        styles.heroPayeePlaceholder,
                        { color: isDark ? 'rgba(255,255,255,0.36)' : '#94A3B8' },
                      ]}
                    >
                      {type === TransactionType.EXPENSE
                        ? 'Paid to (e.g. Starbucks, Swiggy, Rent)'
                        : type === TransactionType.INCOME
                          ? 'Received from (e.g. Employer, Client Name)'
                          : 'Who paid you?'}
                    </Text>
                  ) : null}
                  <TextInput
                    style={styles.heroPayeeInput}
                    value={merchant}
                    onChangeText={setMerchant}
                    accessibilityLabel={
                      type === TransactionType.EXPENSE ? 'Paid to' : 'Received from'
                    }
                  />
                </View>
              </View>
            ) : null}
          </View>

          {/* 3. Skeleton Transition on Type Switch */}
          {typeTransition.transitioning ? (
            <View
              testID="tx-type-skeleton"
              style={{
                backgroundColor: cardBg,
                borderRadius: 22,
                borderWidth: 1,
                borderColor: cardBorder,
                padding: 16,
                gap: 12,
              }}
            >
              <SkeletonBox width="38%" height={12} borderRadius={5} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <SkeletonBox width={88} height={32} borderRadius={999} />
                <SkeletonBox width={96} height={32} borderRadius={999} />
                <SkeletonBox width={78} height={32} borderRadius={999} />
              </View>
              <SkeletonBox width="32%" height={12} borderRadius={5} style={{ marginTop: 4 }} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <SkeletonBox width={104} height={34} borderRadius={999} />
                <SkeletonBox width={92} height={34} borderRadius={999} />
              </View>
            </View>
          ) : (
            <>
              {/* Concise Helper Hint for Transfer / Refund / Adjustment */}
              {type === TransactionType.TRANSFER ? (
                <View style={[styles.typeHintBox, { borderColor: typeMeta.border, backgroundColor: typeMeta.bg }]}>
                  <Text style={[styles.typeHintText, { color: typeMeta.color }]}>
                    Moves money between your own accounts. Not counted as spending or income.
                  </Text>
                </View>
              ) : null}
              {isMoneyBackType ? (
                <View style={[styles.typeHintBox, { borderColor: typeMeta.border, backgroundColor: typeMeta.bg }]}>
                  <Text style={[styles.typeHintText, { color: typeMeta.color }]}>
                    Money back for a past purchase. Credits your account and lowers net spending.
                  </Text>
                </View>
              ) : null}
              {type === TransactionType.ADJUSTMENT ? (
                <View style={[styles.typeHintBox, { borderColor: typeMeta.border, backgroundColor: typeMeta.bg }]}>
                  <Text style={[styles.typeHintText, { color: typeMeta.color }]}>
                    Reconciles an account to match your real-world balance.
                  </Text>
                </View>
              ) : null}

              {/* ============ EXPENSE ============ */}
              {type === TransactionType.EXPENSE ? (
                <View style={[styles.groupCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                  <View style={styles.sectionBlock}>
                    <View style={styles.labelRow}>
                      <Text style={styles.sectionLabel}>Category</Text>
                      <Text style={styles.labelHint}>Hold to remove</Text>
                    </View>
                    <View style={styles.categoryPillsWrap}>
                      {availableCategories.map((cat) => {
                        const isSelected = category === cat.name;
                        const isDeleting = deletingCategoryId === cat.id;
                        const iconCfg = getCategoryIconConfig(cat.name, isDark);
                        return (
                          <View key={cat.id} style={styles.categoryChipOuter}>
                            <TouchableOpacity
                              delayPressIn={0}
                              style={[
                                styles.categoryChip,
                                isSelected && {
                                  backgroundColor: pillBg,
                                  borderColor: pillBorder,
                                },
                              ]}
                              onPress={() => {
                                setDeletingCategoryId(null);
                                setCategory(cat.name);
                                setCategoryId(cat.id.startsWith('default-') ? undefined : cat.id);
                              }}
                              onLongPress={() => {
                                if (!cat.id.startsWith('default-')) {
                                  setDeletingCategoryId(isDeleting ? null : cat.id);
                                }
                              }}
                              delayLongPress={350}
                            >
                              <AppIcon
                                name={iconCfg.iconName}
                                size={13}
                                color={isSelected ? pillTint : iconCfg.iconColor}
                              />
                              <Text
                                style={[
                                  styles.categoryChipText,
                                  isSelected && { color: pillTint, fontWeight: '700' },
                                ]}
                              >
                                {cat.name}
                              </Text>
                            </TouchableOpacity>
                            {isDeleting ? (
                              <TouchableOpacity
                                style={styles.categoryDeleteBadge}
                                onPress={() => handleDeleteCategory(cat)}
                                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                delayPressIn={0}
                              >
                                <AppIcon name="X" size={10} color="#FFFFFF" strokeWidth={3} />
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        );
                      })}
                      <TouchableOpacity
                        delayPressIn={0}
                        style={[styles.createCatBtn, { borderColor: pillBorder }]}
                        onPress={() => {
                          setDeletingCategoryId(null);
                          setIsCreatingCategory(true);
                        }}
                      >
                        <AppIcon name="Plus" size={13} color={pillTint} />
                        <Text style={[styles.createCatBtnText, { color: pillTint }]}>
                          New Category
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={[styles.cardDivider, { backgroundColor: hairline }]} />

                  <View style={styles.sectionBlock}>
                    <Text style={styles.sectionLabel}>Paid From</Text>
                    {renderAccountPills(accountId, handleToggleMultiSourceAccount, 'source', undefined, true)}
                    {renderSplitPaymentEditor()}
                  </View>

                  {!splitMode &&
                  selectedAccount?.type !== AccountType.CASH &&
                  selectedAccount?.type !== AccountType.WALLET ? (
                    <>
                      <View style={[styles.cardDivider, { backgroundColor: hairline }]} />
                      {renderPaymentMethods('Payment Method')}
                    </>
                  ) : null}
                </View>
              ) : null}

              {/* ============ INCOME ============ */}
              {(type === TransactionType.INCOME || type === TransactionType.CASHBACK) ? (
                <View style={[styles.groupCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                  <View style={styles.sectionBlock}>
                    <View style={styles.labelRow}>
                      <Text style={styles.sectionLabel}>Category</Text>
                      <Text style={styles.labelHint}>Hold to remove</Text>
                    </View>
                    <View style={styles.categoryPillsWrap}>
                      {availableCategories.map((cat) => {
                        const isSelected = category === cat.name;
                        const isDeleting = deletingCategoryId === cat.id;
                        const iconCfg = getCategoryIconConfig(cat.name, isDark);
                        return (
                          <View key={cat.id} style={styles.categoryChipOuter}>
                            <TouchableOpacity
                              delayPressIn={0}
                              style={[
                                styles.categoryChip,
                                isSelected && {
                                  backgroundColor: typeMeta.pillBg,
                                  borderColor: typeMeta.border,
                                },
                              ]}
                              onPress={() => {
                                setDeletingCategoryId(null);
                                setCategory(cat.name);
                                setCategoryId(cat.id.startsWith('default-') ? undefined : cat.id);
                              }}
                              onLongPress={() => {
                                if (!cat.id.startsWith('default-')) {
                                  setDeletingCategoryId(isDeleting ? null : cat.id);
                                }
                              }}
                              delayLongPress={350}
                            >
                              <AppIcon
                                name={iconCfg.iconName}
                                size={13}
                                color={isSelected ? typeMeta.color : iconCfg.iconColor}
                              />
                              <Text
                                style={[
                                  styles.categoryChipText,
                                  isSelected && { color: typeMeta.color, fontWeight: '700' },
                                ]}
                              >
                                {cat.name}
                              </Text>
                            </TouchableOpacity>
                            {isDeleting ? (
                              <TouchableOpacity
                                style={styles.categoryDeleteBadge}
                                onPress={() => handleDeleteCategory(cat)}
                                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                delayPressIn={0}
                              >
                                <AppIcon name="X" size={10} color="#FFFFFF" strokeWidth={3} />
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        );
                      })}
                      <TouchableOpacity
                        delayPressIn={0}
                        style={[styles.createCatBtn, { borderColor: typeMeta.border }]}
                        onPress={() => {
                          setDeletingCategoryId(null);
                          setIsCreatingCategory(true);
                        }}
                      >
                        <AppIcon name="Plus" size={13} color={typeMeta.color} />
                        <Text style={[styles.createCatBtnText, { color: typeMeta.color }]}>
                          New Category
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={[styles.cardDivider, { backgroundColor: hairline }]} />

                  <View style={styles.sectionBlock}>
                    <Text style={styles.sectionLabel}>Received Into</Text>
                    {renderAccountPills(
                      accountId,
                      type === TransactionType.INCOME ? handleToggleMultiSourceAccount : setAccountId,
                      'source',
                      undefined,
                      type === TransactionType.INCOME,
                    )}
                    {renderSplitPaymentEditor()}
                  </View>

                  {type === TransactionType.INCOME ? null : null}

                  {!(splitMode && type === TransactionType.INCOME) &&
                  selectedAccount?.type !== AccountType.CASH &&
                  selectedAccount?.type !== AccountType.WALLET ? (
                    <>
                      <View style={[styles.cardDivider, { backgroundColor: hairline }]} />
                      {renderPaymentMethods('Received Via')}
                    </>
                  ) : null}
                </View>
              ) : null}

              {/* ============ TRANSFER ============ */}
              {type === TransactionType.TRANSFER ? (
                <View style={[styles.groupCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                  <View style={styles.sectionBlock}>
                    <Text style={styles.sectionLabel}>Transfer From</Text>
                    {renderAccountPills(accountId, setAccountId, 'source')}
                  </View>

                  <View style={styles.transferArrowRow}>
                    <View style={[styles.transferArrowLine, { backgroundColor: hairline }]} />
                    <View style={[styles.transferArrowBadge, { backgroundColor: pillBg, borderColor: pillBorder }]}>
                      <AppIcon name="ArrowDown" size={14} color={pillTint} />
                    </View>
                    <View style={[styles.transferArrowLine, { backgroundColor: hairline }]} />
                  </View>

                  <View style={styles.sectionBlock}>
                    <Text style={styles.sectionLabel}>Transfer To</Text>
                    {renderAccountPills(
                      destinationAccountId,
                      setDestinationAccountId,
                      'destination',
                      accountId,
                    )}
                  </View>
                </View>
              ) : null}

              {/* ============ REFUND ============ */}
              {isMoneyBackType ? (
                <View style={[styles.groupCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                  <View style={styles.sectionBlock}>
                    <Text style={styles.sectionLabel}>Received Into</Text>
                    {renderAccountPills(accountId, setAccountId, 'source')}
                  </View>

                  <View style={[styles.cardDivider, { backgroundColor: hairline }]} />

                  <View style={styles.sectionBlock}>
                    <Text style={styles.sectionLabel}>Refund/Cashback For *</Text>
                    {refundTarget ? (
                      <View
                        style={[
                          styles.refundTargetCard,
                          { borderColor: typeMeta.border, backgroundColor: typeMeta.bg },
                        ]}
                        testID="refund-target-card"
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.refundTargetTitle, { color: textPrimary }]} numberOfLines={1}>
                            {refundTarget.payee || 'Expense'}
                          </Text>
                          <Text style={[styles.refundTargetMeta, { color: textMuted }]}>
                            {formatPaise(refundTarget.amountMinor)} spent{' '}
                            {describeTransactionDay(refundTarget.occurredAt)}
                            {refundTarget.refundableMinor !== null &&
                            refundTarget.refundableMinor !== refundTarget.amountMinor
                              ? ` · ${formatPaise(refundTarget.refundableMinor)} not yet refunded`
                              : ''}
                          </Text>
                        </View>
                        {!isEditing ? (
                          <TouchableOpacity
                            delayPressIn={0}
                            onPress={clearRefundTarget}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            style={[styles.refundChangeBtn, { backgroundColor: cardBg, borderColor: cardBorder }]}
                          >
                            <Text style={[styles.refundChangeText, { color: typeMeta.color }]}>
                              Change
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ) : (
                      <View style={styles.refundBrowser}>
                        <View style={styles.refundDayNav}>
                          <TouchableOpacity
                            delayPressIn={0}
                            style={[
                              styles.refundDayArrow,
                              !canBrowseBack && styles.refundDayArrowDisabled,
                            ]}
                            onPress={() => shiftRefundBrowseDay(-1)}
                            disabled={!canBrowseBack}
                            accessibilityLabel="Previous day"
                            testID="refund-day-prev"
                          >
                            <AppIcon name="ChevronLeft" size={16} color={textPrimary} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            delayPressIn={0}
                            style={styles.refundDayLabelBtn}
                            onPress={() => {
                              Keyboard.dismiss();
                              setDatePickerTarget('refundBrowse');
                            }}
                            accessibilityLabel="Pick a day"
                            testID="refund-day-label"
                          >
                            <AppIcon name="Calendar" size={13} color={pillTint} />
                            <Text style={[styles.refundDayLabel, { color: textPrimary }]}>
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
                            delayPressIn={0}
                            style={[
                              styles.refundDayArrow,
                              !canBrowseForward && styles.refundDayArrowDisabled,
                            ]}
                            onPress={() => shiftRefundBrowseDay(1)}
                            disabled={!canBrowseForward}
                            accessibilityLabel="Next day"
                            testID="refund-day-next"
                          >
                            <AppIcon name="ChevronRight" size={16} color={textPrimary} />
                          </TouchableOpacity>
                        </View>

                        {refundDayLoading ? (
                          <CompactListSkeleton count={2} />
                        ) : refundDayError ? (
                          <Text style={[styles.refundEmptyText, { color: textMuted }]}>
                            {refundDayError}
                          </Text>
                        ) : refundDayExpenses.length === 0 ? (
                          <Text style={[styles.refundEmptyText, { color: textMuted }]}>
                            No expenses on this day. Try another date above.
                          </Text>
                        ) : (
                          refundDayExpenses.map((exp, idx) => {
                            const refundable = exp.refundableMinor ?? exp.amountMinor ?? '0';
                            const fullyRefunded = toPaiseBigInt(refundable) <= 0n;
                            const partly = !fullyRefunded && refundable !== exp.amountMinor;
                            return (
                              <TouchableOpacity
                                key={exp.id}
                                delayPressIn={0}
                                style={[
                                  styles.refundExpenseRow,
                                  idx > 0 && {
                                    borderTopWidth: StyleSheet.hairlineWidth,
                                    borderTopColor: hairline,
                                  },
                                ]}
                                onPress={() => selectRefundExpense(exp)}
                                testID={`refund-expense-${exp.id}`}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text
                                    style={[styles.refundTargetTitle, { color: textPrimary }]}
                                    numberOfLines={1}
                                  >
                                    {exp.merchant || exp.category}
                                  </Text>
                                  <Text
                                    style={[styles.refundTargetMeta, { color: textMuted }]}
                                    numberOfLines={1}
                                  >
                                    {exp.category} · {formatTransactionTime(exp.incurredAt)}
                                    {exp.accountName ? ` · ${exp.accountName}` : ''}
                                  </Text>
                                </View>
                                <View style={{ alignItems: 'flex-end' }}>
                                  <Text style={[styles.refundExpenseAmount, { color: textPrimary }]}>
                                    {formatPaise(exp.amountMinor)}
                                  </Text>
                                  {fullyRefunded || partly ? (
                                    <Text style={[styles.refundTargetMeta, { color: textMuted }]}>
                                      {fullyRefunded
                                        ? 'Refunded'
                                        : `${formatPaise(refundable)} left`}
                                    </Text>
                                  ) : null}
                                </View>
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </View>
                    )}
                  </View>
                </View>
              ) : null}

              {/* ============ ADJUSTMENT ============ */}
              {type === TransactionType.ADJUSTMENT ? (
                <View style={[styles.groupCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                  <View style={styles.sectionBlock}>
                    <Text style={styles.sectionLabel}>Account</Text>
                    {renderAccountPills(accountId, setAccountId, 'source')}
                  </View>

                  <View style={[styles.cardDivider, { backgroundColor: hairline }]} />

                  <View style={styles.sectionBlock}>
                    <Text style={styles.sectionLabel}>Direction</Text>
                    <View style={styles.directionRow}>
                      <TouchableOpacity
                        delayPressIn={0}
                        style={[
                          styles.directionBtn,
                          adjustmentDirection === AdjustmentDirection.INCREASE && {
                            backgroundColor: isDark ? 'rgba(107,223,185,0.14)' : '#ECFDF5',
                            borderColor: isDark ? '#6BDFB9' : '#059669',
                          },
                        ]}
                        onPress={() => setAdjustmentDirection(AdjustmentDirection.INCREASE)}
                      >
                        <AppIcon
                          name="Plus"
                          size={15}
                          color={
                            adjustmentDirection === AdjustmentDirection.INCREASE
                              ? isDark
                                ? '#6BDFB9'
                                : '#059669'
                              : textMuted
                          }
                        />
                        <Text
                          style={[
                            styles.directionBtnText,
                            adjustmentDirection === AdjustmentDirection.INCREASE && {
                              color: isDark ? '#6BDFB9' : '#059669',
                            },
                          ]}
                        >
                          Increase (+)
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        delayPressIn={0}
                        style={[
                          styles.directionBtn,
                          adjustmentDirection === AdjustmentDirection.DECREASE && {
                            backgroundColor: isDark ? 'rgba(251,113,133,0.14)' : '#FFF1F2',
                            borderColor: isDark ? '#FB7185' : '#E11D48',
                          },
                        ]}
                        onPress={() => setAdjustmentDirection(AdjustmentDirection.DECREASE)}
                      >
                        <AppIcon
                          name="Minus"
                          size={15}
                          color={
                            adjustmentDirection === AdjustmentDirection.DECREASE
                              ? isDark
                                ? '#FB7185'
                                : '#E11D48'
                              : textMuted
                          }
                        />
                        <Text
                          style={[
                            styles.directionBtnText,
                            adjustmentDirection === AdjustmentDirection.DECREASE && {
                              color: isDark ? '#FB7185' : '#E11D48',
                            },
                          ]}
                        >
                          Decrease (-)
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={[styles.cardDivider, { backgroundColor: hairline }]} />

                  <View style={styles.sectionBlock}>
                    <Text style={styles.sectionLabel}>Reason (Required)</Text>
                    <TextInput
                      style={[styles.textInput, styles.notesInput]}
                      placeholder="e.g. Cash count reconciliation, bank fee correction..."
                      placeholderTextColor={isDark ? 'rgba(255,255,255,0.34)' : '#94A3B8'}
                      value={reason}
                      onChangeText={setReason}
                      multiline
                      numberOfLines={2}
                    />
                  </View>
                </View>
              ) : null}

              {/* Optional Note Card (Expense, Income, Transfer, Refund) */}
              {type !== TransactionType.ADJUSTMENT ? (
                <View style={[styles.noteCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                  <Text style={styles.sectionLabel}>Note (Optional)</Text>
                  <TextInput
                    style={styles.noteInputClean}
                    placeholder="Add contextual note or reference..."
                    placeholderTextColor={isDark ? 'rgba(255,255,255,0.34)' : '#94A3B8'}
                    value={notes}
                    onChangeText={setNotes}
                    multiline
                    numberOfLines={2}
                  />
                </View>
              ) : null}

              {/* Inline New Category Creator */}
              {isCreatingCategory ? (
                <View style={[styles.inlineCard, { backgroundColor: cardBg, borderColor: pillBorder }]}>
                  <View style={styles.inlineHeader}>
                    <Text style={[styles.inlineTitle, { color: textPrimary }]}>New Custom Category</Text>
                    <TouchableOpacity
                      delayPressIn={0}
                      onPress={() => {
                        setIsCreatingCategory(false);
                        setNewCategoryName('');
                      }}
                    >
                      <AppIcon name="X" size={16} color={textMuted} />
                    </TouchableOpacity>
                  </View>
                  <View style={styles.inlineRow}>
                    <TextInput
                      style={[styles.inlineInput, { flex: 1 }]}
                      placeholder="Category name..."
                      placeholderTextColor={textMuted}
                      value={newCategoryName}
                      onChangeText={setNewCategoryName}
                      autoFocus
                    />
                    <TouchableOpacity
                      delayPressIn={0}
                      style={[styles.inlinePillBtn, { backgroundColor: pillBg, borderColor: pillBorder }]}
                      onPress={handleCreateCategory}
                      disabled={creatingCategoryLoading}
                    >
                      {creatingCategoryLoading ? (
                        <ActivityIndicator size="small" color={pillTint} />
                      ) : (
                        <Text style={[styles.inlinePillBtnText, { color: pillTint }]}>Add</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}

              {/* Inline Add Account Creator */}
              {isAddingAccount ? (
                <View style={[styles.inlineCard, { backgroundColor: cardBg, borderColor: pillBorder }]}>
                  <View style={styles.inlineHeader}>
                    <Text style={[styles.inlineTitle, { color: textPrimary }]}>
                      Add New Account ({addAccountTarget === 'destination' ? 'Transfer To' : 'Account'})
                    </Text>
                    <TouchableOpacity
                      delayPressIn={0}
                      onPress={() => setIsAddingAccount(false)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <AppIcon name="X" size={16} color={textMuted} />
                    </TouchableOpacity>
                  </View>

                  <TextInput
                    style={styles.inlineInput}
                    placeholder="Account name (e.g. HDFC Savings, Paytm Wallet)"
                    placeholderTextColor={textMuted}
                    value={newAccountName}
                    onChangeText={setNewAccountName}
                    autoFocus
                  />

                  <View style={styles.accountTypeRow}>
                    {[
                      { type: AccountType.BANK, label: 'Bank', icon: 'Landmark' as AppIconName },
                      { type: AccountType.CASH, label: 'Cash', icon: 'Banknote' as AppIconName },
                      { type: AccountType.WALLET, label: 'Wallet', icon: 'Wallet' as AppIconName },
                      { type: AccountType.CREDIT_CARD, label: 'Card', icon: 'Tag' as AppIconName },
                    ].map((t) => {
                      const active = newAccountType === t.type;
                      return (
                        <TouchableOpacity
                          key={t.type}
                          delayPressIn={0}
                          style={[
                            styles.accTypePill,
                            active && { backgroundColor: pillBg, borderColor: pillBorder },
                          ]}
                          onPress={() => setNewAccountType(t.type)}
                        >
                          <AppIcon name={t.icon} size={13} color={active ? pillTint : textMuted} />
                          <Text
                            style={[
                              styles.accTypeLabel,
                              active && { color: pillTint, fontWeight: '700' },
                            ]}
                          >
                            {t.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <TextInput
                    style={styles.inlineInput}
                    placeholder="Initial balance (optional, ₹)"
                    placeholderTextColor={textMuted}
                    keyboardType="numeric"
                    value={newAccountBalance}
                    onChangeText={setNewAccountBalance}
                  />

                  <TouchableOpacity
                    delayPressIn={0}
                    style={[styles.inlineCreateBtn, { backgroundColor: pillBg, borderColor: pillBorder }]}
                    onPress={handleCreateAccount}
                    disabled={addingAccountLoading}
                  >
                    {addingAccountLoading ? (
                      <ActivityIndicator size="small" color={pillTint} />
                    ) : (
                      <Text style={[styles.inlinePillBtnText, { color: pillTint }]}>
                        Create Account
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              ) : null}
            </>
          )}

          <View style={{ height: 12 }} />
        </ScrollView>

        {/* Pinned Action Footer */}
        <View
          style={[
            styles.sheetFooter,
            { borderTopColor: hairline, backgroundColor: isDark ? '#000000' : '#FAFCFF' },
          ]}
        >
          {isEditing && onDelete ? (
            <TouchableOpacity
              delayPressIn={0}
              style={styles.deleteBtn}
              onPress={handleDelete}
              activeOpacity={0.8}
            >
              <AppIcon name="Trash2" size={18} color={isDark ? '#FB7185' : '#E11D48'} />
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            delayPressIn={0}
            style={[
              styles.saveBtn,
              {
                backgroundColor: pillBg,
                borderColor: pillBorder,
              },
              type === TransactionType.INCOME && {
                backgroundColor: isDark ? '#000000' : '#ECFDF5',
                borderColor: isDark ? 'rgba(107, 223, 185, 0.45)' : '#A7F3D0',
              },
              type === TransactionType.REFUND && {
                backgroundColor: isDark ? '#000000' : '#EEF2FF',
                borderColor: isDark ? 'rgba(184, 185, 252, 0.45)' : '#C7D2FE',
              },
              submitting && styles.saveBtnDisabled,
            ]}
            onPress={handleSave}
            disabled={submitting}
            activeOpacity={0.78}
          >
            {submitting ? (
              <ActivityIndicator
                size="small"
                color={
                  type === TransactionType.INCOME
                    ? typeMeta.color
                    : type === TransactionType.REFUND
                      ? typeMeta.color
                      : pillTint
                }
              />
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <AppIcon
                  name="Check"
                  size={16}
                  color={
                    type === TransactionType.INCOME
                      ? typeMeta.color
                      : type === TransactionType.REFUND
                        ? typeMeta.color
                        : pillTint
                  }
                  strokeWidth={2.5}
                />
                <Text
                  style={[
                    styles.saveBtnText,
                    {
                      color:
                        type === TransactionType.INCOME
                          ? typeMeta.color
                          : type === TransactionType.REFUND
                            ? typeMeta.color
                            : pillTint,
                    },
                  ]}
                >
                  {isEditing ? 'Save Changes' : `Save ${transactionTypeLabel(type)}`}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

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
    </AccountPageSheetModal>
  );
};

const createStyles = (themeColors: typeof colors, isDark: boolean) =>
  StyleSheet.create({
    bodyScroll: {
      flex: 1,
    },
    bodyContent: {
      paddingHorizontal: 16,
      paddingTop: 4,
      paddingBottom: 16,
      gap: 14,
    },
    typeTabsScroll: {
      flexDirection: 'row',
      gap: 7,
      paddingRight: 4,
    },
    typeTab: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: isDark ? '#141416' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? '#29292C' : '#DCE3F0',
    },
    typeTabText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: isDark ? '#8F8F9A' : '#64748B',
    },
    heroCard: {
      backgroundColor: isDark ? '#141416' : '#FFFFFF',
      borderRadius: 24,
      paddingHorizontal: 18,
      paddingVertical: 16,
      borderWidth: 1,
      gap: 10,
    },
    amountHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    amountLabel: {
      fontSize: 10.5,
      fontWeight: '700',
      color: isDark ? '#8F8F9A' : '#64748B',
      letterSpacing: 1,
    },
    dateChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5FA',
      borderWidth: 1,
      borderColor: isDark ? '#29292C' : '#DCE3F0',
    },
    dateChipText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#F8F8FA' : '#031D44',
    },
    amountInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 4,
    },
    currencySymbol: {
      fontSize: 32,
      fontWeight: '700',
      marginRight: 4,
    },
    amountInputWrap: {
      position: 'relative',
      justifyContent: 'center',
      minWidth: 108,
      maxWidth: 260,
    },
    amountPlaceholder: {
      position: 'absolute',
      left: 0,
      fontSize: 42,
      fontWeight: '800',
      letterSpacing: -1.4,
      includeFontPadding: false,
      fontVariant: ['tabular-nums'],
    },
    amountInput: {
      fontSize: 42,
      fontWeight: '800',
      color: isDark ? '#F8F8FA' : '#031D44',
      minWidth: 108,
      maxWidth: 260,
      textAlign: 'left',
      paddingVertical: 0,
      paddingHorizontal: 0,
      letterSpacing: -1.4,
      includeFontPadding: false,
      fontVariant: ['tabular-nums'],
    },
    heroPayeeRow: {
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingTop: 11,
    },
    heroPayeeInputWrap: {
      position: 'relative',
      justifyContent: 'center',
      width: '100%',
    },
    heroPayeePlaceholder: {
      position: 'absolute',
      left: 0,
      right: 0,
      fontSize: 14.5,
      fontWeight: '600',
      textAlign: 'center',
      includeFontPadding: false,
    },
    heroPayeeInput: {
      fontSize: 14.5,
      fontWeight: '600',
      color: isDark ? '#F8F8FA' : '#031D44',
      textAlign: 'center',
      paddingVertical: 2,
      paddingHorizontal: 0,
      includeFontPadding: false,
    },
    typeHintBox: {
      borderRadius: 14,
      paddingHorizontal: 13,
      paddingVertical: 9,
      borderWidth: 1,
    },
    typeHintText: {
      fontSize: 12,
      lineHeight: 17,
      fontWeight: '600',
      textAlign: 'center',
    },
    groupCard: {
      borderRadius: 22,
      borderWidth: 1,
      overflow: 'hidden',
    },
    sectionBlock: {
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    cardDivider: {
      height: StyleSheet.hairlineWidth,
      marginHorizontal: 16,
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    sectionLabel: {
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      color: isDark ? '#8F8F9A' : '#64748B',
      marginBottom: 9,
    },
    labelHint: {
      fontSize: 11,
      color: isDark ? '#71717A' : '#94A3B8',
      fontWeight: '500',
      marginBottom: 9,
    },
    categoryPillsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
    },
    categoryChipOuter: {
      position: 'relative',
    },
    categoryChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: isDark ? '#1E1E22' : '#F4F6FA',
      borderWidth: 1,
      borderColor: isDark ? '#2E2E34' : '#E2E8F0',
    },
    categoryChipText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#E4E4E7' : '#334155',
    },
    categoryDeleteBadge: {
      position: 'absolute',
      top: -5,
      right: -5,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: isDark ? '#FB7185' : '#E11D48',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: isDark ? '#141416' : '#FFFFFF',
    },
    createCatBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'dashed',
    },
    createCatBtnText: {
      fontSize: 12,
      fontWeight: '700',
    },
    pillSelectorRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
      alignItems: 'center',
    },
    accountPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: isDark ? '#1E1E22' : '#F4F6FA',
      borderWidth: 1,
      borderColor: isDark ? '#2E2E34' : '#E2E8F0',
    },
    accountPillDisabled: {
      opacity: 0.4,
    },
    accountPillText: {
      fontSize: 12.5,
      fontWeight: '600',
      color: isDark ? '#E4E4E7' : '#334155',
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
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'dashed',
    },
    addAccountBtnText: {
      fontSize: 12,
      fontWeight: '700',
    },
    smallPill: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: isDark ? '#1E1E22' : '#F4F6FA',
      borderWidth: 1,
      borderColor: isDark ? '#2E2E34' : '#E2E8F0',
    },
    smallPillText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#B9B9C1' : '#475569',
    },
    transferArrowRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      gap: 10,
    },
    transferArrowLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
    },
    transferArrowBadge: {
      width: 28,
      height: 28,
      borderRadius: 14,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    refundTargetCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 12,
      borderRadius: 16,
      borderWidth: 1,
    },
    refundTargetTitle: {
      fontSize: 14,
      fontWeight: '700',
    },
    refundTargetMeta: {
      marginTop: 2,
      fontSize: 11.5,
    },
    refundChangeBtn: {
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
    },
    refundChangeText: {
      fontSize: 12,
      fontWeight: '700',
    },
    refundBrowser: {
      borderRadius: 16,
      borderWidth: 1,
      borderColor: isDark ? '#29292C' : '#DCE3F0',
      backgroundColor: isDark ? '#0D0D10' : '#F8FAFC',
      padding: 8,
    },
    refundDayNav: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    refundDayArrow: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? '#1A1A1F' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? '#29292C' : '#DCE3F0',
    },
    refundDayArrowDisabled: {
      opacity: 0.35,
    },
    refundDayLabelBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    refundDayLabel: {
      fontSize: 13,
      fontWeight: '700',
    },
    refundEmptyText: {
      fontSize: 12,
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
    },
    refundExpenseAmount: {
      fontSize: 13.5,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    directionRow: {
      flexDirection: 'row',
      gap: 9,
    },
    directionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 11,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: isDark ? '#2E2E34' : '#E2E8F0',
      backgroundColor: isDark ? '#1E1E22' : '#F4F6FA',
    },
    directionBtnText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#E4E4E7' : '#334155',
    },
    textInput: {
      backgroundColor: isDark ? '#0D0D10' : '#F8FAFC',
      borderWidth: 1,
      borderColor: isDark ? '#29292C' : '#DCE3F0',
      borderRadius: 14,
      paddingHorizontal: 13,
      paddingVertical: 10,
      fontSize: 13.5,
      color: isDark ? '#F8F8FA' : '#031D44',
    },
    notesInput: {
      minHeight: 54,
      textAlignVertical: 'top',
    },
    noteCard: {
      borderRadius: 20,
      borderWidth: 1,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    noteInputClean: {
      fontSize: 13.5,
      color: isDark ? '#F8F8FA' : '#031D44',
      paddingVertical: 0,
      minHeight: 38,
      textAlignVertical: 'top',
    },
    inlineCard: {
      borderRadius: 20,
      borderWidth: 1,
      padding: 14,
      gap: 10,
    },
    inlineHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    inlineTitle: {
      fontSize: 13,
      fontWeight: '700',
    },
    inlineRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    inlineInput: {
      backgroundColor: isDark ? '#0D0D10' : '#F8FAFC',
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 13,
      color: isDark ? '#F8F8FA' : '#031D44',
      borderWidth: 1,
      borderColor: isDark ? '#29292C' : '#DCE3F0',
    },
    inlinePillBtn: {
      paddingHorizontal: 16,
      height: 38,
      borderRadius: 999,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    inlinePillBtnText: {
      fontWeight: '700',
      fontSize: 13,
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
      gap: 5,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: isDark ? '#1E1E22' : '#F4F6FA',
      borderWidth: 1,
      borderColor: isDark ? '#2E2E34' : '#E2E8F0',
    },
    accTypeLabel: {
      fontSize: 11.5,
      fontWeight: '600',
      color: isDark ? '#8F8F9A' : '#64748B',
    },
    inlineCreateBtn: {
      paddingVertical: 11,
      borderRadius: 999,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sheetFooter: {
      flexDirection: 'row',
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 14,
      gap: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    deleteBtn: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: isDark ? 'rgba(251, 113, 133, 0.14)' : '#FFF1F2',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(251, 113, 133, 0.35)' : '#FECDD3',
      alignItems: 'center',
      justifyContent: 'center',
    },
    saveBtn: {
      flex: 1,
      height: 48,
      borderRadius: 999,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: isDark ? '#000000' : themeColors.navyPrimary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 8,
      elevation: isDark ? 0 : 2,
    },
    saveBtnDisabled: {
      opacity: 0.55,
    },
    saveBtnText: {
      fontSize: 14.5,
      fontWeight: '700',
      letterSpacing: -0.2,
    },
  });
