/**
 * ARTHA RELEASE 2 — Smart Settle & Interactive Money Flow Types
 * Matches docs/GROUPS_API_CONTRACT.md §8 (v2.1.0-draft).
 */

import { MyPaymentInput, SettlementPaymentMethod } from './groupsTypes';

export type SmartSettleScopeType =
  | 'GROUP'
  | 'FRIEND_DIRECT'
  | 'SELECTED_GROUPS'
  | 'CROSS_GROUP';

export type SmartSettlePlanStatus =
  | 'PREVIEW'
  | 'PENDING_AUTHORIZATION'
  | 'READY'
  | 'IN_PROGRESS'
  | 'PARTIALLY_COMPLETED'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'INVALIDATED'
  | 'CANCELLED';

export type SmartSettleEdgeStatus =
  | 'PROPOSED'
  | 'AUTHORIZED'
  | 'REPORTED'
  | 'CONFIRMED'
  | 'REVERSED';

export type TransformationStepType =
  | 'ORIGINAL_GRAPH'
  | 'HIGHLIGHT_OBLIGATIONS'
  | 'REVEAL_NET_BALANCES'
  | 'HIGHLIGHT_OFFSETTING'
  | 'DIRECT_NETTING'
  | 'HIGHLIGHT_CHAIN'
  | 'CIRCULAR_DEBT_CANCELLATION'
  | 'ZERO_SUM_GROUPING'
  | 'CROSS_GROUP_NETTING'
  | 'TRANSFORM_TO_OPTIMIZED'
  | 'FINAL_PLAN'
  | 'SUMMARY_REDUCTION';

/** MIN_TRANSFERS: provably fewest payments. DIRECT_ONLY: only pay people you owe. */
export type SmartSettleStrategy = 'MIN_TRANSFERS' | 'DIRECT_ONLY';

export type SmartSettleRelationship = 'DIRECT_HISTORY' | 'SHARED_CONTEXT' | 'NEW_CONNECTION';

/** One booking of a payment into one group / direct balance. */
export interface SmartSettleBookingLeg {
  contextKey: string;
  contextLabel: string;
  fromMemberId: string;
  fromDisplayName: string;
  toMemberId: string;
  toDisplayName: string;
  amountMinor: string;
}

/** Debts in different groups that cancel out: cleared without moving money. */
export interface SmartSettleNettingEntry {
  id: string;
  amountMinor: string;
  currency: string;
  participantKeys: string[];
  participantUserIds: string[];
  legs: SmartSettleBookingLeg[];
  description: string;
}

export interface SmartSettlePendingConfirmation {
  settlementId: string;
  amountMinor: string;
  recordedAt: string;
}

export type MoneyFlowMode =
  | 'ORIGINAL'
  | 'OPTIMIZED'
  | 'COMPARE'
  | 'MY_PAYMENTS'
  | 'MEMBER_FOCUS'
  | 'PROGRESS';

export interface SmartSettleNode {
  memberId: string;
  userId: string | null;
  displayName: string;
  avatarUrl: string | null;
  isGuest: boolean;
  netBalanceMinor: string;
  totalOwedMinor: string;
  totalReceivableMinor: string;
  isSettled: boolean;
}

export interface SmartSettleChainStep {
  fromDisplayName: string;
  toDisplayName: string;
  originalAmountMinor: string;
  contributedMinor: string;
}

export interface SmartSettleAuthorizedExpenseRef {
  expenseId: string;
  title: string;
  amountMinor: string;
  occurredAt: string;
}

export interface SmartSettlePaymentExplanation {
  edgeId: string;
  summaryText: string;
  recipientSelectionReason: string;
  chainSteps: SmartSettleChainStep[];
  beforeBalances: Array<{ displayName: string; balanceMinor: string }>;
  afterBalances: Array<{ displayName: string; balanceMinor: string }>;
  relationship?: SmartSettleRelationship;
  bookings?: SmartSettleBookingLeg[];
  authorizedExpenseRefs: SmartSettleAuthorizedExpenseRef[];
}

export interface SmartSettleEdge {
  id: string;
  fromMemberId: string;
  fromUserId: string | null;
  fromDisplayName: string;
  toMemberId: string;
  toUserId: string | null;
  toDisplayName: string;
  amountMinor: string;
  remainingAmountMinor: string;
  currency: string;
  isOptimized: boolean;
  status: SmartSettleEdgeStatus;
  supportingObligationIds: string[];
  explanation?: SmartSettlePaymentExplanation;
  /** v2 plans only. */
  relationship?: SmartSettleRelationship | null;
  bookings?: SmartSettleBookingLeg[];
  pendingConfirmations?: SmartSettlePendingConfirmation[];
}

export interface SmartSettleCircularCycle {
  id: string;
  cycleMemberNames: string[];
  amountMinor: string;
  currency: string;
  description: string;
  requiresAuthorization: boolean;
  isNetted: boolean;
}

export interface SmartSettleTransformationStep {
  stepNumber: number;
  type: TransformationStepType;
  title: string;
  description: string;
  highlightedNodeIds: string[];
  highlightedEdgeIds: string[];
  activeEdges: SmartSettleEdge[];
}

export interface SmartSettleMetrics {
  originalTransferCount: number;
  optimizedTransferCount: number;
  transferReductionCount: number;
  originalMoneyMovementMinor: string;
  optimizedMoneyMovementMinor: string;
  movementReductionMinor: string;
  improvementPercent: number;
  affectedMemberCount: number;
  totalOwedMinor: string;
  totalReceivableMinor: string;
  // --- artha-opt-v2 (absent on plans saved by v1) ---
  strategy?: SmartSettleStrategy;
  /** OPTIMAL = mathematically proven fewest payments. */
  optimality?: 'OPTIMAL' | 'HEURISTIC';
  lowerBoundTransferCount?: number;
  baselineGreedyTransferCount?: number;
  directOnlyTransferCount?: number;
  newConnectionPaymentCount?: number;
  contextCount?: number;
  fallbackTransferCount?: number;
  nettingCycleCount?: number;
  nettingAmountMinor?: string;
}

export interface SmartSettleApproval {
  userId: string;
  displayName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  respondedAt: string | null;
}

export interface SmartSettlePlanView {
  id: string;
  version: number;
  status: SmartSettlePlanStatus;
  scopeType: SmartSettleScopeType;
  scopeLabel: string;
  currency: string;
  isStale: boolean;
  invalidationReason: string | null;
  expiresAt: string | null;
  metrics: SmartSettleMetrics;
  nodes: SmartSettleNode[];
  originalEdges: SmartSettleEdge[];
  optimizedEdges: SmartSettleEdge[];
  circularCycles: SmartSettleCircularCycle[];
  transformationSteps: SmartSettleTransformationStep[];
  approvals: SmartSettleApproval[];
  algorithmVersion?: string;
  strategy?: SmartSettleStrategy;
  nettingEntries?: SmartSettleNettingEntry[];
  nettingAppliedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SmartSettleSimulationView {
  plan: SmartSettlePlanView;
  simulatedRemainingBalances: Array<{
    memberId: string;
    displayName: string;
    remainingNetMinor: string;
  }>;
  simulatedRemainingMovementMinor: string;
}

export interface SmartSettleAuditEvent {
  id: string;
  action: string;
  actorDisplayName: string;
  details: string;
  createdAt: string;
}

export interface SmartSettleAuditView {
  planId: string;
  version: number;
  calculationExplanation: string;
  originalObligationCount: number;
  optimizedTransferCount: number;
  events: SmartSettleAuditEvent[];
}

export interface SmartSettlePreviewRequest {
  scopeType: SmartSettleScopeType;
  groupId?: string;
  groupIds?: string[];
  friendUserId?: string;
  currency: string;
  memberIds?: string[];
  strategy?: SmartSettleStrategy;
}

export interface SmartSettleRecordPaymentDto {
  clientRequestId: string;
  edgeId: string;
  amountMinor: string;
  settledAt: string;
  paymentMethod: SettlementPaymentMethod;
  notes?: string;
  proofUrl?: string;
  myPayment?: MyPaymentInput | null;
}
