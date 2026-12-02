export const LIVEKIT_URL_PLACEHOLDER = 'wss://YOUR_PROJECT.livekit.cloud';
export const LIVEKIT_API_KEY_PLACEHOLDER = 'YOUR_LIVEKIT_API_KEY';
export const LIVEKIT_API_SECRET_PLACEHOLDER = 'YOUR_LIVEKIT_API_SECRET';

export function isLiveKitConfigured(
  url: string | undefined,
  apiKey: string | undefined,
  apiSecret: string | undefined,
): boolean {
  const cleanUrl = (url ?? '').trim();
  const cleanKey = (apiKey ?? '').trim();
  const cleanSecret = (apiSecret ?? '').trim();

  if (!cleanUrl || !cleanKey || !cleanSecret) return false;
  if (
    cleanUrl === LIVEKIT_URL_PLACEHOLDER ||
    cleanKey === LIVEKIT_API_KEY_PLACEHOLDER ||
    cleanSecret === LIVEKIT_API_SECRET_PLACEHOLDER
  ) {
    return false;
  }
  return cleanUrl.startsWith('wss://');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/[=]+$/, '');
}

function utf8ToBase64Url(text: string): string {
  return bytesToBase64Url(new TextEncoder().encode(text));
}

export type LiveKitTokenInput = {
  apiKey: string;
  apiSecret: string;
  identity: string;
  name: string;
  roomName: string;
  ttlSeconds?: number;
  nowSeconds?: number;
};

/**
 * Signs a LiveKit HS256 JWT access token using standard Web Crypto (`crypto.subtle`)
 * so it runs cleanly inside Convex's V8 runtime with zero extra dependencies.
 */
export async function createLiveKitAccessToken(
  input: LiveKitTokenInput,
): Promise<string> {
  const nowSec = input.nowSeconds ?? Math.floor(Date.now() / 1_000);
  const ttlSec = input.ttlSeconds ?? 15 * 60;

  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: input.apiKey,
    sub: input.identity,
    name: input.name,
    nbf: nowSec - 5,
    exp: nowSec + ttlSec,
    video: {
      room: input.roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishSources: ['microphone'],
    },
  };

  const encodedHeader = utf8ToBase64Url(JSON.stringify(header));
  const encodedPayload = utf8ToBase64Url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const secretKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(input.apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signatureBuffer = await crypto.subtle.sign(
    'HMAC',
    secretKey,
    new TextEncoder().encode(signingInput),
  );

  return `${signingInput}.${bytesToBase64Url(new Uint8Array(signatureBuffer))}`;
}
