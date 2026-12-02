import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowRight,
  Bike,
  Recycle,
  ShoppingBag,
  Store,
} from 'lucide-react-native';
import { AppLogo } from '@/components/common/app-logo';
import { ScreenScrollView } from '@/components/ui/primitives';
import type { RootStackParamList } from '@/navigation/types';
import { colors, radius, shadowCard } from '@/theme/tokens';

const ROLES = [
  {
    role: 'consumer' as const,
    title: 'Consumer',
    description: 'Temukan makanan surplus dan pantau pengantaran langsung via GPS.',
    icon: ShoppingBag,
  },
  {
    role: 'driver' as const,
    title: 'Driver',
    description: 'Ambil beberapa pesanan searah (batch hemat) dan antar dengan GPS live.',
    icon: Bike,
  },
  {
    role: 'merchant' as const,
    title: 'Merchant',
    description: 'Catat surplus, terima reservasi, dan pulihkan nilainya.',
    icon: Store,
  },
  {
    role: 'processor' as const,
    title: 'Organic Processor',
    description: 'Terima Circular Routing dan catat outcome pengolahan.',
    icon: Recycle,
  },
];

export default function RegisterScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  return (
    <ScreenScrollView contentContainerStyle={styles.container}>
      <AppLogo size={26} />
      <Text style={styles.title}>Pilih peranmu di Cirquo</Text>
      <Text style={styles.subtitle}>
        Pilih satu peran utama sesuai kebutuhanmu menggunakan aplikasi.
      </Text>

      <View style={styles.list}>
        {ROLES.map(({ role, title, description, icon: Icon }) => (
          <Pressable
            key={role}
            onPress={() => navigation.navigate('RegisterForm', { role })}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.roleCard,
              pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
            ]}
          >
            <View style={styles.iconBox}>
              <Icon size={22} color={colors.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.roleTitle}>{title}</Text>
              <Text style={styles.roleDesc}>{description}</Text>
            </View>
            <ArrowRight size={19} color={colors.ink500} style={{ flexShrink: 0 }} />
          </Pressable>
        ))}
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.footerText}>Sudah punya akun? </Text>
        <Pressable hitSlop={10} onPress={() => navigation.navigate('Login')}>
          <Text style={styles.footerLink}>Masuk</Text>
        </Pressable>
      </View>
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingTop: 12,
  },
  title: {
    marginTop: 14,
    fontSize: 23,
    fontWeight: '800',
    color: colors.foreground,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: 5,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.ink600,
  },
  list: {
    marginTop: 18,
    gap: 11,
  },
  roleCard: {
    minHeight: 82,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(15, 45, 25, 0.08)',
    backgroundColor: colors.card,
    padding: 15,
    ...shadowCard,
  },
  iconBox: {
    width: 44,
    height: 44,
    flexShrink: 0,
    borderRadius: 14,
    backgroundColor: colors.leaf50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.foreground,
  },
  roleDesc: {
    marginTop: 3,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.ink600,
  },
  footerRow: {
    marginTop: 22,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 2,
  },
  footerText: {
    fontSize: 14,
    color: colors.mutedForeground,
  },
  footerLink: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
});
