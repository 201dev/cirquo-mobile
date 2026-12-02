import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from 'convex/react';
import { CheckCircle2, History, Route, WalletCards } from 'lucide-react-native';
import { api } from '../../../convex/_generated/api';
import {
  PageHeader,
  QueryErrorBoundary,
} from '@/components/common/common-chrome';
import { SummaryCard } from '@/components/common/summary-card';
import {
  AppCard,
  AppSkeleton,
  ScreenScrollView,
} from '@/components/ui/primitives';
import { useAuth } from '@/contexts/auth-context';
import { formatIdr, formatWibDate } from '@/lib/format';
import { colors, radius } from '@/theme/tokens';

function DriverHistoryBody() {
  const { sessionToken } = useAuth();
  const batches = useQuery(
    api.deliveries.listHistory,
    sessionToken ? { sessionToken } : 'skip',
  );

  if (batches === undefined) {
    return (
      <View style={{ gap: 12 }}>
        {[0, 1, 2].map((idx) => (
          <AppSkeleton key={idx} height={92} borderRadius={radius.lg} />
        ))}
      </View>
    );
  }

  const totalOrders = batches.reduce((sum, b) => sum + b.orderCount, 0);
  const totalEarnings = batches.reduce((sum, b) => sum + b.totalEarningsIdr, 0);

  return (
    <View style={{ gap: 14 }}>
      <SummaryCard
        label="Total pendapatan ongkir"
        value={formatIdr(totalEarnings)}
        description={`Dari ${batches.length} batch selesai`}
        icon={<WalletCards size={16} color={colors.primary} />}
        tone="green"
      />
      <View style={styles.statsRow}>
        <SummaryCard
          style={{ flex: 1, minWidth: 0 }}
          label="Batch selesai"
          value={String(batches.length)}
          description="Trip pengantaran hemat"
          icon={<Route size={16} color={colors.primary} />}
        />
        <SummaryCard
          style={{ flex: 1, minWidth: 0 }}
          label="Pesanan diantar"
          value={String(totalOrders)}
          description="Tercatat terselamatkan"
          icon={<CheckCircle2 size={16} color={colors.primary} />}
        />
      </View>

      {batches.length === 0 ? (
        <View style={styles.emptyBox}>
          <History size={30} color={colors.mutedForeground} />
          <Text style={styles.emptyTitle}>Belum ada riwayat pengantaran</Text>
          <Text style={styles.emptySub}>
            Batch yang sudah kamu selesaikan akan tercatat otomatis di sini.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {batches.map((batch) => (
            <AppCard key={batch._id} style={{ gap: 6, padding: 14 }}>
              <View style={styles.rowBetween}>
                <Text style={styles.batchTitle}>
                  Batch Hemat · {batch.orderCount} pesanan
                </Text>
                <Text style={styles.batchMeta}>
                  {batch.totalEarningsIdr > 0
                    ? `+${formatIdr(batch.totalEarningsIdr)}`
                    : `${batch.stopCount} titik`}
                </Text>
              </View>
              <Text style={styles.merchants} numberOfLines={2}>
                Merchant: {batch.merchantLabels.join(', ')}
              </Text>
              <Text style={styles.timeText}>
                Selesai:{' '}
                {batch.completedAt
                  ? formatWibDate(batch.completedAt)
                  : formatWibDate(batch.createdAt)}
              </Text>
            </AppCard>
          ))}
        </View>
      )}
    </View>
  );
}

export default function DriverHistoryScreen() {
  return (
    <ScreenScrollView>
      <PageHeader
        title="Riwayat Pengantaran"
        description="Daftar batch pengantaran makanan surplus yang telah kamu selesaikan."
      />
      <QueryErrorBoundary title="Riwayat pengantaran tidak dapat dimuat">
        <DriverHistoryBody />
      </QueryErrorBoundary>
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  statsRow: {
    flexDirection: 'row',
    gap: 10,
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
    lineHeight: 18,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  batchTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '700',
    color: colors.foreground,
  },
  batchMeta: {
    flexShrink: 0,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  merchants: {
    fontSize: 13,
    color: colors.mutedForeground,
  },
  timeText: {
    fontSize: 11,
    color: colors.mutedForeground,
  },
});
