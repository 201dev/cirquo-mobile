import { Linking } from 'react-native';
import {
  buildTelUrl,
  openPhoneDialer,
  sanitizePhoneForDial,
} from '@/lib/phone';

describe('Driver phone dialer helper', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('sanitizes Indonesian & international phone numbers and rejects invalid/injected input', () => {
    expect(sanitizePhoneForDial('0812-3456-7805')).toBe('081234567805');
    expect(sanitizePhoneForDial('+62 812 (3456) 7805')).toBe('+6281234567805');
    expect(buildTelUrl('0812 3456 7805')).toBe('tel:081234567805');

    expect(sanitizePhoneForDial('')).toBeNull();
    expect(sanitizePhoneForDial('12345')).toBeNull();
    expect(sanitizePhoneForDial('08123456789;ext=99')).toBeNull();
    expect(sanitizePhoneForDial('tel:08123456789')).toBeNull();
    expect(buildTelUrl(undefined)).toBeNull();
  });

  test('opens native dialer via Linking.openURL and handles errors gracefully', async () => {
    const openSpy = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValueOnce(undefined);

    const okRes = await openPhoneDialer('0812-3456-7805');
    expect(okRes).toEqual({ ok: true });
    expect(openSpy).toHaveBeenCalledWith('tel:081234567805');

    const missingRes = await openPhoneDialer(null);
    expect(missingRes.ok).toBe(false);

    jest.spyOn(Linking, 'openURL').mockRejectedValueOnce(new Error('no dialer'));
    const errRes = await openPhoneDialer('081234567805');
    expect(errRes.ok).toBe(false);
  });
});
