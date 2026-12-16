import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { describeApiError } from '../../utils/apiErrors';
import { Modal } from '../common/Modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accountsApi } from '../../api/accounts';
import { Account, AccountType } from '../../api/types';
import { alert } from '../../context/AlertContext';
import { useTheme } from '../../context/ThemeContext';
import { toast } from '../../context/ToastContext';
import { queryClient } from '../../state/queryClient';
import { colors } from '../../theme/colors';
import { AppIcon } from '../icons/AppIcon';
import { AccountsListSkeleton } from '../common/Skeleton';
import { LongPressOptionMenu } from '../common/LongPressOptionMenu';
import { getAccountEmoji } from './TransactionModal';
import { useKeepFocusedInputVisible } from '../../hooks/useKeepFocusedInputVisible';
import type { ScrollViewInstance } from 'react-native';

export interface AccountsModalProps {
  visible: boolean;
  onClose: () => void;
  onChanged?: () => void;
  onOpenTransfer?: () => void;
}

const ACCOUNT_TYPE_OPTIONS: {
  type: AccountType;
  label: string;
  hint: string;
}[] = [
  { type: AccountType.CASH, label: 'Cash', hint: 'Physical cash in hand' },
  { type: AccountType.BANK, label: 'Bank', hint: 'Savings / Checking' },
  { type: AccountType.WALLET, label: 'Wallet', hint: 'UPI / Amazon / Paytm' },
];

const QUICK_SUGGESTIONS: Record<AccountType, string[]> = {
  [AccountType.CASH]: ['Cash in Hand', 'Home Cash'],
  [AccountType.BANK]: ['HDFC Bank', 'ICICI Bank', 'SBI', 'Axis Bank'],
  [AccountType.WALLET]: [
    'Google Pay Wallet',
    'Amazon Pay Wallet',
    'Paytm Wallet',
    'PhonePe Wallet',
  ],
  [AccountType.CREDIT_CARD]: ['HDFC Credit Card', 'ICICI Credit Card'],
  [AccountType.OTHER]: ['Other Account'],
};

export const AccountsModal: React.FC<AccountsModalProps> = ({
  visible,
  onClose,
  onChanged,
  onOpenTransfer,
}) => {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollViewInstance>(null);
  useKeepFocusedInputVisible(scrollRef);
  const { isDark, colors: themeColors } = useTheme();
  const styles = useMemo(
    () => createStyles(themeColors, isDark),
    [themeColors, isDark],
  );

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(false);

  // Add / Edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [menuAccount, setMenuAccount] = useState<Account | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>(AccountType.BANK);
  const [balanceInput, setBalanceInput] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchAccounts = async () => {
    setLoading(true);
    try {
      const list = await accountsApi.getAccounts();
      setAccounts(list);
    } catch {
      toast.error('Unable to load accounts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible) {
      fetchAccounts();
      setFormOpen(false);
      setEditingAccount(null);
    }
  }, [visible]);

  // Balances change when a transaction is saved elsewhere: reload quietly.
  useEffect(() => {
    if (!visible) return;
    const reload = () => {
      accountsApi.getAccounts().then(setAccounts).catch(() => {});
    };
    const offAccounts = queryClient.subscribe(['accounts'], reload);
    const offTx = queryClient.subscribe(['transactions'], reload);
    return () => {
      offAccounts();
      offTx();
    };
  }, [visible]);

  const totalBalance = useMemo(
    () => accounts.reduce((sum, a) => sum + (a.balance || 0), 0),
    [accounts],
  );

  const groupedTotals = useMemo(() => {
    let cash = 0;
    let bank = 0;
    let wallet = 0;
    for (const acc of accounts) {
      if (acc.type === AccountType.CASH) cash += acc.balance || 0;
      else if (acc.type === AccountType.WALLET) wallet += acc.balance || 0;
      else bank += acc.balance || 0;
    }
    return { cash, bank, wallet };
  }, [accounts]);

  const openCreateForm = (presetType: AccountType = AccountType.BANK) => {
    setEditingAccount(null);
    setType(presetType);
    setName('');
    setBalanceInput('');
    setIsDefault(accounts.length === 0);
    setFormOpen(true);
  };

  const openEditForm = (acc: Account) => {
    setEditingAccount(acc);
    setType(acc.type);
    setName(acc.name);
    setBalanceInput(String(acc.balance ?? 0));
    setIsDefault(acc.isDefault);
    setFormOpen(true);
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('Please enter an account name');
      return;
    }
    const parsedBal = parseFloat(balanceInput || '0');
    if (Number.isNaN(parsedBal)) {
      toast.error('Please enter a valid balance amount');
      return;
    }

    setSaving(true);
    try {
      if (editingAccount) {
        await accountsApi.updateAccount(editingAccount.id, {
          name: trimmed,
          type,
          initialBalance: parsedBal,
          isDefault,
        });
        toast.success(`Updated "${trimmed}"`);
      } else {
        await accountsApi.createAccount({
          name: trimmed,
          type,
          initialBalance: parsedBal,
          isDefault,
        });
        toast.success(`Added "${trimmed}"`);
      }
      queryClient.invalidateQueries(['accounts']);
      queryClient.invalidateQueries(['home']);
      await fetchAccounts();
      onChanged?.();
      setFormOpen(false);
      setEditingAccount(null);
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'save the account');
      toast.error(message, title);
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (acc: Account) => {
    if (accounts.length <= 1) {
      toast.error('You need at least one active account');
      return;
    }
    const confirmed = await alert.confirm({
      title: `Remove "${acc.name}"?`,
      message:
        'Past transactions will stay in your history, and this account will be hidden from new entries.',
      confirmText: 'Remove',
      cancelText: 'Cancel',
      isDestructive: true,
      icon: 'Trash2',
    });
    if (!confirmed) return;

    try {
      await accountsApi.archiveAccount(acc.id);
      queryClient.invalidateQueries(['accounts']);
      queryClient.invalidateQueries(['home']);
      toast.success(`Removed "${acc.name}"`);
      await fetchAccounts();
      onChanged?.();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'remove the account');
      toast.error(message, title);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={[
          styles.container,
          { paddingTop: Platform.OS === 'android' ? insets.top + 8 : 14 },
        ]}
        // Edge-to-edge Android does not resize for the keyboard: pad everywhere.
        behavior="padding"
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.iconBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <AppIcon name="X" size={20} color={themeColors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Accounts & Wallets</Text>
          <TouchableOpacity
            onPress={() => openCreateForm(AccountType.BANK)}
            style={styles.addHeaderBtn}
            activeOpacity={0.8}
          >
            <AppIcon
              name="Plus"
              size={16}
              color={isDark ? '#FFFFFF' : '#3730A3'}
              strokeWidth={2.6}
            />
            <Text style={styles.addHeaderBtnText}>Add</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 24 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {/* Total Summary Card */}
          <View style={styles.summaryCard}>
            <View style={styles.summaryTopRow}>
              <Text style={styles.summaryLabel}>Combined Balance</Text>
              <View style={styles.summaryCountPill}>
                <Text style={styles.summaryCountText}>
                  {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
                </Text>
              </View>
            </View>
            <Text style={styles.summaryAmount}>
              ₹{totalBalance.toLocaleString('en-IN')}
            </Text>
            <View style={styles.summarySplitRow}>
              <View style={styles.summarySplitCell}>
                <Text style={styles.summarySplitLabel}>💵 Cash</Text>
                <Text style={styles.summarySplitVal} numberOfLines={1}>
                  ₹{groupedTotals.cash.toLocaleString('en-IN')}
                </Text>
              </View>
              <View style={styles.summarySplitDivider} />
              <View style={styles.summarySplitCell}>
                <Text style={styles.summarySplitLabel}>🏦 Banks</Text>
                <Text style={styles.summarySplitVal} numberOfLines={1}>
                  ₹{groupedTotals.bank.toLocaleString('en-IN')}
                </Text>
              </View>
              <View style={styles.summarySplitDivider} />
              <View style={styles.summarySplitCell}>
                <Text style={styles.summarySplitLabel}>👛 Wallets</Text>
                <Text style={styles.summarySplitVal} numberOfLines={1}>
                  ₹{groupedTotals.wallet.toLocaleString('en-IN')}
                </Text>
              </View>
            </View>

            {onOpenTransfer && accounts.length >= 2 && (
              <TouchableOpacity
                style={styles.transferCtaBtn}
                onPress={() => {
                  onClose();
                  onOpenTransfer();
                }}
                activeOpacity={0.85}
              >
                <AppIcon
                  name="ArrowRight"
                  size={15}
                  color={isDark ? '#A5B4FC' : '#4338CA'}
                  strokeWidth={2.2}
                />
                <Text style={styles.transferCtaText}>
                  Transfer Between Accounts
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Quick-Add Account Type Shortcuts */}
          {!formOpen && (
            <View style={styles.quickAddRow}>
              {ACCOUNT_TYPE_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.type}
                  style={styles.quickAddPill}
                  onPress={() => openCreateForm(opt.type)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.quickAddEmoji}>
                    {getAccountEmoji(opt.type)}
                  </Text>
                  <Text style={styles.quickAddText}>+ {opt.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Add / Edit Inline Form */}
          {formOpen && (
            <View style={styles.formCard}>
              <View style={styles.formHeaderRow}>
                <Text style={styles.formTitle}>
                  {editingAccount ? 'Edit Account' : 'Add New Account'}
                </Text>
                <TouchableOpacity onPress={() => setFormOpen(false)}>
                  <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>Account Type</Text>
              <View style={styles.typeGrid}>
                {ACCOUNT_TYPE_OPTIONS.map((opt) => {
                  const active = type === opt.type;
                  return (
                    <TouchableOpacity
                      key={opt.type}
                      style={[
                        styles.typeChip,
                        active && styles.typeChipActive,
                      ]}
                      onPress={() => setType(opt.type)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.typeChipEmoji}>
                        {getAccountEmoji(opt.type)}
                      </Text>
                      <Text
                        style={[
                          styles.typeChipText,
                          active && styles.typeChipTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.fieldLabel}>Account Name *</Text>
              <TextInput
                style={styles.input}
                placeholder={
                  type === AccountType.WALLET
                    ? 'e.g., Amazon Pay Wallet, Google Pay'
                    : type === AccountType.BANK
                    ? 'e.g., HDFC Savings, SBI'
                    : 'e.g., Cash in Hand'
                }
                placeholderTextColor={themeColors.textMuted}
                value={name}
                onChangeText={setName}
              />

              {/* Quick Suggestions */}
              {!editingAccount && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.suggestionsRow}
                >
                  {(QUICK_SUGGESTIONS[type] || []).map((suggestion) => (
                    <TouchableOpacity
                      key={suggestion}
                      style={styles.suggestionPill}
                      onPress={() => setName(suggestion)}
                    >
                      <Text style={styles.suggestionText}>+ {suggestion}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              <Text style={styles.fieldLabel}>
                {editingAccount ? 'Opening Balance (₹)' : 'Current Balance (₹)'}
              </Text>
              <TextInput
                style={styles.input}
                placeholder="0"
                placeholderTextColor={themeColors.textMuted}
                keyboardType="decimal-pad"
                value={balanceInput}
                onChangeText={setBalanceInput}
              />

              <TouchableOpacity
                style={styles.defaultToggleRow}
                onPress={() => setIsDefault((prev) => !prev)}
                activeOpacity={0.75}
              >
                <View
                  style={[
                    styles.checkbox,
                    isDefault && styles.checkboxChecked,
                  ]}
                >
                  {isDefault && (
                    <AppIcon name="Check" size={13} color="#FFFFFF" strokeWidth={3} />
                  )}
                </View>
                <Text style={styles.defaultToggleLabel}>
                  Use as default account for quick entries
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.7 }]}
                onPress={handleSave}
                disabled={saving}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {editingAccount ? 'Save Changes' : 'Create Account'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* Account List */}
          <View style={styles.listSection}>
            <View style={styles.listHeaderRow}>
              <Text style={styles.sectionTitle}>
                Your Accounts ({accounts.length})
              </Text>
              {accounts.length > 0 && (
                <Text style={styles.listHintText}>Hold to edit or remove</Text>
              )}
            </View>

            {loading ? (
              <AccountsListSkeleton />
            ) : accounts.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>No accounts configured yet</Text>
                <Text style={styles.emptySubtitle}>
                  Add your Cash, Bank Accounts, or Wallets (Google Pay, Amazon Pay, Paytm) to track where your money sits.
                </Text>
              </View>
            ) : (
              accounts.map((acc) => {
                const accentColor =
                  acc.type === AccountType.CASH
                    ? '#10B981'
                    : acc.type === AccountType.WALLET
                    ? '#F59E0B'
                    : acc.type === AccountType.CREDIT_CARD
                    ? '#8B5CF6'
                    : colors.bluePrimary;

                return (
                  <TouchableOpacity
                    key={acc.id}
                    activeOpacity={0.8}
                    delayLongPress={300}
                    onLongPress={() => setMenuAccount(acc)}
                    style={[
                      styles.accountRow,
                      { borderLeftWidth: 4, borderLeftColor: accentColor },
                    ]}
                  >
                    <View style={styles.accountLeft}>
                      <View
                        style={[
                          styles.accountIconBox,
                          { backgroundColor: `${accentColor}1A` },
                        ]}
                      >
                        <Text style={{ fontSize: 20 }}>
                          {getAccountEmoji(acc.type)}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.accountNameRow}>
                          <Text style={styles.accountName} numberOfLines={1}>
                            {acc.name}
                          </Text>
                          {acc.isDefault && (
                            <View style={styles.defaultBadge}>
                              <Text style={styles.defaultBadgeText}>Default</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.accountTypeLabel}>
                          {acc.type.replace('_', ' ')}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.accountRight}>
                      <Text
                        style={[
                          styles.accountBalance,
                          acc.balance < 0 && { color: '#EF4444' },
                        ]}
                      >
                        ₹{acc.balance.toLocaleString('en-IN')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        </ScrollView>

        {/* Long-Press Account Option Menu */}
        <LongPressOptionMenu
          visible={Boolean(menuAccount)}
          title={menuAccount?.name || 'Account'}
          subtitle={
            menuAccount
              ? `${menuAccount.type.replace('_', ' ')} · ₹${(
                  menuAccount.balance ?? 0
                ).toLocaleString('en-IN')}`
              : undefined
          }
          items={
            menuAccount
              ? [
                  {
                    key: 'edit',
                    label: 'Edit Account',
                    icon: 'Pencil',
                    variant: 'primary',
                    onPress: () => openEditForm(menuAccount),
                  },
                  ...(onOpenTransfer && accounts.length >= 2
                    ? [
                        {
                          key: 'transfer',
                          label: 'Transfer Money',
                          icon: 'ArrowRight' as const,
                          variant: 'default' as const,
                          onPress: () => {
                            onClose();
                            onOpenTransfer();
                          },
                        },
                      ]
                    : []),
                  {
                    key: 'remove',
                    label: 'Remove Account',
                    icon: 'Trash2',
                    variant: 'danger',
                    onPress: () => handleArchive(menuAccount),
                  },
                ]
              : []
          }
          onClose={() => setMenuAccount(null)}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
};

const createStyles = (themeColors: any, isDark: boolean) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? '#000000' : themeColors.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingBottom: 12,
      borderBottomWidth: 1,
      borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
    },
    iconBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F3F6FC',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    addHeaderBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: isDark ? 'rgba(165, 180, 252, 0.22)' : '#E0E7FF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(165, 180, 252, 0.42)' : '#C7D2FE',
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
    },
    addHeaderBtnText: {
      fontSize: 13.5,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#3730A3',
    },
    scrollContent: {
      padding: 16,
      gap: 16,
    },
    summaryCard: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 24,
      padding: 20,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
      shadowColor: isDark ? '#000000' : '#334155',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0 : 0.1,
      shadowRadius: 18,
      elevation: isDark ? 0 : 4,
    },
    summaryTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    summaryLabel: {
      fontSize: 12.5,
      color: isDark ? 'rgba(255, 255, 255, 0.6)' : '#64748B',
      fontWeight: '700',
    },
    summaryCountPill: {
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#DCE3F0',
      paddingHorizontal: 10,
      paddingVertical: 3,
      borderRadius: 999,
    },
    summaryCountText: {
      fontSize: 11,
      color: isDark ? '#FFFFFF' : '#0F172A',
      fontWeight: '700',
    },
    summaryAmount: {
      fontSize: 32,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      letterSpacing: -0.6,
      marginTop: 6,
    },
    summarySplitRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
      borderRadius: 18,
      paddingVertical: 11,
      paddingHorizontal: 10,
      marginTop: 14,
    },
    summarySplitCell: {
      flex: 1,
      alignItems: 'center',
    },
    summarySplitDivider: {
      width: 1,
      height: 22,
      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#E2E8F0',
    },
    summarySplitLabel: {
      fontSize: 10.5,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
      fontWeight: '600',
    },
    summarySplitVal: {
      fontSize: 13.5,
      color: isDark ? '#FFFFFF' : '#0F172A',
      fontWeight: '800',
      marginTop: 2,
    },
    transferCtaBtn: {
      marginTop: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: isDark ? 'rgba(165, 180, 252, 0.16)' : '#EDEFFD',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(165, 180, 252, 0.34)' : '#D7DCFA',
      borderRadius: 999,
      paddingVertical: 11,
    },
    transferCtaText: {
      color: isDark ? '#A5B4FC' : '#4338CA',
      fontSize: 13.5,
      fontWeight: '700',
    },
    quickAddRow: {
      flexDirection: 'row',
      gap: 8,
    },
    quickAddPill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 10,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
    },
    quickAddEmoji: {
      fontSize: 13,
    },
    quickAddText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    formCard: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 24,
      padding: 18,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
    },
    formHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    formTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    cancelText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: themeColors.textSecondary,
    },
    fieldLabel: {
      fontSize: 12.5,
      fontWeight: '600',
      color: themeColors.textSecondary,
      marginBottom: 6,
      marginTop: 10,
    },
    typeGrid: {
      flexDirection: 'row',
      gap: 8,
    },
    typeChip: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 10,
      borderRadius: 16,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
    },
    typeChipActive: {
      borderColor: isDark ? 'rgba(165, 180, 252, 0.5)' : '#4F46E5',
      backgroundColor: isDark ? 'rgba(165, 180, 252, 0.14)' : '#EDEFFD',
    },
    typeChipEmoji: {
      fontSize: 18,
    },
    typeChipText: {
      fontSize: 12,
      fontWeight: '600',
      color: themeColors.textSecondary,
      marginTop: 3,
    },
    typeChipTextActive: {
      color: isDark ? '#A5B4FC' : '#4338CA',
      fontWeight: '700',
    },
    input: {
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#DCE3F0',
      borderRadius: 24,
      paddingHorizontal: 16,
      paddingVertical: 12,
      fontSize: 14.5,
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    suggestionsRow: {
      marginTop: 8,
    },
    suggestionPill: {
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#DCE3F0',
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      marginRight: 8,
    },
    suggestionText: {
      fontSize: 12,
      color: isDark ? '#FFFFFF' : '#0F172A',
      fontWeight: '600',
    },
    defaultToggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 14,
    },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 6,
      borderWidth: 1.5,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.35)' : '#CBD5E1',
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxChecked: {
      backgroundColor: '#4F46E5',
      borderColor: '#4F46E5',
    },
    defaultToggleLabel: {
      fontSize: 13,
      color: isDark ? '#FFFFFF' : '#0F172A',
      fontWeight: '500',
    },
    saveBtn: {
      marginTop: 16,
      backgroundColor: isDark ? 'rgba(165, 180, 252, 0.18)' : '#EDEFFD',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(165, 180, 252, 0.38)' : '#D7DCFA',
      borderRadius: 999,
      paddingVertical: 13,
      alignItems: 'center',
    },
    saveBtnText: {
      color: isDark ? '#A5B4FC' : '#4338CA',
      fontSize: 15,
      fontWeight: '800',
    },
    listSection: {
      gap: 10,
    },
    sectionTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    emptyBox: {
      padding: 20,
      borderRadius: 24,
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
      alignItems: 'center',
      gap: 6,
    },
    emptyTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    emptySubtitle: {
      fontSize: 13,
      color: themeColors.textSecondary,
      textAlign: 'center',
      lineHeight: 19,
    },
    accountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      padding: 14,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : '#DCE3F0',
    },
    accountLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      flex: 1,
      marginRight: 10,
    },
    accountIconBox: {
      width: 42,
      height: 42,
      borderRadius: 14,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
      alignItems: 'center',
      justifyContent: 'center',
    },
    accountNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    accountName: {
      fontSize: 15,
      fontWeight: '700',
      color: themeColors.textPrimary,
      flexShrink: 1,
    },
    defaultBadge: {
      backgroundColor: isDark ? 'rgba(37, 99, 235, 0.2)' : '#DBEAFE',
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 8,
    },
    defaultBadgeText: {
      fontSize: 10,
      fontWeight: '700',
      color: colors.bluePrimary,
    },
    accountTypeLabel: {
      fontSize: 12,
      color: themeColors.textSecondary,
      marginTop: 2,
      textTransform: 'capitalize',
    },
    accountRight: {
      alignItems: 'flex-end',
    },
    accountBalance: {
      fontSize: 15.5,
      fontWeight: '800',
      color: themeColors.textPrimary,
    },
    listHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    listHintText: {
      fontSize: 11.5,
      color: themeColors.textMuted,
      fontWeight: '500',
    },
    menuBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.45)',
      justifyContent: 'flex-end',
      padding: 16,
    },
    menuSheet: {
      backgroundColor: themeColors.cardBackground,
      borderRadius: 20,
      padding: 16,
      gap: 10,
    },
    menuTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: themeColors.textPrimary,
    },
    menuSubtitle: {
      fontSize: 12.5,
      color: themeColors.textSecondary,
      marginBottom: 4,
    },
    menuActionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 13,
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: isDark ? '#18181B' : '#F8FAFC',
    },
    menuActionDanger: {
      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEF2F2',
    },
    menuActionText: {
      fontSize: 14.5,
      fontWeight: '700',
      color: themeColors.textPrimary,
    },
    menuCancelBtn: {
      paddingVertical: 12,
      alignItems: 'center',
      marginTop: 2,
    },
    menuCancelText: {
      fontSize: 14,
      fontWeight: '600',
      color: themeColors.textSecondary,
    },
  });
