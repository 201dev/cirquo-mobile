import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import {
  PageHeader,
  QueryErrorBoundary,
} from '@/components/common/common-chrome';
import { StatusBadge } from '@/components/common/status-badge';
import {
  AppButton,
  AppCard,
  AppInput,
  AppLabel,
  AppSkeleton,
  ScreenScrollView,
} from '@/components/ui/primitives';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { formatWeight } from '@/lib/format';
import { colors, radius } from '@/theme/tokens';

export default function AdminOperationsScreen() {
  const toast = useToast();
  const { sessionToken: rawSessionToken } = useAuth();
  const sessionToken = rawSessionToken ?? undefined;

  const batches = useQuery(
    api.recoveryBatches.adminListReroutable,
    sessionToken ? { sessionToken } : 'skip',
  );
  const disputes = useQuery(
    api.admin.listDisputes,
    sessionToken ? { sessionToken, status: 'open' } : 'skip',
  );

  const reroute = useMutation(api.recoveryBatches.adminReroute);
  const openDispute = useMutation(api.admin.openDispute);
  const resolveDispute = useMutation(api.admin.resolveDispute);

  const [orderId, setOrderId] = useState('');
  const [reason, setReason] = useState('');
  const [busyAction, setBusyAction] = useState<'open' | 'resolve' | null>(null);
  const [reroutingId, setReroutingId] = useState<string | null>(null);

  const submitDispute = async (resolve: boolean) => {
    if (!orderId.trim() || reason.trim().length < 10 || busyAction !== null) {
      toast.error('Order ID dan alasan (min. 10 karakter) wajib diisi.');
      return;
    }
    setBusyAction(resolve ? 'resolve' : 'open');
    try {
      const id = orderId.trim() as Id<'orders'>;
      if (resolve) {
        await resolveDispute({
          sessionToken,
          orderId: id,
          resolution: reason.trim(),
        });
      } else {
        await openDispute({
          sessionToken,
          orderId: id,
          reason: reason.trim(),
        });
      }
      toast.success(resolve ? 'Dispute ditutup.' : 'Dispute dibuka.');
      setOrderId('');
      setReason('');
    } catch {
      toast.error('Operasi dispute gagal.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <ScreenScrollView>
      <PageHeader
        title="Operasi Admin"
        description="Dispute order dan Circular Routing manual."
      />

      <QueryErrorBoundary title="Operasi admin tidak dapat dimuat">
        <AppCard style={{ gap: 12 }}>
          <Text style={styles.sectionTitle}>Manual reroute</Text>
          {batches === undefined ? (
            <AppSkeleton height={76} borderRadius={radius.md} />
          ) : batches.length > 0 ? (
            batches.map((batch) => {
              const isBusy = reroutingId === batch._id;
              return (
                <View key={batch._id} style={styles.batchRow}>
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <Text numberOfLines={2} style={styles.itemTitle}>
                      {batch.itemName}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <StatusBadge status={batch.status} />
                      <Text style={styles.tiny}>
                        {formatWeight(batch.offeredWeightGrams)}
                      </Text>
                    </View>
                  </View>
                  <AppButton
                    size="sm"
                    loading={isBusy}
                    disabled={reroutingId !== null}
                    title="Reroute"
                    onPress={() => {
                      setReroutingId(batch._id);
                      void reroute({
                        sessionToken,
                        batchId: batch._id,
                        reason:
                          'Reroute manual oleh Admin untuk tindak lanjut operasional.',
                      })
                        .then(() => toast.success('Batch dirutekan ulang.'))
                        .catch(() => toast.error('Reroute gagal.'))
                        .finally(() => setReroutingId(null));
                    }}
                  />
                </View>
              );
            })
          ) : (
            <Text style={styles.muted}>
              Tidak ada batch yang perlu dirutekan ulang.
            </Text>
          )}
        </AppCard>

        <AppCard style={{ marginTop: 14, gap: 10 }}>
          <Text style={styles.sectionTitle}>Dispute order</Text>
          <View>
            <AppLabel>ID Pesanan</AppLabel>
            <AppInput
              placeholder="Tempel atau pilih ID pesanan di bawah"
              value={orderId}
              onChangeText={setOrderId}
            />
          </View>
          <View>
            <AppLabel>Alasan / Keputusan</AppLabel>
            <AppInput
              multiline
              placeholder="Alasan / keputusan (min. 10 karakter)"
              value={reason}
              onChangeText={setReason}
            />
          </View>
          <View style={styles.btnRow}>
            <AppButton
              size="sm"
              loading={busyAction === 'open'}
              disabled={busyAction !== null}
              title="Buka dispute"
              onPress={() => void submitDispute(false)}
              style={{ flex: 1 }}
            />
            <AppButton
              size="sm"
              variant="outline"
              loading={busyAction === 'resolve'}
              disabled={busyAction !== null || !orderId.trim()}
              title="Tutup dispute"
              onPress={() => void submitDispute(true)}
              style={{ flex: 1 }}
            />
          </View>

          {disputes?.length ? (
            <View style={{ gap: 8, marginTop: 6 }}>
              <Text style={styles.tiny}>Dispute terbuka (ketuk untuk memilih):</Text>
              {disputes.map((dispute) => (
                <Pressable
                  key={dispute._id}
                  onPress={() => setOrderId(dispute.orderId)}
                  style={({ pressed }) => [
                    styles.disputeBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text numberOfLines={1} style={styles.itemTitle}>
                    Order {dispute.orderId}
                  </Text>
                  <Text style={styles.tiny}>{dispute.reason}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </AppCard>
      </QueryErrorBoundary>
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.foreground,
  },
  batchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.foreground,
  },
  muted: {
    fontSize: 13,
    color: colors.mutedForeground,
  },
  tiny: {
    fontSize: 12,
    color: colors.mutedForeground,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  disputeBtn: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 3,
  },
});
