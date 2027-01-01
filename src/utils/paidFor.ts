import { SharedExpenseKind, SharedExpenseView } from '../api/groupsTypes';

/**
 * Plain-language labels for older shared entries that are not splits:
 * "paid for someone" (PAID_FOR) and "gave money" (MONEY_GIVEN). The app no
 * longer creates these, but entries saved before still read sensibly.
 */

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
