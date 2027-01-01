import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { useKeepFocusedInputVisible } from '../../hooks/useKeepFocusedInputVisible';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { describeApiError } from '../../utils/apiErrors';
import { generateClientTransactionId } from '../../utils/idempotency';
import { decimalInputToPaiseMinor, formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import {
  PAID_FOR_MODES,
  PaidForMode,
  accountLabelForMode,
  iAmPayer,
  kindForMode,
} from '../../utils/paidFor';
import { sharedExpensesApi } from '../../api/sharedExpenses';
import { accountsApi } from '../../api/accounts';
import { Account, AccountType } from '../../api/types';
import { SplitMethod } from '../../api/groupsTypes';
import { invalidateAllGroupsFinancialViews } from '../../hooks/useGroupsQueries';
import { Avatar, GroupsModalHeader, makeSharedGroupStyles } from './GroupsSharedUI';
import { AppIcon } from '../icons/AppIcon';
import { EXPENSE_CATEGORIES, MyPaymentControls } from './SharedExpenseModal';

/** Someone other than the current user who can pay or be paid for. */
export interface PaidForPerson {
  /** userId for Artha users, guest id for guests (same id the split sheet uses). */
  memberId: string;
  userId: string | null;
  displayName: string;
  avatarUrl?: string | null;
  isGuest?: boolean;
}

export interface PaidForContext {
  /** Set for a group; leave empty for a one-to-one friend. */
  groupId?: string | null;
  /** Set for a one-to-one friend. */
  friendUserId?: string | null;
  /** Shown under the title, e.g. the group name or "With Rahul". */
  label?: string;
  currency: string;
  /** Everyone except the current user. */
  people: PaidForPerson[];
  /** Pre-select one person (e.g. opened from their row). */
  preselectMemberId?: string;
}

const DEFAULT_TITLE: Record<PaidForMode, string> = {
  I_PAID_FOR: 'Paid on their behalf',
  THEY_PAID_FOR: 'Paid on my behalf',
  I_GAVE: 'Money given',
  THEY_GAVE: 'Money received',
};

/**
 * Record money that is not a split: "I paid ₹500 for Rahul", or
 * "I gave Rahul ₹500". The other person owes the whole amount, it shows up
 * in balances like any split, and it is copied into the personal tracker.
 */
export const PaidForSheet: React.FC<{
  visible: boolean;
  context: PaidForContext | null;
  onClose: () => void;
  /** Called after saving when others now owe you; offers a payment request. */
  onAskToPay?: (person: PaidForPerson, amountMinor: string) => void;
}> = ({ visible, context, onClose, onAskToPay }) => {
  const { colors: c, isDark } = useTheme();
  const { user } = useAuth();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const scrollRef = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  useKeepFocusedInputVisible(scrollRef);

  const [mode, setMode] = useState<PaidForMode>('I_PAID_FOR');
  const [selected, setSelected] = useState<string[]>([]);
  const [amountText, setAmountText] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [category, setCategory] = useState('Other');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ owers: PaidForPerson[]; eachMinor: string } | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState('');
  const [instrumentId, setInstrumentId] = useState<string | undefined>();
  const [payMethod, setPayMethod] = useState('');
  const [recordMine, setRecordMine] = useState(true);

  const people = context?.people ?? [];
  const isGroup = Boolean(context?.groupId);
  const currency = context?.currency ?? 'INR';
  const sym = getCurrencySymbol(currency);
  const multi = iAmPayer(mode) && isGroup;

  const defaultMethod = (a: Account) =>
    a.paymentMethods?.default || a.paymentMethods?.allowed?.[0] ||
    (a.type === AccountType.CASH ? 'CASH' : a.type === AccountType.WALLET ? 'WALLET' : 'UPI');

  useEffect(() => {
    if (!visible) return;
    setMode('I_PAID_FOR');
    setAmountText('');
    setTitle('');
    setNote('');
    setCategory('Other');
    setError(null);
    setBusy(false);
    setSaved(null);
    setRecordMine(true);
    const first = context?.preselectMemberId ?? (people.length === 1 ? people[0].memberId : undefined);
    setSelected(first ? [first] : []);
    accountsApi
      .getAccounts()
      .then((list) => {
        setAccounts(list);
        const preferred = list.find((a) => a.isDefault) || list.find((a) => a.type === AccountType.CASH) || list[0];
        if (preferred) {
          setAccountId(preferred.id);
          setInstrumentId(undefined);
          setPayMethod(defaultMethod(preferred));
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, context]);

  // Switching to a single-person mode keeps only the first selection.
  useEffect(() => {
    if (!multi && selected.length > 1) setSelected(selected.slice(0, 1));
  }, [multi, selected]);

  const amountMinor = decimalInputToPaiseMinor(amountText || '0');
  const amountValid = BigInt(amountMinor || '0') > 0n;
  const chosen = people.filter((p) => selected.includes(p.memberId));
  const canSave = amountValid && chosen.length > 0 && !busy;
  const accountLabel = accountLabelForMode(mode);

  const toggle = (id: string) => {
    if (multi) {
      setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    } else {
      setSelected([id]);
    }
  };

  const whoQuestion =
    mode === 'I_PAID_FOR'
      ? 'Who did you pay for?'
      : mode === 'I_GAVE'
        ? 'Who did you give it to?'
        : mode === 'THEY_PAID_FOR'
          ? 'Who paid for you?'
          : 'Who gave you money?';

  const save = async () => {
    if (!context || !user?.id || !canSave) return;
    setBusy(true);
    setError(null);
    const meEntry = { memberId: user.id, userId: user.id, displayName: user.displayName ?? 'You' };
    const other = (p: PaidForPerson) => ({ memberId: p.memberId, userId: p.userId, displayName: p.displayName });
    const payer = iAmPayer(mode) ? meEntry : other(chosen[0]);
    const owers = iAmPayer(mode) ? chosen.map(other) : [meEntry];
    const cleanTitle = title.trim() || DEFAULT_TITLE[mode];
    try {
      await sharedExpensesApi.createExpense({
        clientRequestId: generateClientTransactionId(),
        kind: kindForMode(mode),
        groupId: context.groupId ?? null,
        directWithUserId: context.groupId ? null : context.friendUserId ?? chosen[0]?.userId ?? null,
        title: cleanTitle,
        totalAmountMinor: amountMinor,
        currency,
        category: kindForMode(mode) === 'MONEY_GIVEN' ? 'Other' : category,
        occurredAt: new Date().toISOString(),
        notes: note.trim() || undefined,
        payers: [{ ...payer, paidAmountMinor: amountMinor }],
        splitMethod: SplitMethod.EQUAL,
        splits: owers.map((o) => ({ ...o, owedAmountMinor: '0' })),
        linkToPersonalTracker: null,
        myPayment: accountLabel
          ? {
              record: recordMine,
              accountId: accountId || undefined,
              paymentInstrumentId: instrumentId,
              paymentMethod: payMethod || undefined,
              payee: iAmPayer(mode) ? chosen.map((p) => p.displayName).join(', ') : chosen[0]?.displayName,
              note: note.trim() || undefined,
            }
          : undefined,
      });
      invalidateAllGroupsFinancialViews(
        context.groupId ?? undefined,
        context.groupId ? undefined : context.friendUserId ?? chosen[0]?.userId ?? undefined,
      );
      toast.success(recordMine && accountLabel ? 'Saved and added to your tracker.' : 'Saved.', 'Recorded');
      if (iAmPayer(mode)) {
        const each = BigInt(amountMinor) / BigInt(chosen.length);
        setSaved({ owers: chosen, eachMinor: each.toString() });
      } else {
        onClose();
      }
    } catch (err: any) {
      setError(describeApiError(err, 'save this').message);
    } finally {
      setBusy(false);
    }
  };

  const sheetTitle = mode === 'I_GAVE' || mode === 'THEY_GAVE' ? 'Money given' : 'Paid for someone';

  return (
    <BottomSheetModal visible={visible} onClose={onClose} maxHeight="90%">
      <GroupsModalHeader title={saved ? 'Saved' : sheetTitle} subtitle={context?.label} onBack={onClose} />
      {saved ? (
        <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
          <Text style={{ fontSize: 15, color: c.textPrimary, textAlign: 'center' }}>
            {saved.owers.length === 1
              ? `${saved.owers[0].displayName} now owes you ${formatPaise(saved.eachMinor, { currencySymbol: sym })}.`
              : `Each of them now owes you about ${formatPaise(saved.eachMinor, { currencySymbol: sym })}.`}
          </Text>
          <Text style={{ fontSize: 12, color: c.textMuted, textAlign: 'center' }}>
            They can pay you back the same way they settle a split.
          </Text>
          {onAskToPay
            ? saved.owers
                .filter((p) => p.userId && !p.isGuest)
                .map((p) => (
                  <TouchableOpacity
                    key={p.memberId}
                    testID={`paidfor-ask-${p.memberId}`}
                    onPress={() => {
                      onClose();
                      onAskToPay(p, saved.eachMinor);
                    }}
                    style={s.secondaryBtn}
                    delayPressIn={0}
                  >
                    <Text style={s.secondaryBtnText}>Ask {p.displayName} to pay</Text>
                  </TouchableOpacity>
                ))
            : null}
          <TouchableOpacity testID="paidfor-done" onPress={onClose} style={s.primaryBtn} delayPressIn={0}>
            <Text style={s.primaryBtnText}>Done</Text>
          </TouchableOpacity>
        </ScrollView>
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{ padding: 18, gap: 16 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={{ gap: 8 }}>
            <Text style={s.sectionTitle}>What happened?</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {PAID_FOR_MODES.map((m) => {
                const active = m.mode === mode;
                return (
                  <TouchableOpacity
                    key={m.mode}
                    testID={`paidfor-mode-${m.mode}`}
                    onPress={() => setMode(m.mode)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      borderRadius: 999,
                      backgroundColor: active ? c.accent : c.surfacePressed,
                    }}
                    delayPressIn={0}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '700', color: active ? c.onAccent : c.textPrimary }}>
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={{ fontSize: 12, color: c.textMuted }}>
              {PAID_FOR_MODES.find((m) => m.mode === mode)?.hint} Not a split: the full amount is owed back.
            </Text>
          </View>

          {people.length > 1 || !context?.friendUserId ? (
            <View style={{ gap: 8 }}>
              <Text style={s.sectionTitle}>{whoQuestion}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {people.map((p) => {
                  const active = selected.includes(p.memberId);
                  return (
                    <TouchableOpacity
                      key={p.memberId}
                      testID={`paidfor-person-${p.memberId}`}
                      onPress={() => toggle(p.memberId)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        paddingLeft: 6,
                        paddingRight: 14,
                        paddingVertical: 6,
                        borderRadius: 999,
                        borderWidth: 1.5,
                        borderColor: active ? c.accent : 'transparent',
                        backgroundColor: c.surfacePressed,
                      }}
                      delayPressIn={0}
                    >
                      <Avatar name={p.displayName} avatarUrl={p.avatarUrl ?? null} isGuest={p.isGuest} size={28} />
                      <Text style={{ fontSize: 14, fontWeight: active ? '700' : '500', color: c.textPrimary }}>
                        {p.displayName}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {multi && chosen.length > 1 ? (
                <Text style={{ fontSize: 12, color: c.textMuted }}>The amount is shared equally between them.</Text>
              ) : null}
            </View>
          ) : null}

          <View style={{ gap: 8 }}>
            <Text style={s.sectionTitle}>How much?</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 26, fontWeight: '800', color: c.textPrimary }}>{sym}</Text>
              <TextInput
                testID="paidfor-amount"
                value={amountText}
                onChangeText={setAmountText}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={c.textMuted}
                style={[s.input, { flex: 1, fontSize: 24, fontWeight: '800' }]}
                accessibilityLabel="Amount"
              />
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={s.sectionTitle}>What for?</Text>
            <TextInput
              testID="paidfor-title"
              value={title}
              onChangeText={setTitle}
              placeholder={mode === 'I_GAVE' || mode === 'THEY_GAVE' ? 'e.g. Cash for cab' : 'e.g. His movie ticket'}
              placeholderTextColor={c.textMuted}
              style={s.input}
              maxLength={120}
            />
            <TextInput
              testID="paidfor-note"
              value={note}
              onChangeText={setNote}
              placeholder="Note (optional)"
              placeholderTextColor={c.textMuted}
              style={s.input}
              maxLength={500}
            />
          </View>

          {kindForMode(mode) === 'PAID_FOR' ? (
            <View style={{ gap: 8 }}>
              <Text style={s.sectionTitle}>Category</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {EXPENSE_CATEGORIES.map((cat) => {
                  const active = category === cat.name;
                  return (
                    <TouchableOpacity
                      key={cat.name}
                      testID={`paidfor-category-${cat.name}`}
                      onPress={() => setCategory(cat.name)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 999,
                        backgroundColor: active ? c.accent : c.surfacePressed,
                      }}
                      delayPressIn={0}
                    >
                      <AppIcon name={cat.icon} size={14} color={active ? c.onAccent : c.textMuted} />
                      <Text style={{ fontSize: 13, fontWeight: '600', color: active ? c.onAccent : c.textPrimary }}>
                        {cat.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}

          {accountLabel ? (
            <MyPaymentControls
              accounts={accounts}
              accountId={accountId}
              onAccountChange={(account) => {
                setAccountId(account.id);
                setInstrumentId(undefined);
                setPayMethod(defaultMethod(account));
              }}
              paymentMethod={payMethod}
              onPaymentMethodChange={setPayMethod}
              paymentInstrumentId={instrumentId}
              onPaymentInstrumentChange={setInstrumentId}
              record={recordMine}
              onRecordChange={setRecordMine}
              directionLabel={accountLabel}
            />
          ) : (
            <Text style={{ fontSize: 12, color: c.textMuted }}>
              Nothing goes into your tracker yet. It will when you pay them back.
            </Text>
          )}

          {error ? <Text style={{ color: c.negative, fontSize: 13 }}>{error}</Text> : null}

          <TouchableOpacity
            testID="paidfor-save"
            onPress={() => void save()}
            disabled={!canSave}
            style={[s.primaryBtn, { opacity: canSave ? 1 : 0.5 }]}
            delayPressIn={0}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={s.primaryBtnText}>
                {amountValid ? `Save ${formatPaise(amountMinor, { currencySymbol: sym })}` : 'Save'}
              </Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </BottomSheetModal>
  );
};
