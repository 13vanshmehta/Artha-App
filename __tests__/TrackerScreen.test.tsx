import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';
import { TrackerScreen } from '../src/screens/TrackerScreen';
import { transactionsApi } from '../src/api/transactions';
import { analyticsApi } from '../src/api/analytics';
import { homeApi } from '../src/api/home';
import { TransactionType } from '../src/api/types';

// The screen reads the signed-in user (join date bounds the calendar). The
// object must be stable across renders, as it is in the real AuthProvider.
jest.mock('../src/context/AuthContext', () => {
  const auth = { user: { id: 'usr_test', displayName: 'Test User' } };
  return { ...jest.requireActual('../src/context/AuthContext'), useAuth: () => auth };
});

/** The PE Tracker shows one selected day (today by default) plus month totals. */
describe('TrackerScreen Component', () => {
  const today = new Date();
  const at = (h: number, m = 0) => {
    const d = new Date(today);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const tx = (id: string, merchant: string, amount: number, type = TransactionType.EXPENSE, category = 'Food & Dining') => ({
    id,
    clientTransactionId: `client-${id}`,
    type,
    amount,
    category,
    merchant,
    accountId: 'acc-1',
    accountName: 'HDFC Savings',
    paymentMethod: 'UPI',
    incurredAt: at(10),
    createdAt: at(10),
  });

  const textOf = (r: ReactTestRenderer.ReactTestRenderer) =>
    r.root
      .findAllByType(Text)
      .map((n) => n.props.children)
      .flat()
      .join(' ');

  const render = async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(<TrackerScreen />);
    });
    await act(async () => {
      await Promise.resolve();
    });
    return renderer;
  };

  let getTransactions: jest.SpyInstance;
  beforeEach(() => {
    jest.clearAllMocks();
    getTransactions = jest.spyOn(transactionsApi, 'getTransactions').mockResolvedValue({
      items: [
        tx('tx-1', 'Starbucks Coffee', 450),
        tx('tx-2', 'Swiggy', 790),
        tx('tx-3', 'Uber Trip', 320, TransactionType.EXPENSE, 'Transport'),
      ],
      nextCursor: null,
    } as any);
    jest.spyOn(analyticsApi, 'getSummary').mockResolvedValue({ netSpending: 12500, income: 50000 } as any);
    jest.spyOn(homeApi, 'getHomeData').mockResolvedValue({
      accountSummary: { totalBalance: 162487, accountCount: 4, accounts: [] },
      spendGoal: null,
    } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders the selected day in the header without a hardcoded month', async () => {
    const renderer = await render();
    const allText = textOf(renderer);
    expect(allText).toContain('PE Tracker');
    expect(allText).toMatch(/\b20\d\d\b/);
  });

  it("loads today's transactions with the day total and the month's totals", async () => {
    const renderer = await render();
    const allText = textOf(renderer);

    expect(getTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ startDate: expect.any(String), endDate: expect.any(String) }),
    );
    expect(allText).toContain('Starbucks Coffee');
    expect(allText).toContain('Uber Trip');
    expect(allText).toContain('1,560 spent'); // 450 + 790 + 320
    expect(allText).toContain('12,500'); // month spending from analytics
    expect(allText).toContain('50,000'); // month income
  });

  it("filters the day's transactions by the search box", async () => {
    jest.useFakeTimers();
    const renderer = await render();

    const searchInput = renderer.root.findByType(TextInput);
    await act(async () => {
      searchInput.props.onChangeText('Starbucks');
    });
    await act(async () => {
      jest.advanceTimersByTime(400);
    });

    const allText = textOf(renderer);
    expect(allText).toContain('Starbucks Coffee');
    expect(allText).not.toContain('Uber Trip');
    jest.useRealTimers();
  });

  it('shows all transactions for the day without a five-item cap', async () => {
    getTransactions.mockResolvedValue({
      items: Array.from({ length: 7 }, (_, i) => tx(`tx-${i}`, `Shop ${i}`, 100)),
      nextCursor: null,
    } as any);
    const renderer = await render();
    const allText = textOf(renderer);
    for (let i = 0; i < 7; i++) {
      expect(allText).toContain(`Shop ${i}`);
    }
    expect(allText).not.toContain('View All Transactions');
  });
});
