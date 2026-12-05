import { buildTransactionLink, dateFromKey, parseArthaLink } from '../src/navigation/deepLinks';
import { notificationDeepLink } from '../src/services/notificationService';

describe('artha:// links', () => {
  it('round-trips a transaction link with its local day and notification', () => {
    const occurredAt = new Date(2026, 11, 1, 17, 36).toISOString(); // 1 Dec, local time
    const url = buildTransactionLink({ transactionId: 'tx-1', occurredAt, notificationId: 'artha-notif-1' });
    expect(url).toBe('artha://transaction/tx-1?date=2026-12-01&notification=artha-notif-1');
    expect(parseArthaLink(url)).toEqual({
      kind: 'transaction',
      transactionId: 'tx-1',
      date: '2026-12-01',
      notificationId: 'artha-notif-1',
    });
  });

  it('reads the add-expense shortcut and ignores anything else', () => {
    expect(parseArthaLink('artha://expense/new?source=shortcut')).toEqual({ kind: 'newExpense' });
    expect(parseArthaLink('https://evil.example/transaction/1')).toBeNull();
    expect(parseArthaLink('artha://transaction/')).toBeNull();
    expect(parseArthaLink(null)).toBeNull();
    expect(parseArthaLink('artha://transaction/tx?date=bad')).toMatchObject({ date: null });
  });

  it('builds a notification link only when it is about a transaction', () => {
    expect(notificationDeepLink({ id: 'n1', payload: { transactionId: 't9' } })).toBe(
      'artha://transaction/t9?notification=n1',
    );
    expect(notificationDeepLink({ id: 'n2', payload: undefined })).toBeUndefined();
  });

  it('turns a day key into local midnight', () => {
    expect(dateFromKey('2026-12-01')?.getDate()).toBe(1);
    expect(dateFromKey('nope')).toBeNull();
  });
});
