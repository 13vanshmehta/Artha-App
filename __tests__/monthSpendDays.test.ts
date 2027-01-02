import { axisSteps, monthTotalsSoFar, runningTotals } from '../src/components/home/monthSpendDays';
import { Transaction, TransactionType } from '../src/api/types';

const now = new Date(2027, 0, 3, 12);
const days = (...amounts: number[]) => amounts.map((amount) => ({ amount }));
const expense = (day: number, amount: number, month = 0) =>
  ({
    id: `${month}-${day}-${amount}`,
    type: TransactionType.EXPENSE,
    amount,
    amountMinor: String(amount * 100),
    incurredAt: new Date(2027, month, day, 10).toISOString(),
  } as unknown as Transaction);

it('adds up each day so far, nothing after today, and ends on the month total', () => {
  expect(runningTotals(days(485, -1, 20))).toEqual([485, 484, 504]);
  expect(monthTotalsSoFar(days(485, -1, 0, 0, 0), [], 484, now)).toEqual([485, 484, 484]);
});

it("uses this month's recent transactions until the series loads", () => {
  const items = [expense(1, 400), expense(1, 83), expense(3, 999, 1)];
  expect(monthTotalsSoFar([], items, 1250, now)).toEqual([483, 483, 1250]);
});

it('picks round amounts for the side of the chart that cover the highest total', () => {
  expect(axisSteps(484)).toEqual([0, 200, 400, 600]);
  expect(axisSteps(14200)).toEqual([0, 5000, 10000, 15000]);
  for (const max of [0, 1, 7, 999, 3001, 28400, 123456]) {
    const steps = axisSteps(max);
    expect(steps[steps.length - 1]).toBeGreaterThanOrEqual(max);
    expect(steps.length).toBeLessThanOrEqual(5);
  }
});
