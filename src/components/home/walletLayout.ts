/** Strip of a card that shows above the card in front of it. */
export const CARD_STRIP = 44;
/** How much of the picked card shows. */
export const CARD_OPEN = 134;
/** Cards that stick out of the closed wallet. */
export const CLOSED_CARDS = 3;
/** Cards that fit in the opened wallet; the rest are behind Manage. */
export const MAX_CARDS = 6;
/** Put away: how much of the front card peeks out, then each card behind it. */
export const TUCKED_FRONT = 32;
export const TUCKED_STEP = 16;
/** Put away: lean of the cards, in degrees. */
export const TUCKED_TILT = 3.4;
const TOP_GAP = 8;
/** Leaning cards reach higher on one side. */
const TUCKED_TOP_GAP = 16;
const EMPTY_RISE = 58;

export interface WalletLayout {
  /** Space above the pocket. */
  rise: number;
  /** How far each card's top edge is above the pocket, front card first. */
  lifts: number[];
}

export function walletLayout(count: number, focused: number | null, tucked = false): WalletLayout {
  if (count === 0) return { rise: EMPTY_RISE, lifts: [] };
  if (tucked) {
    const shown = Math.min(count, CLOSED_CARDS) - 1;
    const lifts = Array.from({ length: count }, (_, i) => TUCKED_FRONT + Math.min(i, shown) * TUCKED_STEP);
    return { rise: lifts[count - 1] + TUCKED_TOP_GAP, lifts };
  }
  const lifts: number[] = [];
  let top = 0;
  for (let i = 0; i < count; i += 1) {
    // Closed: the fourth card onwards waits behind the third.
    if (focused !== null || i < CLOSED_CARDS) top += i === focused ? CARD_OPEN : CARD_STRIP;
    lifts.push(top);
  }
  return { rise: top + TOP_GAP, lifts };
}
