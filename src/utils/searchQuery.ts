import { toLocalDateKey } from './date';

export interface ParsedSearch {
  /** What is left to look for in names, notes and categories. */
  text: string;
  /** Set when the words are an amount, e.g. "1,349" or "₹99.50". */
  amountMinor?: string;
  /** Set when a day, week, month or year was mentioned. Dates are inclusive. */
  range?: { from: string; to: string; label: string };
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const monthIndex = (word: string) => MONTHS.findIndex((m) => m.startsWith(word.toLowerCase().slice(0, 3)));

type Rule = [RegExp, (m: RegExpMatchArray, now: Date) => [Date, Date, string] | null];

const day = (now: Date, back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
const monday = (now: Date) => day(now, (now.getDay() + 6) % 7);
const monthOf = (year: number, month: number): [Date, Date, string] => {
  const from = new Date(year, month, 1);
  return [from, new Date(year, month + 1, 0), from.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })];
};

const dayOfMonth = (d: string, monthWord: string, year: string | undefined, now: Date): [Date, Date, string] | null => {
  const month = monthIndex(monthWord);
  let date = new Date(year ? Number(year) : now.getFullYear(), month, Number(d));
  // "27 dec" in January means the one just gone.
  if (!year && date > now) date = new Date(now.getFullYear() - 1, month, Number(d));
  if (date.getMonth() !== month) return null;
  return [date, date, date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })];
};

const RULES: Rule[] = [
  [/\btoday\b/i, (_m, now) => [day(now, 0), day(now, 0), 'Today']],
  [/\byesterday\b/i, (_m, now) => [day(now, 1), day(now, 1), 'Yesterday']],
  [/\bthis week\b/i, (_m, now) => [monday(now), day(now, 0), 'This week']],
  [/\blast week\b/i, (_m, now) => [day(monday(now), 7), day(monday(now), 1), 'Last week']],
  [/\bthis month\b/i, (_m, now) => monthOf(now.getFullYear(), now.getMonth())],
  [/\blast month\b/i, (_m, now) => monthOf(now.getFullYear(), now.getMonth() - 1)],
  [/\bthis year\b/i, (_m, now) => [new Date(now.getFullYear(), 0, 1), new Date(now.getFullYear(), 11, 31), String(now.getFullYear())]],
  [/\blast year\b/i, (_m, now) => [new Date(now.getFullYear() - 1, 0, 1), new Date(now.getFullYear() - 1, 11, 31), String(now.getFullYear() - 1)]],
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}(?:,? (20\\d\\d))?\\b`, 'i'), (m, now) => dayOfMonth(m[1], m[2], m[3], now)],
  [new RegExp(`\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (20\\d\\d))?\\b`, 'i'), (m, now) => dayOfMonth(m[2], m[1], m[3], now)],
  [
    new RegExp(`\\b${MONTH}(?: (20\\d\\d))?\\b`, 'i'),
    (m, now) => {
      const month = monthIndex(m[1]);
      return monthOf(m[2] ? Number(m[2]) : now.getFullYear() - (month > now.getMonth() ? 1 : 0), month);
    },
  ],
];

/** Understands "swiggy last month", "27 dec", "december 2026", "₹1,349" and plain words. */
export function parseSearch(query: string, now: Date = new Date()): ParsedSearch {
  let text = query.trim().replace(/\s+/g, ' ');
  let range: ParsedSearch['range'];
  for (const [pattern, toRange] of RULES) {
    const match = text.match(pattern);
    const found = match && toRange(match, now);
    if (!match || !found) continue;
    range = { from: toLocalDateKey(found[0]), to: toLocalDateKey(found[1]), label: found[2] };
    text = text.replace(match[0], ' ').replace(/\s+/g, ' ').trim().replace(/\b(in|on|for|from)$/i, '').trim();
    break;
  }
  const amount = text.match(/^(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?:\.(\d{1,2}))?$/i);
  const rupees = amount?.[1].replace(/,/g, '');
  const amountMinor =
    amount && rupees && rupees.length <= 12
      ? (BigInt(rupees) * 100n + BigInt((amount[2] ?? '').padEnd(2, '0') || '0')).toString()
      : undefined;
  return { text, range, ...(amountMinor && amountMinor !== '0' ? { amountMinor } : {}) };
}
