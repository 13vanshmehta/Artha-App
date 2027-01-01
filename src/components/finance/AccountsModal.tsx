import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accountsApi } from '../../api/accounts';
import { Account, AccountType } from '../../api/types';
import { alert } from '../../context/AlertContext';
import { useTheme } from '../../context/ThemeContext';
import { toast } from '../../context/ToastContext';
import { useKeepFocusedInputVisible } from '../../hooks/useKeepFocusedInputVisible';
import { queryClient } from '../../state/queryClient';
import { describeApiError } from '../../utils/apiErrors';
import { AccountPageSheetModal } from '../common/AccountPageSheetModal';
import { LongPressOptionMenu } from '../common/LongPressOptionMenu';
import { AccountsListSkeleton, SkeletonBox } from '../common/Skeleton';
import { AppIcon } from '../icons/AppIcon';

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

function formatINRParts(amount: number): {
  sign: string;
  whole: string;
  fraction: string;
} {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '−' : '';
  const fixed = Math.abs(safe).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const [whole, fraction] = fixed.split('.');
  return { sign, whole: whole || '0', fraction: fraction || '00' };
}

function getAccountTypeAccent(type: AccountType, isDark: boolean): string {
  switch (type) {
    case AccountType.CASH:
      return '#10B981';
    case AccountType.WALLET:
      return '#F58A07';
    case AccountType.CREDIT_CARD:
      return '#A855F7';
    default:
      return isDark ? '#F9AB55' : '#084887';
  }
}

function getAccountIconName(type: AccountType): 'Banknote' | 'Wallet' {
  return type === AccountType.CASH ? 'Banknote' : 'Wallet';
}

function formatTypeLabel(type: AccountType): string {
  if (type === AccountType.CREDIT_CARD) return 'Credit Card';
  return type.charAt(0) + type.slice(1).toLowerCase().replace('_', ' ');
}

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
  const [refreshing, setRefreshing] = useState(false);
  const [heroSize, setHeroSize] = useState({ width: 358, height: 186 });

  // Add / Edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [menuAccount, setMenuAccount] = useState<Account | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>(AccountType.BANK);
  const [balanceInput, setBalanceInput] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchAccounts = async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);
    try {
      const list = await accountsApi.getAccounts();
      setAccounts(list);
    } catch {
      toast.error('Unable to load accounts');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (visible) {
      fetchAccounts(false);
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
  const balanceParts = useMemo(
    () => formatINRParts(totalBalance),
    [totalBalance],
  );
  const positiveTotal = useMemo(
    () => accounts.reduce((sum, a) => sum + Math.max(0, a.balance || 0), 0),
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

  const handleHeroLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    const h = Math.round(e.nativeEvent.layout.height);
    if (
      w > 0 &&
      h > 0 &&
      (Math.abs(w - heroSize.width) > 2 || Math.abs(h - heroSize.height) > 2)
    ) {
      setHeroSize({ width: w, height: h });
    }
  };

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
      await fetchAccounts(false);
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
      await fetchAccounts(false);
      onChanged?.();
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'remove the account');
      toast.error(message, title);
    }
  };

  const isBusy = loading || refreshing;

  return (
    <AccountPageSheetModal
      visible={visible}
      onClose={onClose}
      topLabel="FINANCE & BALANCES"
      title="Accounts & Wallets"
      rightActionLabel={formOpen ? 'Cancel' : 'Add'}
      rightActionIcon={formOpen ? undefined : 'Plus'}
      onRightActionPress={() => {
        if (formOpen) {
          setFormOpen(false);
          setEditingAccount(null);
        } else {
          openCreateForm(AccountType.BANK);
        }
      }}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) + 28 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchAccounts(true)}
            colors={[isDark ? '#F58A07' : '#084887', '#10B981']}
            tintColor={isDark ? '#F58A07' : '#084887'}
            progressBackgroundColor={isDark ? '#18181B' : '#FFFFFF'}
          />
        }
      >
        {/* 1. Unified Hero Combined Balance Card (matches Home BalanceOverviewCard) */}
        <View
          onLayout={handleHeroLayout}
          style={[
            styles.heroCard,
            isDark ? styles.heroCardDark : styles.heroCardLight,
          ]}
        >
          <Svg
            width={heroSize.width}
            height={heroSize.height}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <Defs>
              <LinearGradient id="accHeroGrad" x1="0" y1="0" x2="0.2" y2="1">
                <Stop offset="0" stopColor={isDark ? '#000000' : '#031D44'} />
                <Stop offset="0.55" stopColor={isDark ? '#070709' : '#06356A'} />
                <Stop offset="1" stopColor={isDark ? '#0D0A07' : '#084887'} />
              </LinearGradient>
              <RadialGradient id="accHeroGlow" cx="86%" cy="14%" r="60%">
                <Stop
                  offset="0"
                  stopColor={isDark ? '#F58A07' : '#38BDF8'}
                  stopOpacity={isDark ? '0.12' : '0.2'}
                />
                <Stop offset="1" stopColor="#000000" stopOpacity="0" />
              </RadialGradient>
              <RadialGradient id="accHeroAmber" cx="10%" cy="94%" r="50%">
                <Stop
                  offset="0"
                  stopColor="#F58A07"
                  stopOpacity={isDark ? '0.07' : '0.2'}
                />
                <Stop offset="1" stopColor="#000000" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect
              x="0"
              y="0"
              width={heroSize.width}
              height={heroSize.height}
              fill="url(#accHeroGrad)"
            />
            <Rect
              x="0"
              y="0"
              width={heroSize.width}
              height={heroSize.height}
              fill="url(#accHeroGlow)"
            />
            <Rect
              x="0"
              y="0"
              width={heroSize.width}
              height={heroSize.height}
              fill="url(#accHeroAmber)"
            />
          </Svg>

          <View style={styles.heroTopRow}>
            <Text style={styles.heroEyebrow}>COMBINED BALANCE</Text>
            <View style={styles.heroCountPill}>
              <Text style={styles.heroCountText}>
                {accounts.length} {accounts.length === 1 ? 'Account' : 'Accounts'}
              </Text>
            </View>
          </View>

          {isBusy ? (
            <View style={styles.heroBalanceSkeleton}>
              <SkeletonBox width={170} height={36} borderRadius={10} tone="onDark" />
              <SkeletonBox width={42} height={24} borderRadius={8} tone="onDark" />
            </View>
          ) : (
            <Text
              style={styles.heroAmount}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {balanceParts.sign}₹{balanceParts.whole}
              <Text style={styles.heroDecimals}>.{balanceParts.fraction}</Text>
            </Text>
          )}

          <View style={styles.heroDivider} />

          <View style={styles.heroStatsRow}>
            <View style={styles.heroStatItem}>
              <View style={styles.heroStatLabelRow}>
                <View style={[styles.heroStatDot, { backgroundColor: '#34D399' }]} />
                <Text style={styles.heroStatLabel}>Cash</Text>
              </View>
              {isBusy ? (
                <SkeletonBox width={54} height={14} borderRadius={5} tone="onDark" />
              ) : (
                <Text style={styles.heroStatValue} numberOfLines={1}>
                  ₹{Math.round(groupedTotals.cash).toLocaleString('en-IN')}
                </Text>
              )}
            </View>

            <View style={styles.heroStatDivider} />

            <View style={styles.heroStatItem}>
              <View style={styles.heroStatLabelRow}>
                <View style={[styles.heroStatDot, { backgroundColor: '#38BDF8' }]} />
                <Text style={styles.heroStatLabel}>Banks</Text>
              </View>
              {isBusy ? (
                <SkeletonBox width={54} height={14} borderRadius={5} tone="onDark" />
              ) : (
                <Text style={styles.heroStatValue} numberOfLines={1}>
                  ₹{Math.round(groupedTotals.bank).toLocaleString('en-IN')}
                </Text>
              )}
            </View>

            <View style={styles.heroStatDivider} />

            <View style={styles.heroStatItem}>
              <View style={styles.heroStatLabelRow}>
                <View style={[styles.heroStatDot, { backgroundColor: '#F58A07' }]} />
                <Text style={styles.heroStatLabel}>Wallets</Text>
              </View>
              {isBusy ? (
                <SkeletonBox width={54} height={14} borderRadius={5} tone="onDark" />
              ) : (
                <Text style={styles.heroStatValue} numberOfLines={1}>
                  ₹{Math.round(groupedTotals.wallet).toLocaleString('en-IN')}
                </Text>
              )}
            </View>
          </View>

          {onOpenTransfer && accounts.length >= 2 && !isBusy && (
            <TouchableOpacity
              style={styles.transferCtaBtn}
              delayPressIn={0}
              onPress={() => {
                onClose();
                onOpenTransfer();
              }}
              activeOpacity={0.82}
            >
              <AppIcon
                name="ArrowLeftRight"
                size={14}
                color="#FFFFFF"
                strokeWidth={2.2}
              />
              <Text style={styles.transferCtaText}>
                Transfer Between Accounts
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* 2. Quick-Add Type Shortcuts (Clean Vector Pills) */}
        {!formOpen && (
          <View style={styles.quickAddRow}>
            {ACCOUNT_TYPE_OPTIONS.map((opt) => {
              const accent = getAccountTypeAccent(opt.type, isDark);
              return (
                <TouchableOpacity
                  key={opt.type}
                  delayPressIn={0}
                  style={styles.quickAddPill}
                  onPress={() => openCreateForm(opt.type)}
                  activeOpacity={0.78}
                >
                  <View
                    style={[
                      styles.quickAddIconDot,
                      { backgroundColor: `${accent}1F` },
                    ]}
                  >
                    <AppIcon
                      name={getAccountIconName(opt.type)}
                      size={13}
                      color={accent}
                    />
                  </View>
                  <Text style={styles.quickAddText}>{opt.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* 3. Add / Edit Inline Form */}
        {formOpen && (
          <View style={styles.formCard}>
            <View style={styles.formHeaderRow}>
              <Text style={styles.formTitle}>
                {editingAccount ? 'Edit Account' : 'Add New Account'}
              </Text>
              <TouchableOpacity
                delayPressIn={0}
                onPress={() => {
                  setFormOpen(false);
                  setEditingAccount(null);
                }}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>Account Type</Text>
            <View style={styles.typeGrid}>
              {ACCOUNT_TYPE_OPTIONS.map((opt) => {
                const active = type === opt.type;
                const accent = getAccountTypeAccent(opt.type, isDark);
                return (
                  <TouchableOpacity
                    key={opt.type}
                    delayPressIn={0}
                    style={[
                      styles.typeChip,
                      active && styles.typeChipActive,
                    ]}
                    onPress={() => setType(opt.type)}
                    activeOpacity={0.8}
                  >
                    <AppIcon
                      name={getAccountIconName(opt.type)}
                      size={17}
                      color={active ? (isDark ? '#F58A07' : '#084887') : accent}
                    />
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

            {!editingAccount && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.suggestionsRow}
              >
                {(QUICK_SUGGESTIONS[type] || []).map((suggestion) => (
                  <TouchableOpacity
                    key={suggestion}
                    delayPressIn={0}
                    style={styles.suggestionPill}
                    onPress={() => setName(suggestion)}
                  >
                    <Text style={styles.suggestionText}>+ {suggestion}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, marginBottom: 4 }}>
              <Text style={[styles.fieldLabel, { marginTop: 0, marginBottom: 0 }]}>
                {editingAccount ? 'Opening Balance (₹)' : 'Current Balance (₹)'}
              </Text>
              {editingAccount?.openingBalanceLocked ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 999,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                  }}
                >
                  <AppIcon name="Lock" size={11} color={themeColors.textMuted} strokeWidth={2.4} />
                  <Text style={{ fontSize: 11, fontWeight: '700', color: themeColors.textMuted }}>
                    Locked
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={{ color: themeColors.textMuted, fontSize: 13, lineHeight: 18, marginBottom: 8 }}>
              {editingAccount?.openingBalanceLocked
                ? 'Set once. To correct your balance, add an income or expense.'
                : 'You can set this once when creating or first updating the account.'}
            </Text>
            {editingAccount?.openingBalanceLocked ? (
              <View
                accessibilityLabel={`Opening balance locked at rupees ${balanceInput || '0'}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  minHeight: 50,
                  borderRadius: 16,
                  paddingHorizontal: 15,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#E9EEF5',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(255,255,255,0.16)' : '#CBD5E1',
                }}
              >
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: '700',
                    color: isDark ? 'rgba(255,255,255,0.64)' : '#475569',
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  ₹ {balanceInput || '0'}
                </Text>
                <AppIcon name="Lock" size={15} color={themeColors.textMuted} />
              </View>
            ) : (
              <TextInput
                style={[styles.input, { fontSize: 16, minHeight: 50 }]}
                placeholder="0"
                placeholderTextColor={themeColors.textMuted}
                keyboardType="decimal-pad"
                value={balanceInput}
                onChangeText={setBalanceInput}
              />
            )}

            <TouchableOpacity
              style={styles.defaultToggleRow}
              delayPressIn={0}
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
                  <AppIcon
                    name="Check"
                    size={13}
                    color={isDark ? '#000000' : '#FFFFFF'}
                    strokeWidth={3}
                  />
                )}
              </View>
              <Text style={styles.defaultToggleLabel}>
                Use as default account for quick entries
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.7 }]}
              delayPressIn={0}
              onPress={handleSave}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator color={isDark ? '#000000' : '#FFFFFF'} />
              ) : (
                <Text style={styles.saveBtnText}>
                  {editingAccount ? 'Save Changes' : 'Create Account'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* 4. Your Accounts Section */}
        <View style={styles.listSection}>
          <View style={styles.listHeaderRow}>
            <Text style={styles.sectionTitle}>Your Accounts</Text>
            <Text style={styles.listHintText}>
              {accounts.length > 0 ? 'Hold for options' : ''}
            </Text>
          </View>

          {isBusy ? (
            <AccountsListSkeleton count={Math.max(accounts.length, 2)} />
          ) : accounts.length === 0 ? (
            <View style={styles.emptyBox}>
              <AppIcon
                name="Wallet"
                size={34}
                color={isDark ? '#F9AB55' : '#084887'}
              />
              <Text style={styles.emptyTitle}>No accounts configured yet</Text>
              <Text style={styles.emptySubtitle}>
                Add your Cash, Bank Accounts, or Wallets to track where your money sits.
              </Text>
            </View>
          ) : (
            accounts.map((acc) => {
              const accentColor = getAccountTypeAccent(acc.type, isDark);
              const sharePct =
                positiveTotal > 0 && acc.balance > 0
                  ? Math.round((acc.balance / positiveTotal) * 100)
                  : null;

              return (
                <TouchableOpacity
                  key={acc.id}
                  delayPressIn={0}
                  activeOpacity={0.85}
                  delayLongPress={300}
                  onLongPress={() => setMenuAccount(acc)}
                  style={styles.accountRow}
                >
                  <View style={styles.accountLeft}>
                    <View
                      style={[
                        styles.accountIconBox,
                        { backgroundColor: `${accentColor}1A` },
                      ]}
                    >
                      <AppIcon
                        name={getAccountIconName(acc.type)}
                        size={19}
                        color={accentColor}
                      />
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
                      <Text style={styles.accountTypeLabel} numberOfLines={1}>
                        {formatTypeLabel(acc.type)}
                        {sharePct !== null ? ` · ${sharePct}% of total` : ''}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.accountRight}>
                    <Text
                      style={[
                        styles.accountBalance,
                        acc.balance < 0 && { color: '#EF4444' },
                      ]}
                      numberOfLines={1}
                    >
                      {acc.balance < 0 ? '−' : ''}₹
                      {Math.abs(acc.balance).toLocaleString('en-IN')}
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
            ? `${formatTypeLabel(menuAccount.type)} · ₹${(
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
                        icon: 'ArrowLeftRight' as const,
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
    </AccountPageSheetModal>
  );
};

const createStyles = (themeColors: any, isDark: boolean) =>
  StyleSheet.create({
    scrollContent: {
      paddingHorizontal: 16,
      paddingTop: 6,
      gap: 14,
    },
    heroCard: {
      borderRadius: 28,
      paddingTop: 18,
      paddingBottom: 16,
      paddingHorizontal: 18,
      overflow: 'hidden',
      position: 'relative',
      borderWidth: 1,
    },
    heroCardLight: {
      backgroundColor: '#031D44',
      borderColor: 'rgba(255, 255, 255, 0.16)',
      shadowColor: '#031D44',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.22,
      shadowRadius: 20,
      elevation: 7,
    },
    heroCardDark: {
      backgroundColor: '#000000',
      borderColor: 'rgba(255, 255, 255, 0.20)',
    },
    heroTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      zIndex: 2,
    },
    heroEyebrow: {
      fontSize: 10.5,
      fontWeight: '700',
      letterSpacing: 1.5,
      color: 'rgba(255, 255, 255, 0.68)',
    },
    heroCountPill: {
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.18)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    heroCountText: {
      fontSize: 11,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    heroBalanceSkeleton: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 6,
      marginTop: 12,
      zIndex: 2,
    },
    heroAmount: {
      fontSize: 36,
      fontWeight: '800',
      color: '#FFFFFF',
      letterSpacing: -1,
      marginTop: 10,
      fontVariant: ['tabular-nums'],
      zIndex: 2,
    },
    heroDecimals: {
      fontSize: 25,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.5)',
      letterSpacing: -0.5,
    },
    heroDivider: {
      width: '100%',
      height: 1,
      backgroundColor: 'rgba(255, 255, 255, 0.13)',
      marginTop: 14,
      marginBottom: 12,
      zIndex: 2,
    },
    heroStatsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      zIndex: 2,
    },
    heroStatItem: {
      flex: 1,
      alignItems: 'center',
    },
    heroStatDivider: {
      width: 1,
      height: 24,
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    heroStatLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginBottom: 3,
    },
    heroStatDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    heroStatLabel: {
      fontSize: 10.5,
      fontWeight: '600',
      color: 'rgba(255, 255, 255, 0.64)',
    },
    heroStatValue: {
      fontSize: 13.5,
      fontWeight: '800',
      color: '#FFFFFF',
      fontVariant: ['tabular-nums'],
    },
    transferCtaBtn: {
      marginTop: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.2)',
      borderRadius: 999,
      paddingVertical: 10,
      zIndex: 2,
    },
    transferCtaText: {
      color: '#FFFFFF',
      fontSize: 13,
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
      gap: 6,
      paddingVertical: 10,
      borderRadius: 999,
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
    },
    quickAddIconDot: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickAddText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#031D44',
    },
    formCard: {
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderRadius: 24,
      padding: 18,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#DCE3F0',
    },
    formHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    formTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#031D44',
    },
    cancelText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: themeColors.textMuted,
    },
    fieldLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: isDark ? 'rgba(255, 255, 255, 0.64)' : '#475569',
      marginBottom: 6,
      marginTop: 10,
    },
    typeGrid: {
      flexDirection: 'row',
      gap: 8,
    },
    typeChip: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 11,
      borderRadius: 16,
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
    },
    typeChipActive: {
      borderColor: isDark ? '#F58A07' : '#084887',
      backgroundColor: isDark ? 'rgba(245, 138, 7, 0.14)' : '#EDF3FA',
    },
    typeChipText: {
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? 'rgba(255, 255, 255, 0.7)' : '#475569',
    },
    typeChipTextActive: {
      color: isDark ? '#F9AB55' : '#084887',
      fontWeight: '700',
    },
    input: {
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
      borderRadius: 16,
      paddingHorizontal: 15,
      paddingVertical: 12,
      fontSize: 15,
      fontWeight: '600',
      color: isDark ? '#FFFFFF' : '#031D44',
    },
    suggestionsRow: {
      marginTop: 8,
    },
    suggestionPill: {
      backgroundColor: isDark ? '#000000' : '#FFFFFF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.20)' : '#DCE3F0',
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      marginRight: 8,
    },
    suggestionText: {
      fontSize: 12,
      color: isDark ? '#FFFFFF' : '#031D44',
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
      backgroundColor: isDark ? '#F58A07' : '#084887',
      borderColor: isDark ? '#F58A07' : '#084887',
    },
    defaultToggleLabel: {
      fontSize: 13,
      color: isDark ? '#FFFFFF' : '#031D44',
      fontWeight: '500',
    },
    saveBtn: {
      marginTop: 16,
      backgroundColor: isDark ? '#F58A07' : '#084887',
      borderRadius: 16,
      paddingVertical: 14,
      alignItems: 'center',
    },
    saveBtnText: {
      color: isDark ? '#000000' : '#FFFFFF',
      fontSize: 15,
      fontWeight: '800',
    },
    listSection: {
      gap: 10,
    },
    listHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 2,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#031D44',
    },
    listHintText: {
      fontSize: 11.5,
      color: themeColors.textMuted,
      fontWeight: '500',
    },
    emptyBox: {
      padding: 24,
      borderRadius: 24,
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
      alignItems: 'center',
      gap: 8,
    },
    emptyTitle: {
      fontSize: 15.5,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#031D44',
    },
    emptySubtitle: {
      fontSize: 13,
      color: themeColors.textMuted,
      textAlign: 'center',
      lineHeight: 19,
    },
    accountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: isDark ? '#000000' : '#F3F6FC',
      padding: 14,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#DCE3F0',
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
      color: isDark ? '#FFFFFF' : '#031D44',
      flexShrink: 1,
    },
    defaultBadge: {
      backgroundColor: isDark ? 'rgba(245, 138, 7, 0.18)' : '#EDF3FA',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(245, 138, 7, 0.38)' : '#CFE0F2',
      paddingHorizontal: 7,
      paddingVertical: 1.5,
      borderRadius: 999,
    },
    defaultBadgeText: {
      fontSize: 10,
      fontWeight: '700',
      color: isDark ? '#F9AB55' : '#084887',
    },
    accountTypeLabel: {
      fontSize: 12,
      color: isDark ? 'rgba(255, 255, 255, 0.56)' : '#64748B',
      marginTop: 2,
    },
    accountRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    accountBalance: {
      fontSize: 15.5,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#031D44',
      fontVariant: ['tabular-nums'],
    },
  });
