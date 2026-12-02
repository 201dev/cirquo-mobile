import {
  calculateBearingDegrees,
  cardinalDirectionId,
  directionCueId,
  normalizeDegrees,
  relativeBearingDegrees,
  smoothAzimuth,
} from '@/lib/compass';

describe('Magnetometer compass math & direction guide', () => {
  test('computes accurate initial bearings for cardinal directions', () => {
    // Due North
    expect(calculateBearingDegrees(-7.28, 112.79, -7.27, 112.79)).toBeCloseTo(
      0,
      0,
    );
    // Due East
    expect(calculateBearingDegrees(-7.28, 112.79, -7.28, 112.8)).toBeCloseTo(
      90,
      0,
    );
    // Due South
    expect(calculateBearingDegrees(-7.28, 112.79, -7.29, 112.79)).toBeCloseTo(
      180,
      0,
    );
    // Due West
    expect(calculateBearingDegrees(-7.28, 112.79, -7.28, 112.78)).toBeCloseTo(
      270,
      0,
    );
  });

  test('computes relative arrow rotation and wraps angles cleanly', () => {
    expect(normalizeDegrees(-45)).toBe(315);
    expect(normalizeDegrees(405)).toBe(45);
    // Merchant due East (90°), phone facing North (0°) -> arrow points right (90°)
    expect(relativeBearingDegrees(90, 0)).toBe(90);
    // Phone turns to face East (90°) -> arrow points straight ahead (0°)
    expect(relativeBearingDegrees(90, 90)).toBe(0);
    // Merchant due North (10°), phone facing Northwest (350°) -> arrow points 20° right
    expect(relativeBearingDegrees(10, 350)).toBe(20);
  });

  test('smooths circular azimuth across 359° <-> 1° without spinning backwards', () => {
    const forward = smoothAzimuth(358, 2, 0.5);
    expect(forward).toBeCloseTo(0, 5);

    const backward = smoothAzimuth(2, 358, 0.5);
    expect(backward).toBeCloseTo(0, 5);
  });

  test('returns Indonesian cardinal labels and directional cues', () => {
    expect(cardinalDirectionId(0)).toBe('Utara');
    expect(cardinalDirectionId(45)).toBe('Timur Laut');
    expect(cardinalDirectionId(90)).toBe('Timur');
    expect(cardinalDirectionId(135)).toBe('Tenggara');
    expect(cardinalDirectionId(180)).toBe('Selatan');
    expect(cardinalDirectionId(225)).toBe('Barat Daya');
    expect(cardinalDirectionId(270)).toBe('Barat');
    expect(cardinalDirectionId(315)).toBe('Barat Laut');

    expect(directionCueId(5)).toBe('Lurus ke depan');
    expect(directionCueId(350)).toBe('Lurus ke depan');
    expect(directionCueId(45)).toBe('Serong kanan');
    expect(directionCueId(90)).toBe('Belok kanan');
    expect(directionCueId(180)).toBe('Putar balik');
    expect(directionCueId(270)).toBe('Belok kiri');
    expect(directionCueId(320)).toBe('Serong kiri');
  });
});
