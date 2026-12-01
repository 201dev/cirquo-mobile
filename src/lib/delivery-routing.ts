import { calculateHaversineDistanceMeters } from './geo';

export const MAX_BATCH_ORDERS = 4;
export const BASE_DELIVERY_FEE_IDR = 4_000;
export const EXTRA_KM_DELIVERY_FEE_IDR = 1_500;
export const MAX_DELIVERY_FEE_IDR = 12_000;
const BASE_DISTANCE_METERS = 3_000;
const AVG_URBAN_SPEED_KMH = 25;

/**
 * GoFood-Hemat-style tiered delivery fee:
 * flat Rp4.000 up to 3 km, +Rp1.500 per extra km (rounded up), capped at Rp12.000.
 */
export function calculateDeliveryFeeIdr(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= BASE_DISTANCE_METERS) {
    return BASE_DELIVERY_FEE_IDR;
  }
  const extraKm = Math.ceil((distanceMeters - BASE_DISTANCE_METERS) / 1_000);
  return Math.min(
    MAX_DELIVERY_FEE_IDR,
    BASE_DELIVERY_FEE_IDR + extraKm * EXTRA_KM_DELIVERY_FEE_IDR,
  );
}

export type LatLng = {
  latitude: number;
  longitude: number;
};

export type DeliveryStopKind = 'pickup' | 'dropoff';
export type DeliveryStopStatus = 'pending' | 'completed';

export type DeliveryStop<TOrderId extends string = string> = {
  orderId: TOrderId;
  kind: DeliveryStopKind;
  label: string;
  address: string;
  latitude: number;
  longitude: number;
  status: DeliveryStopStatus;
  completedAt?: number;
};

export type BatchOrderWaypoint<TOrderId extends string = string> = {
  orderId: TOrderId;
  merchantName: string;
  merchantAddress: string;
  merchantLatitude: number;
  merchantLongitude: number;
  consumerName: string;
  deliveryAddress: string;
  deliveryLatitude: number;
  deliveryLongitude: number;
};

function orderStopsGreedyNearest<T extends LatLng>(
  start: LatLng,
  stops: readonly T[],
): { ordered: T[]; lastPosition: LatLng } {
  const remaining = [...stops];
  const ordered: T[] = [];
  let cursor = start;

  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestDistance = calculateHaversineDistanceMeters(
      cursor.latitude,
      cursor.longitude,
      remaining[0].latitude,
      remaining[0].longitude,
    );

    for (let i = 1; i < remaining.length; i++) {
      const dist = calculateHaversineDistanceMeters(
        cursor.latitude,
        cursor.longitude,
        remaining[i].latitude,
        remaining[i].longitude,
      );
      if (dist < bestDistance) {
        bestDistance = dist;
        bestIndex = i;
      }
    }

    const [picked] = remaining.splice(bestIndex, 1);
    ordered.push(picked);
    cursor = { latitude: picked.latitude, longitude: picked.longitude };
  }

  return { ordered, lastPosition: cursor };
}

/**
 * GoFood-Hemat-style batched multi-stop route:
 * visits all merchant pickups first (nearest-neighbor from driver start),
 * then all consumer dropoffs (nearest-neighbor from the last pickup).
 */
export function buildBatchedRoute<TOrderId extends string>(
  driverStart: LatLng,
  orders: readonly BatchOrderWaypoint<TOrderId>[],
): DeliveryStop<TOrderId>[] {
  const pickups: DeliveryStop<TOrderId>[] = orders.map((order) => ({
    orderId: order.orderId,
    kind: 'pickup',
    label: order.merchantName,
    address: order.merchantAddress,
    latitude: order.merchantLatitude,
    longitude: order.merchantLongitude,
    status: 'pending',
  }));

  const dropoffs: DeliveryStop<TOrderId>[] = orders.map((order) => ({
    orderId: order.orderId,
    kind: 'dropoff',
    label: order.consumerName,
    address: order.deliveryAddress,
    latitude: order.deliveryLatitude,
    longitude: order.deliveryLongitude,
    status: 'pending',
  }));

  const pickupPass = orderStopsGreedyNearest(driverStart, pickups);
  const dropoffPass = orderStopsGreedyNearest(pickupPass.lastPosition, dropoffs);

  return [...pickupPass.ordered, ...dropoffPass.ordered];
}

export function estimateEtaMinutes(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 1;
  const hours = distanceMeters / 1_000 / AVG_URBAN_SPEED_KMH;
  return Math.max(1, Math.ceil(hours * 60));
}

export function computeRemainingRouteMeters(
  origin: LatLng,
  stops: readonly LatLng[],
): number {
  let total = 0;
  let cursor = origin;
  for (const stop of stops) {
    total += calculateHaversineDistanceMeters(
      cursor.latitude,
      cursor.longitude,
      stop.latitude,
      stop.longitude,
    );
    cursor = stop;
  }
  return Math.round(total);
}

export type ConsumerDeliveryProgress = {
  stopsAhead: number;
  isPickedUp: boolean;
  isDelivered: boolean;
  remainingDistanceMeters: number | null;
  etaMinutes: number | null;
  statusHeadline: string;
};

/**
 * Summarises where a specific consumer's order sits in a batched multi-stop trip
 * without leaking other consumers' personal details.
 */
export function summarizeConsumerProgress<TOrderId extends string>(
  orderId: TOrderId,
  stops: readonly DeliveryStop<TOrderId>[],
  driverLocation: LatLng | null,
): ConsumerDeliveryProgress {
  const pickupStop = stops.find(
    (s) => s.orderId === orderId && s.kind === 'pickup',
  );
  const dropoffIndex = stops.findIndex(
    (s) => s.orderId === orderId && s.kind === 'dropoff',
  );
  const dropoffStop = dropoffIndex >= 0 ? stops[dropoffIndex] : undefined;

  if (dropoffStop?.status === 'completed') {
    return {
      stopsAhead: 0,
      isPickedUp: true,
      isDelivered: true,
      remainingDistanceMeters: 0,
      etaMinutes: 0,
      statusHeadline: 'Pesanan sudah sampai & selesai',
    };
  }

  const pendingStopsBeforeDropoff =
    dropoffIndex >= 0
      ? stops.slice(0, dropoffIndex).filter((s) => s.status === 'pending')
      : [];
  const stopsAhead = pendingStopsBeforeDropoff.length;
  const isPickedUp = pickupStop?.status === 'completed';

  let remainingDistanceMeters: number | null = null;
  let etaMinutes: number | null = null;
  if (driverLocation && dropoffStop) {
    const legStops: LatLng[] = [
      ...pendingStopsBeforeDropoff,
      dropoffStop,
    ];
    remainingDistanceMeters = computeRemainingRouteMeters(
      driverLocation,
      legStops,
    );
    etaMinutes = estimateEtaMinutes(remainingDistanceMeters);
  }

  let statusHeadline: string;
  if (!isPickedUp) {
    statusHeadline =
      stopsAhead > 0
        ? `Driver menuju merchant (${stopsAhead} titik pengumpulan)`
        : 'Driver sedang menjemput pesananmu di merchant';
  } else if (stopsAhead > 0) {
    statusHeadline = `Batch hemat: ${stopsAhead} titik lagi sebelum giliranmu`;
  } else {
    statusHeadline = 'Driver sedang menuju lokasimu sekarang';
  }

  return {
    stopsAhead,
    isPickedUp,
    isDelivered: false,
    remainingDistanceMeters,
    etaMinutes,
    statusHeadline,
  };
}
