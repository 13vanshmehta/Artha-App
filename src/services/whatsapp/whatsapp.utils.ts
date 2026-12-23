import {
  type CountryCode,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';

export const DEFAULT_PHONE_COUNTRY: CountryCode = 'IN';

export function normalizePhoneE164(
  raw?: string | null,
  defaultCountry: CountryCode = DEFAULT_PHONE_COUNTRY,
): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = parsePhoneNumberFromString(trimmed, {
    defaultCountry,
    extract: false,
  });
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

export function isValidWhatsAppPhone(
  raw?: string | null,
  defaultCountry: CountryCode = DEFAULT_PHONE_COUNTRY,
): boolean {
  const e164 = normalizePhoneE164(raw, defaultCountry);
  if (!e164) return false;
  const digits = e164.replace(/^\+/, '');
  return /^[1-9]\d{7,14}$/.test(digits);
}

export function buildWhatsAppClickToChatUrl(
  phoneE164OrDigits: string,
  message: string,
): string {
  const digits = normalizePhoneE164('+' + phoneE164OrDigits.trim().replace(/^\+/, ''))?.slice(1) ?? '';
  if (!/^[1-9]\d{7,14}$/.test(digits)) {
    throw new Error('Invalid WhatsApp number');
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function extractFirstName(fullName?: string | null): string {
  const clean = (fullName ?? '').replace(/\s*\(You\)\s*$/i, '').trim();
  if (!clean) return 'there';
  return clean.split(/\s+/)[0] || 'there';
}
