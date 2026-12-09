import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAction, useMutation } from 'convex/react';
import {
  Bell,
  ChevronRight,
  Info,
  KeyRound,
  LogOut,
  MapPin,
  UserRound,
} from 'lucide-react-native';
import { api } from '../../../convex/_generated/api';
import { PageHeader, UnreadBadge } from '@/components/common/common-chrome';
import {
  AppButton,
  AppCard,
  AppInput,
  ScreenScrollView,
} from '@/components/ui/primitives';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import {
  getDeviceCoordinates,
  useCurrentLocation,
} from '@/features/discovery/use-current-location';
import { useUnreadNotificationCount } from '@/features/notifications/use-unread-notifications';
import { getErrorMessage } from '@/lib/errors';
import type { RootStackParamList } from '@/navigation/types';
import { colors } from '@/theme/tokens';

export default function ConsumerProfileScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const toast = useToast();
  const { user, logout, sessionToken } = useAuth();
  const currentLoc = useCurrentLocation();
  const unreadCount = useUnreadNotificationCount();
  const updateLocation = useMutation(api.users.updateConsumerLocation);
  const changePassword = useAction(api.auth.changePassword);

  const [city, setCity] = useState(user?.city ?? '');
  const [savingLocation, setSavingLocation] = useState(false);

  useEffect(() => {
    setCity((prev) => {
      if (prev.trim()) return prev;
      return user?.city?.trim() || currentLoc.label || '';
    });
  }, [user?.city, currentLoc.label]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleChangePassword = async () => {
    if (!sessionToken || !currentPassword || !newPassword) {
      toast.error('Isi kata sandi saat ini dan kata sandi baru.');
      return;
    }
    setChangingPassword(true);
    try {
      await changePassword({ sessionToken, currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      toast.success('Kata sandi berhasil diperbarui.');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Gagal mengubah kata sandi.'));
    } finally {
      setChangingPassword(false);
    }
  };

  const handleSaveLocation = async () => {
    const resolvedCity = city.trim() || user?.city?.trim() || currentLoc.label.trim();
    if (!resolvedCity) {
      toast.error('Isi nama kota terlebih dahulu sebelum menyimpan lokasi.');
      return;
    }
    if (!city.trim()) {
      setCity(resolvedCity);
    }

    setSavingLocation(true);
    let coords: { latitude: number; longitude: number };
    try {
      coords = await getDeviceCoordinates();
    } catch {
      setSavingLocation(false);
      toast.error('Izin lokasi belum aktif atau GPS perangkat tidak tersedia.');
      return;
    }

    try {
      await updateLocation({
        sessionToken: sessionToken ?? undefined,
        city: resolvedCity,
        latitude: coords.latitude,
        longitude: coords.longitude,
        notificationRadiusMeters: 5_000,
      });
      toast.success('Lokasi notifikasi diperbarui.');
    } catch (error) {
      toast.error(getErrorMessage(error, 'Lokasi gagal disimpan.'));
    } finally {
      setSavingLocation(false);
    }
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    await logout();
    setIsLoggingOut(false);
  };

  return (
    <ScreenScrollView safeTop>
      <PageHeader
        title="Profil"
        description="Atur preferensi untuk membuat pengalaman menjelajah lebih relevan."
      />

      <View style={styles.accountBanner}>
        <View style={styles.avatar}>
          <UserRound size={24} color={colors.leaf800} />
        </View>
        {user ? (
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={styles.userName}>
              {user.name}
            </Text>
            <Text numberOfLines={1} style={styles.userEmail}>
              {user.email}
            </Text>
          </View>
        ) : (
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.userName}>Belum masuk</Text>
            <Text style={styles.userEmail}>
              Masuk untuk memulihkan sesi dan melihat akunmu.
            </Text>
          </View>
        )}
      </View>

      {!user ? (
        <View style={styles.guestActions}>
          <AppButton
            title="Masuk"
            onPress={() => navigation.navigate('Login')}
            style={{ flex: 1 }}
          />
          <AppButton
            variant="outline"
            title="Buat akun"
            onPress={() => navigation.navigate('Register')}
            style={{ flex: 1 }}
          />
        </View>
      ) : (
        <AppCard style={{ marginTop: 16, gap: 10 }}>
          <Text style={styles.cardTitle}>Lokasi notifikasi</Text>
          <Text style={styles.cardSub}>
            Dipakai hanya untuk notifikasi Rescue Item baru dalam radius 5 km.
          </Text>
          <AppInput
            value={city}
            onChangeText={setCity}
            placeholder="Kota (mis. Surabaya)"
          />
          <AppButton
            loading={savingLocation}
            title={
              savingLocation ? 'Menyimpan lokasi...' : 'Gunakan lokasi saya'
            }
            leftIcon={
              !savingLocation ? <MapPin size={16} color={colors.white} /> : undefined
            }
            onPress={() => void handleSaveLocation()}
          />
        </AppCard>
      )}

      {user ? (
        <AppCard style={{ marginTop: 16, gap: 10 }}>
          <Text style={styles.cardTitle}>Ubah kata sandi</Text>
          <Text style={styles.cardSub}>
            Minimal 10 karakter dengan kombinasi huruf dan angka.
          </Text>
          <AppInput
            value={currentPassword}
            onChangeText={setCurrentPassword}
            placeholder="Kata sandi saat ini"
            secureTextEntry
            autoCapitalize="none"
          />
          <AppInput
            value={newPassword}
            onChangeText={setNewPassword}
            placeholder="Kata sandi baru"
            secureTextEntry
            autoCapitalize="none"
          />
          <AppButton
            variant="outline"
            loading={changingPassword}
            title={changingPassword ? 'Menyimpan...' : 'Perbarui kata sandi'}
            leftIcon={
              !changingPassword ? (
                <KeyRound size={16} color={colors.foreground} />
              ) : undefined
            }
            onPress={() => void handleChangePassword()}
          />
        </AppCard>
      ) : null}

      <AppCard style={{ marginTop: 16, padding: 0, overflow: 'hidden' }}>
        {user ? (
          <Pressable
            onPress={() => navigation.navigate('Notifications')}
            style={[styles.menuRow, styles.menuDivider]}
          >
            <Bell size={20} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Notifikasi</Text>
              <Text style={styles.menuSub}>Pickup & Rescue Item baru</Text>
            </View>
            <UnreadBadge count={unreadCount} />
            <ChevronRight size={18} color={colors.mutedForeground} />
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => navigation.navigate('About')}
          style={styles.menuRow}
        >
          <Info size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.menuTitle}>Tentang Cirquo</Text>
            <Text style={styles.menuSub}>
              Cara kerja circular food recovery & Material Flow Ledger
            </Text>
          </View>
          <ChevronRight size={18} color={colors.mutedForeground} />
        </Pressable>
      </AppCard>

      {user ? (
        <AppButton
          variant="ghost"
          loading={isLoggingOut}
          title={isLoggingOut ? 'Keluar...' : 'Keluar dari akun'}
          leftIcon={
            !isLoggingOut ? (
              <LogOut size={16} color={colors.destructive} />
            ) : undefined
          }
          onPress={() => void handleLogout()}
          style={{ marginTop: 18 }}
        />
      ) : null}
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  accountBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 20,
    backgroundColor: colors.brandGreen,
    padding: 18,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userName: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.white,
  },
  userEmail: {
    marginTop: 2,
    fontSize: 13,
    color: 'rgba(255,255,255,0.88)',
  },
  guestActions: {
    marginTop: 14,
    flexDirection: 'row',
    gap: 10,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.foreground,
  },
  cardSub: {
    fontSize: 12,
    color: colors.mutedForeground,
  },
  menuRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  menuDivider: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  menuTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.foreground,
  },
  menuSub: {
    marginTop: 2,
    fontSize: 12,
    color: colors.mutedForeground,
  },
});
