import { useEffect, useState } from 'react';
import {
  NativeEventEmitter,
  NativeModules,
  Platform,
  type EmitterSubscription,
} from 'react-native';
import { normalizeDegrees, smoothAzimuth } from '@/lib/compass';

type CompassEventPayload = {
  azimuth: number;
  accuracy?: number;
  microTesla?: number;
};

type CompassNativeModule = {
  isAvailable: () => Promise<boolean>;
  start: () => Promise<boolean>;
  stop: () => void;
  addListener: (eventName: string) => void;
  removeListeners: (count: number) => void;
};

export type CompassStatus = 'unavailable' | 'starting' | 'active';

export type CompassReading = {
  azimuth: number | null;
  accuracy: number | null;
  microTesla: number | null;
  status: CompassStatus;
};

const nativeCompass = NativeModules.CompassSensor as
  | CompassNativeModule
  | undefined;

let state: CompassReading = {
  azimuth: null,
  accuracy: null,
  microTesla: null,
  status: Platform.OS === 'android' && nativeCompass ? 'starting' : 'unavailable',
};

const listeners = new Set<(next: CompassReading) => void>();
let nativeSubscription: EmitterSubscription | null = null;
let startSequence = 0;

function publish(next: CompassReading) {
  state = next;
  for (const listener of listeners) {
    listener(next);
  }
}

function startNativeCompass() {
  if (Platform.OS !== 'android' || !nativeCompass) {
    publish({
      azimuth: null,
      accuracy: null,
      microTesla: null,
      status: 'unavailable',
    });
    return;
  }

  if (nativeSubscription) return;
  const seq = ++startSequence;

  const emitter = new NativeEventEmitter(nativeCompass);
  nativeSubscription = emitter.addListener(
    'CompassHeading',
    (raw: unknown) => {
      const payload = raw as Partial<CompassEventPayload> | null | undefined;
      if (typeof payload?.azimuth !== 'number' || !Number.isFinite(payload.azimuth)) {
        return;
      }
      const nextAzimuth =
        state.azimuth === null
          ? normalizeDegrees(payload.azimuth)
          : smoothAzimuth(state.azimuth, payload.azimuth);

      publish({
        azimuth: nextAzimuth,
        accuracy:
          typeof payload.accuracy === 'number' ? payload.accuracy : state.accuracy,
        microTesla:
          typeof payload.microTesla === 'number'
            ? Math.round(payload.microTesla)
            : state.microTesla,
        status: 'active',
      });
    },
  );

  nativeCompass
    .start()
    .then((started) => {
      if (seq !== startSequence) return;
      if (!started) {
        nativeSubscription?.remove();
        nativeSubscription = null;
        publish({
          azimuth: null,
          accuracy: null,
          microTesla: null,
          status: 'unavailable',
        });
      }
    })
    .catch(() => {
      if (seq !== startSequence) return;
      nativeSubscription?.remove();
      nativeSubscription = null;
      publish({
        azimuth: null,
        accuracy: null,
        microTesla: null,
        status: 'unavailable',
      });
    });
}

function stopNativeCompass() {
  startSequence += 1;
  if (nativeSubscription) {
    nativeSubscription.remove();
    nativeSubscription = null;
  }
  nativeCompass?.stop();
}

export function useCompassHeading(enabled = true): CompassReading {
  const [reading, setReading] = useState<CompassReading>(state);

  useEffect(() => {
    if (!enabled) return;

    listeners.add(setReading);
    setReading(state);
    if (listeners.size === 1) {
      startNativeCompass();
    }

    return () => {
      listeners.delete(setReading);
      if (listeners.size === 0) {
        stopNativeCompass();
      }
    };
  }, [enabled]);

  return enabled
    ? reading
    : { azimuth: null, accuracy: null, microTesla: null, status: 'unavailable' };
}
