import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMutation } from 'convex/react';
import { Bell, CheckCircle2, ChevronRight } from 'lucide-react-native';
import { api } from '../../convex/_generated/api';
import {
  PageHeader,
  QueryErrorBoundary,
} from '@/components/common/common-chrome';
import { AppSkeleton, ScreenScrollView } from '@/components/ui/primitives';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import {
  useMyNotifications,
  type NotificationRow,
} from '@/features/notifications/use-unread-notifications';
import { getErrorMessage } from '@/lib/errors';
import { formatWibDateTime } from '@/lib/format';
import {
  parseHrefToRoute,
  type RootStackParamList,
} from '@/navigation/types';
import { colors, radius, shadowCard } from '@/theme/tokens';

function NotificationsBody() {
  const { sessionToken, user } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const toast = useToast();
  const notifications = useMyNotifications();
  const markRead = useMutation(api.notifications.markRead);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!sessionToken) return null;

  if (notifications === undefined) {
    return (
      <View style={styles.list}>
        {[0, 1, 2, 3].map((idx) => (
          <AppSkeleton key={idx} height={88} borderRadius={radius.xl} />
        ))}
      </View>
    );
  }

  if (notifications.length === 0) {
    return (
      <View style={styles.emptyBox}>
        <Bell size={28} color={colors.ink500} />
        <Text style={styles.emptyTitle}>Belum ada notifikasi</Text>
        <Text style={styles.emptyText}>
          Pembaruan pesanan, pickup, dan pengantaran akan muncul di sini.
        </Text>
      </View>
    );
  }

  const unreadCount = notifications.filter((n) => n.readAt === null).length;

  const openNotification = async (notification: NotificationRow) => {
    setBusyId(notification._id);
    try {
      if (notification.readAt === null) {
        await markRead({ sessionToken, notificationId: notification._id });
      }
      if (notification.href) {
        const target = parseHrefToRoute(notification.href, user?.role);
        if (target) {
          const nav = navigation as unknown as {
            navigate: (name: string, params?: Record<string, unknown>) => void;
          };
          nav.navigate(target.name, target.params);
        }
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Notifikasi tidak dapat diperbarui.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.list}>
      <Text style={styles.statusText}>
        {unreadCount === 0
          ? `${notifications.length} notifikasi · semua sudah dibaca`
          : `${unreadCount} belum dibaca dari ${notifications.length} notifikasi`}
      </Text>

      {notifications.map((notification) => {
        const read = notification.readAt !== null;
        const isBusy = busyId === notification._id;
        return (
          <Pressable
            key={notification._id}
            disabled={isBusy}
            onPress={() => void openNotification(notification)}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.card,
              !read && styles.cardUnread,
              pressed && { opacity: 0.88 },
            ]}
          >
            <View style={styles.row}>
              <View style={[styles.iconBox, !read && styles.iconBoxUnread]}>
                {read ? (
                  <CheckCircle2 size={18} color={colors.ink600} />
                ) : (
                  <Bell size={18} color={colors.primary} />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.titleRow}>
                  <Text numberOfLines={2} style={styles.title}>
                    {notification.title}
                  </Text>
                  {!read ? <View style={styles.unreadDot} /> : null}
                </View>
                <Text style={styles.body}>{notification.body}</Text>
                <Text style={styles.time}>
                  {formatWibDateTime(notification.visibleAt)}
                </Text>
              </View>
              <View style={styles.trailing}>
                {isBusy ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : notification.href ? (
                  <ChevronRight size={18} color={colors.ink500} />
                ) : null}
              </View>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function NotificationsScreen() {
  const route = useRoute();
  const isStackHeaderShown = route.name === 'Notifications';

  return (
    <ScreenScrollView>
      {!isStackHeaderShown ? (
        <PageHeader
          title="Notifikasi"
          description="Pembaruan pesanan, pickup, dan status operasional terbaru."
        />
      ) : null}
      <QueryErrorBoundary title="Notifikasi tidak dapat dimuat">
        <NotificationsBody />
      </QueryErrorBoundary>
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 10,
  },
  statusText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.ink600,
    marginBottom: 2,
  },
  emptyBox: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(15, 45, 25, 0.08)',
    backgroundColor: colors.card,
    padding: 32,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    marginTop: 4,
    fontSize: 15,
    fontWeight: '700',
    color: colors.foreground,
  },
  emptyText: {
    fontSize: 13,
    color: colors.ink600,
    textAlign: 'center',
    lineHeight: 19,
  },
  card: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(15, 45, 25, 0.08)',
    backgroundColor: colors.card,
    padding: 14,
    ...shadowCard,
  },
  cardUnread: {
    borderColor: colors.leaf300,
    backgroundColor: colors.leaf50,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  iconBox: {
    width: 40,
    height: 40,
    flexShrink: 0,
    borderRadius: 20,
    backgroundColor: colors.ink100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBoxUnread: {
    backgroundColor: colors.leaf100,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.foreground,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.brandGreen,
    flexShrink: 0,
  },
  body: {
    marginTop: 3,
    fontSize: 13,
    lineHeight: 18.5,
    color: colors.ink700,
  },
  time: {
    marginTop: 6,
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.ink600,
  },
  trailing: {
    flexShrink: 0,
    justifyContent: 'center',
  },
});
