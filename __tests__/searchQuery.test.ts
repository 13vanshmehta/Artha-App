import { parseSearch } from '../src/utils/searchQuery';

const now = new Date(2027, 0, 2, 21, 0); // Sat, 2 Jan 2027

describe('parseSearch', () => {
  it('keeps plain words as they are', () => {
    expect(parseSearch('  Asian  shoes ', now)).toEqual({ text: 'Asian shoes', range: undefined });
    // Names that only start like a month are not dates.
    expect(parseSearch('Decathlon', now).range).toBeUndefined();
    expect(parseSearch('Marriott', now).range).toBeUndefined();
  });

  it('reads amounts', () => {
    expect(parseSearch('1349', now).amountMinor).toBe('134900');
    expect(parseSearch('₹1,349.5', now).amountMinor).toBe('134950');
    expect(parseSearch('rs 99', now).amountMinor).toBe('9900');
    expect(parseSearch('flat 402', now).amountMinor).toBeUndefined();
  });

  it('reads dates, taking the most recent one when no year is given', () => {
    expect(parseSearch('yesterday', now)).toMatchObject({ text: '', range: { from: '2027-01-01', to: '2027-01-01' } });
    expect(parseSearch('27 dec', now).range).toMatchObject({ from: '2026-12-27', to: '2026-12-27' });
    expect(parseSearch('december', now).range).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    expect(parseSearch('last week', now).range).toMatchObject({ from: '2026-12-21', to: '2026-12-27' });
    expect(parseSearch('31 feb', now).range).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('combines words with a date', () => {
    expect(parseSearch('swiggy in last month', now)).toMatchObject({
      text: 'swiggy',
      range: { from: '2026-12-01', to: '2026-12-31' },
    });
  });
});
