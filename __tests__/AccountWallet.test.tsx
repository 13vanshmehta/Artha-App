import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TextInput, TouchableOpacity } from 'react-native';
import { Account, AccountType, TransactionType } from '../src/api/types';
import { accountsApi } from '../src/api/accounts';
import { categoriesApi } from '../src/api/categories';
import { AccountWallet } from '../src/components/home/AccountWallet';
import { CARD_OPEN, CARD_STRIP, walletLayout } from '../src/components/home/walletLayout';
import { TransactionModal } from '../src/components/finance/TransactionModal';

const account = (id: string, name: string, type: AccountType, balance: number): Account => ({
  id,
  name,
  type,
  balance,
  currency: 'INR',
  isDefault: id === 'bank',
});
const accounts = [
  account('bank', 'HDFC', AccountType.BANK, 9000),
  account('cash', 'Cash in Hand', AccountType.CASH, 1000),
];

type Renderer = ReactTestRenderer.ReactTestRenderer;
const texts = (r: Renderer) => r.root.findAllByType(Text).map((n) => [n.props.children].flat(5).join(''));
const button = (r: Renderer, label: string) =>
  r.root.findAllByType(TouchableOpacity).find((t) => String(t.props.accessibilityLabel).startsWith(label));
const press = (r: Renderer, label: string) =>
  act(async () => {
    button(r, label)!.props.onPress();
  });

describe('walletLayout', () => {
  it('shows three cards closed and all of them open', () => {
    expect(walletLayout(5, null).lifts).toEqual([1, 2, 3, 3, 3].map((n) => n * CARD_STRIP));
    expect(walletLayout(3, 1).lifts).toEqual([CARD_STRIP, CARD_STRIP + CARD_OPEN, CARD_STRIP * 2 + CARD_OPEN]);
    expect(walletLayout(0, null).lifts).toEqual([]);
  });
});

describe('AccountWallet', () => {
  const onAddExpense = jest.fn();
  const onOpenAccountHistory = jest.fn();
  const element = (replayKey: number) => (
    <AccountWallet
      totalBalance={10000}
      accountCount={2}
      accounts={accounts}
      isDark={false}
      replayKey={replayKey}
      onAddExpense={onAddExpense}
      onOpenAccountHistory={onOpenAccountHistory}
    />
  );
  let r: Renderer;

  beforeEach(async () => {
    jest.clearAllMocks();
    await act(async () => {
      r = ReactTestRenderer.create(element(0));
    });
  });
  afterEach(() => act(() => r.unmount()));

  const isHidden = () => button(r, 'Show balances') !== undefined;
  const show = async () => {
    if (isHidden()) await press(r, 'Show balances');
  };

  it('only the eye shows or hides the cards and amounts', async () => {
    await show();
    await press(r, 'Cash in Hand');
    await press(r, 'Hide balances');
    expect(texts(r).join(' ')).not.toMatch(/HDFC|Cash in Hand|10,000/);
    // Everything left to tap on the hidden wallet.
    const active = r.root.findAllByType(TouchableOpacity).filter((t) => !t.props.disabled);
    expect(active.map((t) => t.props.accessibilityLabel)).toEqual([
      'Show balances and cards',
      'Add expense',
      'Add income',
      'More actions',
    ]);
    await press(r, 'Show balances');
    expect(texts(r)).toEqual(expect.arrayContaining(['HDFC', 'Cash in Hand']));
    expect(texts(r).join(' ')).toContain('₹10,000');
  });

  it('keeps the choice when Home is opened again or rebuilt', async () => {
    await show();
    await act(async () => r.update(element(1)));
    expect(texts(r)).toContain('Cash in Hand');
    await press(r, 'Hide balances');
    await act(async () => r.update(element(2)));
    expect(isHidden()).toBe(true);
    await act(async () => {
      r.unmount();
      r = ReactTestRenderer.create(element(0));
    });
    expect(isHidden()).toBe(true);
  });

  it('lifts a card out, then records on and opens that account', async () => {
    await press(r, 'Add expense');
    expect(onAddExpense).toHaveBeenLastCalledWith(undefined);

    await show();
    await press(r, 'Cash in Hand');
    expect(texts(r)).toContain('Cash · 10% of your money');
    await press(r, 'Add expense from Cash in Hand');
    expect(onAddExpense).toHaveBeenLastCalledWith('cash');
    await press(r, 'See Cash in Hand transactions');
    expect(onOpenAccountHistory).toHaveBeenCalledWith(accounts[1]);

    await press(r, 'Close card');
    expect(button(r, 'See Cash in Hand')).toBeUndefined();
    await press(r, 'Add expense');
    expect(onAddExpense).toHaveBeenLastCalledWith(undefined);
  });

  it('puts a picked card back when Home is opened again', async () => {
    await show();
    await press(r, 'Cash in Hand');
    await act(async () => r.update(element(1)));
    expect(button(r, 'Close card')).toBeUndefined();
    expect(button(r, 'Show account details')).toBeDefined();
  });
});

it('the entry sheet saves on the account picked in the wallet', async () => {
  jest.spyOn(accountsApi, 'getAccounts').mockResolvedValue(accounts);
  jest.spyOn(categoriesApi, 'getCategories').mockResolvedValue([]);
  const onSave = jest.fn().mockResolvedValue(undefined);
  let r!: Renderer;
  await act(async () => {
    r = ReactTestRenderer.create(
      <TransactionModal
        visible
        onClose={jest.fn()}
        onSave={onSave}
        defaultType={TransactionType.INCOME}
        defaultAccountId="cash"
      />,
    );
  });
  const amount = r.root.findAllByType(TextInput)[0];
  await act(async () => amount.props.onChangeText('100'));
  await act(async () => r.root.findAllByType(TextInput)[1].props.onChangeText('Dad'));
  const save = r.root
    .findAllByType(TouchableOpacity)
    .find((t) => t.findAllByType(Text).some((x) => [x.props.children].flat().join('') === 'Save Income'));
  await act(async () => save!.props.onPress());
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave.mock.calls[0][0]).toMatchObject({ accountId: 'cash', amountMinor: '10000' });
  act(() => r.unmount());
});
