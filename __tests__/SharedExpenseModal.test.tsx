import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { SharedExpenseModal } from '../src/components/groups/SharedExpenseModal';
import { ThemeProvider } from '../src/context/ThemeContext';
import { AuthProvider } from '../src/context/AuthContext';
import { ToastProvider } from '../src/context/ToastContext';
import { AlertProvider } from '../src/context/AlertContext';
import { apiClient } from '../src/services/apiClient';
import { GroupCategory, GroupRole } from '../src/api/groupsTypes';
import { queryClient } from '../src/state/queryClient';

describe('SharedExpenseModal (Group & Direct Split)', () => {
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

  it('supports Group equal split preview and Direct with Friend 1-tap presets', async () => {
    const mockGroup = {
      id: 'g1',
      name: 'Goa Trip',
      description: null,
      category: GroupCategory.TRIP,
      currency: 'INR',
      imageUrl: null,
      simplifyDebts: true,
      isArchived: false,
      memberCount: 3,
      membersPreview: [],
      myNetBalanceMinor: '0',
      balanceDirection: 'SETTLED' as const,
      totalSpendingMinor: '0',
      lastActivityAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
      myRole: GroupRole.OWNER,
      inviteCode: null,
      defaultSplitMethod: 'EQUAL' as const,
      members: [
        {
          id: 'm1',
          groupId: 'g1',
          userId: 'u1',
          displayName: 'Vansh',
          username: 'vansh',
          avatarUrl: null,
          isGuest: false,
          guestEmail: null,
          role: GroupRole.OWNER,
          netBalancesByCurrency: [],
          joinedAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'm2',
          groupId: 'g1',
          userId: 'u2',
          displayName: 'Priya Shah',
          username: 'priya',
          avatarUrl: null,
          isGuest: false,
          guestEmail: null,
          role: GroupRole.MEMBER,
          netBalancesByCurrency: [],
          joinedAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'm3',
          groupId: 'g1',
          userId: 'u3',
          displayName: 'Aarav Mehta',
          username: 'aarav',
          avatarUrl: null,
          isGuest: false,
          guestEmail: null,
          role: GroupRole.MEMBER,
          netBalancesByCurrency: [],
          joinedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    };

    jest.spyOn(apiClient, 'request').mockImplementation(async (path: string) => {
      if (path.startsWith('/groups?')) return { groups: [mockGroup] } as any;
      if (path === '/groups/g1') return { group: mockGroup } as any;
      if (path.startsWith('/connections?')) {
        return {
          items: [
            {
              userId: 'u2',
              username: 'priya',
              displayName: 'Priya Shah',
              avatarUrl: null,
              connectedAt: '2026-10-01T00:00:00.000Z',
            },
          ],
          nextCursor: null,
        } as any;
      }
      return {} as any;
    });

    // Seed auth-matched defaultDirectFriend test directly first
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = mount(
        <ThemeProvider>
          <AlertProvider>
            <ToastProvider>
              <AuthProvider>
                <SharedExpenseModal
                  visible={true}
                  onClose={jest.fn()}
                  defaultDirectFriend={{ userId: 'u2', displayName: 'Priya Shah' }}
                />
              </AuthProvider>
            </ToastProvider>
          </AlertProvider>
        </ThemeProvider>,
      );
      await new Promise<void>((r) => setTimeout(r, 30));
    });

    await act(async () => {
      tree.root.findByProps({ testID: 'split-amount-input' }).props.onChangeText('1200');
      tree.root.findByProps({ testID: 'split-title-input' }).props.onChangeText('Dinner');
    });

    const getAllText = () =>
      tree.root
        .findAllByType(Text)
        .map((n) => n.props.children)
        .flat()
        .join(' ')
        .replace(/\s+/g, ' ');

    expect(getAllText()).toContain('Split Expense');
    expect(getAllText()).not.toContain('QUICK SPLIT');
    expect(getAllText()).toContain('600 each');
    expect(getAllText()).toContain('Priya owes you ₹600');
    expect(getAllText()).not.toContain('You (You)');
    expect(getAllText()).not.toContain('Y(');

    // Switch to Percentage method and ensure Split breakdown stays rendered cleanly
    await act(async () => {
      tree.root.findByProps({ testID: 'split-method-PERCENTAGE' }).props.onPress();
    });
    expect(getAllText()).toContain('Split 100%');

    // Only the friend in "Split between": not a split, a loan (or paid for them).
    const posts: any[] = [];
    (apiClient.request as jest.Mock).mockImplementation(async (path: string, opts: any = {}) => {
      if (path === '/shared-expenses' && opts.method === 'POST') {
        posts.push(opts.body);
        return { expense: { id: 'e1', kind: opts.body.kind, payers: [], splits: [] } } as any;
      }
      if (path.startsWith('/shared-expenses/duplicates') || path.includes('duplicate')) return { items: [] } as any;
      if (path.startsWith('/connections?')) {
        return { items: [{ userId: 'u2', username: 'priya', displayName: 'Priya Shah', avatarUrl: null, connectedAt: '2026-10-01T00:00:00.000Z' }], nextCursor: null } as any;
      }
      return {} as any;
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'split-between-toggle' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'split-participant-me' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'split-one-way' }).length).toBeGreaterThan(0);
    expect(getAllText()).toContain('You lent Priya money');
    expect(getAllText()).toContain('You lent Priya ₹1,200');
    expect(getAllText()).not.toContain('600 each');

    await act(async () => {
      tree.root.findByProps({ testID: 'split-one-way-PAYMENT' }).props.onPress();
    });
    expect(getAllText()).toContain('You paid Priya');
    expect(getAllText()).toContain("Priya doesn't owe you anything");
    expect(getAllText()).toContain('Paid to Priya · nothing owed back');
    expect(getAllText()).toContain('Save Expense');

    await act(async () => {
      tree.root.findByProps({ testID: 'split-one-way-LENT' }).props.onPress();
    });
    await act(async () => {
      await tree.root.findByProps({ testID: 'split-save-btn' }).props.onPress();
    });
    const created = posts.find((b) => b.kind);
    expect(created).toMatchObject({ kind: 'MONEY_GIVEN' });
  });
});
