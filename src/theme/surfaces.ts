/**
 * Soft "wallet" look shared by Home, Insights, Tracker and the entry sheet:
 * soft cards on a plain page, inner panels, near-black ink and four accents.
 */
export interface SurfaceTokens {
  page: string;
  card: string;
  cardBorder: string;
  panel: string;
  control: string;
  ink: string;
  muted: string;
  hairline: string;
  track: string;
  /** Filled primary button / active nav circle, and the ink that sits on it. */
  solid: string;
  onSolid: string;
  green: string;
  yellow: string;
  blue: string;
  coral: string;
}

const light: SurfaceTokens = {
  page: '#FFFFFF',
  card: '#F6F6F9',
  cardBorder: '#F0F0F4',
  panel: '#FFFFFF',
  control: '#F2F2F5',
  ink: '#17181A',
  muted: '#6E7178',
  hairline: '#E9E9EE',
  track: '#E3E4E9',
  solid: '#242528',
  onSolid: '#FFFFFF',
  green: '#14A44A',
  yellow: '#F5C443',
  blue: '#5FB0DC',
  coral: '#EE6B5B',
};

const dark: SurfaceTokens = {
  page: '#000000',
  card: '#131315',
  cardBorder: '#1F1F23',
  panel: '#1D1D20',
  control: '#1A1A1D',
  ink: '#FFFFFF',
  muted: '#A0A2A9',
  hairline: '#26262A',
  track: '#323238',
  solid: '#FFFFFF',
  onSolid: '#17181A',
  green: '#34C86B',
  yellow: '#F7CE5B',
  blue: '#74BFE8',
  coral: '#F47F70',
};

export const getSurfaces = (isDark: boolean): SurfaceTokens => (isDark ? dark : light);

/** Colours for the spending bar and its legend, biggest category first. */
export const getSegmentColors = (isDark: boolean): string[] => {
  const s = getSurfaces(isDark);
  return [s.green, s.yellow, s.blue, s.coral, '#9B8AE0', '#C2A27C'];
};

export interface AccountCardTint {
  from: string;
  to: string;
  /** Text colour that reads on the card. */
  ink: string;
}

/** Card gradients for accounts, in the order the accounts are shown. */
const ACCOUNT_CARD_TINTS: AccountCardTint[] = [
  { from: '#E8701F', to: '#DE3560', ink: '#FFFFFF' },
  { from: '#A9B2C4', to: '#D5D8E0', ink: '#17181A' },
  { from: '#2F5BE0', to: '#3F77E8', ink: '#FFFFFF' },
  { from: '#157F58', to: '#23936B', ink: '#FFFFFF' },
  { from: '#6A45CF', to: '#9650CF', ink: '#FFFFFF' },
  { from: '#3A3C42', to: '#5A5D66', ink: '#FFFFFF' },
];

export const accountCardTint = (index: number): AccountCardTint =>
  ACCOUNT_CARD_TINTS[index % ACCOUNT_CARD_TINTS.length];
