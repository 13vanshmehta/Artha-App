import { apiClient } from '../services/apiClient';
import { decimalInputToPaiseMinor, paiseMinorToDecimal } from '../utils/money';
import { SpendGoalAnalysis, SpendGoalStatus } from './types';

function parseStatus(raw: unknown): SpendGoalStatus {
  if (raw === 'OVER_GOAL' || raw === 'WATCH_PACE' || raw === 'ON_TRACK') {
    return raw;
  }
  return 'ON_TRACK';
}

export function normalizeSpendGoal(raw: any): SpendGoalAnalysis | null {
  if (!raw || typeof raw !== 'object') return null;

  const monthlyLimitMinor = String(raw.monthlyLimitMinor ?? '0');
  const spentMinor = String(raw.spentMinor ?? '0');
  const remainingMinor = String(raw.remainingMinor ?? '0');
  const dailyBudgetMinor = String(raw.dailyBudgetMinor ?? '0');
  const dailyCapMinor = String(raw.dailyCapMinor ?? '0');
  const dailyPaceMinor = String(raw.dailyPaceMinor ?? '0');
  const projectedMonthSpendMinor = String(raw.projectedMonthSpendMinor ?? '0');
  const projectedVarianceMinor = String(raw.projectedVarianceMinor ?? '0');

  return {
    currency: typeof raw.currency === 'string' ? raw.currency : 'INR',
    monthlyLimit:
      typeof raw.monthlyLimit === 'number'
        ? raw.monthlyLimit
        : paiseMinorToDecimal(monthlyLimitMinor),
    monthlyLimitMinor,
    spent:
      typeof raw.spent === 'number' ? raw.spent : paiseMinorToDecimal(spentMinor),
    spentMinor,
    remaining:
      typeof raw.remaining === 'number'
        ? raw.remaining
        : paiseMinorToDecimal(remainingMinor),
    remainingMinor,
    usedPercent: typeof raw.usedPercent === 'number' ? raw.usedPercent : 0,
    dailyBudget:
      typeof raw.dailyBudget === 'number'
        ? raw.dailyBudget
        : paiseMinorToDecimal(dailyBudgetMinor),
    dailyBudgetMinor,
    dailyCap:
      typeof raw.dailyCap === 'number'
        ? raw.dailyCap
        : paiseMinorToDecimal(dailyCapMinor),
    dailyCapMinor,
    dailyPace:
      typeof raw.dailyPace === 'number'
        ? raw.dailyPace
        : paiseMinorToDecimal(dailyPaceMinor),
    dailyPaceMinor,
    projectedMonthSpend:
      typeof raw.projectedMonthSpend === 'number'
        ? raw.projectedMonthSpend
        : paiseMinorToDecimal(projectedMonthSpendMinor),
    projectedMonthSpendMinor,
    projectedVariance:
      typeof raw.projectedVariance === 'number'
        ? raw.projectedVariance
        : paiseMinorToDecimal(projectedVarianceMinor),
    projectedVarianceMinor,
    status: parseStatus(raw.status),
    daysElapsed: typeof raw.daysElapsed === 'number' ? raw.daysElapsed : 1,
    daysInMonth: typeof raw.daysInMonth === 'number' ? raw.daysInMonth : 30,
    daysLeft: typeof raw.daysLeft === 'number' ? raw.daysLeft : 1,
    updatedAt:
      typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export const spendGoalApi = {
  async getGoal(currency = 'INR'): Promise<SpendGoalAnalysis | null> {
    const res = await apiClient.request<{ goal: any }>(
      `/spend-goal?currency=${encodeURIComponent(currency)}`,
      { method: 'GET' },
    );
    return normalizeSpendGoal(res?.goal);
  },

  async upsertGoal(
    monthlyLimitRupees: number,
    currency = 'INR',
  ): Promise<SpendGoalAnalysis | null> {
    const monthlyLimitMinor = decimalInputToPaiseMinor(Math.round(monthlyLimitRupees));
    const res = await apiClient.request<{ goal: any }>('/spend-goal', {
      method: 'PUT',
      body: { monthlyLimitMinor, currency },
    });
    return normalizeSpendGoal(res?.goal);
  },

  async deleteGoal(currency = 'INR'): Promise<void> {
    await apiClient.request<{ goal: null }>(
      `/spend-goal?currency=${encodeURIComponent(currency)}`,
      { method: 'DELETE' },
    );
  },
};
