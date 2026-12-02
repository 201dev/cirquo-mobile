import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery } from 'convex/react';
import { Bike, KeyRound, MessageCircle, Phone, UserRound } from 'lucide-react-native';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { PageHeader } from '@/components/common/common-chrome';
import { OrderChatModal } from '@/components/common/order-chat-modal';
import {
  AppButton,
  AppCard,
  AppInput,
  AppLabel,
  AppSkeleton,
  FieldError,
  ScreenScrollView,
} from '@/components/ui/primitives';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { getErrorMessage } from '@/lib/errors';
import { formatIdr, formatPickupWindow, formatWibDate } from '@/lib/format';
import { openPhoneDialer, sanitizePhoneForDial } from '@/lib/phone';
import { pickupCodeSchema } from '@/lib/validations';
import { colors, radius } from '@/theme/tokens';

export default function MerchantPickupScreen() {
  const toast = useToast();
  const { sessionToken } = useAuth();
  const pendingPickups = useQuery(
    api.orders.listForMerchant,
    sessionToken ? { sessionToken } : 'skip',
  );
  const confirmPickup = useMutation(api.orders.confirmPickup);

  const [orderId, setOrderId] = useState<Id<'orders'> | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [chatTarget, setChatTarget] = useState<{
    orderId: Id<'orders'>;
    driverName: string;
    driverPhone?: string;
    itemName: string;
  } | null>(null);

  const selectedOrder = pendingPickups?.find((order) => order._id === orderId);

  const submit = async () => {
    const result = pickupCodeSchema.safeParse(code);
    if (!result.success) {
      setCodeError(
        result.error.issues[0]?.message ?? 'Kode pickup tidak valid.',
      );
      return;
    }
    if (!orderId || !sessionToken) {
      toast.error('Pilih pesanan yang akan dikonfirmasi.');
      return;
    }

    setCodeError(null);
    setIsSubmitting(true);
    try {
      await confirmPickup({ orderId, pickupCode: result.data, sessionToken });
      setOrderId(null);
      setCode('');
      toast.success('Pickup dikonfirmasi dan Rescue tercatat.');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Pickup gagal dikonfirmasi.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ScreenScrollView>
      <PageHeader
        title="Konfirmasi pickup"
        description="Masukkan kode 6 digit yang ditunjukkan konsumen atau driver saat mengambil pesanan."
      />

      <AppCard style={{ marginBottom: 18, gap: 10 }}>
        <AppLabel>Kode pickup (6 digit)</AppLabel>
        <Text style={styles.selectedInfo}>
          {selectedOrder
            ? `${selectedOrder.itemName} · ${selectedOrder.consumerName}`
            : 'Pilih pesanan dari antrean di bawah terlebih dahulu.'}
        </Text>
        <AppInput
          value={code}
          onChangeText={(text) => {
            setCode(text.replace(/\D/g, '').slice(0, 6));
            setCodeError(null);
          }}
          placeholder="000000"
          keyboardType="number-pad"
          maxLength={6}
          hasError={Boolean(codeError)}
          style={styles.codeInput}
        />
        <AppButton
          size="lg"
          loading={isSubmitting}
          disabled={!selectedOrder || isSubmitting}
          title="Konfirmasi pickup"
          leftIcon={
            !isSubmitting ? (
              <KeyRound size={16} color={colors.white} />
            ) : undefined
          }
          onPress={() => void submit()}
        />
        <FieldError message={codeError} />
      </AppCard>

      <Text style={styles.queueTitle}>Menunggu pickup</Text>
      <Text style={styles.queueSub}>
        Pilih pesanan yang sudah dibayar. Verifikasi kode saat konsumen atau
        driver tiba di lokasi.
      </Text>

      <View style={{ marginTop: 12, gap: 10 }}>
        {pendingPickups === undefined ? (
          [0, 1].map((idx) => (
            <AppSkeleton key={idx} height={96} borderRadius={radius.lg} />
          ))
        ) : pendingPickups.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>
              Belum ada pesanan berbayar yang menunggu pickup.
            </Text>
          </View>
        ) : (
          pendingPickups.map((order) => {
            const active = orderId === order._id;
            return (
              <Pressable
                key={order._id}
                onPress={() => setOrderId(order._id)}
                style={[styles.orderCard, active && styles.orderCardActive]}
              >
                <View style={styles.orderHeader}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={2} style={styles.orderTitle}>
                      {order.itemName}
                    </Text>
                    <View style={styles.consumerRow}>
                      <UserRound size={14} color={colors.mutedForeground} />
                      <Text numberOfLines={1} style={styles.consumerName}>
                        {order.consumerName}
                        {order.fulfillmentMode === 'delivery'
                          ? ' · Diantar Driver'
                          : ''}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.orderPrice}>
                    {formatIdr(order.totalPrice)}
                  </Text>
                </View>
                <Text style={styles.orderMeta}>
                  {order.quantity} paket · {formatWibDate(order.pickupStartAt)},{' '}
                  {formatPickupWindow(order.pickupStartAt, order.pickupEndAt)}
                </Text>
                {order.fulfillmentMode === 'delivery' && order.driverId ? (
                  <View style={styles.driverPanel}>
                    <View style={styles.driverLabelRow}>
                      <Bike size={14} color={colors.primary} />
                      <Text numberOfLines={1} style={styles.driverLabel}>
                        Driver: {order.driverName ?? 'Driver Cirquo'}
                      </Text>
                    </View>
                    <View style={styles.driverBtnRow}>
                      <AppButton
                        size="sm"
                        variant="secondary"
                        title="Chat Driver"
                        leftIcon={
                          <MessageCircle size={14} color={colors.primary} />
                        }
                        onPress={() =>
                          setChatTarget({
                            orderId: order._id,
                            driverName: order.driverName ?? 'Driver Cirquo',
                            driverPhone: order.driverPhone,
                            itemName: order.itemName,
                          })
                        }
                        style={styles.driverBtn}
                      />
                      <AppButton
                        size="sm"
                        variant="outline"
                        disabled={!sanitizePhoneForDial(order.driverPhone)}
                        title="Telepon Driver"
                        leftIcon={<Phone size={14} color={colors.foreground} />}
                        onPress={() => {
                          openPhoneDialer(order.driverPhone)
                            .then((res) => {
                              if (!res.ok) toast.error(res.message);
                            })
                            .catch(() => undefined);
                        }}
                        style={styles.driverBtn}
                      />
                    </View>
                  </View>
                ) : null}
              </Pressable>
            );
          })
        )}
      </View>

      <OrderChatModal
        open={Boolean(chatTarget)}
        onClose={() => setChatTarget(null)}
        orderId={chatTarget?.orderId ?? null}
        viewerRole="merchant"
        counterpartyName={chatTarget?.driverName ?? ''}
        counterpartyLabel="Driver"
        counterpartyPhone={chatTarget?.driverPhone}
        itemName={chatTarget?.itemName}
      />
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  selectedInfo: {
    fontSize: 12,
    color: colors.mutedForeground,
  },
  codeInput: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 6,
    textAlign: 'center',
    minHeight: 52,
  },
  queueTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.foreground,
  },
  queueSub: {
    marginTop: 3,
    fontSize: 13,
    color: colors.mutedForeground,
  },
  emptyBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: 28,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    color: colors.mutedForeground,
    textAlign: 'center',
  },
  orderCard: {
    borderRadius: radius.xl,
    borderWidth: 2,
    borderColor: 'rgba(15, 45, 25, 0.08)',
    backgroundColor: colors.card,
    padding: 14,
  },
  orderCardActive: {
    borderColor: colors.primary,
    backgroundColor: colors.leaf50,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  orderTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.foreground,
  },
  consumerRow: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  consumerName: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    color: colors.mutedForeground,
  },
  orderPrice: {
    flexShrink: 0,
    fontSize: 14,
    fontWeight: '700',
    color: colors.foreground,
  },
  orderMeta: {
    marginTop: 10,
    fontSize: 12,
    color: colors.mutedForeground,
  },
  driverPanel: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },
  driverLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  driverLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  driverBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  driverBtn: {
    flex: 1,
  },
});
