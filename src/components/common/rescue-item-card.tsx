import React from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Clock3, MapPin, Timer } from 'lucide-react-native';
import { pickupUrgencyLabel } from '@/lib/discovery';
import { formatIdr, formatWeight } from '@/lib/format';
import { toReactNativeImageSource } from '@/lib/rescue-item-images';
import { colors, radius, shadowCard } from '@/theme/tokens';
import type { RescueItemPreview } from '@/types/domain';

export function RescueItemCard({
  item,
  horizontal = false,
  compact = false,
  onPress,
  style,
}: {
  item: RescueItemPreview;
  horizontal?: boolean;
  compact?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const discount =
    item.originalPrice > 0
      ? Math.max(0, Math.round((1 - item.currentPrice / item.originalPrice) * 100))
      : 0;
  const unavailable = item.status !== 'active';
  const urgency =
    item.pickupEndAt !== undefined
      ? pickupUrgencyLabel(item.pickupEndAt, Date.now())
      : null;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.name} dari ${item.merchantName}, ${formatIdr(item.currentPrice)}`}
      style={({ pressed }) => [
        styles.card,
        horizontal && styles.cardHorizontal,
        compact && styles.cardCompact,
        pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] },
        style,
      ]}
    >
      <View
        style={[
          styles.imageWrap,
          horizontal
            ? styles.imageWrapHorizontal
            : compact
              ? styles.imageWrapCompact
              : styles.imageWrapVertical,
        ]}
      >
        <Image
          source={toReactNativeImageSource(item.image)}
          style={[styles.image, unavailable && { opacity: 0.45 }]}
          resizeMode="cover"
        />
        {discount > 0 ? (
          <View style={styles.discountBadge}>
            <Text style={styles.discountText}>-{discount}%</Text>
          </View>
        ) : null}
        {urgency !== null && !unavailable ? (
          <View style={styles.urgencyBadge}>
            <Timer size={10} color={colors.warningForeground} />
            <Text style={styles.urgencyText}>{urgency}</Text>
          </View>
        ) : null}
        {unavailable ? (
          <View style={styles.soldOutOverlay}>
            <Text style={styles.soldOutText}>Sudah habis</Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.body, compact && styles.bodyCompact]}>
        <View style={styles.topMetaRow}>
          <Text numberOfLines={1} style={styles.merchant}>
            {item.merchantName}
          </Text>
          {compact ? (
            <Text style={styles.distanceInline}>
              {String(item.distanceKm).replace('.', ',')} km
            </Text>
          ) : null}
        </View>
        <Text numberOfLines={2} style={[styles.name, compact && styles.nameCompact]}>
          {item.name}
        </Text>
        {!compact ? (
          <View style={styles.metaRow}>
            <MapPin size={12} color={colors.ink500} />
            <Text numberOfLines={1} style={styles.metaText}>
              {String(item.distanceKm).replace('.', ',')} km ·{' '}
              {formatWeight(item.weightPerItemGrams)}
            </Text>
          </View>
        ) : null}
        <View style={styles.priceRow}>
          <Text style={[styles.currentPrice, compact && styles.currentPriceCompact]}>
            {formatIdr(item.currentPrice)}
          </Text>
          {item.originalPrice > item.currentPrice ? (
            <Text numberOfLines={1} style={styles.originalPrice}>
              {formatIdr(item.originalPrice)}
            </Text>
          ) : null}
        </View>
        <View style={[styles.pickupBox, compact && styles.pickupBoxCompact]}>
          <View style={styles.pickupRow}>
            <Clock3 size={11} color={colors.primary} />
            <Text numberOfLines={1} style={styles.pickupWindow}>
              {item.pickupWindow}
            </Text>
          </View>
          {!compact ? (
            <Text numberOfLines={1} style={styles.stockText}>
              Sisa {item.remainingQuantity} paket
              {item.dietaryTags[0] ? ` · ${item.dietaryTags[0]}` : ''}
            </Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(15, 45, 25, 0.08)',
    backgroundColor: colors.card,
    overflow: 'hidden',
    ...shadowCard,
  },
  cardHorizontal: {
    flexDirection: 'row',
    padding: 10,
    gap: 12,
    alignItems: 'center',
  },
  cardCompact: {
    borderRadius: 16,
    borderWidth: 0,
  },
  imageWrap: {
    backgroundColor: colors.muted,
    overflow: 'hidden',
  },
  imageWrapVertical: {
    width: '100%',
    aspectRatio: 4 / 3,
  },
  imageWrapCompact: {
    width: '100%',
    aspectRatio: 16 / 11,
  },
  imageWrapHorizontal: {
    width: 104,
    height: 104,
    borderRadius: 12,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  discountBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: colors.brandYellow,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  discountText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.brandCharcoal,
  },
  urgencyBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.warning,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  urgencyText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.warningForeground,
  },
  soldOutOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(39,39,39,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  soldOutText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  body: {
    flex: 1,
    minWidth: 0,
    padding: 10,
    gap: 4,
  },
  bodyCompact: {
    padding: 10,
    gap: 3,
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  merchant: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: colors.ink600,
  },
  distanceInline: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  name: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.foreground,
    lineHeight: 19,
  },
  nameCompact: {
    fontSize: 13,
    lineHeight: 17,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    flex: 1,
    fontSize: 11,
    color: colors.ink600,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 2,
  },
  currentPrice: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.leaf700,
  },
  currentPriceCompact: {
    fontSize: 14,
  },
  originalPrice: {
    fontSize: 11,
    color: colors.ink500,
    textDecorationLine: 'line-through',
    flexShrink: 1,
  },
  pickupBox: {
    marginTop: 'auto',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.sm,
    backgroundColor: colors.leaf50,
    gap: 2,
  },
  pickupBoxCompact: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    marginTop: 4,
  },
  pickupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pickupWindow: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: colors.leaf800,
  },
  stockText: {
    fontSize: 11,
    color: colors.ink600,
  },
});
