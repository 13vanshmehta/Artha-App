import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Share,
} from 'react-native';
import { BottomSheetModal } from '../common/BottomSheetModal';
import { AppIcon } from '../icons/AppIcon';
import {useRequests} from './RequestSheet';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { alert } from '../../context/AlertContext';
import { describeApiError } from '../../utils/apiErrors';
import { generateClientTransactionId } from '../../utils/idempotency';
import { formatPaise } from '../../utils/money';
import { getCurrencySymbol } from '../../utils/splitCalculator';
import { smartSettleApi } from '../../api/smartSettle';
import { groupsApi } from '../../api/groups';
import {
  MoneyFlowMode,
  SmartSettleAuditView,
  SmartSettleEdge,
  SmartSettleNode,
  SmartSettlePlanStatus,
  SmartSettlePlanView,
  SmartSettlePreviewRequest,
  SmartSettleScopeType,
  SmartSettleStrategy,
} from '../../api/smartSettleTypes';
import { invalidateAllGroupsFinancialViews, useGroupsList } from '../../hooks/useGroupsQueries';
import {
  Avatar,
  GroupsEmptyState,
  GroupsErrorState,
  GroupsLoadingBlock,
  GroupsModalHeader,
  makeSharedGroupStyles,
} from './GroupsSharedUI';
import { MoneyFlowGraph, statusLabel } from './MoneyFlowGraph';
import { SmartSettleWalkthrough } from './SmartSettleWalkthrough';
import {
  CircularDebtModal,
  ExplainPaymentModal,
  SmartSettlePaymentModal,
  SmartSettleAuditModal,
  SmartSettleSimulationModal,
} from './SmartSettleModals';
import { SettleUpPrefill } from './BalancesAndSettleModals';
import {
  BookingsBreakdown,
  MyPartCard,
  NettingCard,
  OptimalityCard,
  RelationshipChip,
  StrategySelector,
} from './SmartSettleInsights';

/** Groups whose balances a plan touches (from its per-group bookings). */
function groupIdsTouchedBy(plan: SmartSettlePlanView | null): string[] {
  if (!plan) return [];
  const keys = [
    ...plan.optimizedEdges.flatMap((e) => (e.bookings ?? []).map((b) => b.contextKey)),
    ...(plan.nettingEntries ?? []).flatMap((n) => n.legs.map((l) => l.contextKey)),
  ];
  return [...new Set(keys.filter((k) => k.startsWith('group:')).map((k) => k.slice(6)))];
}

export interface SmartSettleLaunchParams {
  scopeType: SmartSettleScopeType;
  groupId?: string;
  groupIds?: string[];
  friendUserId?: string;
  currency?: string;
  title?: string;
}

const PLAN_STATUS_LABELS: Record<SmartSettlePlanStatus, string> = {
  PREVIEW: 'Preview (Not Saved)',
  PENDING_AUTHORIZATION: 'Pending Authorization',
  READY: 'Ready for Settlement',
  IN_PROGRESS: 'In Progress',
  PARTIALLY_COMPLETED: 'Partially Completed',
  COMPLETED: 'Completed',
  EXPIRED: 'Expired',
  INVALIDATED: 'Invalidated (Stale)',
  CANCELLED: 'Cancelled',
};

interface SmartSettleScreenProps {
  visible: boolean;
  params: SmartSettleLaunchParams | null;
  onClose: () => void;
  onOpenSettleUp: (prefill: SettleUpPrefill) => void;
}

export const SmartSettleScreen: React.FC<SmartSettleScreenProps> = ({
  visible,
  params,
  onClose,
  onOpenSettleUp,
}) => {
  const requests = useRequests();
  const [saved, setSaved] = useState<Awaited<ReturnType<typeof smartSettleApi.activePlans>>['plans']>();
  const loadSaved = async (id?: string) => {
    setBusy(true);
    try {
      if (id) {
        setPlan(await smartSettleApi.getPlan(id));
        setSaved(undefined);
        setSelectedNode(null);
        setShowDetails(false);
      } else {
        setSaved((await smartSettleApi.activePlans()).plans);
      }
    } catch (err) {
      toast.error(describeApiError(err, 'load saved plans').message);
    } finally {
      setBusy(false);
    }
  };
  const { colors: c, isDark } = useTheme();
  const { user } = useAuth();
  const s = useMemo(() => makeSharedGroupStyles(c, isDark), [c, isDark]);

  const [plan, setPlan] = useState<SmartSettlePlanView | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Graph & Walkthrough state
  const [mode, setMode] = useState<MoneyFlowMode>('OPTIMIZED');
  const [selectedNode, setSelectedNode] = useState<SmartSettleNode | null>(null);
  const [explainingEdge, setExplainingEdge] = useState<SmartSettleEdge | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [walkthroughStepIdx, setWalkthroughStepIdx] = useState<number | null>(null);

  // Sub-modals
  const [circularModalOpen, setCircularModalOpen] = useState(false);
  const [simModalOpen, setSimModalOpen] = useState(false);
  const [auditData, setAuditData] = useState<SmartSettleAuditView | null>(null);
  const [paymentEdge, setPaymentEdge] = useState<SmartSettleEdge | null>(null);
  const [activeScope, setActiveScope] = useState<SmartSettleScopeType>(params?.scopeType ?? 'GROUP');
  const [activeCurrency, setActiveCurrency] = useState<string>(params?.currency ?? 'INR');
  const [strategy, setStrategy] = useState<SmartSettleStrategy>('MIN_TRANSFERS');
  const { data: groupsData } = useGroupsList(false);

  useEffect(() => {
    if (params) {
      setActiveScope(params.scopeType);
      setActiveCurrency(params.currency ?? 'INR');
    }
  }, [params]);

  /** Single source of truth for the scope, so the saved plan matches the preview. */
  const scopeRequest = useCallback((): SmartSettlePreviewRequest | null => {
    if (!params) return null;
    return {
      scopeType: activeScope,
      groupId: activeScope === 'GROUP' ? params.groupId : undefined,
      groupIds:
        activeScope === 'SELECTED_GROUPS'
          ? params.groupIds ?? (groupsData?.groups ?? []).map((g) => g.id)
          : undefined,
      friendUserId: activeScope === 'FRIEND_DIRECT' ? params.friendUserId : undefined,
      currency: activeCurrency,
      strategy,
    };
  }, [params, activeScope, activeCurrency, groupsData?.groups, strategy]);

  const loadPreview = useCallback(async () => {
    const req = scopeRequest();
    if (!req) return;
    setLoading(true);
    setErrorMsg(null);
    setShowDetails(false);
    setWalkthroughStepIdx(null);
    setSelectedNode(null);
    try {
      const preview = await smartSettleApi.preview(req);
      setPlan(preview);
    } catch (err: any) {
      setErrorMsg(describeApiError(err, 'load Smart Settle preview').message);
    } finally {
      setLoading(false);
    }
  }, [scopeRequest]);

  const invalidateTouchedViews = (p: SmartSettlePlanView | null) => {
    invalidateAllGroupsFinancialViews(params?.groupId, params?.friendUserId);
    for (const gid of groupIdsTouchedBy(p)) invalidateAllGroupsFinancialViews(gid);
  };

  /** A stale plan cannot be executed: tell the user and show the refresh banner. */
  const handleExecutionError = (err: any, action: string) => {
    if (err?.errorCode === 'PLAN_STALE') {
      setPlan((prev) => (prev ? { ...prev, isStale: true } : prev));
    }
    const { title, message } = describeApiError(err, action);
    toast.error(message, title);
  };

  useEffect(() => {
    if (visible && params) {
      loadPreview();
    }
  }, [visible, params, loadPreview]);

  const handleCreatePlan = async () => {
    const req = scopeRequest();
    if (!req || busy) return;
    setBusy(true);
    try {
      const created = await smartSettleApi.createPlan({
        ...req,
        clientRequestId: generateClientTransactionId(),
      });
      setPlan(created);
      toast.success('Smart Settle plan created.', 'Plan Created');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'create Smart Settle plan');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  const handleAuthorize = async (approve: boolean) => {
    if (!plan || busy) return;
    const ok = await alert.confirm({
      title: approve ? 'Authorize Smart Settle Plan?' : 'Decline Plan?',
      message: approve
        ? 'Authorizing approves the proposed repayment structure. It does not confirm that money has been transferred.'
        : 'Declining will prevent this optimization plan from executing.',
      confirmText: approve ? 'Authorize' : 'Decline',
      cancelText: 'Cancel',
      type: approve ? 'info' : 'danger',
    });
    if (!ok) return;

    setBusy(true);
    try {
      const updated = await smartSettleApi.authorizePlan(plan.id, approve);
      setPlan(updated);
      toast.success(approve ? 'Plan authorized.' : 'Plan declined.', 'Updated');
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'authorize plan');
      toast.error(message, title);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReceipt = async (edge: SmartSettleEdge, settlementId: string, amountMinor: string, received: boolean) => {
    if (!plan || busy) return;
    const amount = formatPaise(amountMinor, { currencySymbol: getCurrencySymbol(edge.currency) });
    const ok = await alert.confirm({
      title: received ? 'Confirm you received it?' : 'Mark as not received?',
      message: received
        ? `Confirm that ${edge.fromDisplayName} paid you ${amount}.`
        : `This reverses the ${amount} payment from ${edge.fromDisplayName} in every group it was recorded in.`,
      confirmText: received ? 'Confirm' : 'Not received',
      cancelText: 'Cancel',
      type: received ? 'info' : 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const updated = await smartSettleApi.confirmPayment(plan.id, settlementId, received);
      setPlan(updated);
      invalidateTouchedViews(updated);
      toast.success(received ? 'Payment confirmed.' : 'Payment reversed.', 'Updated');
    } catch (err: any) {
      handleExecutionError(err, received ? 'confirm payment' : 'reject payment');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyNetting = async () => {
    if (!plan || busy) return;
    const ok = await alert.confirm({
      title: 'Clear without moving money?',
      message:
        'These debts cancel each other out. Each group records a settlement, but nobody sends any money.',
      confirmText: 'Clear',
      cancelText: 'Cancel',
      type: 'info',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const updated = await smartSettleApi.applyNetting(plan.id);
      setPlan(updated);
      invalidateTouchedViews(updated);
      toast.success('Cancelling debts cleared in every group.', 'Netting Applied');
    } catch (err: any) {
      handleExecutionError(err, 'apply netting');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenAudit = async () => {
    if (!plan || plan.status === 'PREVIEW') {
      toast.info('Create a Smart Settle plan first to view its audit trail.', 'Preview Mode');
      return;
    }
    try {
      const audit = await smartSettleApi.getAudit(plan.id);
      setAuditData(audit);
    } catch (err: any) {
      const { title, message } = describeApiError(err, 'load audit log');
      toast.error(message, title);
    }
  };

  const handleShareSummary = async () => {
    if (!plan) return;
    const sym = getCurrencySymbol(plan.currency);
    const lines = plan.optimizedEdges.map(
      (e) =>
        `• ${e.fromDisplayName} pays ${e.toDisplayName}: ${formatPaise(e.amountMinor, {
          currencySymbol: sym,
        })}`,
    );
    await Share.share({
      message: `Artha Smart Settle (${plan.scopeLabel}):\n${lines.join('\n')}`,
    });
  };

  const handleRecordEdgePayment = async (edge: SmartSettleEdge) => {
    if (!plan) return;
    if (plan.isStale || plan.status === 'INVALIDATED' || plan.status === 'EXPIRED') {
      toast.error(
        'This plan is stale because underlying expenses or members changed. Refresh to continue.',
        'Plan Outdated',
      );
      return;
    }
    if (
      plan.status === 'READY' ||
      plan.status === 'IN_PROGRESS' ||
      plan.status === 'PARTIALLY_COMPLETED'
    ) {
      setPaymentEdge(edge);
      return;
    }
    const crossesContexts =
      (edge.bookings ?? []).length > 1 ||
      (edge.bookings ?? []).some((b) => b.fromMemberId !== edge.fromMemberId || b.toMemberId !== edge.toMemberId);
    if (crossesContexts) {
      toast.info(
        'This payment clears balances in more than one group. Save the plan so it is recorded correctly everywhere.',
        'Save Plan First',
      );
      return;
    }
    if (edge.fromUserId && edge.toUserId) {
      onClose();
      onOpenSettleUp({
        groupId: params?.groupId ?? null,
        fromUserId: edge.fromUserId,
        toUserId: edge.toUserId,
        amountMinor: edge.remainingAmountMinor,
        currency: edge.currency,
      });
    } else {
      toast.info('Guest member settlements must be recorded from the group workspace.', 'Guest Member');
    }
  };

  const handleSubmitEdgePayment = async (myPayment: {
    record: boolean;
    accountId?: string;
    paymentInstrumentId?: string;
    paymentMethod?: string;
    payee?: string;
  }) => {
    if (!plan || !paymentEdge) return;
    const ok = await alert.confirm({
      title: 'Record Plan Payment?',
      message: `Record ${formatPaise(paymentEdge.remainingAmountMinor, { currencySymbol: getCurrencySymbol(paymentEdge.currency) })} from ${paymentEdge.fromDisplayName} to ${paymentEdge.toDisplayName}? This logs an external payment.`,
      confirmText: 'Record Payment',
      cancelText: 'Cancel',
      type: 'info',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const method = myPayment.paymentMethod;
      const settlementMethod = method === 'BANK_TRANSFER' || method === 'CASH' || method === 'WALLET' || method === 'UPI'
        ? method
        : method === 'DEBIT_CARD' || method === 'CREDIT_CARD'
          ? 'CARD'
          : 'OTHER';
      const res = await smartSettleApi.recordPayment(plan.id, {
        clientRequestId: generateClientTransactionId(),
        edgeId: paymentEdge.id,
        amountMinor: paymentEdge.remainingAmountMinor,
        settledAt: new Date().toISOString(),
        paymentMethod: settlementMethod,
        myPayment,
      });
      setPlan(res.plan);
      setPaymentEdge(null);
      invalidateTouchedViews(res.plan);
      toast.success(
        `Recorded. ${paymentEdge.toDisplayName} will be asked to confirm they received it.`,
        'Payment Logged',
      );
    } catch (err: any) {
      handleExecutionError(err, 'record plan payment');
    } finally {
      setBusy(false);
    }
  };

  const activeStep =
    walkthroughStepIdx !== null && plan?.transformationSteps[walkthroughStepIdx]
      ? plan.transformationSteps[walkthroughStepIdx]
      : null;

  const sym = getCurrencySymbol(plan?.currency ?? params?.currency ?? 'INR');

  return (
    <BottomSheetModal visible={visible} onClose={onClose} height="86%" maxHeight="92%">
      <View style={{ flex: 1 }}>
        <GroupsModalHeader
          title="Smart Settle"
          subtitle={params?.title ?? plan?.scopeLabel ?? 'Money Flow Optimization'}
          onBack={onClose}
          rightElement={
            plan ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  onPress={handleOpenAudit}
                  accessibilityLabel="Audit history"
                  style={{ padding: 8 }}
                  delayPressIn={0}
                >
                  <AppIcon name="ListChecks" size={18} color={c.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleShareSummary}
                  accessibilityLabel="Share settlement summary"
                  style={{ padding: 8 }}
                  delayPressIn={0}
                >
                  <AppIcon name="Share2" size={18} color={c.textPrimary} />
                </TouchableOpacity>
              </View>
            ) : null
          }
        />

        <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}>
          {/* Scope Pills (only when launched cross-group without a fixed group) */}
          {params?.scopeType !== 'GROUP' ? (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {(
                [
                  ...(params?.groupId ? [['GROUP', 'This Group'] as const] : []),
                  ...(params?.friendUserId ? [['FRIEND_DIRECT', 'Direct Friend'] as const] : []),
                  ['SELECTED_GROUPS', 'Selected Groups'] as const,
                  ['CROSS_GROUP', 'Cross-Group'] as const,
                ] as Array<readonly [SmartSettleScopeType, string]>
              ).map(([sc, label]) => {
                const active = activeScope === sc;
                return (
                  <TouchableOpacity
                    key={sc}
                    onPress={() => setActiveScope(sc)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 999,
                      backgroundColor: active
                        ? c.accent
                        : isDark
                        ? c.midnightCard
                        : c.backgroundSecondary,
                    }}
                    delayPressIn={0}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: active ? c.onAccent : c.textPrimary,
                      }}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          {loading ? (
            <GroupsLoadingBlock variant="smartSettle" />
          ) : errorMsg ? (
            <GroupsErrorState message={errorMsg} onRetry={loadPreview} />
          ) : !plan || (plan.optimizedEdges.length === 0 && (plan.nettingEntries ?? []).length === 0) ? (
            <GroupsEmptyState
              icon="CheckCircle2"
              title="Nothing to optimize"
              description="All obligations in this scope are already settled."
            />
          ) : (
            <>
              {(plan.isStale || plan.status === 'INVALIDATED' || plan.status === 'EXPIRED') ? (
                <View
                  style={{
                    padding: 12,
                    borderRadius: 14,
                    backgroundColor: c.negativeBg,
                    gap: 8,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '700', color: c.negative }}>
                    Plan Outdated · Balances changed. Refresh to see the latest plan.
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      invalidateAllGroupsFinancialViews(params?.groupId);
                      loadPreview();
                    }}
                    style={[s.primaryBtn, { paddingVertical: 9 }]}
                    delayPressIn={0}
                  >
                    <Text style={s.primaryBtnText}>Refresh</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* Compact Summary Card */}
              {(() => {
                const myNode = user?.id
                  ? plan.nodes.find((n) => n.userId === user.id)
                  : null;
                const myNet = myNode ? BigInt(myNode.netBalanceMinor) : null;
                const hasReduction = plan.metrics.transferReductionCount > 0;
                const targetGroup =
                  params?.scopeType === 'GROUP' && params.groupId
                    ? (groupsData?.groups ?? []).find((g) => g.id === params.groupId)
                    : null;
                const isSimplified = targetGroup?.simplifyDebts ?? false;

                const toggleGroupSimplify = async (next: boolean) => {
                  if (!targetGroup || busy || next === isSimplified) return;
                  setBusy(true);
                  try {
                    await groupsApi.updateGroup(targetGroup.id, { simplifyDebts: next });
                    invalidateAllGroupsFinancialViews(targetGroup.id);
                    toast.success(
                      next
                        ? 'Smart Settle enabled for this group.'
                        : 'Returned to standard pairwise balances.',
                      next ? 'Smart Settle Enabled' : 'Smart Settle Disabled',
                    );
                  } catch (err: any) {
                    const { title, message } = describeApiError(err, 'update group');
                    toast.error(message, title);
                  } finally {
                    setBusy(false);
                  }
                };

                return (
                  <View style={[s.card, { gap: 12, padding: 14 }]}>
                    <Text style={{ fontSize: 12, color: c.textMuted }}>
                      Same balances. Simpler repayments — original expenses stay unchanged.
                    </Text>

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ gap: 2 }}>
                        <Text style={{ fontSize: 11, fontWeight: '600', color: c.textMuted }}>
                          Payments
                        </Text>
                        <Text style={{ fontSize: 22, fontWeight: '800', color: c.textPrimary }}>
                          {hasReduction
                            ? `${plan.metrics.originalTransferCount} → ${plan.metrics.optimizedTransferCount}`
                            : `${plan.metrics.optimizedTransferCount}`}
                        </Text>
                      </View>
                      <View
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 999,
                          backgroundColor: hasReduction
                            ? isDark
                              ? 'rgba(16, 185, 129, 0.14)'
                              : '#DCFCE7'
                            : isDark
                              ? c.midnightSubtle
                              : c.backgroundSecondary,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: hasReduction ? c.positive : c.textMuted,
                          }}
                        >
                          {hasReduction
                            ? `-${plan.metrics.transferReductionCount} (${plan.metrics.improvementPercent}% fewer)`
                            : 'Already minimum'}
                        </Text>
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <View
                        style={{
                          flex: 1,
                          padding: 10,
                          borderRadius: 12,
                          backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                          gap: 2,
                        }}
                      >
                        <Text style={{ fontSize: 11, color: c.textMuted }}>Volume Moved</Text>
                        <Text style={{ fontSize: 14, fontWeight: '800', color: c.textPrimary }}>
                          {formatPaise(plan.metrics.optimizedMoneyMovementMinor, { currencySymbol: sym })}
                        </Text>
                      </View>

                      {myNet !== null ? (
                        <View
                          style={{
                            flex: 1,
                            padding: 10,
                            borderRadius: 12,
                            backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                            gap: 2,
                          }}
                        >
                          <Text style={{ fontSize: 11, color: c.textMuted }}>
                            {myNet > 0n ? 'You receive' : myNet < 0n ? 'You pay' : 'Your balance'}
                          </Text>
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: '800',
                              color:
                                myNet > 0n
                                  ? c.positive
                                  : myNet < 0n
                                    ? c.negative
                                    : c.textPrimary,
                            }}
                          >
                            {formatPaise((myNet < 0n ? -myNet : myNet).toString(), {
                              currencySymbol: sym,
                            })}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    {targetGroup ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          paddingTop: 2,
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: '700', color: c.textPrimary }}>
                          Use for {targetGroup.name}
                        </Text>
                        <View
                          style={{
                            flexDirection: 'row',
                            padding: 3,
                            borderRadius: 999,
                            backgroundColor: isDark ? c.midnightSubtle : c.backgroundSecondary,
                            borderWidth: 1,
                            borderColor: c.border,
                          }}
                        >
                          <TouchableOpacity
                            disabled={busy}
                            onPress={() => toggleGroupSimplify(true)}
                            style={{
                              paddingHorizontal: 12,
                              paddingVertical: 5,
                              borderRadius: 999,
                              backgroundColor: isSimplified ? c.accent : 'transparent',
                            }}
                            delayPressIn={0}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '700',
                                color: isSimplified ? c.onAccent : c.textMuted,
                              }}
                            >
                              Enable
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            disabled={busy}
                            onPress={() => toggleGroupSimplify(false)}
                            style={{
                              paddingHorizontal: 12,
                              paddingVertical: 5,
                              borderRadius: 999,
                              backgroundColor: !isSimplified
                                ? isDark
                                  ? '#FFFFFF'
                                  : c.navyPrimary
                                : 'transparent',
                            }}
                            delayPressIn={0}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '700',
                                color: !isSimplified
                                  ? isDark
                                    ? '#000000'
                                    : '#FFFFFF'
                                  : c.textMuted,
                              }}
                            >
                              Disable
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })()}

              <Text style={s.sectionTitle}>Optimization Overview</Text>
              <Text style={{color: c.textMuted}}>{plan.scopeLabel} · {PLAN_STATUS_LABELS[plan.status]}</Text>
              {plan.circularCycles.length > 0 && (
                <TouchableOpacity onPress={() => setCircularModalOpen(true)}>
                  <Text style={s.secondaryBtnText}>Circular Debt · {plan.circularCycles.length}</Text>
                </TouchableOpacity>
              )}
              <OptimalityCard plan={plan} />
              <MyPartCard plan={plan} currentUserId={user?.id} />
              {plan.status === 'PREVIEW' && (
                <>
                  <StrategySelector value={strategy} onChange={setStrategy} disabled={loading || busy}
                    minTransfers={plan.metrics.lowerBoundTransferCount}
                    directOnly={plan.metrics.directOnlyTransferCount} />
                  {!plan.isStale && (
                    <TouchableOpacity disabled={busy} style={s.primaryBtn} onPress={handleCreatePlan}>
                      <Text style={s.primaryBtnText}>Save & Start Smart Settle Plan</Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
              <TouchableOpacity disabled={busy} style={s.secondaryBtn} onPress={() => saved ? setSaved(undefined) : loadSaved()}>
                <Text style={s.secondaryBtnText}>{saved ? 'Hide' : 'View'} my active plans</Text>
              </TouchableOpacity>
              {saved?.length === 0 && <Text style={{color: c.textMuted}}>No active plans</Text>}
              {saved?.map(item => (
                <TouchableOpacity key={item.id} disabled={busy} style={s.card} onPress={() => loadSaved(item.id)}>
                  <Text style={s.sectionTitle}>{item.scopeLabel} · {item.currency}</Text>
                  <Text style={{color: c.textMuted}}>{PLAN_STATUS_LABELS[item.status]} · {new Date(item.updatedAt).toLocaleString()}</Text>
                </TouchableOpacity>
              ))}
              {!plan.isStale && plan.status === 'PENDING_AUTHORIZATION' &&
                plan.approvals.some(a => a.userId === user?.id && a.status === 'PENDING') && (
                <>
                  <TouchableOpacity disabled={busy} style={s.primaryBtn} onPress={() => handleAuthorize(true)}>
                    <Text style={s.primaryBtnText}>Authorize plan</Text>
                  </TouchableOpacity>
                  <TouchableOpacity disabled={busy} style={s.secondaryBtn} onPress={() => handleAuthorize(false)}>
                    <Text style={s.secondaryBtnText}>Decline plan</Text>
                  </TouchableOpacity>
                </>
              )}
              <NettingCard entries={plan.nettingEntries ?? []} currency={plan.currency}
                appliedAt={plan.nettingAppliedAt} busy={busy} onApply={handleApplyNetting}
                canApply={!plan.isStale && ['READY','IN_PROGRESS','PARTIALLY_COMPLETED'].includes(plan.status)} />

              {/* Clean Prioritized Repayment Plan */}
              {(() => {
                const myEdges = plan.optimizedEdges.filter(
                  (e) => Boolean(user?.id) && (e.fromUserId === user?.id || e.toUserId === user?.id),
                );
                const otherEdges = plan.optimizedEdges.filter(
                  (e) => !(Boolean(user?.id) && (e.fromUserId === user?.id || e.toUserId === user?.id)),
                );

                const renderEdgeRow = (edge: SmartSettleEdge) => {
                  const canRecord =
                    edge.status !== 'CONFIRMED' &&
                    edge.status !== 'REVERSED' &&
                    BigInt(edge.remainingAmountMinor) > 0n &&
                    (edge.fromUserId === user?.id || edge.toUserId === user?.id);

                  return (
                    <TouchableOpacity
                      key={edge.id}
                      activeOpacity={0.85}
                      onPress={() => setExplainingEdge(edge)}
                      style={[s.card, { gap: 10, padding: 14 }]}
                      delayPressIn={0}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Avatar name={edge.fromDisplayName} size={32} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={{ fontSize: 14, fontWeight: '700', color: c.textPrimary }}>
                            {edge.fromDisplayName} → {edge.toDisplayName}
                          </Text>
                          <Text style={{ fontSize: 12, color: c.textMuted }}>
                            {statusLabel(edge.status)} · Tap to explain
                          </Text>
                        </View>
                        <Text style={{ fontSize: 15, fontWeight: '800', color: c.accent }}>
                          {formatPaise(edge.remainingAmountMinor, { currencySymbol: sym })}
                        </Text>
                      </View>

                      <RelationshipChip relationship={edge.relationship} />
                      <BookingsBreakdown edge={edge} compact />
                      {(edge.pendingConfirmations ?? []).map((pc) =>
                        edge.toUserId === user?.id ? (
                          <View key={pc.settlementId} style={{ gap: 6 }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: c.textPrimary }}>
                              {edge.fromDisplayName} says they paid you{' '}
                              {formatPaise(pc.amountMinor, { currencySymbol: sym })}
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                              <TouchableOpacity
                                onPress={() => handleConfirmReceipt(edge, pc.settlementId, pc.amountMinor, true)}
                                disabled={busy}
                                style={[s.primaryBtn, { flex: 1, paddingVertical: 8 }]}
                                delayPressIn={0}
                              >
                                <Text style={s.primaryBtnText}>I received it</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => handleConfirmReceipt(edge, pc.settlementId, pc.amountMinor, false)}
                                disabled={busy}
                                style={[s.secondaryBtn, { flex: 1, paddingVertical: 8 }]}
                                delayPressIn={0}
                              >
                                <Text style={[s.secondaryBtnText, { color: c.negative }]}>Not received</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        ) : null,
                      )}

                      {canRecord&&edge.toUserId===user?.id&&edge.fromUserId&&plan.id&&!plan.isStale&&['READY','IN_PROGRESS','PARTIALLY_COMPLETED'].includes(plan.status)&&<TouchableOpacity style={[s.secondaryBtn, { borderRadius: 999, borderWidth: 1, borderColor: c.border, paddingHorizontal: 14, paddingVertical: 9 }]} onPress={()=>requests.open({debtorId:edge.fromUserId!,planId:plan.id!,edgeId:edge.id,currency:plan.currency})}><Text style={s.secondaryBtnText}>Request remaining</Text></TouchableOpacity>}
                      {canRecord ? (
                        <TouchableOpacity
                          onPress={() => handleRecordEdgePayment(edge)}
                          style={[s.primaryBtn, { paddingVertical: 9 }]}
                          delayPressIn={0}
                        >
                          <Text style={s.primaryBtnText}>Record Paid</Text>
                        </TouchableOpacity>
                      ) : null}
                    </TouchableOpacity>
                  );
                };

                return (
                  <View style={{ gap: 10 }}>
                    {myEdges.length > 0 ? (
                      <View style={{ gap: 8 }}>
                        <Text style={s.sectionTitle}>Your Repayments ({myEdges.length})</Text>
                        {myEdges.map(renderEdgeRow)}
                      </View>
                    ) : null}
                    {otherEdges.length > 0 ? (
                      <View style={{ gap: 8 }}>
                        <Text style={s.sectionTitle}>
                          {myEdges.length > 0
                            ? `Other Group Repayments (${otherEdges.length})`
                            : `Simplified Payments (${otherEdges.length})`}
                        </Text>
                        {otherEdges.map(renderEdgeRow)}
                      </View>
                    ) : null}
                  </View>
                );
              })()}

              {/* Progressive Disclosure: Flow Graph, Walkthrough & Verification */}
              <TouchableOpacity
                onPress={() => setShowDetails((v) => !v)}
                style={{ alignItems: 'center', paddingVertical: 8 }}
                delayPressIn={0}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: c.accent }}>
                  {showDetails
                    ? 'Hide Money Flow & Walkthrough'
                    : 'Explore Money Flow, Walkthrough & Verification'}
                </Text>
              </TouchableOpacity>

              {showDetails ? (
                <View style={{ gap: 12 }}>
                  {plan.circularCycles.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => setCircularModalOpen(true)}
                      style={[
                        s.card,
                        {
                          borderColor: c.positive,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        },
                      ]}
                      delayPressIn={0}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: c.positive }}>
                          {plan.circularCycles.length} Circular Debt{' '}
                          {plan.circularCycles.length === 1 ? 'Cycle' : 'Cycles'} Detected
                        </Text>
                        <Text style={{ fontSize: 12, color: c.textMuted }}>
                          Zero-cash cancellation preview ›
                        </Text>
                      </View>
                      <AppIcon name="ArrowLeftRight" size={18} color={c.positive} />
                    </TouchableOpacity>
                  ) : null}

                  <SmartSettleWalkthrough
                    steps={plan.transformationSteps}
                    activeStepIndex={walkthroughStepIdx}
                    onStepIndexChange={setWalkthroughStepIdx}
                  />

                  <MoneyFlowGraph
                    nodes={plan.nodes}
                    originalEdges={plan.originalEdges}
                    optimizedEdges={activeStep ? activeStep.activeEdges : plan.optimizedEdges}
                    currentUserId={user?.id}
                    mode={mode}
                    onModeChange={setMode}
                    highlightedNodeIds={activeStep?.highlightedNodeIds}
                    highlightedEdgeIds={activeStep?.highlightedEdgeIds}
                    selectedNodeId={selectedNode?.memberId ?? null}
                    onSelectNode={setSelectedNode}
                    selectedEdgeId={explainingEdge?.id ?? null}
                    onSelectEdge={(edge) => setExplainingEdge(edge)}
                  />



                  <View style={[s.card, { gap: 8, padding: 14 }]}>
                    <Text style={s.sectionTitle}>Financial Verification</Text>
                    <Text style={{ fontSize: 12, color: c.textMuted, lineHeight: 18 }}>
                      • Original expenses are untouched.{'\n'}
                      • Every participant's net balance is preserved.{'\n'}
                      • Plan v{plan.version} · {plan.metrics.affectedMemberCount} members · {plan.currency}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <TouchableOpacity
                        onPress={() => setSimModalOpen(true)}
                        style={[s.secondaryBtn, { flex: 1, paddingVertical: 8 }]}
                        delayPressIn={0}
                      >
                        <Text style={[s.secondaryBtnText, { fontSize: 12 }]}>Simulate</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={handleOpenAudit}
                        style={[s.secondaryBtn, { flex: 1, paddingVertical: 8 }]}
                        delayPressIn={0}
                      >
                        <Text style={[s.secondaryBtnText, { fontSize: 12 }]}>Audit Log</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>

        <ExplainPaymentModal
          visible={Boolean(explainingEdge)}
          edge={explainingEdge}
          onClose={() => setExplainingEdge(null)}
          onRecordPayment={handleRecordEdgePayment}
        />

        <SmartSettlePaymentModal
          visible={Boolean(paymentEdge)}
          edge={paymentEdge}
          currentUserId={user?.id}
          onClose={() => setPaymentEdge(null)}
          onSubmit={handleSubmitEdgePayment}
        />

        <CircularDebtModal
          visible={circularModalOpen}
          cycles={plan?.circularCycles ?? []}
          onClose={() => setCircularModalOpen(false)}
        />

        <SmartSettleSimulationModal
          visible={simModalOpen}
          plan={plan}
          onClose={() => setSimModalOpen(false)}
        />

        <SmartSettleAuditModal
          visible={Boolean(auditData)}
          audit={auditData}
          onClose={() => setAuditData(null)}
        />
      </View>
      {requests.sheet}
    </BottomSheetModal>
  );
};
