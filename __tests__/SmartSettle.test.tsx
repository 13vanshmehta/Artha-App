import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { apiClient } from '../src/services/apiClient';
import { smartSettleApi } from '../src/api/smartSettle';
import { SmartSettlePlanView } from '../src/api/smartSettleTypes';
import { MoneyFlowGraph } from '../src/components/groups/MoneyFlowGraph';
import { SmartSettleWalkthrough } from '../src/components/groups/SmartSettleWalkthrough';
import { SmartSettleScreen } from '../src/components/groups/SmartSettleScreen';
import { ThemeProvider } from '../src/context/ThemeContext';
import { AuthProvider } from '../src/context/AuthContext';
import { ToastProvider } from '../src/context/ToastContext';
import { AlertProvider } from '../src/context/AlertContext';

const MOCK_PLAN: SmartSettlePlanView = {
  id: 'plan-1',
  version: 1,
  status: 'PREVIEW',
  scopeType: 'GROUP',
  scopeLabel: 'Goa Trip',
  currency: 'INR',
  isStale: false,
  invalidationReason: null,
  expiresAt: null,
  metrics: {
    originalTransferCount: 3,
    optimizedTransferCount: 2,
    transferReductionCount: 1,
    originalMoneyMovementMinor: '1500000',
    optimizedMoneyMovementMinor: '700000',
    movementReductionMinor: '800000',
    improvementPercent: 53,
    affectedMemberCount: 4,
    totalOwedMinor: '700000',
    totalReceivableMinor: '700000',
  },
  nodes: [
    {
      memberId: 'mA',
      userId: 'uA',
      displayName: 'Aarav',
      avatarUrl: null,
      isGuest: false,
      netBalanceMinor: '700000',
      totalOwedMinor: '0',
      totalReceivableMinor: '700000',
      isSettled: false,
    },
    {
      memberId: 'mB',
      userId: 'uB',
      displayName: 'Bhavna',
      avatarUrl: null,
      isGuest: false,
      netBalanceMinor: '-300000',
      totalOwedMinor: '300000',
      totalReceivableMinor: '0',
      isSettled: false,
    },
    {
      memberId: 'mC',
      userId: 'uC',
      displayName: 'Chetan',
      avatarUrl: null,
      isGuest: false,
      netBalanceMinor: '-200000',
      totalOwedMinor: '200000',
      totalReceivableMinor: '0',
      isSettled: false,
    },
  ],
  originalEdges: [
    {
      id: 'orig-1',
      fromMemberId: 'mB',
      fromUserId: 'uB',
      fromDisplayName: 'Bhavna',
      toMemberId: 'mC',
      toUserId: 'uC',
      toDisplayName: 'Chetan',
      amountMinor: '300000',
      remainingAmountMinor: '300000',
      currency: 'INR',
      isOptimized: false,
      status: 'PROPOSED',
      supportingObligationIds: ['ob1'],
    },
  ],
  optimizedEdges: [
    {
      id: 'opt-1',
      fromMemberId: 'mB',
      fromUserId: 'uB',
      fromDisplayName: 'Bhavna',
      toMemberId: 'mA',
      toUserId: 'uA',
      toDisplayName: 'Aarav',
      amountMinor: '300000',
      remainingAmountMinor: '300000',
      currency: 'INR',
      isOptimized: true,
      status: 'PROPOSED',
      supportingObligationIds: ['ob1', 'ob2'],
    },
  ],
  circularCycles: [
    {
      id: 'cyc-1',
      cycleMemberNames: ['Aarav', 'Bhavna', 'Chetan'],
      amountMinor: '100000',
      currency: 'INR',
      description: 'Mutual ₹1,000 cycle netted to zero.',
      requiresAuthorization: true,
      isNetted: false,
    },
  ],
  transformationSteps: [
    {
      stepNumber: 1,
      type: 'ORIGINAL_GRAPH',
      title: 'Original Debt Network',
      description: 'Displays 3 original obligations.',
      highlightedNodeIds: ['mA', 'mB'],
      highlightedEdgeIds: ['orig-1'],
      activeEdges: [],
    },
    {
      stepNumber: 2,
      type: 'FINAL_PLAN',
      title: 'Simplified Plan',
      description: 'Reduced to 2 transfers.',
      highlightedNodeIds: ['mA', 'mB'],
      highlightedEdgeIds: ['opt-1'],
      activeEdges: [],
    },
  ],
  approvals: [],
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

describe('Smart Settle API Service', () => {
  afterEach(() => jest.restoreAllMocks());

  it('calls preview, simulate, createPlan, authorizePlan, and getAudit endpoints', async () => {
    const spy = jest.spyOn(apiClient, 'request').mockResolvedValue({
      preview: MOCK_PLAN,
      plan: MOCK_PLAN,
      simulation: { plan: MOCK_PLAN, simulatedRemainingBalances: [], simulatedRemainingMovementMinor: '0' },
      audit: { planId: 'plan-1', version: 1, calculationExplanation: 'Netted', originalObligationCount: 3, optimizedTransferCount: 2, events: [] },
    } as any);

    await smartSettleApi.preview({ scopeType: 'GROUP', groupId: 'g1', currency: 'INR' });
    expect(spy).toHaveBeenCalledWith('/smart-settle/preview', expect.objectContaining({ method: 'POST' }));

    await smartSettleApi.createPlan({ clientRequestId: 'c1', scopeType: 'GROUP', groupId: 'g1', currency: 'INR' });
    expect(spy).toHaveBeenCalledWith('/smart-settle/plans', expect.objectContaining({ method: 'POST' }));

    await smartSettleApi.authorizePlan('plan-1', true);
    expect(spy).toHaveBeenCalledWith('/smart-settle/plans/plan-1/authorize', expect.objectContaining({ method: 'POST' }));

    await smartSettleApi.getAudit('plan-1');
    expect(spy).toHaveBeenCalledWith('/smart-settle/plans/plan-1/audit', { method: 'GET' });
  });
});

describe('Smart Settle UI Components', () => {
  afterEach(() => jest.restoreAllMocks());

  it('renders MoneyFlowGraph and SmartSettleWalkthrough with backend data', async () => {
    const onSelectEdge = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <MoneyFlowGraph
            nodes={MOCK_PLAN.nodes}
            originalEdges={MOCK_PLAN.originalEdges}
            optimizedEdges={MOCK_PLAN.optimizedEdges}
            mode="OPTIMIZED"
            onModeChange={() => {}}
            selectedNodeId={null}
            onSelectNode={() => {}}
            selectedEdgeId={null}
            onSelectEdge={onSelectEdge}
          />
          <SmartSettleWalkthrough
            steps={MOCK_PLAN.transformationSteps}
            activeStepIndex={0}
            onStepIndexChange={() => {}}
          />
        </ThemeProvider>,
      );
    });

    const allText = tree.root.findAllByType(Text).map((n) => n.props.children).flat().join(' ');
    expect(allText).toContain('Money Flow');
    expect(allText).toContain('Original Debt Network');
  });

  it('renders SmartSettleScreen overview, circular debt banner, and stale warning', async () => {
    jest.spyOn(apiClient, 'request').mockResolvedValue({
      preview: { ...MOCK_PLAN, isStale: true, invalidationReason: 'Expense updated' },
    } as any);

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 0, left: 0, right: 0, bottom: 0 },
          }}
        >
          <ThemeProvider>
            <AlertProvider>
              <ToastProvider>
                <AuthProvider>
                  <SmartSettleScreen
                    visible={true}
                    params={{ scopeType: 'GROUP', groupId: 'g1', currency: 'INR', title: 'Goa Trip' }}
                    onClose={() => {}}
                    onOpenSettleUp={() => {}}
                  />
                </AuthProvider>
              </ToastProvider>
            </AlertProvider>
          </ThemeProvider>
        </SafeAreaProvider>,
      );
      await new Promise<void>((r) => setTimeout(r, 50));
    });

    const allText = tree.root.findAllByType(Text).map((n) => n.props.children).flat().join(' ');
    expect(allText).toContain('Optimization Overview');
    expect(allText).toContain('Circular Debt');
    expect(allText).toContain('Plan Outdated');
  });
});

// ---------------------------------------------------------------------------
// Smart Settle v2 (artha-opt-v2): optimality, your part, routing, netting
// ---------------------------------------------------------------------------

import { TouchableOpacity } from 'react-native';
import {
  BookingsBreakdown,
  MyPartCard,
  NettingCard,
  OptimalityCard,
} from '../src/components/groups/SmartSettleInsights';

const V2_PLAN: SmartSettlePlanView = {
  ...MOCK_PLAN,
  status: 'READY',
  algorithmVersion: 'artha-opt-v2',
  strategy: 'MIN_TRANSFERS',
  metrics: {
    ...MOCK_PLAN.metrics,
    optimizedTransferCount: 1,
    strategy: 'MIN_TRANSFERS',
    optimality: 'OPTIMAL',
    lowerBoundTransferCount: 1,
    baselineGreedyTransferCount: 2,
    directOnlyTransferCount: 2,
    newConnectionPaymentCount: 1,
    contextCount: 2,
    nettingCycleCount: 1,
    nettingAmountMinor: '50000',
  },
  optimizedEdges: [
    {
      ...MOCK_PLAN.optimizedEdges[0],
      id: 'opt-1',
      fromMemberId: 'u:uDev',
      fromUserId: 'uDev',
      fromDisplayName: 'Dev',
      toMemberId: 'u:uKim',
      toUserId: 'uKim',
      toDisplayName: 'Kim',
      amountMinor: '50000',
      remainingAmountMinor: '50000',
      relationship: 'NEW_CONNECTION',
      bookings: [
        { contextKey: 'group:goa', contextLabel: 'Goa Trip', fromMemberId: 'u:uDev', fromDisplayName: 'Dev', toMemberId: 'u:uJay', toDisplayName: 'Jay', amountMinor: '50000' },
        { contextKey: 'group:flat', contextLabel: 'Flatmates', fromMemberId: 'u:uJay', fromDisplayName: 'Jay', toMemberId: 'u:uKim', toDisplayName: 'Kim', amountMinor: '50000' },
      ],
      pendingConfirmations: [],
    },
  ],
  nettingEntries: [
    {
      id: 'net-1',
      amountMinor: '50000',
      currency: 'INR',
      participantKeys: ['u:uDev', 'u:uJay'],
      participantUserIds: ['uDev', 'uJay'],
      legs: [
        { contextKey: 'group:goa', contextLabel: 'Goa Trip', fromMemberId: 'u:uDev', fromDisplayName: 'Dev', toMemberId: 'u:uJay', toDisplayName: 'Jay', amountMinor: '50000' },
        { contextKey: 'group:flat', contextLabel: 'Flatmates', fromMemberId: 'u:uJay', fromDisplayName: 'Jay', toMemberId: 'u:uDev', toDisplayName: 'Dev', amountMinor: '50000' },
      ],
      description: 'Cancels out',
    },
  ],
  nettingAppliedAt: null,
};

const textOf = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map((n) => n.props.children)
    .flat(Infinity)
    .filter((x: unknown) => typeof x === 'string' || typeof x === 'number')
    .join(' ');

describe('Smart Settle v2 insights', () => {
  afterEach(() => jest.restoreAllMocks());

  it('proves optimality, compares with the standard method and flags new connections', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <OptimalityCard plan={V2_PLAN} />
        </ThemeProvider>,
      );
    });
    const t = textOf(tree);
    expect(t).toContain('the fewest possible');
    expect(t).toContain('1 fewer than the standard method');
    expect(t).toContain('1 with someone new');
    expect(t).toContain('Across 2 groups');
  });

  it('summarises the current user’s part, including bridged balances and netting', async () => {
    let payer!: renderer.ReactTestRenderer;
    let bridge!: renderer.ReactTestRenderer;
    await act(async () => {
      payer = renderer.create(
        <ThemeProvider>
          <MyPartCard plan={V2_PLAN} currentUserId="uDev" />
        </ThemeProvider>,
      );
      bridge = renderer.create(
        <ThemeProvider>
          <MyPartCard plan={V2_PLAN} currentUserId="uJay" />
        </ThemeProvider>,
      );
    });
    expect(textOf(payer)).toContain('Pay Kim');
    const b = textOf(bridge);
    expect(b).toContain('You don\'t need to send or receive any money.');
    expect(b).toContain('passed along');
  });

  it('shows where a routed payment is recorded and offers zero-cash netting', async () => {
    const onApply = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <BookingsBreakdown edge={V2_PLAN.optimizedEdges[0]} compact />
          <NettingCard
            entries={V2_PLAN.nettingEntries!}
            currency="INR"
            canApply
            onApply={onApply}
          />
        </ThemeProvider>,
      );
    });
    const t = textOf(tree);
    expect(t).toContain('THIS PAYMENT CLEARS');
    expect(t).toContain('(no money moves)');
    expect(t).toContain('cancels out across groups');
    const applyBtn = tree.root
      .findAllByType(TouchableOpacity)
      .find((n) => n.props.accessibilityLabel === 'Clear cancelling debts without moving money');
    expect(applyBtn).toBeDefined();
    await act(async () => applyBtn!.props.onPress());
    expect(onApply).toHaveBeenCalled();
  });

  it('calls the netting endpoint', async () => {
    const spy = jest.spyOn(apiClient, 'request').mockResolvedValue({ plan: V2_PLAN } as any);
    await smartSettleApi.applyNetting('plan-1');
    expect(spy).toHaveBeenCalledWith('/smart-settle/plans/plan-1/netting/apply', expect.objectContaining({ method: 'POST' }));
  });

  it('re-previews with the chosen strategy and saves the plan with the scope shown', async () => {
    const spy = jest.spyOn(apiClient, 'request').mockImplementation(async (url: string) => {
      if (url === '/smart-settle/plans') return { plan: { ...V2_PLAN, status: 'PENDING_AUTHORIZATION' } } as any;
      return { preview: { ...V2_PLAN, status: 'PREVIEW' } } as any;
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 0, left: 0, right: 0, bottom: 0 },
          }}
        >
          <ThemeProvider>
            <AlertProvider>
              <ToastProvider>
                <AuthProvider>
                  <SmartSettleScreen
                    visible={true}
                    params={{ scopeType: 'SELECTED_GROUPS', groupIds: ['goa', 'flat'], currency: 'INR' }}
                    onClose={() => {}}
                    onOpenSettleUp={() => {}}
                  />
                </AuthProvider>
              </ToastProvider>
            </AlertProvider>
          </ThemeProvider>
        </SafeAreaProvider>,
      );
      await new Promise<void>((r) => setTimeout(r, 50));
    });

    const direct = tree.root
      .findAllByType(TouchableOpacity)
      .find((n) => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Only people I owe'));
    expect(direct).toBeDefined();
    await act(async () => {
      direct!.props.onPress();
      await new Promise<void>((r) => setTimeout(r, 50));
    });

    const previewCalls = spy.mock.calls.filter(([url]) => url === '/smart-settle/preview');
    expect((previewCalls[previewCalls.length - 1][1] as any).body).toMatchObject({
      scopeType: 'SELECTED_GROUPS',
      groupIds: ['goa', 'flat'],
      strategy: 'DIRECT_ONLY',
    });

    const save = tree.root
      .findAllByType(TouchableOpacity)
      .find((n) => textOfNode(n).includes('Save & Start Smart Settle Plan'));
    expect(save).toBeDefined();
    await act(async () => {
      save!.props.onPress();
      await new Promise<void>((r) => setTimeout(r, 50));
    });
    const createCall = spy.mock.calls.find(([url]) => url === '/smart-settle/plans');
    expect((createCall![1] as any).body).toMatchObject({
      scopeType: 'SELECTED_GROUPS',
      groupIds: ['goa', 'flat'],
      strategy: 'DIRECT_ONLY',
    });
  });
});

function textOfNode(node: renderer.ReactTestInstance): string {
  return node
    .findAllByType(Text)
    .map((n) => n.props.children)
    .flat(Infinity)
    .filter((x: unknown) => typeof x === 'string')
    .join(' ');
}
