import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { AppLogo } from '@/components/common/app-logo';
import { useAuth } from '@/contexts/auth-context';
import { colors } from '@/theme/tokens';

const MIN_SPLASH_MS = 850;
const FADE_OUT_MS = 260;

export function AppSplashOverlay() {
  const { isLoading } = useAuth();
  const [minElapsed, setMinElapsed] = useState(false);
  const [visible, setVisible] = useState(true);
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const timer = setTimeout(() => setMinElapsed(true), MIN_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!minElapsed || isLoading) return;
    const anim = Animated.timing(opacity, {
      toValue: 0,
      duration: FADE_OUT_MS,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setVisible(false);
    });
    return () => anim.stop();
  }, [isLoading, minElapsed, opacity]);

  if (!visible) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.overlay, { opacity }]}
    >
      <View style={styles.center}>
        <View style={styles.logoCard}>
          <AppLogo size={54} showWordmark={false} />
        </View>
        <Text style={styles.wordmark}>Cirquo</Text>
        <Text style={styles.tagline}>Circular Food Recovery</Text>
      </View>
      <Text style={styles.footer}>Selamatkan pangan layak santap di sekitarmu</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 999,
    backgroundColor: '#F7FAF8',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 56,
    paddingHorizontal: 24,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoCard: {
    width: 96,
    height: 96,
    borderRadius: 28,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: 'rgba(27, 172, 75, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  wordmark: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.ink900,
    letterSpacing: -0.8,
  },
  tagline: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
    letterSpacing: 0.3,
  },
  footer: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.ink500,
    textAlign: 'center',
  },
});
