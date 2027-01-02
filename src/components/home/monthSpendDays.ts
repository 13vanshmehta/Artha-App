import { Transaction } from '../../api/types';
import { daySpendTotals } from '../../utils/daySpend';

/** Total spent up to and including each day, from what was spent on each. */
export function runningTotals(days: Array<{ amount: number }>): number[] {
  let sum = 0;
  return days.map(({ amount }) => (sum += Number.isFinite(amount) ? amount : 0));
}

/**
 * This month's running total for each day so far; the last one is always the
 * month's total. Uses the server's daily series, or the recent transactions
 * until that has loaded.
 */
export function monthTotalsSoFar(
  trend: Array<{ amount: number }>,
  transactions: Transaction[],
  monthTotal: number,
  now: Date,
): number[] {
  const byDay = new Map<number, Transaction[]>();
  if (trend.length === 0) {
    for (const tx of transactions) {
      const d = new Date(tx.incurredAt);
      if (d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth()) continue;
      byDay.set(d.getDate(), [...(byDay.get(d.getDate()) ?? []), tx]);
    }
  }
  const totals = runningTotals(
    Array.from({ length: now.getDate() }, (_, i) => ({
      amount: trend.length > 0 ? trend[i]?.amount ?? 0 : daySpendTotals(byDay.get(i + 1) ?? []).spentTotal,
    })),
  );
  totals[totals.length - 1] = monthTotal;
  return totals;
}

/** Round steps for the side of the chart: 0 and up to four more, the last at or above `max`. */
export function axisSteps(max: number): number[] {
  const rough = Math.max(max, 1) / 3;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough) ?? 10 * size;
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step);
}
