import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useMutation, useQuery } from 'convex/react';
import {
  Check,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  RefreshCw,
  Route,
  Store,
  XCircle,
} from 'lucide-react-native';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import {
  PageHeader,
  QueryErrorBoundary,
} from '@/components/common/common-chrome';
import {
  DeliveryMap,
  type DeliveryMapStop,
} from '@/components/common/delivery-map';
import { MerchantCompassCard } from '@/components/common/merchant-compass-card';
import { OrderChatModal } from '@/components/common/order-chat-modal';
import {
  AppButton,
  AppCard,
  AppSkeleton,
  ScreenScrollView,
} from '@/components/ui/primitives';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { useDriverGps } from '@/features/delivery/use-driver-gps';
import { useStartVoipCall } from '@/features/delivery/use-start-voip-call';
import { getErrorMessage } from '@/lib/errors';
import { formatDistance, formatIdr, formatKg, formatWibTime } from '@/lib/format';
import { calculateHaversineDistanceMeters } from '@/lib/geo';
import type { DriverTabParamList } from '@/navigation/types';
import { colors, radius } from '@/theme/tokens';

function ActiveDeliveryBody() {
  const navigation = useNavigation<BottomTabNavigationProp<DriverTabParamList>>();
  const toast = useToast();
  const { sessionToken } = useAuth();
  const batch = useQuery(
    api.deliveries.getActiveBatch,
    sessionToken ? { sessionToken } : 'skip',
  );
  const completeStop = useMutation(api.deliveries.completeStop);
  const cancelBatch = useMutation(api.deliveries.cancelBatch);
  const gps = useDriverGps(batch?._id, Boolean(batch));
  const { startVoipCall, isStarting: isStartingCall } = useStartVoipCall();

  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [chatTarget, setChatTarget] = useState<{
    orderId: Id<'orders'>;
    name: string;
    label: string;
    targetRole: 'merchant' | 'consumer';
    itemName: string;
  } | null>(null);

  const liveDriverLoc = gps.coords ?? batch?.driverLocation ?? null;

  const mapStops = useMemo<DeliveryMapStop[]>(
    () =>
      (batch?.stops ?? []).map((stop, idx) => ({
        id: `${stop.orderId}-${stop.kind}-${idx}`,
        kind: stop.kind,
        label: stop.label,
        latitude: stop.latitude,
        longitude: stop.longitude,
        completed: stop.status === 'completed',
      })),
    [batch?.stops],
  );

  if (batch === undefined) {
    return (
      <View style={{ gap: 14 }}>
        <AppSkeleton height={240} borderRadius={radius.lg} />
        <AppSkeleton height={130} borderRadius={radius.lg} />
      </View>
    );
  }

  if (batch === null) {
    return (
      <View style={styles.emptyBox}>
        <Route size={34} color={colors.mutedForeground} />
        <Text style={styles.emptyTitle}>Tidak ada pengantaran aktif</Text>
        <Text style={styles.emptySub}>
          Ambil 1 hingga 4 pesanan searah di tab Ambil Order untuk memulai rute
          pengantaran hemat.
        </Text>
        <AppButton
          title="Lihat Pesanan Siap Diambil"
          onPress={() => navigation.navigate('DriverOrders')}
          style={{ marginTop: 14 }}
        />
      </View>
    );
  }

  const completedCount = batch.stops.filter((s) => s.status === 'completed').length;
  const nextMerchantPickupStop = batch.stops.find(
    (s) => s.kind === 'pickup' && s.status !== 'completed',
  );
  const pickedUpOrderIds = new Set(
    batch.stops
      .filter((s) => s.kind === 'pickup' && s.status === 'completed')
      .map((s) => s.orderId),
  );

  const handleComplete = async (
    orderId: Id<'orders'>,
    kind: 'pickup' | 'dropoff',
  ) => {
    if (!sessionToken) return;
    const key = `${orderId}-${kind}`;
    setSubmittingKey(key);
    try {
      const res = await completeStop({
        batchId: batch._id,
        orderId,
        kind,
        sessionToken,
      });
      if (kind === 'pickup') {
        toast.success('Makanan diambil dari merchant. Lanjut ke titik berikutnya!');
      } else if (res.batchCompleted) {
        toast.success('Semua pesanan dalam batch sudah sampai & selesai!');
      } else {
        toast.success('Pesanan sampai & selesai! Lanjut ke pengantaran berikutnya.');
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Gagal memperbarui status titik.'));
    } finally {
      setSubmittingKey(null);
    }
  };

  const handleCancelBatch = () => {
    if (!sessionToken) return;
    Alert.alert(
      'Batalkan batch pengantaran?',
      'Semua pesanan akan dikembalikan ke antrean driver lain.',
      [
        { text: 'Kembali', style: 'cancel' },
        {
          text: 'Batalkan Batch',
          style: 'destructive',
          onPress: () => {
            setIsCancelling(true);
            void cancelBatch({ batchId: batch._id, sessionToken })
              .then(() => {
                toast.success('Batch dibatalkan dan pesanan kembali ke antrean.');
                navigation.navigate('DriverOrders');
              })
              .catch((error) => {
                toast.error(getErrorMessage(error, 'Batch gagal dibatalkan.'));
              })
              .finally(() => setIsCancelling(false));
          },
        },
      ],
    );
  };

  return (
    <View style={{ gap: 14 }}>
      <AppCard style={styles.gpsBar}>
        <View style={styles.gpsRow}>
          <View style={styles.liveDot} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={styles.gpsTitle}>
              GPS Live ({completedCount}/{batch.stops.length} titik selesai)
            </Text>
            <Text numberOfLines={1} style={styles.gpsSub}>
              {batch.totalEarningsIdr > 0
                ? `Ongkir batch: ${formatIdr(batch.totalEarningsIdr)} · `
                : ''}
              {gps.lastSyncedAt
                ? `Update ${formatWibTime(gps.lastSyncedAt)} WIB`
                : 'Menunggu sinyal GPS...'}
            </Text>
          </View>
          <AppButton
            variant="outline"
            size="sm"
            title="GPS"
            leftIcon={<RefreshCw size={13} color={colors.foreground} />}
            onPress={() => void gps.refreshNow()}
          />
        </View>
      </AppCard>

      <DeliveryMap
        driverLocation={liveDriverLoc}
        stops={mapStops}
        height={260}
      />

      {nextMerchantPickupStop && liveDriverLoc ? (
        <MerchantCompassCard
          title="Kompas ke Merchant Pickup"
          merchantName={nextMerchantPickupStop.label}
          merchantLatitude={nextMerchantPickupStop.latitude}
          merchantLongitude={nextMerchantPickupStop.longitude}
          userLatitude={liveDriverLoc.latitude}
          userLongitude={liveDriverLoc.longitude}
        />
      ) : null}

      <View style={{ gap: 10 }}>
        <Text style={styles.sectionTitle}>
          Urutan Rute Batch ({batch.orderCount} pesanan)
        </Text>
        {batch.stops.map((stop, idx) => {
          const isDone = stop.status === 'completed';
          const isPickup = stop.kind === 'pickup';
          const canCompleteDropoff = isPickup || pickedUpOrderIds.has(stop.orderId);
          const key = `${stop.orderId}-${stop.kind}`;
          const distanceMeters = liveDriverLoc
            ? Math.round(
                calculateHaversineDistanceMeters(
                  liveDriverLoc.latitude,
                  liveDriverLoc.longitude,
                  stop.latitude,
                  stop.longitude,
                ),
              )
            : null;

          return (
            <AppCard
              key={key}
              style={[
                styles.stopCard,
                isDone && styles.stopCardDone,
              ]}
            >
              <View style={styles.stopHeader}>
                <View
                  style={[
                    styles.stepNum,
                    isDone
                      ? styles.stepNumDone
                      : isPickup
                        ? styles.stepNumPickup
                        : styles.stepNumDropoff,
                  ]}
                >
                  {isDone ? (
                    <Check size={14} color={colors.white} strokeWidth={3} />
                  ) : (
                    <Text style={styles.stepNumText}>{idx + 1}</Text>
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.kindRow}>
                    {isPickup ? (
                      <Store size={13} color={colors.primary} />
                    ) : (
                      <MapPin size={13} color="#D97706" />
                    )}
                    <Text
                      style={[
                        styles.kindText,
                        { color: isPickup ? colors.primary : '#B45309' },
                      ]}
                    >
                      {isPickup ? 'Ambil di Merchant' : 'Antar ke Konsumen'}
                    </Text>
                    {distanceMeters !== null && !isDone ? (
                      <Text style={styles.distText}>
                        · {formatDistance(distanceMeters)}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={styles.stopLabel}>{stop.label}</Text>
                  <Text style={styles.stopAddress}>{stop.address}</Text>
                </View>
              </View>

              <View style={styles.itemPill}>
                <Text style={styles.itemPillText}>
                  {stop.itemName} · {stop.quantity} paket ({formatKg(stop.weightGrams)})
                </Text>
                {isPickup && stop.pickupCode ? (
                  <Text style={styles.pickupCode}>Kode: {stop.pickupCode}</Text>
                ) : null}
              </View>

              {isDone ? (
                <View style={styles.doneRow}>
                  <CheckCircle2 size={15} color={colors.primary} />
                  <Text style={styles.doneText}>
                    {isPickup ? 'Sudah diambil' : 'Sudah sampai & selesai'}
                    {stop.completedAt ? ` · ${formatWibTime(stop.completedAt)}` : ''}
                  </Text>
                </View>
              ) : (
                <View style={styles.stopActions}>
                  <View style={styles.contactRow}>
                    <AppButton
                      size="sm"
                      variant="outline"
                      title="Chat"
                      leftIcon={
                        <MessageCircle size={14} color={colors.primary} />
                      }
                      onPress={() =>
                        setChatTarget({
                          orderId: stop.orderId,
                          name: stop.label,
                          label: isPickup ? 'Merchant' : 'Konsumen',
                          targetRole: isPickup ? 'merchant' : 'consumer',
                          itemName: stop.itemName,
                        })
                      }
                      style={styles.contactBtn}
                    />
                    <AppButton
                      size="sm"
                      variant="outline"
                      disabled={isStartingCall}
                      title={isPickup ? 'VoIP Merchant' : 'VoIP Konsumen'}
                      leftIcon={<Phone size={14} color={colors.foreground} />}
                      onPress={() => {
                        startVoipCall(
                          stop.orderId,
                          isPickup ? 'merchant' : 'consumer',
                        ).catch(() => undefined);
                      }}
                      style={styles.contactBtn}
                    />
                  </View>
                  <AppButton
                    size="sm"
                    variant={isPickup ? 'secondary' : 'default'}
                    loading={submittingKey === key}
                    disabled={submittingKey !== null || !canCompleteDropoff}
                    title={
                      isPickup
                        ? 'Konfirmasi Sudah Diambil'
                        : canCompleteDropoff
                          ? 'Pesanan Sudah Sampai (Selesai)'
                          : 'Ambil di merchant dulu'
                    }
                    leftIcon={
                      submittingKey !== key ? (
                        <Navigation
                          size={15}
                          color={isPickup ? colors.primary : colors.white}
                        />
                      ) : undefined
                    }
                    onPress={() => void handleComplete(stop.orderId, stop.kind)}
                  />
                </View>
              )}
            </AppCard>
          );
        })}
      </View>

      {completedCount === 0 ? (
        <AppButton
          variant="outline"
          loading={isCancelling}
          disabled={isCancelling || submittingKey !== null}
          title={isCancelling ? 'Membatalkan...' : 'Batalkan & Lepas Batch'}
          leftIcon={
            !isCancelling ? (
              <XCircle size={16} color={colors.destructive} />
            ) : undefined
          }
          onPress={handleCancelBatch}
        />
      ) : null}

      <OrderChatModal
        open={Boolean(chatTarget)}
        onClose={() => setChatTarget(null)}
        orderId={chatTarget?.orderId ?? null}
        viewerRole="driver"
        counterpartyName={chatTarget?.name ?? ''}
        counterpartyLabel={chatTarget?.label ?? 'Pesanan'}
        counterpartyRole={chatTarget?.targetRole}
        itemName={chatTarget?.itemName}
      />
    </View>
  );
}

export default function DriverActiveDeliveryScreen() {
  return (
    <ScreenScrollView>
      <PageHeader
        title="Pengantaran Aktif"
        description="Ikuti urutan titik pickup & antar. Posisi GPS dibagikan live ke konsumen."
      />
      <QueryErrorBoundary title="Pengantaran aktif tidak dapat dimuat">
        <ActiveDeliveryBody />
      </QueryErrorBoundary>
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  gpsBar: {
    padding: 13,
  },
  gpsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  liveDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#2563EB',
  },
  gpsTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.foreground,
  },
  gpsSub: {
    marginTop: 2,
    fontSize: 11,
    color: colors.mutedForeground,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.foreground,
  },
  stopCard: {
    gap: 10,
    padding: 14,
  },
  stopCardDone: {
    opacity: 0.72,
    backgroundColor: colors.ink50,
  },
  stopHeader: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  stepNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  stepNumPickup: {
    backgroundColor: colors.primary,
  },
  stepNumDropoff: {
    backgroundColor: '#D97706',
  },
  stepNumDone: {
    backgroundColor: colors.leaf700,
  },
  stepNumText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.white,
  },
  kindRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  kindText: {
    fontSize: 11,
    fontWeight: '700',
  },
  distText: {
    fontSize: 11,
    color: colors.mutedForeground,
    fontWeight: '600',
  },
  stopLabel: {
    marginTop: 2,
    fontSize: 15,
    fontWeight: '700',
    color: colors.foreground,
  },
  stopAddress: {
    marginTop: 2,
    fontSize: 12,
    color: colors.mutedForeground,
    lineHeight: 17,
  },
  itemPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderRadius: radius.md,
    backgroundColor: colors.secondary,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  itemPillText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: '600',
    color: colors.foreground,
  },
  pickupCode: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 1,
  },
  doneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  doneText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  stopActions: {
    gap: 8,
  },
  contactRow: {
    flexDirection: 'row',
    gap: 8,
  },
  contactBtn: {
    flex: 1,
  },
  emptyBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: 30,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    marginTop: 4,
    fontSize: 16,
    fontWeight: '700',
    color: colors.foreground,
  },
  emptySub: {
    fontSize: 13,
    color: colors.mutedForeground,
    textAlign: 'center',
    lineHeight: 19,
  },
});
