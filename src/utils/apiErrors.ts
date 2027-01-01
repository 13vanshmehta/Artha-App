import { describeTransactionDay } from './date';

/** What to show a person when a request fails: a short title and one clear sentence. */
export interface FriendlyError {
  title: string;
  message: string;
}

interface ErrorLike {
  statusCode?: number;
  errorCode?: string;
  message?: string;
  details?: Record<string, unknown>;
}

/** Titles per backend error code. The server's message is used as the body unless overridden below. */
const TITLES: Record<string, string> = {
  NETWORK_ERROR: 'No Connection',
  DATABASE_UNAVAILABLE: 'Service Unavailable',
  INVALID_TRANSACTION_SHAPE: 'Missing Details',
  VALIDATION_ERROR: 'Check Your Entry',
  PAYEE_REQUIRED: 'Name Required',
  PAYMENT_METHOD_REQUIRED: 'Payment Method Required',
  PAYMENT_METHOD_NOT_ALLOWED: 'Payment Method Not Allowed',
  PAYMENT_INSTRUMENT_NOT_FOUND: 'Payment Method Missing',
  PAYMENT_INSTRUMENT_ARCHIVED: 'Payment Method Removed',
  PAYMENT_INSTRUMENT_MISMATCH: 'Payment Method Mismatch',
  ACCOUNT_NOT_FOUND: 'Account Missing',
  ACCOUNT_ARCHIVED: 'Account Archived',
  CATEGORY_NOT_FOUND: 'Category Missing',
  CATEGORY_ARCHIVED: 'Category Removed',
  CATEGORY_TYPE_MISMATCH: 'Wrong Category',
  CURRENCY_MISMATCH: 'Currency Mismatch',
  RELATED_TRANSACTION_NOT_FOUND: 'Expense Not Found',
  INVALID_RELATED_TRANSACTION: 'Check the Expense',
  REFUND_BEFORE_EXPENSE: 'Check the Date',
  TRANSACTION_HAS_REFUNDS: 'Has Refunds/Cashback',
  TRANSACTION_NOT_FOUND: 'Not Found',
  TRANSACTION_DELETED: 'Already Deleted',
  IDEMPOTENCY_KEY_REUSED: 'Already Saved',
  LIMIT_REACHED: 'Limit Reached',
  ADJUSTMENTS_RETIRED: 'Use an income or expense',
  OPENING_BALANCE_LOCKED: 'Opening Balance Locked',
  INVALID_PAYMENTS: 'Check the split payment',
  DUPLICATE_NAME: 'Name Taken',
  INVALID_DATE_RANGE: 'Check the Dates',
  INVALID_OCCURRED_AT: 'Check the Date',
  THROTTLED: 'Slow Down',
  TOO_MANY_REQUESTS: 'Slow Down',
};

/**
 * Turns any thrown error (ApiError from apiClient, or anything else) into text
 * for a toast. `action` names what failed, e.g. "save the transaction".
 */
export function describeApiError(err: unknown, action = 'complete that'): FriendlyError {
  const e = (err ?? {}) as ErrorLike;
  const code = typeof e.errorCode === 'string' ? e.errorCode : '';
  const status = typeof e.statusCode === 'number' ? e.statusCode : undefined;
  const rawMessage = e.message as unknown;
  const serverMessage = Array.isArray(rawMessage)
    ? rawMessage
        .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        .slice(0, 2)
        .join('. ')
    : typeof rawMessage === 'string'
      ? rawMessage.trim()
      : '';

  switch (code) {
    case 'NETWORK_ERROR':
      return {
        title: TITLES.NETWORK_ERROR,
        message: `Couldn't reach Artha to ${action}. Check your connection and try again.`,
      };
    case 'REFUND_BEFORE_EXPENSE': {
      const at = e.details?.expenseOccurredAt;
      return {
        title: TITLES.REFUND_BEFORE_EXPENSE,
        message:
          typeof at === 'string'
            ? `The expense was ${describeTransactionDay(at)}. A refund/cashback must be on that day or later.`
            : 'A refund/cashback cannot be dated before its expense.',
      };
    }
    case 'TRANSACTION_HAS_REFUNDS':
      return {
        title: TITLES.TRANSACTION_HAS_REFUNDS,
        message: 'This expense has refunds/cashback linked to it. Delete those first.',
      };
    case 'INVALID_TRANSACTION_SHAPE': {
      const fieldErrors = e.details?.fieldErrors;
      const first = Array.isArray(fieldErrors)
        ? (fieldErrors[0] as { message?: unknown } | undefined)?.message
        : undefined;
      return {
        title: TITLES.INVALID_TRANSACTION_SHAPE,
        message: typeof first === 'string' ? first : serverMessage || 'Some details are missing.',
      };
    }
  }

  if (code === 'THROTTLED' || code === 'TOO_MANY_REQUESTS' || status === 429) {
    return {
      title: 'Slow Down',
      message: 'Too many requests in a short time. Wait a moment and try again.',
    };
  }
  if (status !== undefined && status >= 500) {
    return {
      title: code === 'DATABASE_UNAVAILABLE' ? TITLES.DATABASE_UNAVAILABLE : 'Something Went Wrong',
      message: `We couldn't ${action} right now. Nothing was changed; please try again.`,
    };
  }

  const title = TITLES[code] ?? `Couldn't ${action}`;
  // Ledger messages are written for people; fall back only when there is none.
  const friendlyMessages: Record<string, string> = {
    ADJUSTMENTS_RETIRED: 'Balance adjustments are no longer used. Add an income or expense instead.',
    OPENING_BALANCE_LOCKED: 'This starting balance is already set. Add an income or expense to fix the balance.',
    INVALID_PAYMENTS: 'The split payment amounts must add up to the total and use different accounts.',
  };
  const message =
    friendlyMessages[code] ||
    serverMessage && !/^Request could not be completed\.?$/i.test(serverMessage)
      ? serverMessage
      : `We couldn't ${action}. Please try again.`;
  return { title, message };
}
