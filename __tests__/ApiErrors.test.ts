import { describeApiError } from '../src/utils/apiErrors';

describe('describeApiError', () => {
  it('explains a refund dated before its expense, with the expense day', () => {
    const r = describeApiError({
      statusCode: 422,
      errorCode: 'REFUND_BEFORE_EXPENSE',
      message: 'x',
      details: { expenseOccurredAt: '2026-12-01T10:00:00.000Z' },
    });
    expect(r.title).toBe('Check the Date');
    expect(r.message).toMatch(/1 Dec/);
  });

  it('uses the first field error for a missing field', () => {
    const r = describeApiError({
      statusCode: 400,
      errorCode: 'INVALID_TRANSACTION_SHAPE',
      message: 'a b',
      details: { fieldErrors: [{ field: 'relatedTransactionId', message: 'Choose the expense this refund is for.' }] },
    });
    expect(r).toEqual({ title: 'Missing Details', message: 'Choose the expense this refund is for.' });
  });

  it('never shows raw server failures or network errors as-is', () => {
    expect(describeApiError({ statusCode: 500, errorCode: 'INTERNAL_ERROR', message: 'boom' }, 'save the transaction').message)
      .toBe("We couldn't save the transaction right now. Nothing was changed; please try again.");
    expect(describeApiError({ statusCode: 0, errorCode: 'NETWORK_ERROR' }, 'save the transaction').title).toBe('No Connection');
    expect(describeApiError({ statusCode: 429 }).title).toBe('Slow Down');
  });

  it('keeps human server messages and handles non-API errors', () => {
    expect(describeApiError({ statusCode: 409, errorCode: 'TRANSACTION_HAS_REFUNDS', message: 'x' }).message)
      .toMatch(/Delete those first/);
    expect(describeApiError(new Error('Oops'), 'remove the account')).toEqual({
      title: "Couldn't remove the account",
      message: 'Oops',
    });
    expect(describeApiError(undefined, 'save').message).toBe("We couldn't save. Please try again.");
  });
});
