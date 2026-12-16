import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';
import { HistoryScreen } from '../src/screens/HistoryScreen';
import { transactionsApi } from '../src/api/transactions';
import { analyticsApi } from '../src/api/analytics';
import { accountsApi } from '../src/api/accounts';
import { TransactionType } from '../src/api/types';

// The screen reads the signed-in user (for the user-scoped cache); no full auth flow needed here.
jest.mock('../src/context/AuthContext', () => {
  const auth = { user: { id: 'usr_test', displayName: 'Test User' } };
  return { ...jest.requireActual('../src/context/AuthContext'), useAuth: () => auth };
});


describe('HistoryScreen Component', () => {
  const mockTransactionsResponse = {
    items: [
      {
        id: 'tx-hist-1',
        type: TransactionType.EXPENSE,
        amount: 800,
        category: 'Food & Dining',
        merchant: 'Dominos Pizza',
        accountId: 'acc-1',
        paymentMethod: 'UPI',
        incurredAt: '2026-11-15T15:00:00.000Z',
        createdAt: '2026-11-15T15:00:00.000Z',
      },
    ],
    nextCursor: 'cursor-page-2',
    hasMore: true,
  };

  const mockAnalyticsSummary = {
    period: 'month',
    periodLabel: 'November 2026',
    income: 70000,
    expenses: 20000,
    refunds: 0,
    netSpending: 20000,
    netFlow: 50000,
    averageDailySpend: 666.67,
    daysInPeriod: 30,
  };

  const mockAnalyticsCharts = {
    categoryBreakdown: [
      { category: 'Food & Dining', amount: 15000, percentage: 75, color: '#2563EB' },
      { category: 'Shopping', amount: 5000, percentage: 25, color: '#0F172A' },
    ],
    spendingTrend: [{ label: '15 Nov', amount: 800 }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(transactionsApi, 'getTransactions').mockResolvedValue(mockTransactionsResponse);
    jest.spyOn(analyticsApi, 'getSummary').mockResolvedValue(mockAnalyticsSummary);
    jest.spyOn(analyticsApi, 'getCharts').mockResolvedValue(mockAnalyticsCharts);
    jest.spyOn(accountsApi, 'getAccounts').mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders the All Expenses list with a cursor Load More button', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(<HistoryScreen />);
    });

    const textNodes = renderer.root.findAllByType(Text);
    const allText = textNodes.map((n) => n.props.children).flat().join(' ');

    expect(allText).toContain('All Transactions');
    expect(allText).toContain('Dominos Pizza');
    expect(allText).toContain('Load More Transactions');
  });

  it('loads the next page with the cursor when Load More is pressed', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(<HistoryScreen />);
    });

    (transactionsApi.getTransactions as jest.Mock).mockResolvedValueOnce({
      items: [
        {
          ...mockTransactionsResponse.items[0],
          id: 'tx-hist-2',
          merchant: 'Blue Tokai',
          amount: 350,
        },
      ],
      nextCursor: null,
      hasMore: false,
    });

    const loadMore = renderer.root
      .findAllByType(TouchableOpacity)
      .find((b) =>
        b.findAllByType(Text).some((t) => t.props.children === 'Load More Transactions'),
      );
    expect(loadMore).toBeDefined();
    await act(async () => {
      loadMore!.props.onPress();
    });

    expect(transactionsApi.getTransactions).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: 'cursor-page-2' }),
    );
    const allText = renderer.root
      .findAllByType(Text)
      .map((n) => n.props.children)
      .flat()
      .join(' ');
    expect(allText).toContain('Dominos Pizza');
    expect(allText).toContain('Blue Tokai');
    expect(allText).not.toContain('Load More Transactions');
  });
});
