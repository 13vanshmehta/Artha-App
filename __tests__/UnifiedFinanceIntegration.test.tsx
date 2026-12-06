import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { normalizeTransaction, transactionsApi } from '../src/api/transactions';
import { TransactionType } from '../src/api/types';
import { TransactionActionMenuModal } from '../src/components/finance/TransactionActionMenuModal';
import { apiClient } from '../src/services/apiClient';
import { queryClient } from '../src/state/queryClient';
import { invalidateAllGroupsFinancialViews } from '../src/hooks/useGroupsQueries';
import { ThemeProvider } from '../src/context/ThemeContext';

describe('Unified Personal & Collaborative Finance Integration', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    queryClient.clear();
  });

  it('normalizes collaborativeMeta and passes sourceType filter to GET /transactions', async () => {
    const rawTx = {
      id: 'tx-collab-1',
      type: 'EXPENSE',
      amountMinor: '300000',
      category: 'Travel',
      payee: 'Goa Hotel',
      sourceAccountId: 'acc-1',
      paymentMethod: 'UPI',
      occurredAt: '2026-12-05T10:00:00.000Z',
      sourceType: 'GROUP_EXPENSE',
      collaborativeMeta: {
        sourceType: 'GROUP_EXPENSE',
        groupId: 'grp-1',
        groupName: 'Goa Trip',
        sharedExpenseId: 'se-1',
        allocatedShareMinor: '300000',
        totalPaidMinor: '900000',
        isUnassignedAccount: false,
      },
    };

    const normalized = normalizeTransaction(rawTx);
    expect(normalized.sourceType).toBe('GROUP_EXPENSE');
    expect(normalized.collaborativeMeta?.groupName).toBe('Goa Trip');
    expect(normalized.collaborativeMeta?.allocatedShareMinor).toBe('300000');
    expect(normalized.collaborativeMeta?.totalPaidMinor).toBe('900000');

    const spy = jest.spyOn(apiClient, 'request').mockResolvedValue({
      items: [rawTx],
      hasMore: false,
    } as any);

    await transactionsApi.getTransactions({ sourceType: 'GROUP_EXPENSE' });
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining('sourceType=GROUP_EXPENSE'),
      { method: 'GET' },
    );
  });

  it('invalidates both PET and Groups queries on collaborative financial mutation', () => {
    const spy = jest.spyOn(queryClient, 'invalidateQueries');
    invalidateAllGroupsFinancialViews('grp-1', 'user-2');

    expect(spy).toHaveBeenCalledWith(['transactions']);
    expect(spy).toHaveBeenCalledWith(['home']);
    expect(spy).toHaveBeenCalledWith(['accounts']);
    expect(spy).toHaveBeenCalledWith(['analytics']);
    expect(spy).toHaveBeenCalledWith(['groups']);
    expect(spy).toHaveBeenCalledWith(['group', 'grp-1']);
    expect(spy).toHaveBeenCalledWith(['friend', 'user-2']);
  });

  it('shows Open Shared Expense and hides independent delete for collaborative transactions in TransactionActionMenuModal', async () => {
    const onOpenCollaborativeSource = jest.fn();
    const onDelete = jest.fn();
    const tx = normalizeTransaction({
      id: 'tx-2',
      type: TransactionType.EXPENSE,
      amountMinor: '300000',
      category: 'Food & Dining',
      payee: 'Dinner',
      occurredAt: '2026-12-05T12:00:00.000Z',
      collaborativeMeta: {
        sourceType: 'GROUP_EXPENSE',
        groupId: 'grp-1',
        groupName: 'Goa Trip',
        sharedExpenseId: 'se-1',
        allocatedShareMinor: '300000',
        totalPaidMinor: '900000',
      },
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <TransactionActionMenuModal
            transaction={tx}
            onClose={() => {}}
            onEdit={() => {}}
            onDelete={onDelete}
            onOpenCollaborativeSource={onOpenCollaborativeSource}
          />
        </ThemeProvider>,
      );
    });

    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Open Shared Expense');
    expect(json).not.toContain('Delete Transaction');
  });
});
