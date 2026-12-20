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
import { GroupsTabSkeleton } from '../src/components/common/Skeleton';
import { FriendsAndConnectionsModal } from '../src/components/groups/SocialScreens';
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
  let mountedTrees: renderer.ReactTestRenderer[] = [];
  const mount = (el: React.ReactElement) => {
    const t = renderer.create(el);
    mountedTrees.push(t);
    return t;
  };

  beforeEach(() => {
    mountedTrees = [];
    queryClient.clear();
  });

  afterEach(async () => {
    for (const t of mountedTrees) {
      await act(async () => {
        t.unmount();
      });
    }
    mountedTrees = [];
    queryClient.clear();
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
      tree = mount(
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

  it('shows full-page GroupsTabSkeleton on cold start instead of flashing ₹0', async () => {
    let resolveGroups!: (val: any) => void;
    const groupsPromise = new Promise((resolve) => {
      resolveGroups = resolve;
    });
    let resolvePeople!: (val: any) => void;
    const peoplePromise = new Promise((resolve) => {
      resolvePeople = resolve;
    });
    jest.spyOn(apiClient, 'request').mockImplementation(async (path: string) => {
      if (path.startsWith('/groups?includeArchived') || path === '/groups') {
        return groupsPromise as any;
      }
      if (path === '/balances/people') {
        return peoplePromise as any;
      }
      if (path === '/balances') {
        return { byCurrency: [], friendBalances: [] } as any;
      }
      if (path === '/connections/requests/incoming' || path === '/connections/requests/outgoing') {
        return { items: [] } as any;
      }
      if (path === '/invitations') {
        return { incoming: [], sent: [] } as any;
      }
      return {} as any;
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = mount(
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
      await new Promise<void>((r) => setTimeout(r, 10));
    });

    expect(tree.root.findAllByProps({ testID: 'groups-tab-skeleton' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-people' }).length).toBeGreaterThan(0);
    const loadingText = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children)
      .flat()
      .join(' ');
    expect(loadingText).not.toContain('₹0');

    await act(async () => {
      resolvePeople({ people: [], totalsByCurrency: [] });
      resolveGroups({
        groups: [
          {
            id: 'g2',
            name: 'Flatmates',
            description: null,
            category: GroupCategory.HOME,
            currency: 'INR',
            imageUrl: null,
            simplifyDebts: true,
            isArchived: false,
            memberCount: 2,
            membersPreview: [],
            myNetBalanceMinor: '0',
            balanceDirection: 'SETTLED',
            totalSpendingMinor: '0',
            lastActivityAt: null,
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-05T00:00:00.000Z',
          },
        ],
      });
      await new Promise<void>((r) => setTimeout(r, 30));
    });

    expect(tree.root.findAllByProps({ testID: 'groups-tab-skeleton' })).toHaveLength(0);
    const loadedText = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children)
      .flat()
      .join(' ');
    expect(loadedText).toContain('Flatmates');
  });

  it('dynamically adapts GroupsTabSkeleton sections from query cache and props', async () => {
    queryClient.setQueryData(['groups', 'active'], {
      groups: [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }, { id: 'g4' }, { id: 'g5' }],
    });
    queryClient.setQueryData(['peopleBalances'], {
      people: [
        { balancesByCurrency: [{ currency: 'INR', netMinor: '50000' }], breakdown: [] },
        { balancesByCurrency: [{ currency: 'INR', netMinor: '-20000' }], breakdown: [] },
        { balancesByCurrency: [{ currency: 'INR', netMinor: '0' }], breakdown: [] },
      ],
      totalsByCurrency: [
        { currency: 'INR', youAreOwedMinor: '50000', youOweMinor: '20000' },
      ],
    });
    queryClient.setQueryData(['invitations'], { incoming: [{ id: 'inv-1' }] });
    queryClient.setQueryData(['connectionRequests'], { incoming: [{ id: 'req-1' }] });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = mount(
        <ThemeProvider>
          <GroupsTabSkeleton embedded />
        </ThemeProvider>,
      );
    });

    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-split-bar' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-hero-footer' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-invites-banner' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-friends-badge' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-people-pager' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-people-dots' }).length).toBeGreaterThan(0);
    // 5 cached active groups -> rows 0..4 rendered, row 5 absent
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-row-4' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-row-5' })).toHaveLength(0);

    // Explicit props for empty/settled state hide People, pager, split bar, footer, and show empty card
    await act(async () => {
      tree.update(
        <ThemeProvider>
          <GroupsTabSkeleton
            embedded
            groupCount={0}
            peopleCount={0}
            showInvitesBanner={false}
            showSplitBar={false}
            showHeroFooter={false}
            showFriendsBadge={false}
          />
        </ThemeProvider>,
      );
    });

    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-empty-card' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-people' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-invites-banner' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-friends-badge' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-split-bar' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'groups-skeleton-hero-footer' })).toHaveLength(0);
  });

  it('renders FriendsAndConnectionsModal with real balances, radial FAB actions, filters, and sort', async () => {
    const onOpenRequests = jest.fn();
    const onOpenDiscover = jest.fn();
    const onOpenQrScanner = jest.fn();

    jest.spyOn(apiClient, 'request').mockImplementation(async (path: string) => {
      if (path.startsWith('/connections?')) {
        return {
          items: [
            {
              userId: 'u-priya',
              username: 'priya',
              displayName: 'Priya Shah',
              avatarUrl: null,
              connectedAt: '2026-08-12T00:00:00.000Z',
            },
            {
              userId: 'u-aarav',
              username: 'aarav',
              displayName: 'Aarav Mehta',
              avatarUrl: null,
              connectedAt: '2026-09-01T00:00:00.000Z',
            },
            {
              userId: 'u-kabir',
              username: 'kabir',
              displayName: 'Kabir Patel',
              avatarUrl: null,
              connectedAt: '2026-10-05T00:00:00.000Z',
            },
          ],
          nextCursor: null,
        } as any;
      }
      if (path === '/balances/people') {
        return {
          people: [
            {
              counterpartyKey: 'u:u-priya',
              userId: 'u-priya',
              guestIdentityId: null,
              isGuest: false,
              displayName: 'Priya Shah',
              username: 'priya',
              avatarUrl: null,
              upiId: null,
              balancesByCurrency: [{ currency: 'INR', netMinor: '125000', direction: 'YOU_ARE_OWED' }],
              breakdown: [
                {
                  contextType: 'GROUP',
                  groupId: 'g1',
                  groupName: 'Goa Trip',
                  currency: 'INR',
                  netMinor: '125000',
                  direction: 'YOU_ARE_OWED',
                },
              ],
              offsetsAvailable: false,
            },
            {
              counterpartyKey: 'u:u-aarav',
              userId: 'u-aarav',
              guestIdentityId: null,
              isGuest: false,
              displayName: 'Aarav Mehta',
              username: 'aarav',
              avatarUrl: null,
              upiId: 'aarav@upi',
              balancesByCurrency: [{ currency: 'INR', netMinor: '-40000', direction: 'YOU_OWE' }],
              breakdown: [
                {
                  contextType: 'DIRECT',
                  groupId: null,
                  groupName: null,
                  currency: 'INR',
                  netMinor: '-40000',
                  direction: 'YOU_OWE',
                },
              ],
              offsetsAvailable: false,
            },
          ],
          totalsByCurrency: [],
        } as any;
      }
      if (path === '/connections/requests/incoming') {
        return {
          items: [
            {
              id: 'req-1',
              fromUser: { id: 'u-neha', username: 'neha', displayName: 'Neha Joshi', avatarUrl: null },
              toUser: { id: 'u-me', username: 'vansh', displayName: 'Vansh', avatarUrl: null },
              status: 'PENDING',
              createdAt: '2026-12-19T00:00:00.000Z',
            },
          ],
        } as any;
      }
      if (path === '/connections/requests/outgoing') {
        return { items: [] } as any;
      }
      if (path === '/users/me/privacy') {
        return {
          profile: {
            id: 'u-me',
            username: 'vansh',
            displayName: 'Vansh',
            avatarUrl: null,
            shareUrl: 'artha://u/vansh',
            qrPayload: 'artha://u/vansh',
          },
          preferences: {},
        } as any;
      }
      return {} as any;
    });

    const onSelectFriend = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = mount(
        <ThemeProvider>
          <AlertProvider>
            <ToastProvider>
              <AuthProvider>
                <FriendsAndConnectionsModal
                  visible={true}
                  onClose={jest.fn()}
                  onOpenDiscover={onOpenDiscover}
                  onOpenQrScanner={onOpenQrScanner}
                  onOpenRequests={onOpenRequests}
                  onSelectFriend={onSelectFriend}
                />
              </AuthProvider>
            </ToastProvider>
          </AlertProvider>
        </ThemeProvider>,
      );
      await new Promise<void>((r) => setTimeout(r, 40));
    });

    const text = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children)
      .flat()
      .join(' ');
    expect(text).toContain('YOUR CIRCLE');
    expect(text).toContain('1,250');
    expect(text).toContain('400');
    expect(text).toContain('Goa Trip');
    expect(text).toContain('Direct splits');
    expect(tree.root.findAllByProps({ testID: 'friends-pending-spotlight' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'friends-action-contacts' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'friends-action-qr' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'friends-actions-fab' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'friends-requests-badge' }).length).toBeGreaterThan(0);

    // Filter to Owes you -> only Priya visible
    await act(async () => {
      tree.root.findByProps({ testID: 'friends-filter-OWES_YOU' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'friend-row-u-priya' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'friend-row-u-aarav' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'friend-row-u-kabir' })).toHaveLength(0);

    // Tapping bottom-right FAB fans out Requests, Contacts, and Scan QR in a circular arc
    await act(async () => {
      tree.root.findByProps({ testID: 'friends-actions-fab' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'friends-fab-requests' }).props.onPress();
    });
    expect(onOpenRequests).toHaveBeenCalledTimes(1);

    await act(async () => {
      tree.root.findByProps({ testID: 'friends-actions-fab' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'friends-fab-contacts' }).props.onPress();
    });
    expect(onOpenDiscover).toHaveBeenCalledTimes(1);

    await act(async () => {
      tree.root.findByProps({ testID: 'friends-actions-fab' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'friends-fab-qr' }).props.onPress();
    });
    expect(onOpenQrScanner).toHaveBeenCalledTimes(1);
  });

  it('shows FriendsScreenSkeleton while Friends connections load', async () => {
    const neverResolving = new Promise(() => {});
    jest.spyOn(apiClient, 'request').mockImplementation(async (path: string) => {
      if (path.startsWith('/connections?')) return neverResolving as any;
      if (path === '/balances/people') return neverResolving as any;
      if (path === '/connections/requests/incoming' || path === '/connections/requests/outgoing') {
        return { items: [] } as any;
      }
      return {} as any;
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = mount(
        <ThemeProvider>
          <AlertProvider>
            <ToastProvider>
              <AuthProvider>
                <FriendsAndConnectionsModal
                  visible={true}
                  onClose={jest.fn()}
                  onOpenDiscover={jest.fn()}
                  onOpenQrScanner={jest.fn()}
                  onOpenRequests={jest.fn()}
                  onSelectFriend={jest.fn()}
                />
              </AuthProvider>
            </ToastProvider>
          </AlertProvider>
        </ThemeProvider>,
      );
      await new Promise<void>((r) => setTimeout(r, 10));
    });

    expect(tree.root.findAllByProps({ testID: 'friends-screen-skeleton' }).length).toBeGreaterThan(0);
  });
});
