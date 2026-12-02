const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function normalizeDegrees(degrees: number): number {
  const normalized = degrees % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}

/**
 * Initial true-north bearing (0–360°) from a starting coordinate to a destination coordinate.
 */
export function calculateBearingDegrees(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number {
  const lat1 = fromLat * DEG_TO_RAD;
  const lat2 = toLat * DEG_TO_RAD;
  const dLng = (toLng - fromLng) * DEG_TO_RAD;

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);

  return normalizeDegrees(Math.atan2(y, x) * RAD_TO_DEG);
}

/**
 * Arrow rotation (0–360° clockwise from phone top) pointing toward targetBearing
 * given the phone's current compass azimuth.
 */
export function relativeBearingDegrees(
  targetBearing: number,
  deviceAzimuth: number,
): number {
  return normalizeDegrees(targetBearing - deviceAzimuth);
}

/**
 * Circular low-pass smoothing along the shortest arc so 359° -> 1° does not jump backwards.
 */
export function smoothAzimuth(
  previous: number,
  next: number,
  alpha = 0.28,
): number {
  const clampedAlpha = Math.max(0.05, Math.min(1, alpha));
  const delta = ((next - previous + 540) % 360) - 180;
  return normalizeDegrees(previous + delta * clampedAlpha);
}

const CARDINAL_LABELS_ID = [
  'Utara',
  'Timur Laut',
  'Timur',
  'Tenggara',
  'Selatan',
  'Barat Daya',
  'Barat',
  'Barat Laut',
] as const;

export function cardinalDirectionId(degrees: number): string {
  const idx = Math.round(normalizeDegrees(degrees) / 45) % 8;
  return CARDINAL_LABELS_ID[idx];
}

export function directionCueId(relativeDegrees: number): string {
  const rel = normalizeDegrees(relativeDegrees);
  if (rel <= 20 || rel >= 340) return 'Lurus ke depan';
  if (rel < 65) return 'Serong kanan';
  if (rel <= 115) return 'Belok kanan';
  if (rel < 155) return 'Di belakang kanan';
  if (rel <= 205) return 'Putar balik';
  if (rel < 245) return 'Di belakang kiri';
  if (rel <= 295) return 'Belok kiri';
  return 'Serong kiri';
}
