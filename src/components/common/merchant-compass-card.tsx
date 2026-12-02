import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ArrowUp, Compass } from 'lucide-react-native';
import { AppCard } from '@/components/ui/primitives';
import { useCompassHeading } from '@/features/discovery/use-compass-heading';
import {
  calculateBearingDegrees,
  cardinalDirectionId,
  directionCueId,
  relativeBearingDegrees,
} from '@/lib/compass';
import { formatDistance } from '@/lib/format';
import { calculateHaversineDistanceMeters } from '@/lib/geo';
import { colors } from '@/theme/tokens';

export type MerchantCompassCardProps = {
  merchantName: string;
  merchantLatitude: number;
  merchantLongitude: number;
  userLatitude: number;
  userLongitude: number;
  title?: string;
};

export function MerchantCompassCard({
  merchantName,
  merchantLatitude,
  merchantLongitude,
  userLatitude,
  userLongitude,
  title = 'Kompas ke Lokasi Merchant',
}: MerchantCompassCardProps) {
  const compass = useCompassHeading(true);

  const distanceMeters = useMemo(
    () =>
      Math.round(
        calculateHaversineDistanceMeters(
          userLatitude,
          userLongitude,
          merchantLatitude,
          merchantLongitude,
        ),
      ),
    [merchantLatitude, merchantLongitude, userLatitude, userLongitude],
  );

  const targetBearing = useMemo(
    () =>
      calculateBearingDegrees(
        userLatitude,
        userLongitude,
        merchantLatitude,
        merchantLongitude,
      ),
    [merchantLatitude, merchantLongitude, userLatitude, userLongitude],
  );

  const isLive = compass.status === 'active' && compass.azimuth !== null;
  const arrowDegrees = isLive
    ? relativeBearingDegrees(targetBearing, compass.azimuth!)
    : targetBearing;

  const arrowRotationStyle = useMemo(
    () => ({
      transform: [{ rotate: `${Math.round(arrowDegrees)}deg` }],
    }),
    [arrowDegrees],
  );

  const northRingStyle = useMemo(
    () => ({
      transform: [{ rotate: `${isLive ? -Math.round(compass.azimuth!) : 0}deg` }],
    }),
    [compass.azimuth, isLive],
  );

  const cue = isLive
    ? directionCueId(arrowDegrees)
    : `Arah ${cardinalDirectionId(targetBearing)} (${Math.round(targetBearing)}°)`;

  const needsCalibration =
    isLive && compass.accuracy !== null && compass.accuracy <= 1;

  const sensorSubtext = isLive
    ? needsCalibration
      ? 'Kalibrasi magnetometer: gerakkan HP membentuk angka 8'
      : `Magnetometer aktif · arah HP ${Math.round(compass.azimuth!)}° ${cardinalDirectionId(compass.azimuth!)}${compass.microTesla !== null ? ` · ${compass.microTesla} µT` : ''}`
    : compass.status === 'starting'
      ? 'Mengaktifkan sensor magnetometer...'
      : 'Sensor magnetometer tidak tersedia — menampilkan arah mata angin statis.';

  return (
    <AppCard style={styles.card}>
      <View style={styles.row}>
        <View
          accessibilityLabel={`Panah kompas menunjuk ${cue} menuju ${merchantName}`}
          style={[styles.dial, isLive && styles.dialLive]}
        >
          <View style={[styles.northRing, northRingStyle]}>
            <Text style={styles.northLabel}>U</Text>
          </View>
          <View style={[styles.arrowWrap, arrowRotationStyle]}>
            <ArrowUp
              size={28}
              color={isLive ? colors.primary : colors.ink600}
              strokeWidth={2.75}
            />
          </View>
        </View>

        <View style={styles.infoCol}>
          <View style={styles.titleRow}>
            <Compass size={14} color={colors.primary} />
            <Text style={styles.eyebrow}>{title}</Text>
          </View>
          <Text style={styles.cueText}>{cue}</Text>
          <Text numberOfLines={1} style={styles.targetText}>
            {merchantName} · {formatDistance(distanceMeters)} ({Math.round(targetBearing)}°{' '}
            {cardinalDirectionId(targetBearing)})
          </Text>
          <Text
            style={[
              styles.sensorMeta,
              needsCalibration && styles.sensorMetaWarn,
            ]}
          >
            {sensorSubtext}
          </Text>
        </View>
      </View>
    </AppCard>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    backgroundColor: colors.leaf50,
    borderColor: colors.leaf200,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  dial: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dialLive: {
    borderColor: colors.primary,
  },
  northRing: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 3,
  },
  northLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.destructive,
  },
  arrowWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.leaf100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  cueText: {
    marginTop: 2,
    fontSize: 17,
    fontWeight: '800',
    color: colors.foreground,
    letterSpacing: -0.3,
  },
  targetText: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
    color: colors.ink700,
  },
  sensorMeta: {
    marginTop: 4,
    fontSize: 11,
    lineHeight: 15,
    color: colors.mutedForeground,
  },
  sensorMetaWarn: {
    color: colors.warningForeground,
    fontWeight: '600',
  },
});
