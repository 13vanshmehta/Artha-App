import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { formatPaise, decimalInputToPaiseMinor, paiseMinorToDecimal } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import {
  SmartSettleAuditView,
  SmartSettleCircularCycle,
  SmartSettleEdge,
  SmartSettlePlanView,
  SmartSettleSimulationView,
} from '../../api/smartSettleTypes';
import { smartSettleApi } from '../../api/smartSettle';
import { accountsApi } from '../../api/accounts';
import { Account, AccountType } from '../../api/types';
import { toast } from '../../context/ToastContext';
import { describeApiError } from '../../utils/apiErrors';
import { GroupsModalHeader, makeSharedGroupStyles } from './GroupsSharedUI';
import { statusLabel } from './MoneyFlowGraph';
import { BookingsBreakdown, RelationshipChip } from './SmartSettleInsights';
import { MyPaymentControls } from './SharedExpenseModal';

export const SmartSettlePaymentModal: React.FC<{
  visible: boolean;
  edge: SmartSettleEdge | null;
  currentUserId?: string;
  onClose: () => void;
  onSubmit: (payment: {
    record: boolean;
    accountId?: string;
    paymentInstrumentId?: string;
    paymentMethod?: string;
    payee?: string;
  }) => Promise<void>;
}> = ({ visible, edge, currentUserId, onClose, onSubmit }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState('');
  const [instrumentId, setInstrumentId] = useState<string | undefined>();
  const [method, setMethod] = useState('');
  const [record, setRecord] = useState(true);
  const [saving, setSaving] = useState(false);
  const isPaying = Boolean(currentUserId && edge?.fromUserId === currentUserId);
  const isReceiving = Boolean(currentUserId && edge?.toUserId === currentUserId);
  const defaultMethod = (account: Account) =>
    account.paymentMethods?.default || account.paymentMethods?.allowed?.[0] ||
    (account.type === AccountType.CASH ? 'CASH' : account.type === AccountType.WALLET ? 'WALLET' : 'UPI');

  useEffect(() => {
    if (!visible) return;
    accountsApi.getAccounts().then((list) => {
      setAccounts(list);
      const preferred = list.find((a) => a.isDefault) || list.find((a) => a.type === AccountType.CASH) || list[0];
      if (preferred) {
        setAccountId(preferred.id);
        setInstrumentId(undefined);
        setMethod(defaultMethod(preferred));
      }
    }).catch(() => {});
    setRecord(true);
    setSaving(false);
  }, [visible]);

  if (!edge) return null;
  const directionLabel = isPaying ? 'Paid from' : isReceiving ? 'Received into' : 'Account';
  const submit = async () => {
    setSaving(true);
    try {
      await onSubmit({
        record,
        accountId: accountId || undefined,
        paymentInstrumentId: instrumentId,
        paymentMethod: method || undefined,
        payee: isPaying ? edge.toDisplayName : edge.fromDisplayName,
      });
    } finally {
      setSaving(false);
    }
  };
  return (
    <BottomSheetModal visible={visible} onClose={onClose} maxHeight="78%">
      <GroupsModalHeader title="Record plan payment" subtitle={`${edge.fromDisplayName} → ${edge.toDisplayName}`} onBack={onClose} />
      <ScrollView contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: 36 }}>
        <View style={[s.card, { alignItems: 'center', gap: 5 }]}>
          <Text style={{ fontSize: 28, fontWeight: '800', color: c.textPrimary }}>{formatPaise(edge.remainingAmountMinor, { currencySymbol: getCurrencySymbol(edge.currency) })}</Text>
          <Text style={{ fontSize: 12, color: c.textMuted }}>Record the money movement in your tracker too, if you want.</Text>
        </View>
        <View style={[s.card, { gap: 10 }]}>
          <MyPaymentControls
            accounts={accounts}
            accountId={accountId}
            onAccountChange={(account) => {
              setAccountId(account.id);
              setInstrumentId(undefined);
              setMethod(defaultMethod(account));
            }}
            paymentMethod={method}
            onPaymentMethodChange={setMethod}
            paymentInstrumentId={instrumentId}
            onPaymentInstrumentChange={setInstrumentId}
            record={record}
            onRecordChange={setRecord}
            directionLabel={directionLabel}
          />
        </View>
        <TouchableOpacity onPress={() => void submit()} disabled={saving} style={[s.primaryBtn, saving && { opacity: 0.6 }]} delayPressIn={0}>
          <Text style={s.primaryBtnText}>{saving ? 'Recording...' : 'Record payment'}</Text>
        </TouchableOpacity>
      </ScrollView>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 1. Explain My Payment Modal
// ---------------------------------------------------------------------------

export const ExplainPaymentModal: React.FC<{
  visible: boolean;
  edge: SmartSettleEdge | null;
  onClose: () => void;
  onRecordPayment?: (edge: SmartSettleEdge) => void;
}> = ({ visible, edge, onClose, onRecordPayment }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);

  if (!edge) return null;
  const sym = getCurrencySymbol(edge.currency);
  const exp = edge.explanation;

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Explain My Payment"
          subtitle={`${edge.fromDisplayName} → ${edge.toDisplayName}`}
          onBack={onClose}
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}>
          <View style={[s.card, { alignItems: 'center', gap: 6, paddingVertical: 20 }]}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: c.textMuted }}>
              {edge.fromDisplayName} pays {edge.toDisplayName}
            </Text>
            <Text style={{ fontSize: 28, fontWeight: '800', color: c.accent }}>
              {formatPaise(edge.amountMinor, { currencySymbol: sym })}
            </Text>
            <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>
              Status: {statusLabel(edge.status)} • Remaining:{' '}
              {formatPaise(edge.remainingAmountMinor, { currencySymbol: sym })}
            </Text>
          </View>

          {exp ? (
            <>
              <View style={[s.card, { gap: 8 }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <Text style={[s.sectionTitle, { flex: 1 }]}>Why This Recipient Was Selected</Text>
                  <RelationshipChip relationship={exp.relationship ?? edge.relationship} />
                </View>
                <Text style={{ fontSize: 14, color: c.textPrimary, lineHeight: 20 }}>
                  {exp.recipientSelectionReason || exp.summaryText}
                </Text>
              </View>

              {(edge.bookings ?? exp.bookings ?? []).length > 0 ? (
                <View style={[s.card, { gap: 8 }]}>
                  <Text style={s.sectionTitle}>Where It Is Recorded</Text>
                  <BookingsBreakdown edge={edge} />
                </View>
              ) : null}

              {exp.chainSteps.length > 0 ? (
                <View style={[s.card, { gap: 10 }]}>
                  <Text style={s.sectionTitle}>Underlying Debt Chain & Contributions</Text>
                  {exp.chainSteps.map((step, i) => (
                    <View
                      key={i}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14, fontWeight: '600', color: c.textPrimary }}>
                          {step.fromDisplayName} → {step.toDisplayName}
                        </Text>
                        <Text style={{ fontSize: 12, color: c.textMuted }}>
                          Original: {formatPaise(step.originalAmountMinor, { currencySymbol: sym })}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: c.accent }}>
                        Contributes {formatPaise(step.contributedMinor, { currencySymbol: sym })}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {exp.beforeBalances.length > 0 ? (
                <View style={[s.card, { gap: 8 }]}>
                  <Text style={s.sectionTitle}>Before vs After Balances</Text>
                  {exp.beforeBalances.map((b, i) => {
                    const after = exp.afterBalances[i];
                    return (
                      <View
                        key={b.displayName}
                        style={{ flexDirection: 'row', justifyContent: 'space-between' }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: '600', color: c.textPrimary }}>
                          {b.displayName}
                        </Text>
                        <Text style={{ fontSize: 13, color: c.textMuted }}>
                          {formatPaise(b.balanceMinor, { currencySymbol: sym, showSign: true })} →{' '}
                          <Text style={{ fontWeight: '700', color: c.textPrimary }}>
                            {formatPaise(after?.balanceMinor ?? '0', {
                              currencySymbol: sym,
                              showSign: true,
                            })}
                          </Text>
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ) : null}

              {exp.authorizedExpenseRefs.length > 0 ? (
                <View style={[s.card, { gap: 8 }]}>
                  <Text style={s.sectionTitle}>Supporting Expenses</Text>
                  {exp.authorizedExpenseRefs.map((ref) => (
                    <View
                      key={ref.expenseId}
                      style={{ flexDirection: 'row', justifyContent: 'space-between' }}
                    >
                      <Text style={{ fontSize: 13, color: c.textPrimary, flex: 1 }}>
                        {ref.title}
                      </Text>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                        {formatPaise(ref.amountMinor, { currencySymbol: sym })}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <View style={[s.card, { gap: 6 }]}>
              <Text style={s.sectionTitle}>Obligation Reference</Text>
              <Text style={{ fontSize: 13, color: c.textMuted }}>
                Backed by {edge.supportingObligationIds.length} authorized obligation(s).
              </Text>
            </View>
          )}

          {onRecordPayment && edge.status !== 'CONFIRMED' && edge.status !== 'REVERSED' ? (
            <TouchableOpacity
              onPress={() => {
                onClose();
                onRecordPayment(edge);
              }}
              style={s.primaryBtn}
              delayPressIn={0}
            >
              <AppIcon name="Check" size={18} color={c.onAccent} />
              <Text style={s.primaryBtnText}>Record Payment</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 2. Circular Debt Resolution Modal
// ---------------------------------------------------------------------------

export const CircularDebtModal: React.FC<{
  visible: boolean;
  cycles: SmartSettleCircularCycle[];
  onClose: () => void;
}> = ({ visible, cycles, onClose }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Circular Debt Resolution"
          subtitle="Zero-cash debt-netting adjustments"
          onBack={onClose}
        />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
          <View
            style={{
              padding: 12,
              borderRadius: 12,
              backgroundColor: isDark ? c.midnightSubtle : c.bluePale,
            }}
          >
            <Text style={{ fontSize: 12, color: c.textPrimary, lineHeight: 18 }}>
              Circular obligations cancel out via a debt-netting adjustment without any external cash transfer, while preserving original expense history.
            </Text>
          </View>

          {cycles.map((cyc) => {
            const sym = getCurrencySymbol(cyc.currency);
            return (
              <View key={cyc.id} style={[s.card, { gap: 8 }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: c.textPrimary, flex: 1 }}>
                    {cyc.cycleMemberNames.join(' → ')} → {cyc.cycleMemberNames[0]}
                  </Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: c.positive }}>
                    {formatPaise(cyc.amountMinor, { currencySymbol: sym })}
                  </Text>
                </View>
                <Text style={{ fontSize: 13, color: c.textMuted }}>{cyc.description}</Text>
                <Text style={{ fontSize: 11, fontWeight: '700', color: cyc.isNetted ? c.positive : c.accent }}>
                  {cyc.isNetted
                    ? 'Netted via adjustment'
                    : cyc.requiresAuthorization
                    ? 'Pending participant authorization'
                    : 'Ready to net'}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 3. Non-Destructive Simulation Modal
// ---------------------------------------------------------------------------

export const SmartSettleSimulationModal: React.FC<{
  visible: boolean;
  plan: SmartSettlePlanView | null;
  onClose: () => void;
}> = ({ visible, plan, onClose }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [simResult, setSimResult] = useState<SmartSettleSimulationView | null>(null);
  const [running, setRunning] = useState(false);

  if (!plan) return null;
  const sym = getCurrencySymbol(plan.currency);

  const handleRunSimulation = async () => {
    setRunning(true);
    try {
      const hypotheticalPayments = plan.optimizedEdges
        .map((e) => ({
          edgeId: e.id,
          amountMinor: decimalInputToPaiseMinor(inputs[e.id] ?? '0'),
        }))
        .filter((p) => p.amountMinor !== '0');

      const res = await smartSettleApi.simulate({
        scopeType: plan.scopeType,
        currency: plan.currency,
        hypotheticalPayments,
      });
      setSimResult(res);
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'simulate settlement');
      toast.error(message, title);
    } finally {
      setRunning(false);
    }
  };

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Simulation Mode"
          subtitle="Non-destructive what-if preview"
          onBack={onClose}
        />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}>
          <View
            style={{
              padding: 12,
              borderRadius: 12,
              backgroundColor: isDark ? c.midnightSubtle : c.bluePale,
            }}
          >
            <Text style={{ fontSize: 12, color: c.textPrimary }}>
              Preview partial or full payments without creating real settlements or modifying balances.
            </Text>
          </View>

          <View style={[s.card, { gap: 10 }]}>
            <Text style={s.sectionTitle}>Hypothetical Payments</Text>
            {plan.optimizedEdges.map((edge) => (
              <View
                key={edge.id}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                    {edge.fromDisplayName} → {edge.toDisplayName}
                  </Text>
                  <Text style={{ fontSize: 11, color: c.textMuted }}>
                    Max: {formatPaise(edge.remainingAmountMinor, { currencySymbol: sym })}
                  </Text>
                </View>
                <TextInput
                  value={inputs[edge.id] ?? String(paiseMinorToDecimal(edge.remainingAmountMinor))}
                  onChangeText={(txt) => setInputs((prev) => ({ ...prev, [edge.id]: txt }))}
                  keyboardType="decimal-pad"
                  style={[s.input, { width: 100, paddingVertical: 7, textAlign: 'right' }]}
                />
              </View>
            ))}
            <TouchableOpacity
              onPress={handleRunSimulation}
              disabled={running}
              style={s.primaryBtn}
              delayPressIn={0}
            >
              <Text style={s.primaryBtnText}>{running ? 'Simulating...' : 'Run Simulation'}</Text>
            </TouchableOpacity>
          </View>

          {simResult ? (
            <View style={[s.card, { gap: 8 }]}>
              <Text style={s.sectionTitle}>Simulated Remaining Balances</Text>
              <Text style={{ fontSize: 12, color: c.textMuted }}>
                Remaining money movement:{' '}
                {formatPaise(simResult.simulatedRemainingMovementMinor, { currencySymbol: sym })}
              </Text>
              {simResult.simulatedRemainingBalances.map((rb) => (
                <View
                  key={rb.memberId}
                  style={{ flexDirection: 'row', justifyContent: 'space-between' }}
                >
                  <Text style={{ fontSize: 14, color: c.textPrimary }}>{rb.displayName}</Text>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                    {formatPaise(rb.remainingNetMinor, { currencySymbol: sym, showSign: true })}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};

// ---------------------------------------------------------------------------
// 4. Optimization Audit Modal
// ---------------------------------------------------------------------------

export const SmartSettleAuditModal: React.FC<{
  visible: boolean;
  audit: SmartSettleAuditView | null;
  onClose: () => void;
}> = ({ visible, audit, onClose }) => {
  const { colors: c, isDark } = useTheme();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);

  if (!audit) return null;

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="84%" maxHeight="90%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Optimization Audit"
          subtitle={`Plan ${audit.planId.slice(0, 8)} • v${audit.version}`}
          onBack={onClose}
        />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}>
          <View style={[s.card, { gap: 6 }]}>
            <Text style={s.sectionTitle}>Calculation Explanation</Text>
            <Text style={{ fontSize: 14, color: c.textPrimary, lineHeight: 20 }}>
              {audit.calculationExplanation}
            </Text>
            <Text style={{ fontSize: 12, color: c.textMuted }}>
              Original obligations: {audit.originalObligationCount} → Optimized transfers:{' '}
              {audit.optimizedTransferCount}
            </Text>
          </View>

          <Text style={s.sectionTitle}>Audit Trail</Text>
          {audit.events.map((ev) => (
            <View key={ev.id} style={[s.card, { gap: 3 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                  {ev.action}
                </Text>
                <Text style={{ fontSize: 11, color: c.textMuted }}>
                  {new Date(ev.createdAt).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: c.textMuted }}>
                By {ev.actorDisplayName} • {ev.details}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>
    </BottomSheetModal>
  );
};
