/** Whole rupees without a sign: 125000.4 → "1,25,000". */
export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(Math.abs(amount)) : 0;
  return safe.toLocaleString('en-IN');
}

/** "₹40k", "₹1.2L" for tight spots. */
export function formatCompactINR(amount: number): string {
  const abs = Math.abs(amount);
  const short = (value: number) => String(Number(value.toFixed(1)));
  if (abs >= 100000) return `₹${short(abs / 100000)}L`;
  if (abs >= 1000) return `₹${short(abs / 1000)}k`;
  return `₹${formatINR(abs)}`;
}

/** Sign, whole rupees and paise kept apart, so the paise can be drawn lighter. */
export function splitINR(amount: number): { sign: string; whole: string; fraction: string } {
  const safe = Number.isFinite(amount) ? amount : 0;
  const [whole, fraction] = Math.abs(safe)
    .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .split('.');
  return { sign: safe < 0 ? '−' : '', whole: whole || '0', fraction: fraction || '00' };
}
