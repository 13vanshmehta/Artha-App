import { AppIconName } from './AppIcon';

export interface CategoryIcon {
  name: AppIconName;
  /** Circle colour, and the symbol colour that reads on it. */
  background: string;
  ink: string;
  /** Soft colour inside the symbol, for shapes that close. */
  fill: string;
}

interface CategoryStyle {
  icon: AppIconName;
  background: string;
  ink?: string;
  /** Symbol made of closed shapes, so it can be filled in. */
  solid?: boolean;
  /** For circles that would vanish on a black page. */
  dark?: { background: string; ink: string };
  /** Words in a category name that pick this style. Earlier styles win. */
  words: string[];
}

const DARK_INK = '#17181A';

const STYLES: CategoryStyle[] = [
  { icon: 'Fuel', solid: true, background: '#E2572B', words: ['fuel', 'petrol', 'diesel', 'cng'] },
  { icon: 'Pill', solid: true, background: '#0E8F83', words: ['supplement', 'supplements', 'vitamin', 'vitamins', 'protein'] },
  { icon: 'ShoppingBasket', solid: true, background: '#1B9A4B', words: ['grocery', 'groceries', 'vegetables', 'milk', 'kirana'] },
  { icon: 'Coffee', solid: true, background: '#8A5A3B', words: ['coffee', 'cafe', 'tea', 'chai', 'snacks'] },
  {
    icon: 'Utensils',
    background: '#FBC02D',
    ink: DARK_INK,
    words: ['food', 'dining', 'restaurant', 'restaurants', 'lunch', 'dinner', 'breakfast', 'meal', 'meals'],
  },
  { icon: 'ShoppingBag', solid: true, background: '#DE3E7B', words: ['shopping', 'clothes', 'clothing', 'shoes', 'fashion'] },
  { icon: 'Plane', solid: true, background: '#1F7FD1', words: ['travel', 'trip', 'flight', 'flights', 'hotel', 'vacation'] },
  {
    icon: 'Car', solid: true,
    background: DARK_INK,
    dark: { background: '#FFFFFF', ink: DARK_INK },
    words: ['transport', 'transportation', 'taxi', 'cab', 'auto', 'bus', 'metro', 'train', 'commute', 'parking'],
  },
  { icon: 'Dumbbell', background: '#3D5A80', words: ['gym', 'fitness', 'sport', 'sports', 'workout'] },
  { icon: 'HeartPulse', solid: true, background: '#D93A3F', words: ['health', 'medical', 'medicine', 'medicines', 'doctor', 'hospital'] },
  { icon: 'Smartphone', solid: true, background: '#2A6FDB', words: ['mobile', 'phone', 'recharge', 'internet', 'wifi'] },
  { icon: 'Zap', solid: true, background: '#4B57D1', words: ['bill', 'bills', 'utilities', 'electricity', 'water', 'gas'] },
  { icon: 'Film', solid: true, background: '#8A4BD6', words: ['entertainment', 'movie', 'movies', 'games', 'gaming', 'music', 'fun'] },
  { icon: 'Repeat', background: '#6D4BC9', words: ['subscription', 'subscriptions', 'membership'] },
  { icon: 'GraduationCap', solid: true, background: '#0B7F99', words: ['education', 'school', 'college', 'course', 'courses', 'books', 'tuition'] },
  { icon: 'Landmark', background: '#5B6472', words: ['emi', 'loan', 'loans', 'bank', 'tax', 'taxes', 'insurance', 'fees'] },
  { icon: 'Home', solid: true, background: '#B0632A', words: ['rent', 'home', 'house', 'household', 'housing', 'furniture'] },
  { icon: 'TrendingUp', background: '#0F7A5C', words: ['investment', 'investments', 'stocks', 'savings', 'sip'] },
  { icon: 'HandCoins', background: '#2E8B57', words: ['allowance', 'repayment', 'reimbursement', 'refund', 'cashback', 'lent', 'borrowed', 'settlement'] },
  { icon: 'Gift', solid: true, background: '#C2459B', words: ['gift', 'gifts', 'donation', 'donations', 'charity'] },
  { icon: 'Laptop', solid: true, background: '#3B6EA8', words: ['freelance', 'freelancing'] },
  { icon: 'Briefcase', solid: true, background: '#157F58', words: ['salary', 'business', 'bonus', 'wages'] },
  { icon: 'Banknote', solid: true, background: '#157F58', words: ['income', 'interest', 'cash'] },
  { icon: 'ArrowLeftRight', background: '#5B6472', words: ['transfer'] },
  { icon: 'SlidersHorizontal', background: '#5B6472', words: ['adjustment'] },
];

const BY_WORD = new Map<string, CategoryStyle>();
for (const style of STYLES) {
  for (const word of style.words) if (!BY_WORD.has(word)) BY_WORD.set(word, style);
}

function wordsOf(name: string): string[] {
  return name.toLowerCase().split(/[\s&/,()\-_.]+/).filter(Boolean);
}

/** Neutral grey circle for categories with no symbol. */
function neutralIconColors(isDark: boolean): { background: string; ink: string } {
  return isDark ? { background: '#3A3A41', ink: '#FFFFFF' } : { background: '#DFE1E7', ink: '#3B3E45' };
}

/** Circle that sits quietly on a soft card. */
export function quietIconColors(isDark: boolean): { background: string; ink: string } {
  return isDark ? { background: '#2C2C30', ink: '#FFFFFF' } : { background: '#FFFFFF', ink: '#17181A' };
}

/**
 * The symbol for a category, picked from the words in its name so the user's
 * own categories ("Allowance (Dad)", "Petrol") get one too. Null when no word
 * is known.
 */
export function findCategoryIcon(category: string | null | undefined, isDark: boolean): CategoryIcon | null {
  let best: CategoryStyle | undefined;
  for (const word of wordsOf(category ?? '')) {
    const style = BY_WORD.get(word);
    if (style && (!best || STYLES.indexOf(style) < STYLES.indexOf(best))) best = style;
  }
  if (!best) return null;
  const { background, ink } = (isDark && best.dark) || { background: best.background, ink: best.ink ?? '#FFFFFF' };
  const fill = !best.solid ? 'none' : ink === DARK_INK ? 'rgba(23,24,26,0.22)' : 'rgba(255,255,255,0.32)';
  return { name: best.icon, background, ink, fill };
}

export function getCategoryIcon(category: string | null | undefined, isDark: boolean): CategoryIcon {
  return findCategoryIcon(category, isDark) ?? { name: 'Tag', fill: 'none', ...neutralIconColors(isDark) };
}

const PERSON_WORDS = ['repayment', 'reimbursement', 'allowance', 'lent', 'borrowed', 'settlement'];

/** Money given to or got from a person rather than a shop. */
export function isPersonCategory(category: string | null | undefined): boolean {
  return wordsOf(category ?? '').some((word) => PERSON_WORDS.includes(word));
}

/** "John Walker" → "JW". Empty when there are no letters or digits to show. */
export function initialsOf(name: string | null | undefined): string {
  return (name ?? '')
    .split(/[\s\-_.,()&/]+/)
    .map((word) => Array.from(word)[0] ?? '')
    .filter((ch) => ch.toLowerCase() !== ch.toUpperCase() || /[0-9]/.test(ch))
    .slice(0, 2)
    .join('')
    .toUpperCase();
}
