/**
 * Groups screen contract tests.
 *
 * fixtures/groupsContract.json holds real backend responses captured by
 * backend/test/groups-people.e2e-spec.ts (CAPTURE_FIXTURES_DIR). If the backend
 * changes a field the UI reads, regenerate the fixture and these tests show
 * what broke.
 */
import React from 'react';
import { Linking, Text, TextInput, TouchableOpacity } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import fixtures from './fixtures/groupsContract.json';
import { apiClient } from '../src/services/apiClient';
import {
  groupsApi,
  normalizeGroupDetail,
  normalizeGroupInsights,
  normalizeInvite,
} from '../src/api/groups';
import {
  balancesAndSettlementsApi,
  humanizeActivitySummary,
  normalizeActivity,
  normalizeGroupBalances,
  normalizeSettlement,
} from '../src/api/balancesAndSettlements';
import { normalizeSharedExpense, sharedExpensesApi } from '../src/api/sharedExpenses';
import { buildPersonRows, describeContexts, PeopleBalancesSection } from '../src/components/groups/PeopleBalances';
import { PayPersonSheet } from '../src/components/groups/PayPersonSheet';
import {
  buildPaymentRequestMessage,
  buildUpiPayUrl,
  canPayWithUpi,
  isValidUpiId,
  minorToUpiAmount,
} from '../src/utils/upi';
import { ThemeProvider } from '../src/context/ThemeContext';
import { AuthProvider } from '../src/context/AuthContext';
import { ToastProvider } from '../src/context/ToastContext';
import { AlertProvider } from '../src/context/AlertContext';
import { queryClient } from '../src/state/queryClient';

const F = fixtures as any;
const { asha, bilal, chitra } = F.viewers;

const wrap = (node: React.ReactNode) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    <ThemeProvider>
      <AlertProvider>
        <ToastProvider>
          <AuthProvider>{node}</AuthProvider>
        </ToastProvider>
      </AlertProvider>
    </ThemeProvider>
  </SafeAreaProvider>
);

const textOf = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map((n) => (Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')))
    .join(' ');

const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.find((n) => n.props.testID === id && typeof n.props.onPress === 'function');

const mounted: renderer.ReactTestRenderer[] = [];
const mount = (node: React.ReactNode) => {
  const tree = renderer.create(wrap(node));
  mounted.push(tree);
  return tree;
};

afterEach(async () => {
  // Unmount so sheet animations and query timers stop before teardown.
  await act(async () => {
    while (mounted.length) mounted.pop()!.unmount();
  });
  jest.restoreAllMocks();
  queryClient.clear?.();
});

describe('backend → UI normalizers (real captured responses)', () => {
  it('group detail: role, guests listed as members, spending per currency', () => {
    const g = normalizeGroupDetail(F.getGroup.group);
    expect(g.myRole).toBe('OWNER');
    expect(g.memberCount).toBe(4);
    const guest = g.members.find((m) => m.isGuest)!;
    expect(guest.displayName).toBe('Guest Gita');
    expect(guest.userId).toBeNull();
    // Guest id is the participant id used in expense payers/splits.
    expect(guest.id).toBe(F.getGroup.group.guests[0].id);
    expect(g.totalSpendingByCurrency).toEqual([{ currency: 'INR', amountMinor: '90000' }]);
    expect(g.myBalancesByCurrency[0]).toMatchObject({ currency: 'INR', direction: 'YOU_ARE_OWED' });
  });

  it('group balances: contract fields with names, and suggestions to act on', () => {
    const b = normalizeGroupBalances(F.groupBalancesAsBilal);
    expect(b.simplifyDebts).toBe(false);
    expect(b.memberNetBalances).toHaveLength(4);
    expect(b.suggestedRepayments).toEqual(b.rawBalances);
    const mine = b.suggestedRepayments.find((d) => d.fromUserId === bilal)!;
    expect(mine).toMatchObject({ toUserId: asha, toDisplayName: 'Asha', amountMinor: '30000' });
    expect(b.stats[0]).toMatchObject({ currency: 'INR', rawPaymentCount: 2 });
  });

  it('shared expense: dates, category, participant ids, names and my share', () => {
    const raw = F.groupExpenses.items.find((e: any) => e.title === 'Dinner');
    const e = normalizeSharedExpense(raw, asha);
    expect(e.occurredAt).toBe(raw.expenseDate);
    expect(e.category).toBe('Other');
    expect(e.createdByUserId).toBe(asha);
    expect(e.groupName).toBe('Goa');
    expect(e.payers[0]).toMatchObject({ memberId: asha, userId: asha, displayName: 'Asha', paidAmountMinor: '90000' });
    expect(e.splits.map((s) => s.memberId).sort()).toEqual([asha, bilal, chitra].sort());
    expect(e.myPaidMinor).toBe('90000');
    expect(e.myShareMinor).toBe('30000');
    expect(e.myNetMinor).toBe('60000');
    expect(normalizeSharedExpense(raw, bilal).myNetMinor).toBe('-30000');
  });

  it('settlement and activity rows carry names and readable amounts', () => {
    const st = normalizeSettlement(F.groupSettlements.items[0]);
    expect(st.groupName).toBe('Goa');
    expect(st.fromDisplayName).not.toBe('Someone');
    expect(st.toDisplayName).not.toBe('Someone');
    expect(st.isReversed).toBe(false);

    const act0 = normalizeActivity(F.groupActivity.items[0]);
    expect(act0.actorDisplayName).toBe('Asha');
    expect(act0.groupName).toBe('Goa');
    expect(act0.title).toBe('Payment recorded');
    // "30000 INR" (minor units) is shown as ₹300.00, not ₹30,000.
    expect(act0.description).toContain('₹300');
    expect(act0.description).not.toContain('30000');
    expect(humanizeActivitySummary('Recorded settlement of 10000 INR')).toBe('Recorded settlement of ₹100');
  });

  it('invitations and report summary map to the UI views', () => {
    const inv = normalizeInvite(F.invitationsAsDev.items[0]);
    expect(inv).toMatchObject({ groupName: 'Goa', inviterName: 'Asha', status: 'PENDING' });
    expect(inv.token).toBe(F.invitationsAsDev.items[0].id);

    const members = normalizeGroupDetail(F.getGroup.group).members;
    const insights = normalizeGroupInsights(F.reportSummary, members);
    expect(insights.categoryBreakdown[0]).toMatchObject({ amountMinor: '90000', percentage: 100 });
    expect(insights.memberSpending.find((m) => m.memberId === asha)?.displayName).toBe('Asha');
  });

  it('people rows: net per person, offsets and context names', () => {
    const rows = buildPersonRows(F.peopleAsAsha.people);
    const b = rows.find((r) => r.person.userId === bilal)!;
    expect(b.netMinor).toBe(-20000n);
    expect(b.sameDirMinor).toBe(50000n);
    expect(b.offsetMinor).toBe(30000n);
    expect(b.contextNames.sort()).toEqual(['Direct', 'Goa']);
    const c = rows.find((r) => r.person.userId === chitra)!;
    expect(c.netMinor).toBe(30000n);
    expect(c.person.upiId).toBeNull();
    expect(describeContexts(['A', 'B', 'C', 'D'])).toBe('A · B +2 more');
  });
});

describe('UI → backend request shapes', () => {
  it('createSettlement sends the backend field names and an idempotency key', async () => {
    const spy = jest
      .spyOn(apiClient, 'request')
      .mockResolvedValue({ settlement: F.groupSettlements.items[0] } as any);
    await balancesAndSettlementsApi.createSettlement({
      clientRequestId: 'req-1',
      groupId: 'g1',
      fromUserId: 'u1',
      toUserId: null,
      toGuestId: 'guest-1',
      amountMinor: '500',
      currency: 'INR',
      settledAt: '2026-12-06T00:00:00.000Z',
      paymentMethod: 'UPI',
    });
    expect(spy).toHaveBeenCalledWith('/settlements', {
      method: 'POST',
      body: {
        context: 'GROUP',
        groupId: 'g1',
        payerUserId: 'u1',
        recipientGuestId: 'guest-1',
        amountMinor: '500',
        currency: 'INR',
        settledAt: '2026-12-06T00:00:00.000Z',
        paymentMethod: 'UPI',
        idempotencyKey: 'req-1',
        allowOverpayment: true,
      },
    });
  });

  it('direct settlements keep the server overpayment guard', async () => {
    const spy = jest
      .spyOn(apiClient, 'request')
      .mockResolvedValue({ settlement: F.groupSettlements.items[0] } as any);
    await balancesAndSettlementsApi.createSettlement({
      clientRequestId: 'req-2',
      fromUserId: 'u1',
      toUserId: 'u2',
      amountMinor: '500',
      currency: 'INR',
      settledAt: '2026-12-06T00:00:00.000Z',
    });
    const body = (spy.mock.calls[0][1] as any).body;
    expect(body.context).toBe('DIRECT');
    expect(body.allowOverpayment).toBeUndefined();
  });

  it('group management calls use the backend routes and field names', async () => {
    const spy = jest.spyOn(apiClient, 'request').mockImplementation(async (url: string) => {
      if (url.endsWith('/guests')) return { guest: F.getGroup.group.guests[0] } as any;
      if (url.includes('/invitations') && url.startsWith('/groups/')) return F.inviteLink as any;
      return { group: F.getGroup.group } as any;
    });

    const guest = await groupsApi.addMember('g1', { guestName: ' Gita ', guestEmail: '' });
    expect(spy).toHaveBeenCalledWith('/groups/g1/guests', { method: 'POST', body: { displayName: 'Gita' } });
    expect(guest.isGuest).toBe(true);

    await groupsApi.transferOwnership('g1', 'user-2');
    expect(spy).toHaveBeenCalledWith('/groups/g1/transfer-ownership', {
      method: 'POST',
      body: { newOwnerUserId: 'user-2' },
    });

    await groupsApi.createInvitation('g1', { userId: 'user-3' });
    expect(spy).toHaveBeenCalledWith('/groups/g1/invitations', {
      method: 'POST',
      body: { inviteeUserId: 'user-3', channel: 'IN_APP' },
    });

    const link = await groupsApi.createInviteLink('g1');
    expect(link.token).toBe(F.inviteLink.inviteToken);
    expect(link.shareUrl).toBe(F.inviteLink.inviteUrl);
    expect(link.expiresAt).toBe(F.inviteLink.invitation.expiresAt);
  });

  it('invite links are previewed before redeeming', async () => {
    const spy = jest.spyOn(apiClient, 'request').mockImplementation(async (url: string) => {
      if (url === '/invitations/preview') return F.invitePreview as any;
      return { groupId: 'g1' } as any;
    });
    const preview = await groupsApi.previewInviteToken('tok');
    expect(preview).toMatchObject({ state: 'VALID', inviterName: 'Asha', alreadyMember: false });
    expect(spy).toHaveBeenCalledTimes(1);
    await groupsApi.redeemInviteToken('tok');
    expect(spy).toHaveBeenLastCalledWith('/invitations/redeem', { method: 'POST', body: { token: 'tok' } });
  });

  it('duplicate check never blocks saving when the request fails', async () => {
    jest.spyOn(apiClient, 'request').mockRejectedValue(new Error('offline'));
    await expect(
      sharedExpensesApi.findLikelyDuplicates({ groupId: 'g1', totalAmountMinor: '100' }),
    ).resolves.toEqual([]);
  });
});

describe('UPI helpers', () => {
  it('builds NPCI pay links in rupees', () => {
    expect(minorToUpiAmount('123405')).toBe('1234.05');
    expect(minorToUpiAmount(7n)).toBe('0.07');
    const url = buildUpiPayUrl({ payeeVpa: 'bilal@okaxis', payeeName: 'Bilal K', amountMinor: '20000', note: 'Artha: Goa' });
    expect(url).toBe('upi://pay?pa=bilal%40okaxis&pn=Bilal%20K&am=200.00&cu=INR&tn=Artha%3A%20Goa');
  });

  it('validates UPI IDs and only offers UPI for INR', () => {
    expect(isValidUpiId('name.surname@okhdfcbank')).toBe(true);
    expect(isValidUpiId('not a vpa')).toBe(false);
    expect(isValidUpiId('@ybl')).toBe(false);
    expect(canPayWithUpi('USD', 'a.b@ybl')).toBe(false);
    expect(canPayWithUpi('INR', 'a.b@ybl')).toBe(true);
  });

  it('payment requests include a tappable UPI link only when the requester has one', () => {
    const withUpi = buildPaymentRequestMessage({
      requesterName: 'Asha',
      requesterUpiId: 'asha@ybl',
      amountLabel: '₹300.00',
      amountMinor: '30000',
      currency: 'INR',
      context: 'Goa',
    });
    expect(withUpi).toContain('you owe me ₹300.00 for Goa');
    expect(withUpi).toContain('upi://pay?pa=asha%40ybl');
    const without = buildPaymentRequestMessage({
      requesterName: 'Asha',
      amountLabel: '₹300.00',
      amountMinor: '30000',
      currency: 'INR',
    });
    expect(without).not.toContain('upi://');
  });
});

describe('PayPersonSheet', () => {
  const request = {
    direction: 'YOU_PAY' as const,
    counterpartyName: 'Bilal',
    upiId: 'bilal@okaxis',
    amountMinor: '20000',
    currency: 'INR',
    contextLabel: 'Goa',
    allowPartial: true,
  };

  it('opens the UPI app, then records only after the user confirms it went through', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    const onRecord = jest.fn().mockResolvedValue(undefined);
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = mount(<PayPersonSheet visible request={request} onClose={() => {}} onRecord={onRecord} />);
    });
    await act(async () => {
      byTestId(tree, 'pay-open-upi').props.onPress();
    });
    expect(open).toHaveBeenCalledWith(expect.stringContaining('upi://pay?pa=bilal%40okaxis'));
    expect(open.mock.calls[0][0]).toContain('am=200.00');
    expect(onRecord).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('Did the payment go through?');

    // "No" goes back without recording.
    await act(async () => {
      byTestId(tree, 'pay-retry-upi').props.onPress();
    });
    expect(onRecord).not.toHaveBeenCalled();

    await act(async () => {
      byTestId(tree, 'pay-open-upi').props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pay-confirm-upi').props.onPress();
    });
    expect(onRecord).toHaveBeenCalledWith({ amountMinor: '20000', paymentMethod: 'UPI', isFull: true });
  });

  it('supports a part payment', async () => {
    const onRecord = jest.fn().mockResolvedValue(undefined);
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = mount(<PayPersonSheet visible request={{ ...request, upiId: null }} onClose={() => {}} onRecord={onRecord} />);
    });
    const input = tree.root.find((n) => n.type === TextInput && n.props.testID === 'pay-amount-input');
    await act(async () => {
      input.props.onChangeText('50');
    });
    expect(textOf(tree)).toContain('Part payment');
    await act(async () => {
      byTestId(tree, 'pay-record').props.onPress();
    });
    expect(onRecord).toHaveBeenCalledWith({ amountMinor: '5000', paymentMethod: 'UPI', isFull: false });
  });
});

describe('People section', () => {
  it('shows net per person and settles with the amount the user saw', async () => {
    const spy = jest.spyOn(apiClient, 'request').mockImplementation(async (url: string) => {
      if (url === '/balances/people') return F.peopleAsAsha as any;
      if (url === '/balances/people/settle') return F.settleFull as any;
      return {} as any;
    });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = mount(<PeopleBalancesSection />);
      await new Promise<void>((r) => setTimeout(r, 30));
    });
    const text = textOf(tree);
    expect(text).toContain('Bilal');
    expect(text).toContain('You owe');
    expect(text).toContain('₹200');
    expect(text).toContain('one ₹200 payment settles all of them');
    expect(text).toContain('Chitra');
    expect(text).toContain('Owes you');

    const payBtn = tree.root.find(
      (n) => typeof n.props.testID === 'string' && n.props.testID.startsWith(`person-pay-u:${bilal}`) && !!n.props.onPress,
    );
    await act(async () => {
      payBtn.props.onPress();
    });
    // Bilal has a UPI ID; record directly via "already paid".
    await act(async () => {
      byTestId(tree, 'pay-record-already').props.onPress();
      await new Promise<void>((r) => setTimeout(r, 10));
    });
    const settleCall = spy.mock.calls.find(([url]) => url === '/balances/people/settle')!;
    expect((settleCall[1] as any).body).toMatchObject({
      counterpartyKey: `u:${bilal}`,
      currency: 'INR',
      expectedNetMinor: '-20000',
      paymentMethod: 'UPI',
    });
    expect((settleCall[1] as any).body.amountMinor).toBeUndefined();
    expect(tree.root.findAllByType(TouchableOpacity).length).toBeGreaterThan(0);
  });
});
