import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { parseArthaLink } from '../src/navigation/deepLinks';
import { apiClient } from '../src/services/apiClient';
import { groupsApi } from '../src/api/groups';
import { socialApi } from '../src/api/social';
import { sharedExpensesApi } from '../src/api/sharedExpenses';
import { balancesAndSettlementsApi } from '../src/api/balancesAndSettlements';
import { GroupCategory, SplitMethod } from '../src/api/groupsTypes';
import { GroupsScreen } from '../src/screens/GroupsScreen';
import { ThemeProvider } from '../src/context/ThemeContext';
import { AuthProvider } from '../src/context/AuthContext';
import { ToastProvider } from '../src/context/ToastContext';
import { AlertProvider } from '../src/context/AlertContext';
import { queryClient } from '../src/state/queryClient';

describe('Release 2 Deep Links', () => {
  it('parses group, userProfile, groupInvite, and sharedExpense links', () => {
    expect(parseArthaLink('artha://groups/grp-123')).toEqual({
      kind: 'group',
      groupId: 'grp-123',
    });
    expect(parseArthaLink('artha://u/vansh_m')).toEqual({
      kind: 'userProfile',
      username: 'vansh_m',
    });
    expect(parseArthaLink('artha://invite/tok-999')).toEqual({
      kind: 'groupInvite',
      token: 'tok-999',
    });
    expect(parseArthaLink('artha://shared-expense/exp-456')).toEqual({
      kind: 'sharedExpense',
      expenseId: 'exp-456',
    });
  });
});

describe('Release 2 API Services', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('calls groups, social, sharedExpenses, and settlements endpoints via apiClient.request', async () => {
    const reqSpy = jest.spyOn(apiClient, 'request').mockResolvedValue({
      groups: [],
      items: [],
      group: { id: 'g1' },
      expense: { id: 'e1' },
      settlement: { id: 's1' },
      request: { id: 'r1' },
    } as any);

    await groupsApi.listGroups();
    expect(reqSpy).toHaveBeenCalledWith('/groups', { method: 'GET' });

    await socialApi.sendConnectionRequest('u2');
    expect(reqSpy).toHaveBeenCalledWith('/connections/requests', {
      method: 'POST',
      body: { recipientId: 'u2' },
    });

    await sharedExpensesApi.createExpense({
      clientRequestId: 'cid-1',
      groupId: 'g1',
      title: 'Cab',
      totalAmountMinor: '50000',
      currency: 'INR',
      category: 'Transport',
      occurredAt: '2026-12-05T10:00:00.000Z',
      payers: [{ memberId: 'm1', paidAmountMinor: '50000' }],
      splitMethod: SplitMethod.EQUAL,
      splits: [
        { memberId: 'm1', owedAmountMinor: '25000' },
        { memberId: 'm2', owedAmountMinor: '25000' },
      ],
    });
    expect(reqSpy).toHaveBeenCalledWith(
      '/shared-expenses',
      expect.objectContaining({ method: 'POST' }),
    );

    await balancesAndSettlementsApi.createSettlement({
      clientRequestId: 'cid-2',
      fromUserId: 'u1',
      toUserId: 'u2',
      amountMinor: '25000',
      currency: 'INR',
      settledAt: '2026-12-05T12:00:00.000Z',
      paymentMethod: 'UPI',
    });
    expect(reqSpy).toHaveBeenCalledWith(
      '/settlements',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});

describe('GroupsScreen Component', () => {
  beforeEach(() => {
    queryClient.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders Groups Home with real backend groups and overall balances', async () => {
    jest.spyOn(apiClient, 'request').mockImplementation(async (path: string) => {
      if (path.startsWith('/groups?includeArchived') || path === '/groups') {
        return {
          groups: [
            {
              id: 'g1',
              name: 'Goa Trip',
              description: null,
              category: GroupCategory.TRIP,
              currency: 'INR',
              imageUrl: null,
              simplifyDebts: true,
              isArchived: false,
              memberCount: 3,
              membersPreview: [
                { id: 'm1', userId: 'u1', displayName: 'Vansh', avatarUrl: null, isGuest: false },
              ],
              myNetBalanceMinor: '150000',
              balanceDirection: 'YOU_ARE_OWED',
              totalSpendingMinor: '450000',
              lastActivityAt: null,
              createdAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-05T00:00:00.000Z',
            },
          ],
        } as any;
      }
      if (path === '/balances') {
        return {
          byCurrency: [
            {
              currency: 'INR',
              netMinor: '150000',
              youOweMinor: '0',
              youAreOwedMinor: '150000',
            },
          ],
          friendBalances: [],
        } as any;
      }
      if (path === '/connections/requests/incoming' || path === '/connections/requests/outgoing') {
        return { items: [] } as any;
      }
      if (path === '/invitations') {
        return { incoming: [], sent: [] } as any;
      }
      if (path.startsWith('/activity')) {
        return { items: [], unreadCount: 0, nextCursor: null } as any;
      }
      return {} as any;
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <AlertProvider>
            <ToastProvider>
              <AuthProvider>
                <GroupsScreen />
              </AuthProvider>
            </ToastProvider>
          </AlertProvider>
        </ThemeProvider>,
      );
      await new Promise<void>((r) => setTimeout(r, 50));
    });

    const allText = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children)
      .flat()
      .join(' ');
    expect(allText).toContain('Goa Trip');
    expect(allText).toContain("You'll get back");
    expect(allText).toContain('1,500');
  });
});
