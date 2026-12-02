import { PermissionsAndroid, Platform } from 'react-native';
import {
  createLiveKitAccessToken,
  isLiveKitConfigured,
  LIVEKIT_API_KEY_PLACEHOLDER,
  LIVEKIT_API_SECRET_PLACEHOLDER,
  LIVEKIT_URL_PLACEHOLDER,
} from '@/lib/livekit-token';
import {
  buildVoipEngineHtml,
  formatCallDuration,
  FREE_STUN_SERVERS,
  LIVEKIT_WEB_SDK_CDN,
  requestMicrophonePermission,
} from '@/lib/voip-audio';

function base64UrlToUint8Array(input: string): Uint8Array<ArrayBuffer> {
  const padded = input
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(input.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

describe('VoIP LiveKit JWT & audio engine', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    jest.restoreAllMocks();
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalOs,
    });
  });

  test('detects placeholder vs configured LiveKit Cloud credentials', () => {
    expect(
      isLiveKitConfigured(
        LIVEKIT_URL_PLACEHOLDER,
        LIVEKIT_API_KEY_PLACEHOLDER,
        LIVEKIT_API_SECRET_PLACEHOLDER,
      ),
    ).toBe(false);
    expect(
      isLiveKitConfigured('ws://insecure.livekit.cloud', 'APIabc', 'secret123'),
    ).toBe(false);
    expect(
      isLiveKitConfigured('wss://cirquo-demo.livekit.cloud', 'APIabc', 'secret123'),
    ).toBe(true);
  });

  test('signs a verifiable HS256 LiveKit JWT scoped to audio-only room', async () => {
    const secret = 'super-secret-livekit-key-for-testing-12345';
    const token = await createLiveKitAccessToken({
      apiKey: 'APIcirquo123',
      apiSecret: secret,
      identity: 'driver-user_1',
      name: 'Raka Driver',
      roomName: 'cirquo-order-ord_99',
      ttlSeconds: 900,
      nowSeconds: 1_770_000_000,
    });

    const parts = token.split('.');
    expect(parts).toHaveLength(3);

    const header = JSON.parse(
      new TextDecoder().decode(base64UrlToUint8Array(parts[0])),
    );
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlToUint8Array(parts[1])),
    );

    expect(header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(payload).toEqual({
      iss: 'APIcirquo123',
      sub: 'driver-user_1',
      name: 'Raka Driver',
      nbf: 1_769_999_995,
      exp: 1_770_000_900,
      video: {
        room: 'cirquo-order-ord_99',
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishSources: ['microphone'],
      },
    });

    // Cryptographically verify the HMAC-SHA256 signature.
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      base64UrlToUint8Array(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    expect(valid).toBe(true);
  });

  test('requests Android RECORD_AUDIO permission and formats call durations', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValueOnce(false);
    const reqSpy = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValueOnce(PermissionsAndroid.RESULTS.GRANTED);
    expect(await requestMicrophonePermission()).toBe(true);
    expect(reqSpy).toHaveBeenCalledWith(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      expect.any(Object),
    );

    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValueOnce(false);
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValueOnce(PermissionsAndroid.RESULTS.DENIED);
    expect(await requestMicrophonePermission()).toBe(false);

    expect(formatCallDuration(0)).toBe('00:00');
    expect(formatCallDuration(65_400)).toBe('01:05');
  });

  test('builds self-contained WebRTC P2P and LiveKit WebView audio HTML', () => {
    const p2pHtml = buildVoipEngineHtml('webrtc_p2p');
    expect(p2pHtml).toContain(FREE_STUN_SERVERS[0]);
    expect(p2pHtml).toContain('RTCPeerConnection');
    expect(p2pHtml).not.toContain(LIVEKIT_WEB_SDK_CDN);

    const lkHtml = buildVoipEngineHtml('livekit');
    expect(lkHtml).toContain(LIVEKIT_WEB_SDK_CDN);
    expect(lkHtml).toContain('connectLiveKit');
  });
});
