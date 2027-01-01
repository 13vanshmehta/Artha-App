/**
 * "Paid for someone" / "money given" sheet: what it sends to the backend.
 */
import React from 'react';
import { Text, TextInput } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { apiClient } from '../src/services/apiClient';
import { PaidForSheet, PaidForContext } from '../src/components/groups/PaidForSheet';
import { ThemeProvider } from '../src/context/ThemeContext';
import { ToastProvider } from '../src/context/ToastContext';
import { AlertProvider } from '../src/context/AlertContext';
import { queryClient } from '../src/state/queryClient';

jest.mock('../src/context/AuthContext', () => {
  const actual = jest.requireActual('../src/context/AuthContext');
  return {
    ...actual,
    useAuth: () => ({ user: { id: 'me', displayName: 'Vansh' } }),
  };
});

const wrap = (node: React.ReactNode) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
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
    .map((n) => (Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')))
    .join(' ');

const press = async (tree: renderer.ReactTestRenderer, id: string) => {
  const node = tree.root.find((n) => n.props.testID === id && typeof n.props.onPress === 'function');
  await act(async () => {
    node.props.onPress();
  });
};

const type = async (tree: renderer.ReactTestRenderer, id: string, value: string) => {
  const node = tree.root.find((n) => n.type === TextInput && n.props.testID === id);
  await act(async () => {
    node.props.onChangeText(value);
  });
};

const cashAccount = {
  id: 'acc-cash',
  name: 'Cash',
  type: 'CASH',
  isDefault: true,
  currency: 'INR',
  currentBalanceMinor: '100000',
  paymentMethods: { default: 'CASH', allowed: ['CASH'] },
};

function mockBackend() {
  const posts: any[] = [];
  jest.spyOn(apiClient, 'request').mockImplementation(async (url: string, opts: any = {}) => {
    if (url.startsWith('/accounts')) return { items: [cashAccount], accounts: [cashAccount] } as any;
    if (url === '/shared-expenses' && opts.method === 'POST') {
      posts.push(opts.body);
      return { expense: { id: 'exp-1', kind: opts.body.kind, payers: [], splits: [] } } as any;
    }
    return {} as any;
  });
  return posts;
}

const mounted: renderer.ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    while (mounted.length) mounted.pop()!.unmount();
  });
  jest.restoreAllMocks();
  queryClient.clear?.();
});

const mount = async (context: PaidForContext, onAskToPay = jest.fn(), onClose = jest.fn()) => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(wrap(<PaidForSheet visible context={context} onClose={onClose} onAskToPay={onAskToPay} />));
  });
  mounted.push(tree);
  return tree;
};

const rahul = { memberId: 'u-rahul', userId: 'u-rahul', displayName: 'Rahul' };
const priya = { memberId: 'u-priya', userId: 'u-priya', displayName: 'Priya' };

describe('PaidForSheet', () => {
  it('friend: "I paid for them" sends PAID_FOR with me as payer and the friend owing it all', async () => {
    const posts = mockBackend();
    const onAsk = jest.fn();
    const tree = await mount({ friendUserId: 'u-rahul', currency: 'INR', people: [rahul] }, onAsk);
    await type(tree, 'paidfor-amount', '500');
    await type(tree, 'paidfor-title', 'Movie ticket');
    await press(tree, 'paidfor-category-Shopping');
    await press(tree, 'paidfor-save');

    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      context: 'DIRECT',
      kind: 'PAID_FOR',
      counterpartyUserId: 'u-rahul',
      title: 'Movie ticket',
      totalAmountMinor: '50000',
      categoryKey: 'Shopping',
      splitMethod: 'EQUAL',
      payers: [{ userId: 'me', paidAmountMinor: '50000' }],
      participants: [{ userId: 'u-rahul' }],
      myPayment: { record: true, accountId: 'acc-cash', paymentMethod: 'CASH' },
    });
    expect(textOf(tree)).toContain('Rahul now owes you ₹500');

    await press(tree, 'paidfor-ask-u-rahul');
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u-rahul' }), '50000');
  });

  it('friend: "They gave me money" sends MONEY_GIVEN with the friend as payer and asks where it landed', async () => {
    const posts = mockBackend();
    const onClose = jest.fn();
    const tree = await mount({ friendUserId: 'u-rahul', currency: 'INR', people: [rahul] }, jest.fn(), onClose);
    await press(tree, 'paidfor-mode-THEY_GAVE');
    expect(textOf(tree)).toContain('Received into');
    await type(tree, 'paidfor-amount', '200');
    await press(tree, 'paidfor-save');

    expect(posts[0]).toMatchObject({
      kind: 'MONEY_GIVEN',
      title: 'Money received',
      payers: [{ userId: 'u-rahul', paidAmountMinor: '20000' }],
      participants: [{ userId: 'me' }],
      myPayment: { record: true, accountId: 'acc-cash' },
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('friend: "They paid for me" records no account movement yet', async () => {
    const posts = mockBackend();
    const tree = await mount({ friendUserId: 'u-rahul', currency: 'INR', people: [rahul] });
    await press(tree, 'paidfor-mode-THEY_PAID_FOR');
    expect(textOf(tree)).toContain('Nothing goes into your tracker yet');
    await type(tree, 'paidfor-amount', '150');
    await press(tree, 'paidfor-save');
    expect(posts[0].kind).toBe('PAID_FOR');
    expect(posts[0].payers).toEqual([{ userId: 'u-rahul', paidAmountMinor: '15000' }]);
    expect(posts[0].myPayment).toBeUndefined();
  });

  it('group: I can pay for several members at once; saving needs someone picked', async () => {
    const posts = mockBackend();
    const tree = await mount({ groupId: 'g1', label: 'Goa', currency: 'INR', people: [rahul, priya] });
    await type(tree, 'paidfor-amount', '600');
    await press(tree, 'paidfor-save');
    expect(posts).toHaveLength(0);

    await press(tree, 'paidfor-person-u-rahul');
    await press(tree, 'paidfor-person-u-priya');
    await press(tree, 'paidfor-save');
    expect(posts[0]).toMatchObject({
      context: 'GROUP',
      groupId: 'g1',
      kind: 'PAID_FOR',
      participants: [{ userId: 'u-rahul' }, { userId: 'u-priya' }],
    });
    expect(textOf(tree)).toContain('Each of them now owes you about ₹300');
  });
});
