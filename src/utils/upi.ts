/**
 * UPI deep links (NPCI "upi://pay" intent). Any UPI app on the phone (GPay,
 * PhonePe, Paytm, BHIM, bank apps) handles them. The app never sees whether a
 * payment succeeded, so callers must ask the user before recording it.
 */

const VPA_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

export function isValidUpiId(value: string | null | undefined): boolean {
  return !!value && VPA_RE.test(value.trim());
}

/** Minor units → "1234.50" (UPI wants rupees with two decimals). */
export function minorToUpiAmount(amountMinor: string | bigint): string {
  const v = typeof amountMinor === 'bigint' ? amountMinor : BigInt(amountMinor || '0');
  const abs = v < 0n ? -v : v;
  const rupees = abs / 100n;
  const paise = (abs % 100n).toString().padStart(2, '0');
  return `${rupees}.${paise}`;
}

export function buildUpiPayUrl(params: {
  payeeVpa: string;
  payeeName: string;
  amountMinor: string | bigint;
  note?: string;
  currency?: string;
}): string {
  const query = [
    ['pa', params.payeeVpa.trim()],
    ['pn', params.payeeName.trim().slice(0, 50) || 'Artha user'],
    ['am', minorToUpiAmount(params.amountMinor)],
    ['cu', params.currency ?? 'INR'],
    ...(params.note ? [['tn', params.note.slice(0, 80)]] : []),
  ]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `upi://pay?${query}`;
}

/** UPI moves Indian rupees only. */
export function canPayWithUpi(currency: string, payeeVpa: string | null | undefined): boolean {
  return currency === 'INR' && isValidUpiId(payeeVpa);
}

/**
 * A friendly "please pay me" message. Includes a tappable UPI link when the
 * requester has a UPI ID, so the other person can pay in one tap.
 */
export function buildPaymentRequestMessage(params: {
  requesterName: string;
  requesterUpiId?: string | null;
  amountLabel: string;
  amountMinor: string;
  currency: string;
  context?: string;
}): string {
  const lines = [
    `Hi! Quick reminder from Artha: you owe me ${params.amountLabel}${
      params.context ? ` for ${params.context}` : ''
    }.`,
  ];
  if (canPayWithUpi(params.currency, params.requesterUpiId)) {
    lines.push(
      '',
      `Pay by UPI: ${buildUpiPayUrl({
        payeeVpa: params.requesterUpiId!,
        payeeName: params.requesterName,
        amountMinor: params.amountMinor,
        note: params.context ? `Artha: ${params.context}` : 'Artha settle up',
      })}`,
      `UPI ID: ${params.requesterUpiId}`,
    );
  }
  lines.push('', 'Thanks!');
  return lines.join('\n');
}
