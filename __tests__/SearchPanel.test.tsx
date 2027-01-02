import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';
import { SearchPanel } from '../src/components/home/SearchPanel';
import { transactionsApi } from '../src/api/transactions';

jest.mock('../src/hooks/useGroupsQueries', () => ({
  useConnections: () => ({
    data: { items: [{ userId: 'u1', displayName: 'Rohan Mehta', username: 'rohan', avatarUrl: null }] },
  }),
  usePeopleBalances: () => ({ data: { people: [] } }),
  useGroupsList: () => ({ data: { groups: [{ id: 'g1', name: 'Road Trip', category: 'TRIP', memberCount: 3 }] } }),
}));

const tx = (id: string, merchant: string, amount: number) => ({
  id, type: 'EXPENSE', amount, amountMinor: String(amount * 100), merchant, category: 'Shopping', incurredAt: '2026-12-27T10:00:00.000Z',
});

describe('SearchPanel', () => {
  let tree: renderer.ReactTestRenderer;
  const on = { close: jest.fn(), tx: jest.fn(), group: jest.fn(), person: jest.fn() };
  const textOf = () => tree.root.findAllByType(Text).map((n) => [n.props.children].flat(9).filter((c) => typeof c !== 'object').join('')).join('|');
  const type = async (value: string) => {
    await act(async () => tree.root.findByType(TextInput).props.onChangeText(value));
    await act(async () => { jest.advanceTimersByTime(300); });
  };
  const press = async (label: string) => {
    const hit = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityRole === 'button'
      && n.findAllByType(Text).some((t) => [t.props.children].flat(9).join('').includes(label))).pop()!;
    await act(async () => { hit.props.onPress(); jest.advanceTimersByTime(400); });
  };

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    await act(async () => {
      tree = renderer.create(
        <SearchPanel isDark={false} userId="me" accounts={[]} categories={['Shopping']} actions={[]} onClose={on.close}
          onOpenTransaction={on.tx} onOpenAccount={jest.fn()} onOpenGroup={on.group} onOpenPerson={on.person} onSeeAll={jest.fn()} />,
      );
    });
  });
  afterEach(async () => {
    await act(async () => tree.unmount());
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('finds an amount by value as well as by text, and opens the transaction', async () => {
    const shoes = tx('t1', 'Asian shoes', 1349);
    const api = jest.spyOn(transactionsApi, 'getTransactions').mockResolvedValue({ items: [shoes], hasMore: false } as any);
    await type('1,349');
    expect(api).toHaveBeenCalledWith(expect.objectContaining({ minAmountMinor: '134900', maxAmountMinor: '134900' }));
    expect(textOf()).toContain('1 transaction');
    await press('Asian shoes');
    expect(on.close).toHaveBeenCalled();
    expect(on.tx).toHaveBeenCalledWith(shoes);
  });

  it('finds people and groups', async () => {
    jest.spyOn(transactionsApi, 'getTransactions').mockResolvedValue({ items: [], hasMore: false } as any);
    await type('roh');
    await press('@rohan');
    expect(on.person).toHaveBeenCalledWith('u1');
    await type('trip');
    await press('Group');
    expect(on.group).toHaveBeenCalledWith('g1');
  });

  it('ignores a slow answer for older words, and can retry after a failure', async () => {
    let finishOld: (v: any) => void = () => {};
    const api = jest.spyOn(transactionsApi, 'getTransactions')
      .mockImplementationOnce(() => new Promise((r) => { finishOld = r; }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ items: [tx('t2', 'New shop', 5)], hasMore: false } as any);
    await type('old');
    await type('new');
    await act(async () => finishOld({ items: [tx('t0', 'Old shop', 5)], hasMore: false }));
    expect(textOf()).not.toContain('Old shop');
    await press('Try again');
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(api).toHaveBeenCalledTimes(3);
    expect(textOf()).toContain('1 transaction');
  });
});
