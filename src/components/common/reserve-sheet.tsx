import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { MapPin, Minus, Navigation, Plus, ShieldCheck } from 'lucide-react-native';
import {
  AppButton,
  AppInput,
  AppLabel,
  BottomSheetModal,
  FieldError,
  SegmentedTabs,
} from '@/components/ui/primitives';
import {
  getDeviceCoordinates,
  useCurrentLocation,
} from '@/features/discovery/use-current-location';
import {
  BASE_DELIVERY_FEE_IDR,
  calculateDeliveryFeeIdr,
} from '@/lib/delivery-routing';
import {
  formatIdr,
  formatPickupWindow,
  formatWeight,
  formatWibDay,
} from '@/lib/format';
import { calculateHaversineDistanceMeters } from '@/lib/geo';
import { PAYMENT_HOLD_MS } from '@/lib/payment-hold';
import { colors, radius } from '@/theme/tokens';

const HOLD_MINUTES = PAYMENT_HOLD_MS / 60_000;

export type ReserveSheetItem = {
  name: string;
  merchantName: string;
  merchantAddress: string;
  merchantLatitude?: number;
  merchantLongitude?: number;
  currentPrice: number;
  remainingQuantity: number;
  weightPerItemGrams: number;
  pickupStartAt: number;
  pickupEndAt: number;
};

export type ReserveConfirmation = {
  quantity: number;
  fulfillmentMode: 'delivery' | 'pickup';
  deliveryAddress?: string;
  deliveryLatitude?: number;
  deliveryLongitude?: number;
};

export function ReserveSheet({
  open,
  onClose,
  item,
  isSubmitting,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  item: ReserveSheetItem;
  isSubmitting: boolean;
  onConfirm: (payload: ReserveConfirmation) => void;
}) {
  const currentLoc = useCurrentLocation();
  const [quantity, setQuantity] = useState(1);
  const [fulfillmentMode, setFulfillmentMode] = useState<'delivery' | 'pickup'>(
    'delivery',
  );
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryLat, setDeliveryLat] = useState(currentLoc.latitude);
  const [deliveryLng, setDeliveryLng] = useState(currentLoc.longitude);
  const [locating, setLocating] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);

  const maxQuantity = item.remainingQuantity;
  const isUnavailable = maxQuantity <= 0;

  useEffect(() => {
    if (open) {
      setQuantity(1);
      setFulfillmentMode('delivery');
      setDeliveryLat(currentLoc.latitude);
      setDeliveryLng(currentLoc.longitude);
      setDeliveryAddress((prev) => (prev.trim() ? prev : currentLoc.label));
      setAddressError(null);
    }
  }, [open, currentLoc.latitude, currentLoc.longitude, currentLoc.label]);

  useEffect(() => {
    setQuantity((value) => Math.min(value, Math.max(1, maxQuantity)));
  }, [maxQuantity]);

  const handleUseGps = async () => {
    setLocating(true);
    setAddressError(null);
    try {
      const coords = await getDeviceCoordinates();
      setDeliveryLat(coords.latitude);
      setDeliveryLng(coords.longitude);
      if (!deliveryAddress.trim()) {
        setDeliveryAddress(currentLoc.label || 'Lokasi GPS perangkat');
      }
    } catch {
      setAddressError('Izin GPS belum aktif. Kamu tetap bisa mengisi alamat manual.');
    } finally {
      setLocating(false);
    }
  };

  const handleConfirm = () => {
    if (fulfillmentMode === 'delivery') {
      const trimmed = deliveryAddress.trim();
      if (trimmed.length < 2) {
        setAddressError('Masukkan alamat pengantaran terlebih dahulu.');
        return;
      }
      onConfirm({
        quantity,
        fulfillmentMode: 'delivery',
        deliveryAddress: trimmed,
        deliveryLatitude: deliveryLat,
        deliveryLongitude: deliveryLng,
      });
      return;
    }

    onConfirm({
      quantity,
      fulfillmentMode: 'pickup',
    });
  };

  const subtotal = item.currentPrice * quantity;
  const estimatedDeliveryFee =
    fulfillmentMode === 'delivery'
      ? item.merchantLatitude !== undefined && item.merchantLongitude !== undefined
        ? calculateDeliveryFeeIdr(
            calculateHaversineDistanceMeters(
              item.merchantLatitude,
              item.merchantLongitude,
              deliveryLat,
              deliveryLng,
            ),
          )
        : BASE_DELIVERY_FEE_IDR
      : 0;
  const grandTotal = subtotal + estimatedDeliveryFee;
  const weightGrams = item.weightPerItemGrams * quantity;

  return (
    <BottomSheetModal
      visible={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title="Reservasi Rescue Item"
      description={`Reservasi menahan porsi untukmu. Kamu punya ${HOLD_MINUTES} menit untuk membayar setelah ini.`}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View>
          <Text style={styles.itemName}>{item.name}</Text>
          <Text style={styles.merchantMeta}>
            {item.merchantName} · {item.merchantAddress}
          </Text>
        </View>

        <View style={{ gap: 8 }}>
          <AppLabel>Metode penerimaan</AppLabel>
          <SegmentedTabs
            value={fulfillmentMode}
            onChange={(next) => {
              setFulfillmentMode(next);
              setAddressError(null);
            }}
            options={[
              { value: 'delivery', label: 'Diantar Driver' },
              { value: 'pickup', label: 'Ambil sendiri' },
            ]}
          />
        </View>

        {fulfillmentMode === 'delivery' ? (
          <View style={styles.deliveryBox}>
            <View style={styles.deliveryHeader}>
              <MapPin size={16} color={colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.deliveryTitle}>Titik antar GPS (Batch Hemat)</Text>
                <Text style={styles.deliveryHint}>
                  Driver akan menjemput beberapa pesanan searah lalu mengantar ke
                  lokasimu dengan pelacakan GPS live.
                </Text>
              </View>
            </View>
            <AppInput
              value={deliveryAddress}
              onChangeText={(text) => {
                setDeliveryAddress(text);
                setAddressError(null);
              }}
              placeholder="Contoh: Asrama ITS / Jl. Keputih Tegal No. 12, Sukolilo"
              hasError={Boolean(addressError)}
            />
            <View style={styles.coordsRow}>
              <Text style={styles.coordsText}>
                GPS: {deliveryLat.toFixed(5)}, {deliveryLng.toFixed(5)}
              </Text>
              <AppButton
                variant="outline"
                size="sm"
                loading={locating}
                title={locating ? 'Mencari...' : 'Pakai GPS saya'}
                leftIcon={
                  !locating ? (
                    <Navigation size={13} color={colors.foreground} />
                  ) : undefined
                }
                onPress={() => void handleUseGps()}
              />
            </View>
            <FieldError message={addressError} />
          </View>
        ) : null}

        <View style={styles.infoBox}>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Waktu pickup</Text>
            <Text style={styles.infoValue}>
              {formatWibDay(item.pickupStartAt)},{' '}
              {formatPickupWindow(item.pickupStartAt, item.pickupEndAt)}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Harga per paket</Text>
            <Text style={styles.infoValue}>{formatIdr(item.currentPrice)}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Berat per paket</Text>
            <Text style={styles.infoValue}>
              {formatWeight(item.weightPerItemGrams)}
            </Text>
          </View>
        </View>

        <View style={styles.stepperSection}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.stepperTitle}>Jumlah paket</Text>
            <Text style={styles.stepperHint}>
              {isUnavailable
                ? 'Stok sudah habis'
                : `${maxQuantity} tersisa saat ini`}
            </Text>
          </View>
          <View style={styles.stepperControls}>
            <AppButton
              variant="outline"
              size="icon"
              accessibilityLabel="Kurangi jumlah paket"
              disabled={quantity <= 1 || isSubmitting || isUnavailable}
              onPress={() => setQuantity((v) => Math.max(1, v - 1))}
            >
              <Minus size={18} color={colors.foreground} />
            </AppButton>
            <Text style={styles.qtyValue}>{quantity}</Text>
            <AppButton
              variant="outline"
              size="icon"
              accessibilityLabel="Tambah jumlah paket"
              disabled={quantity >= maxQuantity || isSubmitting || isUnavailable}
              onPress={() => setQuantity((v) => Math.min(maxQuantity, v + 1))}
            >
              <Plus size={18} color={colors.foreground} />
            </AppButton>
          </View>
        </View>

        <View style={styles.totalRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.totalLabel}>
              {fulfillmentMode === 'delivery'
                ? `Makanan ${formatIdr(subtotal)} + Ongkir ${formatIdr(estimatedDeliveryFee)}`
                : 'Total reservasi'}
            </Text>
            <Text style={styles.totalPrice}>{formatIdr(grandTotal)}</Text>
          </View>
          <Text style={styles.totalWeight}>
            Total {formatWeight(weightGrams)}
          </Text>
        </View>

        <AppButton
          size="lg"
          loading={isSubmitting}
          disabled={isSubmitting || isUnavailable}
          onPress={handleConfirm}
          title={
            isSubmitting
              ? 'Memproses reservasi…'
              : fulfillmentMode === 'delivery'
                ? 'Reservasi & antar dengan driver'
                : 'Reservasi & lanjut bayar'
          }
          leftIcon={
            !isSubmitting ? (
              <ShieldCheck size={18} color={colors.primaryForeground} />
            ) : undefined
          }
        />
      </ScrollView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 14,
    paddingBottom: 6,
  },
  itemName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.foreground,
  },
  merchantMeta: {
    marginTop: 3,
    fontSize: 13,
    color: colors.mutedForeground,
  },
  deliveryBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.rescuedBorder,
    backgroundColor: colors.leaf50,
    padding: 12,
    gap: 10,
  },
  deliveryHeader: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  deliveryTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.foreground,
  },
  deliveryHint: {
    marginTop: 2,
    fontSize: 11,
    lineHeight: 16,
    color: colors.mutedForeground,
  },
  coordsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  coordsText: {
    fontSize: 11,
    color: colors.mutedForeground,
    flex: 1,
  },
  infoBox: {
    backgroundColor: colors.secondary,
    borderRadius: radius.lg,
    padding: 14,
    gap: 8,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  infoLabel: {
    fontSize: 13,
    color: colors.mutedForeground,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.foreground,
    textAlign: 'right',
    flexShrink: 1,
  },
  stepperSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  stepperTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.foreground,
  },
  stepperHint: {
    fontSize: 12,
    color: colors.mutedForeground,
    marginTop: 2,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  qtyValue: {
    width: 28,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '700',
    color: colors.foreground,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  totalLabel: {
    fontSize: 12,
    color: colors.mutedForeground,
  },
  totalPrice: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.foreground,
  },
  totalWeight: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.ink600,
    flexShrink: 0,
  },
});
