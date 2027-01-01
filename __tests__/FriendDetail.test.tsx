/**
 * Friend screen: one clear balance sentence, the action that fits it, and
 * every other action visible at once (no sideways scrolling).
 */
import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FriendDetailModal } from '../src/components/groups/FriendDetailModal';
import { sharedExpensesApi } from '../src/api/sharedExpenses';
import { balancesAndSettlementsApi } from '../src/api/balancesAndSettlements';
import { groupsApi } from '../src/api/groups';
import { ThemeProvider } from '../src/context/ThemeContext';
import { ToastProvider } from '../src/context/ToastContext';
import { AlertProvider } from '../src/context/AlertContext';

jest.mock('../src/context/AuthContext', () => {
  const actual = jest.requireActual('../src/context/AuthContext');
  return { ...actual, useAuth: () => ({ user: { id: 'me', displayName: 'Vansh' } }) };
});

const mockFriend: { current: any } = { current: null };
const mockGroups: { current: any[] } = { current: [] };
jest.mock('../src/hooks/useGroupsQueries', () => {
  const actual = jest.requireActual('../src/hooks/useGroupsQueries');
  return {
    ...actual,
    useFriendDetail: () => ({ data: mockFriend.current, isLoading: false, isError: false, error: null, refetch: jest.fn() }),
    useGroupsList: () => ({ data: { groups: mockGroups.current } }),
  };
});

const friendOwingMe = (netMinor: string, direction: 'YOU_ARE_OWED' | 'YOU_OWE' | 'SETTLED') => ({
  user: {
    id: 'u-vimal',
    displayName: 'Vimal Mehta',
    username: 'vimal_mehta',
    avatarUrl: null,
    connectionStatus: 'CONNECTED',
    mutualGroupsCount: 0,
    shareUrl: '',
    qrPayload: '',
  },
  directBalancesByCurrency: direction === 'SETTLED' ? [] : [{ currency: 'INR', netMinor, direction }],
  groupBalances: [],
  netAcrossAllByCurrency: direction === 'SETTLED' ? [] : [{ currency: 'INR', netMinor, direction }],
});

const wrap = (node: React.ReactNode) => (
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <ThemeProvider>
      <AlertProvider>
        <ToastProvider>{node}</ToastProvider>
      </AlertProvider>
    </ThemeProvider>
  </SafeAreaProvider>
);

const textOf = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map((n) => [n.props.children].flat().join(''))
    .join(' ');

const mounted: renderer.ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    while (mounted.length) mounted.pop()!.unmount();
  });
  jest.restoreAllMocks();
});

async function mount(props: Partial<React.ComponentProps<typeof FriendDetailModal>> = {}) {
  jest.spyOn(sharedExpensesApi, 'listFriendExpenses').mockResolvedValue({ items: [], nextCursor: null } as any);
  jest.spyOn(balancesAndSettlementsApi, 'listSettlements').mockResolvedValue({ items: [], nextCursor: null } as any);
  const handlers = {
    onClose: jest.fn(),
    onAddDirectExpense: jest.fn(),
    onSettleUp: jest.fn(),
    onOpenExpense: jest.fn(),
    onOpenGroup: jest.fn(),
    onOpenSettlement: jest.fn(),
    onOpenProfile: jest.fn(),
    onOpenChat: jest.fn(),
  };
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(wrap(<FriendDetailModal visible userId="u-vimal" {...handlers} {...props} />));
  });
  mounted.push(tree);
  return { tree, handlers };
}

const press = async (tree: renderer.ReactTestRenderer, id: string) => {
  const node = tree.root.find((n) => n.props.testID === id && typeof n.props.onPress === 'function');
  await act(async () => {
    node.props.onPress();
  });
};

describe('Friend screen', () => {
  it('says who owes whom once, shows where it is from, and keeps every action visible', async () => {
    mockFriend.current = friendOwingMe('50000', 'YOU_ARE_OWED');
    const { tree, handlers } = await mount();
    const text = textOf(tree);
    expect(text).toContain('Owes you');
    expect(text).toContain('₹500');
    expect(text).toContain('From direct expenses');
    expect(text).not.toContain("Overall, you'll get back");
    expect(text).not.toContain('No shared groups yet');
    // Remind shows under the balance because they owe me.
    expect(text).toContain('Send a reminder');
    expect(tree.root.findAll((n) => n.props.testID === 'friend-remind').length).toBeGreaterThan(0);
    expect(tree.root.findAll((n) => n.props.testID === 'friend-add-to-group').length).toBeGreaterThan(0);

    for (const id of ['friend-primary-action', 'friend-message', 'friend-action-settle']) {
      expect(tree.root.findAll((n) => n.props.testID === id).length).toBeGreaterThan(0);
    }

    await press(tree, 'friend-primary-action');
    expect(handlers.onAddDirectExpense).toHaveBeenCalledWith({ userId: 'u-vimal', displayName: 'Vimal Mehta' });

    await press(tree, 'friend-action-settle');
    expect(handlers.onSettleUp).toHaveBeenCalledWith({ toUserId: 'u-vimal', amountMinor: '50000', currency: 'INR' });

    await press(tree, 'friend-message');
    expect(handlers.onOpenChat).toHaveBeenCalledWith('u-vimal');

  });

  it('when I owe, the number says so in red wording and there is no reminder', async () => {
    mockFriend.current = friendOwingMe('-20000', 'YOU_OWE');
    const { tree } = await mount();
    expect(textOf(tree)).toContain('You owe');
    expect(textOf(tree)).toContain('₹200');
    expect(tree.root.findAll((n) => n.props.testID === 'friend-remind').length).toBe(0);
  });

  it('adds the friend to a group they are not in yet', async () => {
    mockFriend.current = { ...friendOwingMe('0', 'SETTLED'), groupBalances: [{ groupId: 'g-shared', groupName: 'Flat', groupCategory: 'HOME', balancesByCurrency: [] }] };
    mockGroups.current = [
      { id: 'g-shared', name: 'Flat', isArchived: false, memberCount: 3, imageUrl: null, membersPreview: [] },
      { id: 'g-goa', name: 'Goa Trip', isArchived: false, memberCount: 4, imageUrl: null, membersPreview: [] },
    ];
    const addMember = jest.spyOn(groupsApi, 'addMember').mockResolvedValue({} as any);
    const { tree } = await mount();
    await press(tree, 'friend-add-to-group');
    expect(textOf(tree)).toContain('Goa Trip');
    expect(tree.root.findAll((n) => n.props.testID === 'friend-add-to-group-g-shared').length).toBe(0);
    await press(tree, 'friend-add-to-group-g-goa');
    expect(addMember).toHaveBeenCalledWith('g-goa', { userId: 'u-vimal' });
    mockGroups.current = [];
  });

  it('when settled, it says Settled and no source line', async () => {
    mockFriend.current = friendOwingMe('0', 'SETTLED');
    const { tree } = await mount();
    expect(textOf(tree)).toContain('Settled');
    expect(textOf(tree)).not.toContain('From direct expenses');
  });
});
