import { SharedExpenseKind, SharedExpenseView } from '../api/groupsTypes';

/**
 * Plain-language labels for shared entries that are not splits:
 * "paid for someone" (PAID_FOR) and "gave money" (MONEY_GIVEN).
 * In both, one person paid and the others owe the whole amount back.
 */

export type PaidForMode = 'I_PAID_FOR' | 'THEY_PAID_FOR' | 'I_GAVE' | 'THEY_GAVE';

export const PAID_FOR_MODES: { mode: PaidForMode; label: string; hint: string }[] = [
  { mode: 'I_PAID_FOR', label: 'I paid for them', hint: 'You paid for something that was theirs.' },
  { mode: 'THEY_PAID_FOR', label: 'They paid for me', hint: 'They paid for something that was yours.' },
  { mode: 'I_GAVE', label: 'I gave money', hint: 'You lent or handed them cash.' },
  { mode: 'THEY_GAVE', label: 'They gave me money', hint: 'They lent or handed you cash.' },
];

export function kindForMode(mode: PaidForMode): SharedExpenseKind {
  return mode === 'I_GAVE' || mode === 'THEY_GAVE' ? 'MONEY_GIVEN' : 'PAID_FOR';
}

/** True when the current user is the one who paid or gave. */
export function iAmPayer(mode: PaidForMode): boolean {
  return mode === 'I_PAID_FOR' || mode === 'I_GAVE';
}

/** Whether to show the "which account" picker, and what to call it. */
export function accountLabelForMode(mode: PaidForMode): string | null {
  if (iAmPayer(mode)) return 'Paid from';
  if (mode === 'THEY_GAVE') return 'Received into';
  return null; // They paid for me: no money moved in my accounts yet.
}

export function isPaidForKind(kind: SharedExpenseKind | undefined | null): boolean {
  return kind === 'PAID_FOR' || kind === 'MONEY_GIVEN';
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? 'someone';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]} and ${names.length - 1} others`;
}

/**
 * One line such as "You paid for Rahul", "Rahul paid for you",
 * "You gave Rahul money" or "Rahul gave you money". Returns null for splits.
 */
export function paidForLabel(
  expense: Pick<SharedExpenseView, 'kind' | 'payers' | 'splits'>,
  viewerId: string | null | undefined,
): string | null {
  if (!isPaidForKind(expense.kind)) return null;
  const payer = expense.payers[0];
  if (!payer) return null;
  const payerIsMe = Boolean(viewerId) && (payer.userId === viewerId || payer.memberId === viewerId);
  const receivers = expense.splits.filter((s) => s.memberId !== payer.memberId);
  const receiverIsMe = (s: (typeof receivers)[number]) =>
    Boolean(viewerId) && (s.userId === viewerId || s.memberId === viewerId);
  const includesMe = receivers.some(receiverIsMe);
  const others = receivers.filter((s) => !receiverIsMe(s)).map((s) => s.displayName ?? 'Member');
  const receiverText = payerIsMe
    ? joinNames(others)
    : includesMe
      ? others.length
        ? `you and ${joinNames(others)}`
        : 'you'
      : joinNames(others);
  const payerText = payerIsMe ? 'You' : payer.displayName ?? 'Someone';
  return expense.kind === 'MONEY_GIVEN'
    ? `${payerText} gave ${receiverText} money`
    : `${payerText} paid for ${receiverText}`;
}
