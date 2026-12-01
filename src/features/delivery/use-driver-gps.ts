import { useCallback, useEffect, useRef, useState } from 'react';
import Geolocation from '@react-native-community/geolocation';
import { useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useAuth } from '@/contexts/auth-context';
import { requestLocationPermission } from '@/features/discovery/use-current-location';

export type DriverGpsStatus = 'idle' | 'watching' | 'denied' | 'error';

export type DriverCoords = {
  latitude: number;
  longitude: number;
  heading?: number;
  accuracyMeters?: number;
};

const MIN_SYNC_INTERVAL_MS = 4_000;

export function useDriverGps(
  batchId?: Id<'deliveryBatches'>,
  enabled = true,
) {
  const { sessionToken } = useAuth();
  const updateLocation = useMutation(api.deliveries.updateLocation);

  const [coords, setCoords] = useState<DriverCoords | null>(null);
  const [status, setStatus] = useState<DriverGpsStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const lastSyncRef = useRef(0);
  const sessionTokenRef = useRef(sessionToken);
  sessionTokenRef.current = sessionToken;

  const pushCoords = useCallback(
    async (
      next: {
        latitude: number;
        longitude: number;
        heading?: number | null;
        speed?: number | null;
        accuracy?: number | null;
      },
      force = false,
    ) => {
      setCoords({
        latitude: next.latitude,
        longitude: next.longitude,
        heading:
          typeof next.heading === 'number' &&
          Number.isFinite(next.heading) &&
          next.heading >= 0
            ? next.heading
            : undefined,
        accuracyMeters:
          typeof next.accuracy === 'number' && Number.isFinite(next.accuracy)
            ? Math.round(next.accuracy)
            : undefined,
      });

      const token = sessionTokenRef.current;
      if (!token) return;

      const now = Date.now();
      if (!force && now - lastSyncRef.current < MIN_SYNC_INTERVAL_MS) return;
      lastSyncRef.current = now;

      try {
        const res = await updateLocation({
          latitude: next.latitude,
          longitude: next.longitude,
          heading:
            typeof next.heading === 'number' && next.heading >= 0
              ? next.heading
              : undefined,
          speedMps:
            typeof next.speed === 'number' && next.speed >= 0
              ? next.speed
              : undefined,
          accuracyMeters:
            typeof next.accuracy === 'number' && next.accuracy >= 0
              ? next.accuracy
              : undefined,
          batchId,
          sessionToken: token,
        });
        setLastSyncedAt(res.updatedAt);
      } catch {
        // Keep watching locally if a transient network glitch occurs.
      }
    },
    [batchId, updateLocation],
  );

  const refreshNow = useCallback(async () => {
    const granted = await requestLocationPermission();
    if (!granted) {
      setStatus('denied');
      return null;
    }

    const getFix = (highAccuracy: boolean) =>
      new Promise<DriverCoords>((resolve, reject) => {
        Geolocation.getCurrentPosition(
          ({ coords: pos }) => {
            setStatus('watching');
            void pushCoords(pos, true);
            resolve({
              latitude: pos.latitude,
              longitude: pos.longitude,
              accuracyMeters:
                typeof pos.accuracy === 'number'
                  ? Math.round(pos.accuracy)
                  : undefined,
            });
          },
          (err) => reject(err),
          {
            enableHighAccuracy: highAccuracy,
            timeout: highAccuracy ? 6_000 : 12_000,
            maximumAge: highAccuracy ? 15_000 : 120_000,
          },
        );
      });

    try {
      return await getFix(true);
    } catch {
      try {
        return await getFix(false);
      } catch {
        setStatus('error');
        return null;
      }
    }
  }, [pushCoords]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let watchId: number | null = null;

    void requestLocationPermission().then((granted) => {
      if (cancelled) return;
      if (!granted) {
        setStatus('denied');
        return;
      }

      setStatus('watching');

      // Fast network/fused fix first for indoor reliability, then high-accuracy watch.
      Geolocation.getCurrentPosition(
        ({ coords: pos }) => {
          if (!cancelled) void pushCoords(pos, true);
        },
        () => {
          // Ignore fast-fix failure; watchPosition below continues listening.
        },
        { enableHighAccuracy: false, timeout: 8_000, maximumAge: 120_000 },
      );

      Geolocation.getCurrentPosition(
        ({ coords: pos }) => {
          if (!cancelled) void pushCoords(pos, true);
        },
        () => {
          // Indoor GPS timeout is normal; network fix above or watch handles updates.
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 15_000 },
      );

      watchId = Geolocation.watchPosition(
        ({ coords: pos }) => {
          if (!cancelled) {
            setStatus('watching');
            void pushCoords(pos, false);
          }
        },
        () => {
          // Fallback watch using fused/network provider when GPS signal is unavailable indoors.
          if (cancelled) return;
          if (watchId !== null) Geolocation.clearWatch(watchId);
          watchId = Geolocation.watchPosition(
            ({ coords: pos }) => {
              if (!cancelled) {
                setStatus('watching');
                void pushCoords(pos, false);
              }
            },
            () => {
              if (!cancelled) setStatus('error');
            },
            {
              enableHighAccuracy: false,
              distanceFilter: 10,
              interval: 5_000,
              fastestInterval: 3_000,
            },
          );
        },
        {
          enableHighAccuracy: true,
          distanceFilter: 10,
          interval: 5_000,
          fastestInterval: 3_000,
        },
      );
    });

    return () => {
      cancelled = true;
      if (watchId !== null) {
        Geolocation.clearWatch(watchId);
      }
    };
  }, [enabled, pushCoords]);

  return { coords, status, lastSyncedAt, refreshNow };
}
