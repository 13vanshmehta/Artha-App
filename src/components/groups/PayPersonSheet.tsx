import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { useKeepFocusedInputVisible } from '../../hooks/useKeepFocusedInputVisible';
import { useTheme } from '../../context/ThemeContext';
import { useAlert } from '../../context/AlertContext';
import { SettlementPaymentMethod } from '../../api/groupsTypes';
import { accountsApi } from '../../api/accounts';
import { Account, AccountType } from '../../api/types';
import { decimalInputToPaiseMinor, formatPaise, paiseMinorToDecimal } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { buildUpiPayUrl, canPayWithUpi } from '../../utils/upi';
import { Avatar, GroupsModalHeader, makeSharedGroupStyles } from './GroupsSharedUI';
import { MyPaymentControls } from './SharedExpenseModal';

export interface PayPersonRequest {
  /** YOU_PAY: you are paying them. THEY_PAY: you are recording money you received. */
  direction: 'YOU_PAY' | 'THEY_PAY';
  counterpartyName: string;
  counterpartyAvatarUrl?: string | null;
  isGuest?: boolean;
  /** Their UPI ID; only present when you owe them. */
  upiId?: string | null;
  amountMinor: string;
  currency: string;
  /** Where this balance comes from, e.g. "Goa Trip" or "2 groups + direct". */
  contextLabel?: string;
  /** Allow paying part of the amount. */
  allowPartial?: boolean;
  /** Extra explanation shown under the amount (e.g. offsets). */
  footnote?: string;
}

type Step = 'form' | 'awaitingUpi';

const METHODS: SettlementPaymentMethod[] = ['UPI', 'CASH', 'BANK_TRANSFER', 'OTHER'];
const METHOD_LABEL: Record<string, string> = {
  UPI: 'UPI',
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank',
  OTHER: 'Other',
};

/**
 * Pay or record a payment with one person.
 *
 * UPI flow: open the payer's UPI app with the amount pre-filled, then ask
 * "Did it go through?" before recording anything. A UPI intent cannot report
 * success back to the app, so the person confirms. Nothing is recorded if they
 * back out.
 */
export const PayPersonSheet: React.FC<{
  visible: boolean;
  request: PayPersonRequest | null;
  onClose: () => void;
  onRecord: (params: {
    amountMinor: string;
    paymentMethod: SettlementPaymentMethod;
    isFull: boolean;
    myPayment?: {
      record: boolean;
      accountId?: string;
      paymentInstrumentId?: string;
      paymentMethod?: string;
      payee?: string;
    };
  }) => Promise<void>;
}> = ({ visible, request, onClose, onRecord }) => {
  const { colors: c, isDark } = useTheme();
  const alert = useAlert();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [step, setStep] = useState<Step>('form');
  const [method, setMethod] = useState<SettlementPaymentMethod>('UPI');
  const [amountText, setAmountText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ledgerAccounts, setLedgerAccounts] = useState<Account[]>([]);
  const [myPaymentAccountId, setMyPaymentAccountId] = useState('');
  const [myPaymentInstrumentId, setMyPaymentInstrumentId] = useState<string | undefined>();
  const [myPaymentMethod, setMyPaymentMethod] = useState('');
  const [recordMyPayment, setRecordMyPayment] = useState(true);
  const scrollRef = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  useKeepFocusedInputVisible(scrollRef);

  const defaultLedgerMethod = (account: Account) =>
    account.paymentMethods?.default || account.paymentMethods?.allowed?.[0] ||
    (account.type === AccountType.CASH ? 'CASH' : account.type === AccountType.WALLET ? 'WALLET' : 'UPI');

  useEffect(() => {
    if (!visible) return;
    accountsApi.getAccounts().then((list) => {
      setLedgerAccounts(list);
      const preferred = list.find((a) => a.isDefault) || list.find((a) => a.type === AccountType.CASH) || list[0];
      if (preferred) {
        setMyPaymentAccountId(preferred.id);
        setMyPaymentInstrumentId(undefined);
        setMyPaymentMethod(defaultLedgerMethod(preferred));
      }
    }).catch(() => {});
  }, [visible]);

  useEffect(() => {
    if (!visible || !request) return;
    setStep('form');
    setError(null);
    setBusy(false);
    setAmountText(String(paiseMinorToDecimal(request.amountMinor)));
    setMethod(
      request.direction === 'YOU_PAY' && canPayWithUpi(request.currency, request.upiId)
        ? 'UPI'
        : request.currency === 'INR'
          ? 'UPI'
          : 'BANK_TRANSFER',
    );
  }, [visible, request]);

  if (!request) return null;

  const sym = getCurrencySymbol(request.currency);
  const fullMinor = BigInt(request.amountMinor || '0');
  const enteredMinor = (() => {
    if (!request.allowPartial) return fullMinor;
    try {
      return BigInt(decimalInputToPaiseMinor(amountText || '0'));
    } catch {
      return 0n;
    }
  })();
  const amountValid = enteredMinor > 0n && enteredMinor <= fullMinor;
  const amountLabel = formatPaise(enteredMinor.toString(), { currencySymbol: sym });
  const youPay = request.direction === 'YOU_PAY';
  const upiReady = youPay && method === 'UPI' && canPayWithUpi(request.currency, request.upiId);

  const record = async (skipConfirm = false) => {
    if (!amountValid || busy) return;
    if (!skipConfirm) {
      const asksOwner = youPay && !request.isGuest;
      const ok = await alert.confirm({
        title: asksOwner
          ? `Ask ${request.counterpartyName} to confirm?`
          : youPay
            ? 'Confirm payment paid?'
            : 'Confirm payment received?',
        message: asksOwner
          ? `We'll let ${request.counterpartyName} know you paid ${amountLabel} so they can confirm and settle.`
          : youPay
            ? `Record ${amountLabel} paid to ${request.counterpartyName} via ${METHOD_LABEL[method] ?? method}.`
            : `Mark ${amountLabel} received from ${request.counterpartyName} via ${METHOD_LABEL[method] ?? method}.`,
        confirmText: asksOwner ? 'Notify' : 'Confirm',
        cancelText: 'Cancel',
        type: 'info',
      });
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      const params = {
        amountMinor: enteredMinor.toString(),
        paymentMethod: method,
        isFull: enteredMinor === fullMinor,
        ...(myPaymentAccountId || !recordMyPayment ? {
          myPayment: {
            record: recordMyPayment,
            accountId: myPaymentAccountId || undefined,
            paymentInstrumentId: myPaymentInstrumentId,
            paymentMethod: myPaymentMethod || undefined,
            payee: request.counterpartyName,
          },
        } : {}),
      };
      await onRecord(params);
    } catch (err: any) {
      setError(err?.message ?? 'Could not record the payment.');
      setBusy(false);
    }
  };

  const openUpiApp = async () => {
    if (!amountValid) return;
    const url = buildUpiPayUrl({
      payeeVpa: request.upiId!,
      payeeName: request.counterpartyName,
      amountMinor: enteredMinor,
      note: request.contextLabel ? `Artha: ${request.contextLabel}` : 'Artha settle up',
    });
    try {
      await Linking.openURL(url);
      setStep('awaitingUpi');
    } catch {
      setError('No UPI app found on this phone. Pay another way, then record it here.');
    }
  };

  const title = youPay ? `Pay ${request.counterpartyName}` : `${request.counterpartyName} paid you`;

  return (
    <BottomSheetModal visible={visible} onClose={onClose} maxHeight="88%">
      <GroupsModalHeader title={title} subtitle={request.contextLabel} onBack={onClose} />
      <ScrollView ref={scrollRef} contentContainerStyle={{ padding: 18, gap: 16 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={{ alignItems: 'center', gap: 8 }}>
          <Avatar
            name={request.counterpartyName}
            avatarUrl={request.counterpartyAvatarUrl}
            isGuest={request.isGuest}
            size={56}
          />
          {request.allowPartial && step === 'form' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 28, fontWeight: '800', color: c.textPrimary }}>{sym}</Text>
              <View style={{ position: 'relative', justifyContent: 'center', minWidth: 140 }}>
                {!amountText ? (
                  <Text
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: 14,
                      fontSize: 26,
                      fontWeight: '800',
                      color: c.textMuted,
                      includeFontPadding: false,
                    }}
                  >
                    0.00
                  </Text>
                ) : null}
                <TextInput
                  testID="pay-amount-input"
                  value={amountText}
                  onChangeText={setAmountText}
                  keyboardType="decimal-pad"
                  style={[
                    s.input,
                    {
                      minWidth: 140,
                      fontSize: 26,
                      fontWeight: '800',
                      textAlign: 'left',
                      includeFontPadding: false,
                    },
                  ]}
                  accessibilityLabel="Amount"
                />
              </View>
            </View>
          ) : (
            <Text style={{ fontSize: 30, fontWeight: '800', color: c.textPrimary }}>{amountLabel}</Text>
          )}
          {request.allowPartial && step === 'form' ? (
            <Text style={{ fontSize: 12, color: amountValid ? c.textMuted : c.negative }}>
              {amountValid
                ? enteredMinor === fullMinor
                  ? 'Full balance'
                  : `Part payment. ${formatPaise((fullMinor - enteredMinor).toString(), { currencySymbol: sym })} will still be due.`
                : `Enter up to ${formatPaise(fullMinor.toString(), { currencySymbol: sym })}`}
            </Text>
          ) : null}
          {request.footnote ? (
            <Text style={{ fontSize: 12, color: c.textSecondary, textAlign: 'center' }}>
              {request.footnote}
            </Text>
          ) : null}
        </View>

        {step === 'form' ? (
          <>
            <View style={{ gap: 8 }}>
              <Text style={s.sectionTitle}>{youPay ? 'How are you paying?' : 'How did they pay?'}</Text>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {METHODS.filter((m) => m !== 'UPI' || request.currency === 'INR').map((m) => {
                  const active = method === m;
                  return (
                    <TouchableOpacity
                      key={m}
                      testID={`pay-method-${m}`}
                      onPress={() => setMethod(m)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        borderRadius: 999,
                        backgroundColor: active ? c.accent : c.surfacePressed,
                      }}
                      delayPressIn={0}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '700', color: active ? c.onAccent : c.textPrimary }}>
                        {METHOD_LABEL[m]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {youPay && method === 'UPI' && !upiReady ? (
                <Text style={{ fontSize: 12, color: c.textMuted }}>
                  {request.isGuest
                    ? 'Guests have no UPI ID in Artha. Pay them directly, then record it here.'
                    : `${request.counterpartyName} hasn't added a UPI ID yet. Pay them in your UPI app, then record it here.`}
                </Text>
              ) : null}
            </View>

            <MyPaymentControls
              accounts={ledgerAccounts}
              accountId={myPaymentAccountId}
              onAccountChange={(account) => {
                setMyPaymentAccountId(account.id);
                setMyPaymentInstrumentId(undefined);
                setMyPaymentMethod(defaultLedgerMethod(account));
              }}
              paymentMethod={myPaymentMethod}
              onPaymentMethodChange={setMyPaymentMethod}
              paymentInstrumentId={myPaymentInstrumentId}
              onPaymentInstrumentChange={setMyPaymentInstrumentId}
              record={recordMyPayment}
              onRecordChange={setRecordMyPayment}
              directionLabel={youPay ? 'Paid from' : 'Received into'}
            />

            {error ? <Text style={{ color: c.negative, fontSize: 13 }}>{error}</Text> : null}

            {upiReady ? (
              <>
                <TouchableOpacity
                  testID="pay-open-upi"
                  onPress={openUpiApp}
                  disabled={!amountValid}
                  style={[s.primaryBtn, { opacity: amountValid ? 1 : 0.5 }]}
                  delayPressIn={0}
                >
                  <Text style={s.primaryBtnText}>Pay {amountLabel} with a UPI app</Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 12, color: c.textMuted, textAlign: 'center' }}>
                  To {request.upiId}
                </Text>
                <TouchableOpacity
                  testID="pay-record-already"
                  onPress={() => void record()}
                  disabled={!amountValid || busy}
                  style={s.secondaryBtn}
                  delayPressIn={0}
                >
                  <Text style={s.secondaryBtnText}>I've already paid, just record it</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                testID="pay-record"
                onPress={() => void record()}
                disabled={!amountValid || busy}
                style={[s.primaryBtn, { opacity: amountValid && !busy ? 1 : 0.5 }]}
                delayPressIn={0}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={s.primaryBtnText}>
                    {youPay ? `Record ${amountLabel} paid` : `Mark ${amountLabel} received`}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </>
        ) : (
          <View style={{ gap: 12 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: c.textPrimary, textAlign: 'center' }}>
              Did the payment go through?
            </Text>
            <Text style={{ fontSize: 13, color: c.textSecondary, textAlign: 'center' }}>
              Check your UPI app. We'll only record it once you confirm.
            </Text>
            {error ? <Text style={{ color: c.negative, fontSize: 13 }}>{error}</Text> : null}
            <TouchableOpacity testID="pay-confirm-upi" onPress={() => void record(true)} disabled={busy} style={s.primaryBtn} delayPressIn={0}>
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={s.primaryBtnText}>Yes, record {amountLabel}</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              testID="pay-retry-upi"
              onPress={() => setStep('form')}
              disabled={busy}
              style={s.secondaryBtn}
              delayPressIn={0}
            >
              <Text style={s.secondaryBtnText}>No, it didn't go through</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </BottomSheetModal>
  );
};
