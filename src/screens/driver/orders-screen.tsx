import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useMutation, useQuery } from 'convex/react';
import {
  Check,
  MapPin,
  Navigation,
  Package,
  RefreshCw,
  Route,
  Store,
} from 'lucide-react-native';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import {
  AlertBanner,
  PageHeader,
  QueryErrorBoundary,
} from '@/components/common/common-chrome';
import { AppButton, AppCard, AppSkeleton } from '@/components/ui/primitives';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { useDriverGps } from '@/features/delivery/use-driver-gps';
import { useCurrentLocation } from '@/features/discovery/use-current-location';
import { MAX_BATCH_ORDERS } from '@/lib/delivery-routing';
import { getErrorMessage } from '@/lib/errors';
import { formatDistance, formatIdr, formatKg } from '@/lib/format';
import type { DriverTabParamList } from '@/navigation/types';
import { colors, radius } from '@/theme/tokens';

function DriverOrdersBody() {
  const navigation = useNavigation<BottomTabNavigationProp<DriverTabParamList>>();
  const toast = useToast();
  const { sessionToken } = useAuth();
  const fallbackLoc = useCurrentLocation();
  const gps = useDriverGps(undefined, true);

  const driverLat = gps.coords?.latitude ?? fallbackLoc.latitude;
  const driverLng = gps.coords?.longitude ?? fallbackLoc.longitude;

  const activeBatch = useQuery(
    api.deliveries.getActiveBatch,
    sessionToken ? { sessionToken } : 'skip',
  );
  const availableOrders = useQuery(
    api.deliveries.listAvailableOrders,
    sessionToken
      ? {
          sessionToken,
          driverLatitude: driverLat,
          driverLongitude: driverLng,
        }
      : 'skip',
  );
  const claimBatch = useMutation(api.deliveries.claimBatch);

  const [selectedIds, setSelectedIds] = useState<Id<'orders'>[]>([]);
  const [isClaiming, setIsClaiming] = useState(false);

  const validSelectedIds = useMemo(() => {
    if (!availableOrders) return [];
    const availableSet = new Set(availableOrders.map((o) => o._id));
    return selectedIds.filter((id) => availableSet.has(id));
  }, [availableOrders, selectedIds]);

  const estimatedBatchEarnings = useMemo(() => {
    if (!availableOrders) return 0;
    const selectedSet = new Set(validSelectedIds);
    return availableOrders
      .filter((o) => selectedSet.has(o._id))
      .reduce((sum, o) => sum + o.deliveryFeeIdr, 0);
  }, [availableOrders, validSelectedIds]);

  const toggleOrder = (id: Id<'orders'>) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= MAX_BATCH_ORDERS) {
        toast.info(`Maksimal ${MAX_BATCH_ORDERS} pesanan dalam 1 batch hemat.`);
        return prev;
      }
      return [...prev, id];
    });
  };

  const autoSelectNearby = () => {
    if (!availableOrders || availableOrders.length === 0) return;
    setSelectedIds(availableOrders.slice(0, MAX_BATCH_ORDERS).map((o) => o._id));
  };

  const handleClaim = async () => {
    if (!sessionToken || validSelectedIds.length === 0) return;
    setIsClaiming(true);
    try {
      await claimBatch({
        orderIds: validSelectedIds,
        driverLatitude: driverLat,
        driverLongitude: driverLng,
        sessionToken,
      });
      setSelectedIds([]);
      toast.success(
        `Batch hemat (${validSelectedIds.length} pesanan) diambil! Rute multi-titik siap.`,
      );
      navigation.navigate('DriverActive');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Gagal mengambil batch pengantaran.'));
    } finally {
      setIsClaiming(false);
    }
  };

  const showStickyClaim = !activeBatch && validSelectedIds.length > 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollBody,
          showStickyClaim && { paddingBottom: 130 },
        ]}
      >
        <PageHeader
          title="Ambil Order Hemat"
          description="Gabungkan beberapa titik pengambilan merchant dan antar sekaligus searah."
        />

        <View style={{ gap: 14 }}>
          <AppCard style={styles.gpsCard}>
            <View style={styles.gpsRow}>
              <Navigation size={18} color={colors.primary} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.gpsTitle}>
                  {gps.coords
                    ? 'GPS Driver Aktif'
                    : gps.status === 'denied'
                      ? 'Izin GPS belum diberikan'
                      : 'Mengambil posisi GPS...'}
                </Text>
                <Text numberOfLines={1} style={styles.gpsSub}>
                  {fallbackLoc.label}
                  {gps.coords?.accuracyMeters
                    ? ` · akurasi ±${gps.coords.accuracyMeters} m`
                    : ' (perkiraan)'}
                </Text>
              </View>
              <AppButton
                variant="outline"
                size="sm"
                title="Perbarui"
                leftIcon={<RefreshCw size={13} color={colors.foreground} />}
                onPress={() => void gps.refreshNow()}
              />
            </View>
          </AppCard>

          {activeBatch ? (
            <View style={styles.activeBanner}>
              <Route size={20} color={colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.activeTitle}>
                  Kamu sedang mengantar batch aktif ({activeBatch.orderCount} pesanan)
                </Text>
                <Text style={styles.activeSub}>
                  Selesaikan semua titik pengantaran aktif sebelum mengambil batch baru.
                </Text>
                <AppButton
                  size="sm"
                  title="Buka Pengantaran Aktif"
                  onPress={() => navigation.navigate('DriverActive')}
                  style={{ marginTop: 10, alignSelf: 'flex-start' }}
                />
              </View>
            </View>
          ) : null}

          <View style={styles.sectionHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.sectionTitle}>Pesanan siap dijemput</Text>
              <Text style={styles.sectionSub}>
                Pilih hingga {MAX_BATCH_ORDERS} titik searah untuk diantar
                sekaligus.
              </Text>
            </View>
            {availableOrders && availableOrders.length > 0 && !activeBatch ? (
              <AppButton
                variant="secondary"
                size="sm"
                title="Pilih otomatis"
                onPress={autoSelectNearby}
              />
            ) : null}
          </View>

          {availableOrders === undefined ? (
            <View style={{ gap: 10 }}>
              {[0, 1, 2].map((idx) => (
                <AppSkeleton key={idx} height={124} borderRadius={radius.xl} />
              ))}
            </View>
          ) : availableOrders.length === 0 ? (
            <View style={styles.emptyBox}>
              <Package size={30} color={colors.mutedForeground} />
              <Text style={styles.emptyTitle}>Belum ada pesanan antar</Text>
              <Text style={styles.emptySub}>
                Pesanan konsumen yang sudah dibayar dengan mode Pengantaran Driver
                akan muncul otomatis di sini.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {availableOrders.map((order) => {
                const selected = validSelectedIds.includes(order._id);
                return (
                  <Pressable
                    key={order._id}
                    disabled={Boolean(activeBatch)}
                    onPress={() => toggleOrder(order._id)}
                    style={[
                      styles.orderCard,
                      selected && styles.orderCardSelected,
                      activeBatch && { opacity: 0.6 },
                    ]}
                  >
                    <View style={styles.orderTop}>
                      <View
                        style={[
                          styles.checkbox,
                          selected && styles.checkboxSelected,
                        ]}
                      >
                        {selected ? (
                          <Check size={14} color={colors.white} strokeWidth={3} />
                        ) : null}
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={2} style={styles.itemName}>
                          {order.itemName}
                        </Text>
                        <Text numberOfLines={1} style={styles.itemMeta}>
                          {order.quantity} paket · {formatKg(order.rescuedWeightGrams)}
                          {order.deliveryFeeIdr > 0
                            ? ` · Ongkir +${formatIdr(order.deliveryFeeIdr)}`
                            : ''}
                        </Text>
                      </View>
                      {order.distanceFromDriverMeters !== null ? (
                        <View style={styles.distBadge}>
                          <Text style={styles.distBadgeText}>
                            {formatDistance(order.distanceFromDriverMeters)}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.routePoints}>
                      <View style={styles.pointRow}>
                        <Store size={14} color={colors.primary} style={{ marginTop: 2 }} />
                        <Text numberOfLines={2} style={styles.pointText}>
                          <Text style={styles.pointBold}>Ambil: </Text>
                          {order.merchantName} — {order.merchantAddress}
                        </Text>
                      </View>
                      <View style={styles.pointRow}>
                        <MapPin size={14} color="#D97706" style={{ marginTop: 2 }} />
                        <Text numberOfLines={2} style={styles.pointText}>
                          <Text style={styles.pointBold}>Antar ({order.consumerName}): </Text>
                          {order.deliveryAddress} ({formatDistance(order.tripDistanceMeters)})
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}

          {gps.status === 'denied' ? (
            <AlertBanner
              tone="warning"
              title="GPS perangkat dibutuhkan"
              body="Izinkan akses lokasi agar posisi live-mu dapat dipantau konsumen saat mengantar."
            />
          ) : null}
        </View>
      </ScrollView>

      {showStickyClaim ? (
        <View style={styles.stickyClaimWrap}>
          <Text style={styles.claimSummary}>
            {validSelectedIds.length} pesanan dipilih ({validSelectedIds.length * 2}{' '}
            titik rute)
            {estimatedBatchEarnings > 0
              ? ` · Estimasi ongkir ${formatIdr(estimatedBatchEarnings)}`
              : ''}
          </Text>
          <AppButton
            size="lg"
            loading={isClaiming}
            title={
              isClaiming
                ? 'Menyusun rute batch...'
                : `Ambil Batch Hemat (${validSelectedIds.length} pesanan)`
            }
            leftIcon={!isClaiming ? <Route size={18} color={colors.white} /> : undefined}
            onPress={() => void handleClaim()}
          />
        </View>
      ) : null}
    </View>
  );
}

export default function DriverOrdersScreen() {
  return (
    <QueryErrorBoundary title="Antrean pengantaran tidak dapat dimuat">
      <DriverOrdersBody />
    </QueryErrorBoundary>
  );
}

const styles = StyleSheet.create({
  scrollBody: {
    padding: 16,
    paddingBottom: 32,
  },
  gpsCard: {
    padding: 13,
  },
  gpsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
  activeBanner: {
    flexDirection: 'row',
    gap: 10,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.rescuedBorder,
    backgroundColor: colors.rescuedSoft,
    padding: 14,
  },
  activeTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.foreground,
  },
  activeSub: {
    marginTop: 2,
    fontSize: 12,
    color: colors.mutedForeground,
    lineHeight: 17,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.foreground,
  },
  sectionSub: {
    marginTop: 2,
    fontSize: 12,
    color: colors.mutedForeground,
    lineHeight: 17,
  },
  emptyBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    marginTop: 4,
    fontSize: 15,
    fontWeight: '700',
    color: colors.foreground,
  },
  emptySub: {
    fontSize: 13,
    color: colors.mutedForeground,
    textAlign: 'center',
    lineHeight: 19,
  },
  orderCard: {
    borderRadius: radius.xl,
    borderWidth: 2,
    borderColor: 'rgba(15, 45, 25, 0.08)',
    backgroundColor: colors.card,
    padding: 14,
    gap: 10,
  },
  orderCardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.leaf50,
  },
  orderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    flexShrink: 0,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.input,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.foreground,
  },
  itemMeta: {
    marginTop: 2,
    fontSize: 12,
    color: colors.mutedForeground,
  },
  distBadge: {
    flexShrink: 0,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.secondary,
  },
  distBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  routePoints: {
    gap: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  pointRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  pointText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    lineHeight: 17,
    color: colors.mutedForeground,
  },
  pointBold: {
    fontWeight: '700',
    color: colors.foreground,
  },
  stickyClaimWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: 8,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: 'rgba(15, 45, 25, 0.1)',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
  },
  claimSummary: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.foreground,
    lineHeight: 18,
  },
});
