import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { Transaction, TransactionType } from '../src/api/types';
import { TransactionRow } from '../src/components/finance/TransactionRow';
import { getCategoryIcon, initialsOf } from '../src/components/icons/categoryIcons';

const base = {
  id: 't1',
  type: TransactionType.EXPENSE,
  amount: 285,
  amountMinor: '28500',
  merchant: 'Blinkit',
  category: 'Groceries',
  paymentMethod: 'DEBIT_CARD',
  accountId: 'a1',
  accountName: 'State Bank',
  incurredAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
} as unknown as Transaction;

function textsOf(tx: Partial<Transaction>, props: object = {}): string[] {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <TransactionRow transaction={{ ...base, ...tx }} isDark={false} onPress={() => {}} {...props} />,
    );
  });
  const out = tree.root.findAllByType(Text).map((n) => [n.props.children].flat().join(''));
  act(() => tree.unmount());
  return out;
}

describe('category icons', () => {
  it('picks a symbol from the words in the name', () => {
    expect(getCategoryIcon('Groceries', false).name).toBe('ShoppingBasket');
    expect(getCategoryIcon('Food & Dining', false).name).toBe('Utensils');
    expect(getCategoryIcon('Allowance (Dad)', false).name).toBe('HandCoins');
    expect(getCategoryIcon('EMI / Loans', false).name).toBe('Landmark');
    expect(getCategoryIcon('fuel', false).name).toBe('Fuel');
  });

  it('matches whole words only and falls back to a tag', () => {
    expect(getCategoryIcon('Carpentry', false).name).toBe('Tag');
    expect(getCategoryIcon(null, false).name).toBe('Tag');
  });

  it('keeps the black circle visible in dark mode', () => {
    expect(getCategoryIcon('Transport', true).background).toBe('#FFFFFF');
  });

  it('makes initials', () => {
    expect(initialsOf('John Walker')).toBe('JW');
    expect(initialsOf('  asian (shoes) pvt')).toBe('AS');
    expect(initialsOf('***')).toBe('');
  });
});

describe('TransactionRow', () => {
  it('shows only name, category with time, and amount', () => {
    const texts = textsOf({ notes: 'for home' });
    expect(texts).toHaveLength(3);
    expect(texts[0]).toBe('Blinkit');
    expect(texts[1]).toMatch(/^Groceries {2}• {2}\d{1,2}:\d{2}/);
    expect(texts[2]).toBe('-₹285');
  });

  it('shows the day instead of the time once it is not today', () => {
    const now = new Date();
    const at = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12).toISOString();
    expect(textsOf({ incurredAt: at(1) })[1]).toMatch(/Yesterday$/);
    expect(textsOf({ incurredAt: at(20) })[1]).not.toMatch(/:|\d{4}/);
    expect(textsOf({ incurredAt: at(400) })[1]).toMatch(/\d{4}$/);
    expect(textsOf({ incurredAt: at(400) }, { timeOnly: true })[1]).toMatch(/:/);
  });

  it('shows money in without a minus', () => {
    expect(textsOf({ type: TransactionType.INCOME, category: 'Salary' })).toContain('₹285');
  });

  it('shows initials for people and for a category without a symbol', () => {
    expect(
      textsOf({ type: TransactionType.REIMBURSEMENT, merchant: 'Henil Mehta', category: 'Shopping' })[0],
    ).toBe('HM');
    expect(textsOf({ sharedOrigin: { kind: 'SETTLEMENT', counterpartyName: 'Rahul Shah' } })[0]).toBe('RS');
    expect(textsOf({ category: 'Misc', merchant: 'Green Laundry' })[0]).toBe('GL');
  });
});
