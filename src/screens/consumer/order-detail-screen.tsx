import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Clipboard from '@react-native-clipboard/clipboard';
import { useQuery } from 'convex/react';
import {
  Bike,
  Check,
  Clock3,
  Copy,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Phone,
} from 'lucide-react-native';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { QueryErrorBoundary } from '@/components/common/common-chrome';
import {
  DeliveryMap,
  type DeliveryMapStop,
} from '@/components/common/delivery-map';
import { MerchantCompassCard } from '@/components/common/merchant-compass-card';
import { OrderChatModal } from '@/components/common/order-chat-modal';
import { StatusBadge } from '@/components/common/status-badge';
import {
  AppButton,
  AppCard,
  AppSkeleton,
  ScreenScrollView,
} from '@/components/ui/primitives';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { useStartVoipCall } from '@/features/delivery/use-start-voip-call';
import { useCurrentLocation } from '@/features/discovery/use-current-location';
import {
  useCancelReservation,
  useMyOrder,
  type ConsumerOrderDetail,
} from '@/features/orders/use-consumer-orders';
import { usePaymentHold } from '@/features/orders/use-payment-hold';
import {
  formatDistance,
  formatIdr,
  formatPickupWindow,
  formatWeight,
  formatWibDate,
  formatWibTime,
} from '@/lib/format';
import {
  rescueItemImageForMaterialType,
  toReactNativeImageSource,
} from '@/lib/rescue-item-images';
import type { RootStackParamList } from '@/navigation/types';
import { colors, radius } from '@/theme/tokens';

function PaymentPendingPanel({ order }: { order: ConsumerOrderDetail }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const hold = usePaymentHold(order);
  const isOver = hold.isExpired;
  const isDelivery = order.fulfillmentMode === 'delivery';

  return (
    <View style={styles.pendingBox}>
      <Text style={styles.panelTitle}>
        {isOver ? 'Waktu pembayaran habis' : 'Menunggu pembayaran'}
      </Text>
      <Text style={styles.panelBody}>
        {isOver
          ? 'Reservasi sedang dilepas dan paketnya kembali ke stok.'
          : isDelivery
            ? 'Pesanan ini belum dibayar. Pelacakan GPS driver dimulai setelah pembayaran terverifikasi.'
            : 'Pesanan ini belum dibayar. Kode pickup baru muncul setelah pembayaran terverifikasi.'}
      </Text>
      {!isOver ? (
        <>
          <Text style={styles.countdown}>{hold.countdown}</Text>
          <AppButton
            title="Bayar sekarang"
            onPress={() => navigation.navigate('Checkout', { orderId: order._id })}
            style={{ marginTop: 12 }}
          />
        </>
      ) : null}
    </View>
  );
}

function PickupCodePanel({ code }: { code: string }) {
  const toast = useToast();

  const copyCode = () => {
    Clipboard.setString(code);
    toast.success('Kode pickup disalin.');
  };

  return (
    <View style={styles.codeCard}>
      <StatusBadge status="paid" inverted />
      <Text style={styles.codeHeading}>Kode pickup</Text>
      <Text style={styles.codeSub}>
        Tunjukkan kode ini ke merchant saat mengambil. Jangan bagikan sebelum
        kamu tiba di lokasi.
      </Text>
      <View style={styles.codeWhiteBox}>
        <Text style={styles.codeLabel}>KODE</Text>
        <Text selectable style={styles.codeDigits}>
          {code}
        </Text>
        <AppButton
          variant="ghost"
          size="sm"
          title="Salin"
          leftIcon={<Copy size={15} color={colors.foreground} />}
          onPress={copyCode}
          style={{ marginTop: 6 }}
        />
      </View>
    </View>
  );
}

function LiveDeliveryTrackingPanel({ order }: { order: ConsumerOrderDetail }) {
  const { sessionToken } = useAuth();
  const { startVoipCall, isStarting: isStartingCall } = useStartVoipCall();
  const [chatOpen, setChatOpen] = useState(false);
  const tracking = useQuery(
    api.deliveries.getOrderTracking,
    sessionToken
      ? { orderId: order._id as Id<'orders'>, sessionToken }
      : 'skip',
  );

  const mapStops = useMemo<DeliveryMapStop[]>(() => {
    const list: DeliveryMapStop[] = [];
    if (tracking?.merchant) {
      list.push({
        id: 'merchant',
        kind: 'pickup',
        label: tracking.merchant.label,
        latitude: tracking.merchant.latitude,
        longitude: tracking.merchant.longitude,
        completed: tracking.progress.isPickedUp,
      });
    }
    if (tracking?.destination) {
      list.push({
        id: 'destination',
        kind: 'dropoff',
        label: 'Lokasimu',
        latitude: tracking.destination.latitude,
        longitude: tracking.destination.longitude,
        completed: tracking.progress.isDelivered,
      });
    }
    return list;
  }, [tracking]);

  if (tracking === undefined) {
    return (
      <View style={{ gap: 10 }}>
        <AppSkeleton height={230} borderRadius={radius.lg} />
        <AppSkeleton height={90} borderRadius={radius.lg} />
      </View>
    );
  }

  const deliveryStatus = tracking?.deliveryStatus ?? order.deliveryStatus ?? 'waiting_driver';
  const progress = tracking?.progress;

  return (
    <View style={{ gap: 12 }}>
      <AppCard style={styles.trackingCard}>
        <View style={styles.trackingTopRow}>
          <StatusBadge status={deliveryStatus} />
          {tracking && tracking.batchOrderCount > 1 ? (
            <View style={styles.batchPill}>
              <Text style={styles.batchPillText}>
                Batch hemat · {tracking.batchOrderCount} pesanan
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={styles.trackingHeadline}>
          {progress?.statusHeadline ?? 'Mencari driver untuk pengantaran...'}
        </Text>

        {progress?.etaMinutes !== null &&
        progress?.etaMinutes !== undefined &&
        progress.remainingDistanceMeters !== null ? (
          <View style={styles.etaRow}>
            <Navigation size={15} color={colors.primary} />
            <Text style={styles.etaText}>
              Estimasi ~{progress.etaMinutes} menit ·{' '}
              {formatDistance(progress.remainingDistanceMeters)} lagi
            </Text>
          </View>
        ) : null}

        {tracking?.driver ? (
          <View style={styles.driverSection}>
            <View style={styles.driverBox}>
              <View style={styles.driverIcon}>
                <Bike size={18} color={colors.primary} />
              </View>
              <View style={styles.driverMetaCol}>
                <Text style={styles.driverName}>{tracking.driver.name}</Text>
                <Text style={styles.driverSub}>
                  {tracking.driverLocation
                    ? `GPS live diperbarui ${formatWibTime(tracking.driverLocation.updatedAt)} WIB`
                    : 'Menunggu sinyal GPS driver'}
                </Text>
              </View>
            </View>
            <View style={styles.driverContactRow}>
              <AppButton
                size="sm"
                variant="secondary"
                title="Chat Driver"
                leftIcon={<MessageCircle size={15} color={colors.primary} />}
                onPress={() => setChatOpen(true)}
                style={styles.driverContactBtn}
              />
              <AppButton
                size="sm"
                variant="outline"
                loading={isStartingCall}
                disabled={isStartingCall}
                title="Telepon VoIP"
                leftIcon={
                  !isStartingCall ? (
                    <Phone size={15} color={colors.foreground} />
                  ) : undefined
                }
                onPress={() => {
                  startVoipCall(order._id as Id<'orders'>, 'driver').catch(
                    () => undefined,
                  );
                }}
                style={styles.driverContactBtn}
              />
            </View>
          </View>
        ) : (
          <Text style={styles.waitingHint}>
            Pesananmu masuk antrean pengantaran hemat. Peta akan otomatis menampilkan
            posisi driver begitu pesanan diambil.
          </Text>
        )}
      </AppCard>

      {tracking?.driver ? (
        <OrderChatModal
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          orderId={order._id as Id<'orders'>}
          viewerRole="consumer"
          counterpartyName={tracking.driver.name}
          counterpartyLabel="Driver"
          counterpartyRole="driver"
          itemName={order.itemName}
        />
      ) : null}

      {mapStops.length > 0 ? (
        <DeliveryMap
          driverLocation={tracking?.driverLocation ?? null}
          stops={mapStops}
          height={300}
          showNavigationBanner={Boolean(tracking?.driverLocation)}
        />
      ) : null}
    </View>
  );
}

function CompletedPanel({ order }: { order: ConsumerOrderDetail }) {
  const isDelivery = order.fulfillmentMode === 'delivery';
  const doneAt = order.deliveredAt ?? order.pickedUpAt;

  return (
    <View style={styles.completedBox}>
      <View style={styles.completedIcon}>
        <Check size={24} color={colors.leaf800} />
      </View>
      <Text style={styles.completedTitle}>
        {isDelivery ? 'Pesanan sudah sampai & selesai' : 'Sudah diambil'}
      </Text>
      <Text style={styles.completedBody}>
        {doneAt
          ? `${isDelivery ? 'Diantar' : 'Diambil'} pada ${formatWibDate(doneAt)}.`
          : isDelivery
            ? 'Driver telah mengonfirmasi pesanan sampai di lokasimu.'
            : 'Pickup sudah dikonfirmasi merchant.'}{' '}
        {formatWeight(order.rescuedWeightGrams)} material tercatat sebagai Rescued.
      </Text>
    </View>
  );
}

function OrderTimeline({ order }: { order: ConsumerOrderDetail }) {
  const isDelivery = order.fulfillmentMode === 'delivery';
  const isPaidOrDone = order.status === 'paid' || order.status === 'picked_up';
  const isPickedByDriver =
    order.deliveryStatus === 'picked_up_by_driver' ||
    order.deliveryStatus === 'delivered' ||
    order.status === 'picked_up';
  const isAssignedOrLater =
    order.deliveryStatus === 'assigned' || isPickedByDriver;

  const steps = isDelivery
    ? [
        {
          label: 'Reservasi diterima',
          done: true,
          note: formatWibDate(order.createdAt),
        },
        {
          label: 'Pembayaran terverifikasi',
          done: isPaidOrDone,
          note: 'Diverifikasi server, bukan dari perangkat.',
        },
        {
          label: 'Driver mengambil batch makanan',
          done: isAssignedOrLater,
          note: isAssignedOrLater
            ? 'Driver menjemput pesanan searah di merchant.'
            : 'Menunggu driver mengambil batch hemat.',
        },
        {
          label: 'Dalam perjalanan ke lokasimu',
          done: isPickedByDriver,
          note: isPickedByDriver
            ? 'Makanan sudah dibawa driver, pantau di peta GPS.'
            : 'Menunggu makanan diambil dari merchant.',
        },
        {
          label: 'Pesanan sampai & selesai',
          done: order.status === 'picked_up',
          note:
            order.deliveredAt || order.pickedUpAt
              ? formatWibDate(order.deliveredAt ?? order.pickedUpAt!)
              : 'Otomatis selesai saat driver mengonfirmasi tiba.',
        },
      ]
    : [
        {
          label: 'Reservasi diterima',
          done: true,
          note: formatWibDate(order.createdAt),
        },
        {
          label: 'Pembayaran terverifikasi',
          done: isPaidOrDone,
          note: 'Diverifikasi server, bukan dari perangkat.',
        },
        {
          label: 'Pickup selesai',
          done: order.status === 'picked_up',
          note: order.pickedUpAt
            ? formatWibDate(order.pickedUpAt)
            : 'Menunggu konfirmasi merchant.',
        },
      ];

  return (
    <View style={{ marginTop: 22 }}>
      <Text style={styles.timelineHeading}>Status pesanan</Text>
      <View style={{ marginTop: 12 }}>
        {steps.map((step, idx) => (
          <View key={step.label} style={styles.stepRow}>
            <View style={styles.stepRail}>
              <View style={[styles.stepDot, step.done && styles.stepDotDone]}>
                {step.done ? <Check size={14} color={colors.white} /> : null}
              </View>
              {idx < steps.length - 1 ? (
                <View
                  style={[
                    styles.stepLine,
                    step.done && { backgroundColor: colors.leaf300 },
                  ]}
                />
              ) : null}
            </View>
            <View style={styles.stepContent}>
              <Text
                style={[
                  styles.stepLabel,
                  !step.done && { color: colors.mutedForeground },
                ]}
              >
                {step.label}
              </Text>
              <Text style={styles.stepNote}>{step.note}</Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function OrderDetailBody({ id }: { id: string }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const toast = useToast();
  const order = useMyOrder(id);
  const cancelReservation = useCancelReservation();
  const { latitude, longitude } = useCurrentLocation();

  if (order === undefined) {
    return (
      <View style={{ gap: 14 }}>
        <AppSkeleton height={150} borderRadius={radius.lg} />
        <AppSkeleton height={170} borderRadius={radius.lg} />
      </View>
    );
  }

  if (order === null) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptyTitle}>Pesanan tidak ditemukan</Text>
        <Text style={styles.emptySub}>
          Pesanan ini tidak ada atau bukan milikmu.
        </Text>
        <AppButton
          title="Kembali ke pesanan"
          onPress={() =>
            navigation.navigate('ConsumerMain', { screen: 'Orders' })
          }
          style={{ marginTop: 14 }}
        />
      </View>
    );
  }

  const refundMessage = {
    pending:
      'Refund Sandbox sedang diproses. Status ini akan diperbarui otomatis.',
    succeeded: 'Refund Sandbox telah berhasil diproses.',
    failed:
      'Refund Sandbox belum berhasil diproses. Tim Cirquo akan menindaklanjuti.',
  }[order.refundStatus ?? 'pending'];

  const isDelivery = order.fulfillmentMode === 'delivery';

  return (
    <View style={{ gap: 14 }}>
      {order.status === 'reserved' ? <PaymentPendingPanel order={order} /> : null}
      {order.status === 'paid' && isDelivery ? (
        <LiveDeliveryTrackingPanel order={order} />
      ) : null}
      {order.status === 'paid' && !isDelivery && order.pickupCode ? (
        <PickupCodePanel code={order.pickupCode} />
      ) : null}
      {!isDelivery &&
      (order.status === 'paid' || order.status === 'reserved') &&
      order.merchantLatitude !== undefined &&
      order.merchantLongitude !== undefined ? (
        <MerchantCompassCard
          title="Kompas Pickup ke Merchant"
          merchantName={order.merchantName}
          merchantLatitude={order.merchantLatitude}
          merchantLongitude={order.merchantLongitude}
          userLatitude={latitude}
          userLongitude={longitude}
        />
      ) : null}
      {order.status === 'picked_up' ? <CompletedPanel order={order} /> : null}
      {order.status === 'expired' && order.refundStatus ? (
        <View style={styles.pendingBox}>
          <Text style={styles.panelTitle}>Pickup tidak dilakukan</Text>
          <Text style={styles.panelBody}>
            Window pickup telah berakhir sehingga pesanan tidak dapat diambil.{' '}
            {refundMessage}
          </Text>
        </View>
      ) : null}
      {order.status === 'cancelled' ||
      (order.status === 'expired' && !order.refundStatus) ? (
        <AppCard>
          <StatusBadge status={order.status} />
          <Text style={[styles.panelBody, { marginTop: 10 }]}>
            Pesanan ini sudah ditutup.
          </Text>
        </AppCard>
      ) : null}

      <AppCard style={{ gap: 14 }}>
        <View style={styles.itemRow}>
          <Image
            source={toReactNativeImageSource(
              order.imageUrl ??
                rescueItemImageForMaterialType(order.materialType),
            )}
            style={styles.thumb}
            resizeMode="cover"
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.itemName}>{order.itemName}</Text>
            <Text style={styles.itemSub}>
              {order.merchantName} · {order.quantity} paket
            </Text>
            <Text style={styles.itemPrice}>{formatIdr(order.totalPrice)}</Text>
          </View>
        </View>

        <View style={styles.detailsList}>
          <View style={styles.detailRow}>
            <Clock3 size={17} color={colors.primary} style={{ marginTop: 2 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.detailLabel}>Waktu pickup</Text>
              <Text style={styles.detailVal}>
                {formatWibDate(order.pickupStartAt)},{' '}
                {formatPickupWindow(order.pickupStartAt, order.pickupEndAt)}
              </Text>
            </View>
          </View>
          <View style={styles.detailRow}>
            <MapPin size={17} color={colors.primary} style={{ marginTop: 2 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.detailLabel}>Lokasi merchant</Text>
              <Text style={styles.detailVal}>{order.merchantAddress}</Text>
            </View>
          </View>
          {isDelivery && order.deliveryAddress ? (
            <View style={styles.detailRow}>
              <Navigation size={17} color="#D97706" style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.detailLabel}>Alamat pengantaran</Text>
                <Text style={styles.detailVal}>{order.deliveryAddress}</Text>
              </View>
            </View>
          ) : null}
          <View style={styles.detailRow}>
            <Package size={17} color={colors.primary} style={{ marginTop: 2 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.detailLabel}>Berat tercatat</Text>
              <Text style={styles.detailVal}>
                {formatWeight(order.rescuedWeightGrams)} · dikunci saat reservasi
              </Text>
            </View>
          </View>
        </View>
      </AppCard>

      {order.status === 'reserved' ? (
        <AppButton
          variant="outline"
          title="Batalkan reservasi"
          onPress={() => {
            void cancelReservation(order._id)
              .then(() =>
                toast.success('Reservasi dibatalkan dan stok dikembalikan.'),
              )
              .catch(() => toast.error('Reservasi tidak dapat dibatalkan.'));
          }}
        />
      ) : null}

      <OrderTimeline order={order} />
    </View>
  );
}

export default function OrderDetailScreen() {
  const route = useRoute<RouteProp<RootStackParamList, 'OrderDetail'>>();
  return (
    <ScreenScrollView>
      <QueryErrorBoundary title="Detail pesanan tidak dapat dimuat">
        <OrderDetailBody id={route.params.id} />
      </QueryErrorBoundary>
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  pendingBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.inProgressBorder,
    backgroundColor: colors.inProgressSoft,
    padding: 16,
  },
  panelTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.foreground,
  },
  panelBody: {
    marginTop: 5,
    fontSize: 13,
    lineHeight: 19,
    color: colors.mutedForeground,
  },
  countdown: {
    marginTop: 10,
    fontSize: 26,
    fontWeight: '800',
    color: colors.foreground,
    letterSpacing: 1.5,
  },
  trackingCard: {
    gap: 10,
  },
  trackingTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  batchPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.secondary,
  },
  batchPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  trackingHeadline: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.foreground,
    letterSpacing: -0.3,
  },
  etaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  etaText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  driverSection: {
    gap: 8,
  },
  driverBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.md,
    backgroundColor: colors.secondary,
    padding: 10,
  },
  driverMetaCol: {
    flex: 1,
    minWidth: 0,
  },
  driverContactRow: {
    flexDirection: 'row',
    gap: 8,
  },
  driverContactBtn: {
    flex: 1,
  },
  driverIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.foreground,
  },
  driverSub: {
    marginTop: 2,
    fontSize: 11,
    color: colors.mutedForeground,
  },
  waitingHint: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.mutedForeground,
  },
  codeCard: {
    borderRadius: radius.xl,
    backgroundColor: colors.foreground,
    padding: 20,
  },
  codeHeading: {
    marginTop: 14,
    fontSize: 26,
    fontWeight: '800',
    color: colors.background,
    letterSpacing: -0.5,
  },
  codeSub: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    color: 'rgba(247,250,248,0.75)',
  },
  codeWhiteBox: {
    marginTop: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.background,
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  codeLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.mutedForeground,
    letterSpacing: 1,
  },
  codeDigits: {
    marginTop: 4,
    fontSize: 36,
    fontWeight: '800',
    color: colors.foreground,
    letterSpacing: 6,
  },
  completedBox: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.rescuedBorder,
    backgroundColor: colors.rescuedSoft,
    padding: 20,
    alignItems: 'center',
  },
  completedIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.leaf200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completedTitle: {
    marginTop: 10,
    fontSize: 17,
    fontWeight: '700',
    color: colors.foreground,
    textAlign: 'center',
  },
  completedBody: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 19,
    color: colors.mutedForeground,
    textAlign: 'center',
  },
  itemRow: {
    flexDirection: 'row',
    gap: 12,
  },
  thumb: {
    width: 72,
    height: 72,
    borderRadius: radius.md,
    backgroundColor: colors.muted,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.foreground,
  },
  itemSub: {
    marginTop: 2,
    fontSize: 13,
    color: colors.mutedForeground,
  },
  itemPrice: {
    marginTop: 6,
    fontSize: 15,
    fontWeight: '700',
    color: colors.foreground,
  },
  detailsList: {
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 12,
  },
  detailRow: {
    flexDirection: 'row',
    gap: 10,
  },
  detailLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.foreground,
  },
  detailVal: {
    marginTop: 2,
    fontSize: 13,
    color: colors.mutedForeground,
    lineHeight: 18,
  },
  timelineHeading: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.foreground,
  },
  stepRow: {
    flexDirection: 'row',
    gap: 12,
  },
  stepRail: {
    alignItems: 'center',
  },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotDone: {
    backgroundColor: colors.primary,
  },
  stepLine: {
    width: 2,
    flex: 1,
    minHeight: 24,
    backgroundColor: colors.border,
  },
  stepContent: {
    flex: 1,
    paddingBottom: 18,
  },
  stepLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.foreground,
  },
  stepNote: {
    marginTop: 2,
    fontSize: 12,
    color: colors.mutedForeground,
  },
  emptyBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.foreground,
  },
  emptySub: {
    marginTop: 6,
    fontSize: 13,
    color: colors.mutedForeground,
  },
});
