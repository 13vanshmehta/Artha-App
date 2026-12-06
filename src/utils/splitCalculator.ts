/**
 * Deterministic BigInt Split Calculation Engine for Artha Release 2.
 *
 * All monetary inputs and outputs are base-10 minor-unit strings (e.g. "50025" = ₹500.25).
 * Zero IEEE-754 floating-point arithmetic is used for financial allocations.
 */

import {
  ExpenseExtraChargesInput,
  ExpenseItemInput,
  ExpensePayerInput,
  ExpenseSplitInput,
  SplitMethod,
} from '../api/groupsTypes';
import { toPaiseBigInt } from './money';

export interface SplitParticipant {
  memberId: string;
  userId?: string | null;
  displayName: string;
}

export interface SplitCalculationResult {
  splits: ExpenseSplitInput[];
  allocatedMinor: string;
  remainingMinor: string;
  isValid: boolean;
  errors: string[];
}

export const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  AED: 'د.إ',
  SGD: 'S$',
  AUD: 'A$',
  CAD: 'C$',
  JPY: '¥',
};

export function getCurrencySymbol(currency?: string | null): string {
  if (!currency) return '₹';
  return CURRENCY_SYMBOLS[currency.toUpperCase()] ?? `${currency.toUpperCase()} `;
}

/**
 * Distributes `totalBig` across `weights` proportionally using BigInt floor division,
 * assigning +1 minor unit to the first `remainder` entries deterministically.
 */
function distributeProportionally(totalBig: bigint, weights: bigint[]): bigint[] {
  if (weights.length === 0) return [];
  const totalWeight = weights.reduce((acc, w) => acc + w, 0n);
  if (totalWeight <= 0n) {
    return weights.map(() => 0n);
  }

  const isNeg = totalBig < 0n;
  const absTotal = isNeg ? -totalBig : totalBig;

  const shares = weights.map((w) => (absTotal * w) / totalWeight);
  const allocated = shares.reduce((acc, s) => acc + s, 0n);
  let remainder = absTotal - allocated;

  for (let i = 0; i < shares.length && remainder > 0n; i += 1) {
    if (weights[i] > 0n) {
      shares[i] += 1n;
      remainder -= 1n;
    }
  }

  return isNeg ? shares.map((s) => -s) : shares;
}

export function calculateEqualSplits(
  totalAmountMinor: string,
  participants: SplitParticipant[],
): SplitCalculationResult {
  const total = toPaiseBigInt(totalAmountMinor);
  if (participants.length === 0) {
    return {
      splits: [],
      allocatedMinor: '0',
      remainingMinor: total.toString(),
      isValid: false,
      errors: ['Select at least one participant.'],
    };
  }
  if (total <= 0n) {
    return {
      splits: participants.map((p) => ({
        memberId: p.memberId,
        userId: p.userId ?? null,
        displayName: p.displayName,
        owedAmountMinor: '0',
      })),
      allocatedMinor: '0',
      remainingMinor: '0',
      isValid: false,
      errors: ['Total amount must be greater than zero.'],
    };
  }

  const weights = participants.map(() => 1n);
  const amounts = distributeProportionally(total, weights);

  const splits: ExpenseSplitInput[] = participants.map((p, idx) => ({
    memberId: p.memberId,
    userId: p.userId ?? null,
    displayName: p.displayName,
    owedAmountMinor: amounts[idx].toString(),
  }));

  return {
    splits,
    allocatedMinor: total.toString(),
    remainingMinor: '0',
    isValid: true,
    errors: [],
  };
}

export function calculateExactSplits(
  totalAmountMinor: string,
  participants: SplitParticipant[],
  exactMinorByMember: Record<string, string>,
): SplitCalculationResult {
  const total = toPaiseBigInt(totalAmountMinor);
  const errors: string[] = [];
  if (participants.length === 0) {
    errors.push('Select at least one participant.');
  }
  if (total <= 0n) {
    errors.push('Total amount must be greater than zero.');
  }

  let allocated = 0n;
  const splits: ExpenseSplitInput[] = participants.map((p) => {
    const val = toPaiseBigInt(exactMinorByMember[p.memberId] ?? '0');
    if (val < 0n) {
      errors.push(`${p.displayName}'s amount cannot be negative.`);
    }
    allocated += val;
    return {
      memberId: p.memberId,
      userId: p.userId ?? null,
      displayName: p.displayName,
      owedAmountMinor: val.toString(),
    };
  });

  const remaining = total - allocated;
  if (remaining !== 0n) {
    errors.push('Exact split amounts must sum to the total expense.');
  }

  return {
    splits,
    allocatedMinor: allocated.toString(),
    remainingMinor: remaining.toString(),
    isValid: errors.length === 0 && total > 0n && participants.length > 0,
    errors,
  };
}

export function calculatePercentageSplits(
  totalAmountMinor: string,
  participants: SplitParticipant[],
  percentageBpsByMember: Record<string, number>,
): SplitCalculationResult {
  const total = toPaiseBigInt(totalAmountMinor);
  const errors: string[] = [];
  if (participants.length === 0) {
    errors.push('Select at least one participant.');
  }

  const weights: bigint[] = [];
  let totalBps = 0;

  for (const p of participants) {
    const bps = Math.round(percentageBpsByMember[p.memberId] ?? 0);
    if (bps < 0) {
      errors.push(`${p.displayName}'s percentage cannot be negative.`);
    }
    totalBps += bps;
    weights.push(BigInt(Math.max(0, bps)));
  }

  if (totalBps !== 10000) {
    errors.push(`Percentages must total 100.00% (currently ${(totalBps / 100).toFixed(2)}%).`);
  }

  const amounts =
    totalBps === 10000 && total > 0n
      ? distributeProportionally(total, weights)
      : participants.map(() => 0n);

  const allocated = amounts.reduce((a, b) => a + b, 0n);
  const splits: ExpenseSplitInput[] = participants.map((p, idx) => ({
    memberId: p.memberId,
    userId: p.userId ?? null,
    displayName: p.displayName,
    owedAmountMinor: amounts[idx].toString(),
    percentageBps: Math.round(percentageBpsByMember[p.memberId] ?? 0),
  }));

  return {
    splits,
    allocatedMinor: allocated.toString(),
    remainingMinor: (total - allocated).toString(),
    isValid: errors.length === 0 && total > 0n && participants.length > 0,
    errors,
  };
}

export function calculateShareSplits(
  totalAmountMinor: string,
  participants: SplitParticipant[],
  sharesByMember: Record<string, number>,
): SplitCalculationResult {
  const total = toPaiseBigInt(totalAmountMinor);
  const errors: string[] = [];
  if (participants.length === 0) {
    errors.push('Select at least one participant.');
  }

  const weights: bigint[] = [];
  let totalShares = 0;

  for (const p of participants) {
    const s = Math.max(0, Math.round(sharesByMember[p.memberId] ?? 0));
    totalShares += s;
    weights.push(BigInt(s));
  }

  if (totalShares <= 0) {
    errors.push('Total shares must be at least 1.');
  }

  const amounts =
    totalShares > 0 && total > 0n
      ? distributeProportionally(total, weights)
      : participants.map(() => 0n);

  const allocated = amounts.reduce((a, b) => a + b, 0n);
  const splits: ExpenseSplitInput[] = participants.map((p, idx) => ({
    memberId: p.memberId,
    userId: p.userId ?? null,
    displayName: p.displayName,
    owedAmountMinor: amounts[idx].toString(),
    shares: Math.max(0, Math.round(sharesByMember[p.memberId] ?? 0)),
  }));

  return {
    splits,
    allocatedMinor: allocated.toString(),
    remainingMinor: (total - allocated).toString(),
    isValid: errors.length === 0 && total > 0n && participants.length > 0,
    errors,
  };
}

export function calculateAdjustmentSplits(
  totalAmountMinor: string,
  participants: SplitParticipant[],
  adjustmentMinorByMember: Record<string, string>,
): SplitCalculationResult {
  const total = toPaiseBigInt(totalAmountMinor);
  const errors: string[] = [];
  if (participants.length === 0) {
    return {
      splits: [],
      allocatedMinor: '0',
      remainingMinor: total.toString(),
      isValid: false,
      errors: ['Select at least one participant.'],
    };
  }

  let totalAdjustments = 0n;
  const adjList = participants.map((p) => {
    const adj = toPaiseBigInt(adjustmentMinorByMember[p.memberId] ?? '0');
    totalAdjustments += adj;
    return adj;
  });

  const basePool = total - totalAdjustments;
  if (basePool < 0n) {
    errors.push('Adjustments exceed the total expense amount.');
  }

  const baseAmounts =
    basePool >= 0n
      ? distributeProportionally(basePool, participants.map(() => 1n))
      : participants.map(() => 0n);

  let allocated = 0n;
  const splits: ExpenseSplitInput[] = participants.map((p, idx) => {
    const owed = baseAmounts[idx] + adjList[idx];
    if (owed < 0n) {
      errors.push(`${p.displayName}'s net share cannot be negative.`);
    }
    allocated += owed;
    return {
      memberId: p.memberId,
      userId: p.userId ?? null,
      displayName: p.displayName,
      owedAmountMinor: owed.toString(),
      adjustmentMinor: adjList[idx].toString(),
    };
  });

  return {
    splits,
    allocatedMinor: allocated.toString(),
    remainingMinor: (total - allocated).toString(),
    isValid: errors.length === 0 && total > 0n && allocated === total,
    errors,
  };
}

export function calculateItemizedSplits(
  participants: SplitParticipant[],
  items: ExpenseItemInput[],
  extraCharges: ExpenseExtraChargesInput,
): SplitCalculationResult & { computedTotalMinor: string } {
  const errors: string[] = [];
  if (participants.length === 0) {
    errors.push('Select at least one participant.');
  }
  if (items.length === 0) {
    errors.push('Add at least one item.');
  }

  const memberSubtotal = new Map<string, bigint>();
  for (const p of participants) {
    memberSubtotal.set(p.memberId, 0n);
  }

  let itemsTotal = 0n;
  for (const item of items) {
    const itemAmt = toPaiseBigInt(item.amountMinor);
    if (itemAmt <= 0n) {
      errors.push(`Item "${item.name || 'Untitled'}" must have an amount greater than zero.`);
      continue;
    }
    const validAssignees = item.assignedMemberIds.filter((id) => memberSubtotal.has(id));
    if (validAssignees.length === 0) {
      errors.push(`Assign "${item.name || 'Untitled'}" to at least one person.`);
      continue;
    }
    itemsTotal += itemAmt;
    const perAssignee = distributeProportionally(
      itemAmt,
      validAssignees.map(() => 1n),
    );
    validAssignees.forEach((memberId, idx) => {
      memberSubtotal.set(memberId, (memberSubtotal.get(memberId) ?? 0n) + perAssignee[idx]);
    });
  }

  const tax = toPaiseBigInt(extraCharges.taxMinor ?? '0');
  const tip = toPaiseBigInt(extraCharges.tipMinor ?? '0');
  const service = toPaiseBigInt(extraCharges.serviceChargeMinor ?? '0');
  const discount = toPaiseBigInt(extraCharges.discountMinor ?? '0');
  const netExtra = tax + tip + service - discount;
  const grandTotal = itemsTotal + netExtra;

  if (grandTotal <= 0n && itemsTotal > 0n) {
    errors.push('Discounts cannot exceed the subtotal and extra charges.');
  }

  const extraWeights = participants.map((p) => {
    if (extraCharges.allocationMode === 'EQUAL') return 1n;
    return memberSubtotal.get(p.memberId) ?? 0n;
  });

  const extraShares =
    netExtra !== 0n && participants.length > 0
      ? distributeProportionally(netExtra, extraWeights)
      : participants.map(() => 0n);

  let allocated = 0n;
  const splits: ExpenseSplitInput[] = participants.map((p, idx) => {
    const base = memberSubtotal.get(p.memberId) ?? 0n;
    const finalAmt = base + extraShares[idx];
    const safeFinal = finalAmt < 0n ? 0n : finalAmt;
    allocated += safeFinal;
    return {
      memberId: p.memberId,
      userId: p.userId ?? null,
      displayName: p.displayName,
      owedAmountMinor: safeFinal.toString(),
    };
  });

  return {
    splits,
    allocatedMinor: allocated.toString(),
    remainingMinor: (grandTotal - allocated).toString(),
    computedTotalMinor: (grandTotal > 0n ? grandTotal : 0n).toString(),
    isValid: errors.length === 0 && grandTotal > 0n && allocated === grandTotal,
    errors,
  };
}

export function validatePayersTotal(
  totalAmountMinor: string,
  payers: ExpensePayerInput[],
): { isValid: boolean; paidMinor: string; remainingMinor: string; error: string | null } {
  const total = toPaiseBigInt(totalAmountMinor);
  const paid = payers.reduce((acc, p) => acc + toPaiseBigInt(p.paidAmountMinor), 0n);
  const remaining = total - paid;
  if (payers.length === 0) {
    return { isValid: false, paidMinor: '0', remainingMinor: total.toString(), error: 'Select at least one payer.' };
  }
  if (remaining !== 0n) {
    return {
      isValid: false,
      paidMinor: paid.toString(),
      remainingMinor: remaining.toString(),
      error: 'Paid amounts must equal the total expense.',
    };
  }
  return { isValid: true, paidMinor: paid.toString(), remainingMinor: '0', error: null };
}

export function formatSplitMethodLabel(method: SplitMethod): string {
  switch (method) {
    case SplitMethod.EQUAL:
      return 'Equal';
    case SplitMethod.EXACT:
      return 'Exact Amounts';
    case SplitMethod.PERCENTAGE:
      return 'Percentages';
    case SplitMethod.SHARES:
      return 'Shares';
    case SplitMethod.ADJUSTMENT:
      return 'Adjustments';
    case SplitMethod.ITEMIZED:
      return 'Itemized';
  }
}
