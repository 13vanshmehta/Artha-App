import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { TextInput, TouchableOpacity, Text } from 'react-native';
import { TransactionModal } from '../src/components/finance/TransactionModal';
import {
  AccountType,
  AdjustmentDirection,
  Transaction,
  TransactionType,
} from '../src/api/types';
import { toast } from '../src/context/ToastContext';
import { accountsApi } from '../src/api/accounts';
import { categoriesApi } from '../src/api/categories';

describe('TransactionModal Component', () => {
  const mockOnClose = jest.fn();
  const mockOnSave = jest.fn();
  const mockOnDelete = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(accountsApi, 'getAccounts').mockResolvedValue([
      {
        id: 'acc-cash',
        name: 'Cash',
        type: AccountType.CASH,
        balance: 5000,
        currency: 'INR',
        isDefault: true,
      },
      {
        id: 'acc-hdfc',
        name: 'HDFC Savings',
        type: AccountType.BANK,
        balance: 25000,
        currency: 'INR',
        isDefault: false,
      },
    ]);
    jest.spyOn(categoriesApi, 'getCategories').mockResolvedValue([]);
  });

  afterEach(async () => {
    await act(async () => {
      await Promise.resolve();
    });
    jest.restoreAllMocks();
  });

  const renderModal = async (
    props: Partial<React.ComponentProps<typeof TransactionModal>> = {},
  ) => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(
        <TransactionModal
          visible={true}
          onClose={mockOnClose}
          onSave={mockOnSave}
          onDelete={mockOnDelete}
          defaultType={TransactionType.EXPENSE}
          {...props}
        />,
      );
      await Promise.resolve();
    });
    return renderer;
  };

  it('renders a new EXPENSE with amount and Paid From; Payment Method only for bank/card accounts', async () => {
    const renderer = await renderModal({ defaultType: TransactionType.EXPENSE });
    const textOf = () =>
      renderer.root
        .findAllByType(Text)
        .map((n) => n.props.children)
        .flat()
        .join(' ');

    let allText = textOf();
    expect(allText).toContain('Record Transaction');
    expect(allText).toContain('Amount');
    expect(allText).toContain('Paid From');
    // Default account is Cash: the method is implied, so no picker.
    expect(allText).not.toContain('Payment Method');

    const hdfc = renderer.root
      .findAllByType(TouchableOpacity)
      .find((t) => t.findAllByType(Text).some((x) => String(x.props.children).includes('HDFC Savings')));
    expect(hdfc).toBeDefined();
    await act(async () => {
      hdfc!.props.onPress();
      await Promise.resolve();
    });

    allText = textOf();
    expect(allText).toContain('Payment Method');
    for (const label of ['UPI', 'Debit Card', 'Credit Card', 'Bank Transfer', 'Other']) {
      expect(allText).toContain(label);
    }

    await act(async () => {
      renderer.unmount();
    });
  });

  it('tapping another account switches to it; splitting only starts from the "Split it" link', async () => {
    const renderer = await renderModal({ defaultType: TransactionType.EXPENSE });
    const textOf = () =>
      renderer.root.findAllByType(Text).map((n) => n.props.children).flat().join(' ');
    const pill = (name: string) =>
      renderer.root
        .findAllByType(TouchableOpacity)
        .find((t) => t.findAllByType(Text).some((x) => [x.props.children].flat().join('').trim() === name))!;

    await act(async () => { pill('HDFC Savings').props.onPress(); await Promise.resolve(); });
    expect(textOf()).not.toContain('Amount & method per account');

    const split = renderer.root.find((n) => n.props.testID === 'txn-split-start' && typeof n.props.onPress === 'function');
    await act(async () => { split.props.onPress(); await Promise.resolve(); });
    expect(textOf()).toContain('Tap another account above to add it.');

    await act(async () => { pill('Cash').props.onPress(); await Promise.resolve(); });
    expect(textOf()).toContain('Amount & method per account');

    const stop = renderer.root.find((n) => n.props.testID === 'txn-split-stop' && typeof n.props.onPress === 'function');
    await act(async () => { stop.props.onPress(); await Promise.resolve(); });
    expect(textOf()).not.toContain('Amount & method per account');
  });

  it('rejects invalid or zero amount on save attempt', async () => {
    const errorToastSpy = jest.spyOn(toast, 'error');
    const renderer = await renderModal({ defaultType: TransactionType.EXPENSE });

    const buttons = renderer.root.findAllByType(TouchableOpacity);
    const saveButton = buttons.find((b) => {
      const texts = b.findAllByType(Text);
      return texts.some((t) => String(t.props.children).includes('Save'));
    });

    expect(saveButton).toBeDefined();

    await act(async () => {
      saveButton!.props.onPress();
      await Promise.resolve();
    });

    expect(errorToastSpy).toHaveBeenCalledWith(
      'Please enter a valid amount greater than 0.',
      'Invalid Amount',
    );
    expect(mockOnSave).not.toHaveBeenCalled();
    errorToastSpy.mockRestore();

    await act(async () => {
      renderer.unmount();
    });
  });

  it('validates INCOME: shows Received Into, requires a source, and sends destinationAccountId with the account-implied method', async () => {
    const renderer = await renderModal({ defaultType: TransactionType.INCOME });

    const textNodes = renderer.root.findAllByType(Text);
    const allText = textNodes.map((n) => n.props.children).flat().join(' ');
    expect(allText).toContain('Received Into');
    // Default receiving account is Cash, so there is no method picker.
    expect(allText).not.toContain('Payment Method');

    // Enter valid amount
    const inputs = renderer.root.findAllByType(TextInput);
    const amountInput = inputs.find((i) => i.props.keyboardType === 'numeric');
    await act(async () => {
      amountInput!.props.onChangeText('50000');
      await Promise.resolve();
    });

    // Income requires a source
    const sourceInput = renderer.root
      .findAllByType(TextInput)
      .find((i) => i.props.accessibilityLabel === 'Received from');
    await act(async () => {
      sourceInput!.props.onChangeText('Acme Corp');
      await Promise.resolve();
    });

    // Save Income
    const buttons = renderer.root.findAllByType(TouchableOpacity);
    const saveButton = buttons.find((b) => {
      const texts = b.findAllByType(Text);
      return texts.some((t) => String(t.props.children).includes('Save'));
    });

    await act(async () => {
      saveButton!.props.onPress();
      await Promise.resolve();
    });

    expect(mockOnSave).toHaveBeenCalledWith(
      expect.objectContaining({
        type: TransactionType.INCOME,
        amount: 50000,
        merchant: 'Acme Corp',
        amountMinor: '5000000',
        paymentMethod: 'CASH',
        destinationAccountId: expect.any(String),
      }),
      undefined,
    );

    await act(async () => {
      renderer.unmount();
    });
  });

  it('validates TRANSFER: shows Transfer From & Transfer To, does NOT show Payment Method or Category, rejects when accounts are equal', async () => {
    const errorToastSpy = jest.spyOn(toast, 'error');
    const renderer = await renderModal({ defaultType: TransactionType.TRANSFER });

    const textNodes = renderer.root.findAllByType(Text);
    const allText = textNodes.map((n) => n.props.children).flat().join(' ');
    expect(allText).toContain('Transfer From');
    expect(allText).toContain('Transfer To');
    expect(allText).not.toContain('Payment Method');
    expect(allText).not.toContain('Category');

    // Enter an amount
    const inputs = renderer.root.findAllByType(TextInput);
    const amountInput = inputs.find((i) => i.props.keyboardType === 'numeric');
    await act(async () => {
      amountInput!.props.onChangeText('1500');
      await Promise.resolve();
    });

    const buttons = renderer.root.findAllByType(TouchableOpacity);
    const saveButton = buttons.find((b) => {
      const texts = b.findAllByType(Text);
      return texts.some((t) => String(t.props.children).includes('Save'));
    });

    await act(async () => {
      saveButton!.props.onPress();
      await Promise.resolve();
    });

    // Should prompt for transfer destination
    expect(errorToastSpy).toHaveBeenCalledWith(
      'Please select a destination account for the transfer.',
      'Transfer Destination',
    );
    expect(mockOnSave).not.toHaveBeenCalled();
    errorToastSpy.mockRestore();

    await act(async () => {
      renderer.unmount();
    });
  });

  it('validates REFUND: shows Received Into, no Payment Method, and requires the original expense', async () => {
    const errorToastSpy = jest.spyOn(toast, 'error');
    const renderer = await renderModal({ defaultType: TransactionType.REFUND });

    const textNodes = renderer.root.findAllByType(Text);
    const allText = textNodes.map((n) => n.props.children).flat().join(' ');
    expect(allText).toContain('Received Into');
    expect(allText).toContain('Refund  For *');
    expect(allText).not.toContain('Payment Method');

    const inputs = renderer.root.findAllByType(TextInput);
    const amountInput = inputs.find((i) => i.props.keyboardType === 'numeric');
    await act(async () => {
      amountInput!.props.onChangeText('800');
      await Promise.resolve();
    });

    const saveButton = renderer.root
      .findAllByType(TouchableOpacity)
      .find((b) => b.findAllByType(Text).some((t) => String(t.props.children).includes('Save')));
    await act(async () => {
      saveButton!.props.onPress();
      await Promise.resolve();
    });

    expect(errorToastSpy).toHaveBeenCalledWith(
      'Choose the expense this refund is for.',
      'Expense Required',
    );
    expect(mockOnSave).not.toHaveBeenCalled();
    errorToastSpy.mockRestore();

    await act(async () => {
      renderer.unmount();
    });
  });

  describe('what an edit sends', () => {
    const base = {
      id: 'tx-1',
      amount: 1200,
      amountMinor: '120000',
      category: 'Shopping',
      categoryId: 'cat-shop',
      merchant: 'Croma',
      accountId: 'acc-cash',
      paymentMethod: 'CASH',
      notes: 'TV',
      incurredAt: '2026-12-27T12:00:00.000Z',
      createdAt: '2026-12-27T12:00:00.000Z',
    };
    const parts = (type: TransactionType) =>
      [
        { ...base, id: 'tx-1', type, amount: 200, amountMinor: '20000' },
        { ...base, id: 'tx-2', type, amount: 1000, amountMinor: '100000', accountId: 'acc-hdfc', paymentMethod: 'UPI' },
      ] as Transaction[];
    const save = async (renderer: ReactTestRenderer.ReactTestRenderer) => {
      const button = renderer.root
        .findAllByType(TouchableOpacity)
        .find((b) => b.findAllByType(Text).some((t) => String(t.props.children).includes('Save Changes')))!;
      await act(async () => {
        button.props.onPress();
        await Promise.resolve();
      });
      return mockOnSave.mock.calls[0];
    };

    it('says how a split purchase is paid once it goes back to one account', async () => {
      const renderer = await renderModal({
        initialData: { ...base, type: TransactionType.EXPENSE, entryRows: parts(TransactionType.EXPENSE) } as Transaction,
      });
      const stop = renderer.root.find((n) => n.props.testID === 'txn-split-stop' && typeof n.props.onPress === 'function');
      await act(async () => { stop.props.onPress(); await Promise.resolve(); });
      const [payload, id] = await save(renderer);
      expect(id).toBe('tx-1');
      expect(payload.payments).toEqual([{ accountId: 'acc-cash', amountMinor: '120000', paymentMethod: 'CASH' }]);
    });

    it('never writes the total of a multi-expense repayment onto one part', async () => {
      const refundOf = { id: 'e', payee: 'Dinner', amountMinor: '20000', occurredAt: base.incurredAt, isDeleted: false };
      const renderer = await renderModal({
        initialData: {
          ...base, type: TransactionType.REIMBURSEMENT, refundOf, originalTransactionId: 'e',
          entryRows: parts(TransactionType.REIMBURSEMENT),
        } as Transaction,
      });
      const [payload] = await save(renderer);
      expect(payload).not.toHaveProperty('amount');
      expect(payload).not.toHaveProperty('amountMinor');
      expect(payload.payments).toBeUndefined();
    });

    it('shows no category for cashback, only the payment it is for', async () => {
      const renderer = await renderModal({ defaultType: TransactionType.CASHBACK });
      const all = renderer.root.findAllByType(Text).map((n) => [n.props.children].flat().join(''));
      expect(all).toContain('Cashback For *');
      expect(all).not.toContain('Category');
      expect(all.filter((line) => line === 'Received Into')).toHaveLength(1);
      await act(async () => renderer.unmount());
    });

    it('sends cashback without the purchase category', async () => {
      const refundOf = { id: 'e', payee: 'Croma', amountMinor: '120000', occurredAt: base.incurredAt, isDeleted: false };
      const renderer = await renderModal({
        initialData: { ...base, type: TransactionType.CASHBACK, refundOf, originalTransactionId: 'e' } as Transaction,
      });
      const [payload] = await save(renderer);
      expect(payload.categoryId).toBeUndefined();
      expect(payload.category).toBe('');
    });
  });

  it('validates ADJUSTMENT: requires Account, Direction, and Reason; does NOT show Payment Method', async () => {
    const errorToastSpy = jest.spyOn(toast, 'error');
    const renderer = await renderModal({ defaultType: TransactionType.ADJUSTMENT });

    const textNodes = renderer.root.findAllByType(Text);
    const allText = textNodes.map((n) => n.props.children).flat().join(' ');
    expect(allText).toContain('Account');
    expect(allText).toContain('Direction');
    expect(allText).toContain('Reason (Required)');
    expect(allText).not.toContain('Payment Method');

    const inputs = renderer.root.findAllByType(TextInput);
    const amountInput = inputs.find((i) => i.props.keyboardType === 'numeric');
    await act(async () => {
      amountInput!.props.onChangeText('200');
      await Promise.resolve();
    });

    const buttons = renderer.root.findAllByType(TouchableOpacity);
    const saveButton = buttons.find((b) => {
      const texts = b.findAllByType(Text);
      return texts.some((t) => String(t.props.children).includes('Save'));
    });

    // Save without reason -> should fail validation
    await act(async () => {
      saveButton!.props.onPress();
      await Promise.resolve();
    });

    expect(errorToastSpy).toHaveBeenCalledWith(
      'Please provide a reason for the adjustment.',
      'Reason Required',
    );
    expect(mockOnSave).not.toHaveBeenCalled();

    // Now fill Reason
    const reasonInput = inputs.find((i) =>
      String(i.props.placeholder || '').includes('reconciliation'),
    );
    expect(reasonInput).toBeDefined();
    await act(async () => {
      reasonInput!.props.onChangeText('ATM Cash variance correction');
      await Promise.resolve();
    });

    await act(async () => {
      saveButton!.props.onPress();
      await Promise.resolve();
    });

    expect(mockOnSave).toHaveBeenCalledWith(
      expect.objectContaining({
        type: TransactionType.ADJUSTMENT,
        amount: 200,
        notes: 'ATM Cash variance correction',
        reason: 'ATM Cash variance correction',
        adjustmentDirection: AdjustmentDirection.DECREASE,
        paymentMethod: undefined,
      }),
      undefined,
    );

    errorToastSpy.mockRestore();

    await act(async () => {
      renderer.unmount();
    });
  });

  it('supports inline Add Account flow and creates user account with backend API', async () => {
    const createAccSpy = jest.spyOn(accountsApi, 'createAccount').mockResolvedValueOnce({
      id: 'acc-new-icici',
      name: 'ICICI Savings',
      type: AccountType.BANK,
      balance: 1000,
      currency: 'INR',
      isDefault: false,
    });

    const renderer = await renderModal({ defaultType: TransactionType.EXPENSE });

    // Click "Add Account"
    const buttons = renderer.root.findAllByType(TouchableOpacity);
    const addAccountBtn = buttons.find((b) => {
      const texts = b.findAllByType(Text);
      return texts.some((t) => String(t.props.children).includes('Add Account'));
    });
    expect(addAccountBtn).toBeDefined();

    await act(async () => {
      addAccountBtn!.props.onPress();
      await Promise.resolve();
    });

    // Should render the Add Account dialog
    const textNodes = renderer.root.findAllByType(Text);
    const allText = textNodes.map((n) => n.props.children).flat().join(' ');
    expect(allText).toContain('Add New Account');

    // Fill Account Name
    const inputs = renderer.root.findAllByType(TextInput);
    const nameInput = inputs.find((i) =>
      String(i.props.placeholder || '').includes('HDFC Savings'),
    );
    expect(nameInput).toBeDefined();

    await act(async () => {
      nameInput!.props.onChangeText('ICICI Savings');
      await Promise.resolve();
    });

    // Submit Create Account
    const createBtn = renderer.root.findAllByType(TouchableOpacity).find((b) => {
      const texts = b.findAllByType(Text);
      return texts.some((t) => String(t.props.children).includes('Create Account'));
    });
    expect(createBtn).toBeDefined();

    await act(async () => {
      createBtn!.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(createAccSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'ICICI Savings',
        type: AccountType.BANK,
      }),
    );

    createAccSpy.mockRestore();

    await act(async () => {
      renderer.unmount();
    });
  });

  it('correctly populates and edits an existing income, offering "Received Via" for a bank account', async () => {
    const existingIncome: Transaction = {
      id: 'tx-existing-income',
      type: TransactionType.INCOME,
      amount: 75000,
      category: 'Salary',
      accountId: 'acc-hdfc-savings',
      destinationAccountId: 'acc-hdfc-savings',
      paymentMethod: '',
      notes: 'Monthly tech salary',
      merchant: 'Google Inc',
      incurredAt: '2026-11-15T00:00:00.000Z',
      createdAt: '2026-11-15T00:00:00.000Z',
    };

    const renderer = await renderModal({ initialData: existingIncome });

    const textNodes = renderer.root.findAllByType(Text);
    const allText = textNodes.map((n) => n.props.children).flat().join(' ');
    expect(allText).toContain('Edit Transaction');
    expect(allText).toContain('Received Into');
    expect(allText).toContain('Received Via');
    expect(allText).not.toContain('Payment Method');

    const buttons = renderer.root.findAllByType(TouchableOpacity);
    const saveButton = buttons.find((b) => {
      const texts = b.findAllByType(Text);
      return texts.some((t) => String(t.props.children).includes('Save Changes'));
    });
    expect(saveButton).toBeDefined();

    await act(async () => {
      saveButton!.props.onPress();
      await Promise.resolve();
    });

    expect(mockOnSave).toHaveBeenCalledWith(
      expect.objectContaining({
        type: TransactionType.INCOME,
        amount: 75000,
        destinationAccountId: 'acc-hdfc-savings',
        // No method was recorded, so the bank default (UPI) is used.
        paymentMethod: 'UPI',
      }),
      'tx-existing-income',
    );

    await act(async () => {
      renderer.unmount();
    });
  });
});
