import { Transaction, TransactionType } from '../src/api/types';
import { groupTransactionsByEntry } from '../src/api/transactions';
import { daySpendTotals } from '../src/utils/daySpend';
import { refundContextLine } from '../src/utils/refunds';

const tx = (over: Partial<Transaction>): Transaction =>
  ({
    id: 't',
    type: TransactionType.EXPENSE,
    amount: Number(over.amountMinor ?? 0) / 100,
    category: 'Shopping',
    merchant: 'Shop',
    accountId: 'a',
    paymentMethod: 'UPI',
    incurredAt: '2026-12-27T12:00:00.000Z',
    createdAt: '2026-12-27T12:00:00.000Z',
    ...over,
  }) as Transaction;

const shoesRef = {
  id: 'shoes',
  payee: 'Asian Shoes',
  amountMinor: '134900',
  occurredAt: '2026-12-27T12:00:00.000Z',
  isDeleted: false,
};
const shoes = tx({ id: 'shoes', amountMinor: '134900', refundedMinor: '150000', reimbursedMinor: '150000' });
const back = tx({ id: 'back', type: TransactionType.REIMBURSEMENT, amountMinor: '150000', refundOf: shoesRef });

describe('money back', () => {
  it('clears the day of the expense, not the day the money arrived', () => {
    expect(daySpendTotals([shoes]).spentTotal).toBe(0);
    // ₹300 of other spending is reduced only by the ₹151 beyond the shoes.
    expect(daySpendTotals([back, tx({ amountMinor: '30000' })]).spentTotal).toBe(149);
    expect(daySpendTotals([tx({ amountMinor: '5000', refundedMinor: '2000' })]).spentTotal).toBe(30);
  });

  it('subtracts money back with no expense, cashback included', () => {
    const cashback = tx({ type: TransactionType.CASHBACK, amountMinor: '1000' });
    const loose = tx({ type: TransactionType.REIMBURSEMENT, amountMinor: '2000' });
    expect(daySpendTotals([tx({ amountMinor: '5000' }), cashback, loose])).toEqual({
      spentTotal: 20,
      incomeTotal: 0,
    });
  });

  it('says what happened on both rows', () => {
    expect(refundContextLine(shoes)).toBe('Fully paid back (₹1,500)');
    expect(refundContextLine(back)).toMatch(/^Reimbursement for Asian Shoes /);
    expect(refundContextLine(tx({ amountMinor: '5000', refundedMinor: '2000', reimbursedMinor: '0' }))).toBe('₹20 refunded');
  });

  it('names cashback, alone or mixed with a refund', () => {
    const bought = { amountMinor: '100000', reimbursedMinor: '0', cashbackMinor: '5000' };
    expect(refundContextLine(tx({ ...bought, refundedMinor: '5000' }))).toBe('₹50 cashback');
    expect(refundContextLine(tx({ ...bought, refundedMinor: '25000' }))).toBe('₹250 came back');
  });

  it('adds up money back across the parts of one purchase', () => {
    const [entry] = groupTransactionsByEntry([
      tx({ id: 'p1', entryGroupId: 'e', amountMinor: '20000', refundedMinor: '0' }),
      tx({ id: 'p2', entryGroupId: 'e', amountMinor: '100000', refundedMinor: '120000' }),
    ]);
    expect(entry).toMatchObject({ amountMinor: '120000', refundedMinor: '120000' });
    expect(daySpendTotals([entry]).spentTotal).toBe(0);
  });
});
