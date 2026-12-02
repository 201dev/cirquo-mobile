import { Linking } from 'react-native';

export type DialResult =
  | { ok: true }
  | { ok: false; message: string };

/**
 * Strips formatting characters and validates a dialable phone number (8–15 digits,
 * optional leading "+") to prevent malformed or injected `tel:` URIs.
 */
export function sanitizePhoneForDial(
  rawPhone: string | undefined | null,
): string | null {
  if (!rawPhone) return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;

  const hasLeadingPlus = trimmed.startsWith('+');
  const withoutFormatting = trimmed.replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(withoutFormatting)) {
    return null;
  }

  const digits = withoutFormatting.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return null;
  }

  return hasLeadingPlus ? `+${digits}` : digits;
}

export function buildTelUrl(rawPhone: string | undefined | null): string | null {
  const sanitized = sanitizePhoneForDial(rawPhone);
  return sanitized ? `tel:${sanitized}` : null;
}

export async function openPhoneDialer(
  rawPhone: string | undefined | null,
): Promise<DialResult> {
  const url = buildTelUrl(rawPhone);
  if (!url) {
    return {
      ok: false,
      message: 'Nomor telepon belum tersedia untuk kontak ini.',
    };
  }

  try {
    await Linking.openURL(url);
    return { ok: true };
  } catch {
    return {
      ok: false,
      message: 'Aplikasi telepon tidak dapat dibuka pada perangkat ini.',
    };
  }
}
