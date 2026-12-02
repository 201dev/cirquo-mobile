import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, MapPin, Package, Tag } from 'lucide-react-native';
import type { MerchantGroup } from '@/lib/discovery';
import { formatDistance, formatIdr } from '@/lib/format';
import {
  rescueItemImageForMaterialType,
  toReactNativeImageSource,
} from '@/lib/rescue-item-images';
import { colors, radius, shadowCard } from '@/theme/tokens';

export function MerchantCard({
  merchant,
  onPress,
}: {
  merchant: MerchantGroup;
  onPress: () => void;
}) {
  const imageSource = toReactNativeImageSource(
    merchant.imageUrl || rescueItemImageForMaterialType(merchant.materialType),
  );

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.card,
        pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] },
      ]}
    >
      <View style={styles.thumbWrap}>
        <Image source={imageSource} style={styles.thumb} resizeMode="cover" />
        {merchant.bestDiscountPercent > 0 ? (
          <View style={styles.discountBadge}>
            <Text style={styles.discountText}>
              -{merchant.bestDiscountPercent}%
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.body}>
        <Text numberOfLines={1} style={styles.name}>
          {merchant.name}
        </Text>
        <Text numberOfLines={1} style={styles.address}>
          {merchant.address}
        </Text>
        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <MapPin size={12} color={colors.primary} />
            <Text style={styles.metaText}>
              {formatDistance(merchant.distanceMeters)}
            </Text>
          </View>
          <Text style={styles.dot}>·</Text>
          <View style={styles.metaItem}>
            <Package size={12} color={colors.ink500} />
            <Text style={styles.metaText}>{merchant.itemCount} item</Text>
          </View>
        </View>
        <View style={styles.pillRow}>
          <View style={styles.pricePill}>
            <Tag size={11} color={colors.leaf800} />
            <Text style={styles.pricePillText}>
              Mulai {formatIdr(merchant.cheapestPrice)}
            </Text>
          </View>
        </View>
      </View>
      <ChevronRight size={18} color={colors.ink400} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(15, 45, 25, 0.08)',
    backgroundColor: colors.card,
    padding: 12,
    ...shadowCard,
  },
  thumbWrap: {
    width: 78,
    height: 78,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: colors.muted,
    position: 'relative',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  discountBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    backgroundColor: colors.brandYellow,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  discountText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.brandCharcoal,
  },
  body: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.foreground,
    letterSpacing: -0.2,
  },
  address: {
    marginTop: 2,
    fontSize: 12,
    color: colors.ink600,
  },
  metaRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.ink700,
  },
  dot: {
    fontSize: 12,
    color: colors.ink400,
  },
  pillRow: {
    marginTop: 7,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pricePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.leaf50,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  pricePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.leaf800,
  },
});
