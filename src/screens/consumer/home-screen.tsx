import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowRight,
  BadgePercent,
  Bell,
  Clock3,
  Compass,
  Info,
  Leaf,
  MapPin,
  Search,
  SlidersHorizontal,
  Store,
  UserPlus,
  Zap,
} from 'lucide-react-native';
import { AppLogo } from '@/components/common/app-logo';
import {
  BackendRequiredNotice,
  LocationChip,
  QueryErrorBoundary,
  UnreadBadge,
} from '@/components/common/common-chrome';
import { MerchantCard } from '@/components/common/merchant-card';
import { RescueItemCard } from '@/components/common/rescue-item-card';
import { AppSkeleton } from '@/components/ui/primitives';
import { useAuth } from '@/contexts/auth-context';
import { useNearbyRescueItems } from '@/features/discovery/use-nearby-rescue-items';
import { useUnreadNotificationCount } from '@/features/notifications/use-unread-notifications';
import { isConvexConfigured } from '@/lib/convex';
import { groupByMerchant, toRescueItemPreview } from '@/lib/discovery';
import {
  MASCOT_DEKAT_IMAGE,
  MASCOT_HEMAT_IMAGE,
  MASCOT_LEDGER_CARD_IMAGE,
  MASCOT_PICKUP_IMAGE,
  MASCOT_WAVE_IMAGE,
  MATERIAL_CATEGORIES,
  rescueItemImageForMaterialType,
} from '@/lib/rescue-item-images';
import type { ExploreParams, RootStackParamList } from '@/navigation/types';
import { colors, radius, shadowCard, shadowRaised } from '@/theme/tokens';

const QUICK_FILTERS: readonly {
  label: string;
  params: ExploreParams;
  icon: typeof MapPin;
}[] = [
  { label: 'Dekat ≤2 km', params: { distance: '2000' }, icon: MapPin },
  { label: 'Hemat ≤15rb', params: { price: '15000' }, icon: BadgePercent },
  { label: 'Pickup ≤18.00', params: { pickup: 'before_18' }, icon: Clock3 },
  { label: 'Vegetarian', params: { dietary: 'vegetarian' }, icon: Leaf },
];

const WHY_CIRQUO = [
  {
    image: MASCOT_HEMAT_IMAGE,
    title: 'Hemat & berkualitas',
    body: 'Dapatkan makanan enak dengan harga lebih ramah di kantong.',
  },
  {
    image: MASCOT_DEKAT_IMAGE,
    title: 'Dekat dari rumah',
    body: 'Rescue Item dalam radius 30 km, diurutkan dari yang paling dekat.',
  },
  {
    image: MASCOT_PICKUP_IMAGE,
    title: 'Diantar atau ambil sendiri',
    body: 'Reservasi di aplikasi, pilih antar driver hemat atau tunjukkan kode pickup di Mitra Usaha.',
  },
  {
    image: MASCOT_LEDGER_CARD_IMAGE,
    title: 'Tercatat sampai akhir',
    body: 'Setiap perpindahan masuk Material Flow Ledger, termasuk yang berlanjut ke Mitra Pengolah.',
  },
] as const;

function NearbyRescueCarousel() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const nearbyData = useNearbyRescueItems();

  const items = useMemo(
    () =>
      nearbyData?.results
        .slice(0, 8)
        .map((item) =>
          toRescueItemPreview(
            item,
            rescueItemImageForMaterialType(item.materialType),
          ),
        ),
    [nearbyData],
  );

  if (items === undefined) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.featuredRow}
      >
        {[0, 1, 2].map((idx) => (
          <AppSkeleton
            key={idx}
            width={172}
            height={224}
            borderRadius={16}
            style={{ backgroundColor: 'rgba(255,255,255,0.16)' }}
          />
        ))}
      </ScrollView>
    );
  }

  if (items.length === 0) {
    return (
      <View style={styles.featuredEmpty}>
        <Search size={24} color={colors.white} />
        <Text style={styles.featuredEmptyTitle}>Belum ada Rescue Item aktif</Text>
        <Text style={styles.featuredEmptySub}>
          Window pickup dalam radius 30 km sudah berakhir. Cek lagi saat Mitra
          Usaha menambahkan surplus baru.
        </Text>
        <Pressable
          onPress={() =>
            navigation.navigate('ConsumerMain', { screen: 'Explore' })
          }
          style={({ pressed }) => [
            styles.featuredEmptyBtn,
            pressed && { opacity: 0.88 },
          ]}
        >
          <Text style={styles.featuredEmptyBtnText}>Buka halaman jelajah</Text>
          <ArrowRight size={14} color={colors.leaf800} />
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.featuredRow}
    >
      {items.map((item) => (
        <RescueItemCard
          key={item.id}
          compact
          item={item}
          style={styles.featuredCard}
          onPress={() => navigation.navigate('ItemDetail', { id: item.id })}
        />
      ))}
    </ScrollView>
  );
}

function NearbyMerchants() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const nearbyData = useNearbyRescueItems();

  const merchants = useMemo(
    () =>
      nearbyData ? groupByMerchant(nearbyData.results).slice(0, 6) : undefined,
    [nearbyData],
  );

  if (merchants === undefined) {
    return (
      <View style={{ gap: 10 }}>
        {[0, 1, 2].map((idx) => (
          <AppSkeleton key={idx} height={96} borderRadius={radius.xl} />
        ))}
      </View>
    );
  }

  if (merchants.length === 0) {
    return (
      <View style={styles.emptyBox}>
        <Store size={26} color={colors.ink500} />
        <Text style={styles.emptyTitle}>Belum ada Mitra Usaha aktif</Text>
        <Text style={styles.emptySub}>
          Mitra Usaha terdekat yang membuka surplus hari ini akan muncul di sini.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      {merchants.map((merchant) => (
        <MerchantCard
          key={merchant.id}
          merchant={merchant}
          onPress={() =>
            navigation.navigate('ConsumerMerchant', { merchantId: merchant.id })
          }
        />
      ))}
    </View>
  );
}

const WHY_AUTO_SWITCH_MS = 3_800;

function WhyCirquoCarousel() {
  const { width: rawWidth } = useWindowDimensions();
  const slideWidth = rawWidth > 0 ? rawWidth : 360;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const goToSlide = useCallback(
    (index: number, animated = true) => {
      const clamped = Math.max(0, Math.min(WHY_CIRQUO.length - 1, index));
      setActiveIndex(clamped);
      scrollRef.current?.scrollTo({
        x: clamped * slideWidth,
        animated,
      });
    },
    [slideWidth],
  );

  useEffect(() => {
    if (isDragging) return;
    const timer = setTimeout(() => {
      const next = (activeIndex + 1) % WHY_CIRQUO.length;
      goToSlide(next, true);
    }, WHY_AUTO_SWITCH_MS);

    return () => clearTimeout(timer);
  }, [activeIndex, isDragging, goToSlide]);

  const syncFromOffset = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    const index = Math.round(offsetX / slideWidth);
    const clamped = Math.max(0, Math.min(WHY_CIRQUO.length - 1, index));
    setActiveIndex(clamped);
  };

  return (
    <View style={styles.whyCarouselWrap}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        onScrollBeginDrag={() => {
          setIsDragging(true);
        }}
        onScrollEndDrag={(event) => {
          setIsDragging(false);
          syncFromOffset(event);
        }}
        onMomentumScrollEnd={(event) => {
          setIsDragging(false);
          syncFromOffset(event);
        }}
      >
        {WHY_CIRQUO.map(({ image, title, body }) => (
          <View key={title} style={[styles.whySlide, { width: slideWidth }]}>
            <View style={styles.whyCard}>
              <View style={styles.whyImageWrap}>
                <Image
                  source={image}
                  style={styles.whyImage}
                  resizeMode="cover"
                />
              </View>
              <Text style={styles.whyTitle}>{title}</Text>
              <Text style={styles.whyBody}>{body}</Text>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.whyDotsRow}>
        {WHY_CIRQUO.map(({ title }, index) => {
          const active = index === activeIndex;
          return (
            <Pressable
              key={title}
              hitSlop={8}
              onPress={() => goToSlide(index, true)}
              accessibilityRole="button"
              accessibilityLabel={`Lihat keunggulan ${index + 1}: ${title}`}
              style={[styles.whyDot, active && styles.whyDotActive]}
            />
          );
        })}
      </View>
    </View>
  );
}

function HeaderBellButton() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const unreadCount = useUnreadNotificationCount();
  return (
    <Pressable
      onPress={() => navigation.navigate('Notifications')}
      accessibilityLabel="Notifikasi"
      style={({ pressed }) => [
        styles.headerIconSolid,
        pressed && { opacity: 0.85 },
      ]}
    >
      <Bell size={18} color={colors.leaf800} />
      {unreadCount > 0 ? (
        <View style={styles.badgePos}>
          <UnreadBadge count={unreadCount} />
        </View>
      ) : null}
    </Pressable>
  );
}

export default function ConsumerHomeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { user, isAuthenticated } = useAuth();
  const [query, setQuery] = useState('');
  const isStatusBarDarkRef = useRef(false);
  const firstName = user?.name.trim().split(/\s+/)[0]?.slice(0, 20);

  useFocusEffect(
    useCallback(() => {
      StatusBar.setBarStyle(
        isStatusBarDarkRef.current ? 'dark-content' : 'light-content',
        true,
      );
      return () => {
        StatusBar.setBarStyle('dark-content', true);
      };
    }, []),
  );

  const handleMainScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const shouldBeDark = event.nativeEvent.contentOffset.y > 140;
      if (shouldBeDark !== isStatusBarDarkRef.current) {
        isStatusBarDarkRef.current = shouldBeDark;
        StatusBar.setBarStyle(
          shouldBeDark ? 'dark-content' : 'light-content',
          true,
        );
      }
    },
    [],
  );

  const handleSearch = () => {
    const value = query.trim();
    navigation.navigate('ConsumerMain', {
      screen: 'Explore',
      params: value ? { q: value } : undefined,
    });
  };

  return (
    <View style={styles.root}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        onScroll={handleMainScroll}
        scrollEventThrottle={16}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Native Mobile Green Hero Header */}
        <View style={[styles.topBand, { paddingTop: insets.top + 10 }]}>
          <View style={styles.topBar}>
            <LocationChip variant="dark" />
            <View style={styles.topActions}>
              <Pressable
                onPress={() => navigation.navigate('About')}
                accessibilityLabel="Tentang Cirquo"
                style={({ pressed }) => [
                  styles.headerIconGlass,
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Info size={18} color={colors.white} />
              </Pressable>
              {isAuthenticated && isConvexConfigured ? (
                <HeaderBellButton />
              ) : (
                <Pressable
                  onPress={() => navigation.navigate('Login')}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.loginPill,
                    pressed && { opacity: 0.88 },
                  ]}
                >
                  <Text style={styles.loginPillText}>Masuk</Text>
                </Pressable>
              )}
            </View>
          </View>

          <View style={styles.heroBannerRow}>
            <View style={styles.heroTextCol}>
              <AppLogo size={18} inverted />
              <Text style={styles.heroTitle}>
                {firstName
                  ? `Halo, ${firstName}!`
                  : 'Makanan baik di dekatmu.'}
              </Text>
              <Text style={styles.heroSubtitle}>
                Selamatkan surplus kuliner dengan ambil di lokasi atau antar
                driver hemat.
              </Text>
            </View>
            <Image
              source={MASCOT_WAVE_IMAGE}
              style={styles.heroMascot}
              resizeMode="contain"
            />
          </View>
        </View>

        {/* Floating Pill Search Bar straddling header edge */}
        <View style={styles.floatingSearchWrap}>
          <View style={styles.searchPill}>
            <Search size={18} color={colors.ink500} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={handleSearch}
              returnKeyType="search"
              placeholder="Cari makanan atau Mitra Usaha..."
              placeholderTextColor={colors.ink500}
              style={styles.searchInput}
            />
            <Pressable
              onPress={handleSearch}
              accessibilityLabel="Cari"
              style={({ pressed }) => [
                styles.searchGoBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <ArrowRight size={16} color={colors.white} />
            </Pressable>
          </View>
        </View>

        {/* Sleek Native Quick Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.quickFilterRow}
        >
          <Pressable
            onPress={() =>
              navigation.navigate('ConsumerMain', { screen: 'Explore' })
            }
            accessibilityLabel="Semua filter"
            style={({ pressed }) => [
              styles.quickFilterIconBtn,
              pressed && { opacity: 0.8 },
            ]}
          >
            <SlidersHorizontal size={15} color={colors.foreground} />
          </Pressable>
          {QUICK_FILTERS.map(({ label, params, icon: Icon }) => (
            <Pressable
              key={label}
              onPress={() =>
                navigation.navigate('ConsumerMain', {
                  screen: 'Explore',
                  params,
                })
              }
              style={({ pressed }) => [
                styles.quickFilterPill,
                pressed && { opacity: 0.82 },
              ]}
            >
              <Icon size={13} color={colors.primary} />
              <Text style={styles.quickFilterText}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Categories */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderPadded}>
            <Text style={styles.sectionTitle}>Kuliner sesuai seleramu</Text>
            <Pressable
              onPress={() =>
                navigation.navigate('ConsumerMain', { screen: 'Explore' })
              }
              style={({ pressed }) => [
                styles.seeAllPill,
                pressed && { opacity: 0.82 },
              ]}
            >
              <Text style={styles.seeAllPillText}>Lihat Semua</Text>
            </Pressable>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRow}
          >
            {MATERIAL_CATEGORIES.map((category) => (
              <Pressable
                key={category.type}
                onPress={() =>
                  navigation.navigate('Category', { categorySlug: category.type })
                }
                style={({ pressed }) => [
                  styles.categoryItem,
                  pressed && { opacity: 0.85, transform: [{ scale: 0.96 }] },
                ]}
              >
                <View style={styles.categoryCircle}>
                  <Image
                    source={category.image}
                    style={styles.categoryImage}
                    resizeMode="cover"
                  />
                </View>
                <Text numberOfLines={2} style={styles.categoryLabel}>
                  {category.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {/* High-Contrast Featured Rescue Showcase */}
        <View style={styles.featuredBand}>
          <View style={styles.featuredHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.featuredTitleRow}>
                <Zap size={17} color={colors.brandYellow} fill={colors.brandYellow} />
                <Text style={styles.featuredTitle}>Pilihan Terdekat</Text>
                <View style={styles.featuredRadiusPill}>
                  <Text style={styles.featuredRadiusText}>≤ 30 km</Text>
                </View>
              </View>
              <Text style={styles.featuredSub}>
                Rescue Item aktif hari ini, harga hemat sebelum window ditutup!
              </Text>
            </View>
            <Pressable
              onPress={() =>
                navigation.navigate('ConsumerMain', { screen: 'Explore' })
              }
              accessibilityLabel="Lihat semua Rescue Item"
              style={({ pressed }) => [
                styles.featuredArrowBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <ArrowRight size={17} color={colors.leaf900} />
            </Pressable>
          </View>

          <View style={{ marginTop: 14 }}>
            {isConvexConfigured ? (
              <QueryErrorBoundary title="Rescue Item di dekatmu tidak dapat dimuat">
                <NearbyRescueCarousel />
              </QueryErrorBoundary>
            ) : (
              <View style={{ paddingHorizontal: 14 }}>
                <BackendRequiredNotice />
              </View>
            )}
          </View>
        </View>

        {/* Nearby Merchants */}
        <View style={styles.sectionPadded}>
          <View style={styles.sectionHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.sectionTitle}>Mitra Usaha terdekat</Text>
              <Text style={styles.sectionSub}>
                Diurutkan dari lokasi paling dekat darimu.
              </Text>
            </View>
            <Pressable
              onPress={() =>
                navigation.navigate('ConsumerMain', { screen: 'Explore' })
              }
              style={({ pressed }) => [
                styles.seeAllPill,
                pressed && { opacity: 0.82 },
              ]}
            >
              <Text style={styles.seeAllPillText}>Peta</Text>
            </Pressable>
          </View>
          <View style={{ marginTop: 12 }}>
            {isConvexConfigured ? (
              <QueryErrorBoundary title="Daftar Mitra Usaha tidak dapat dimuat">
                <NearbyMerchants />
              </QueryErrorBoundary>
            ) : null}
          </View>
        </View>

        {/* Why Cirquo Auto-Switching Mascot Carousel */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderPadded}>
            <Text style={styles.sectionTitle}>Kenapa beli pakai Cirquo?</Text>
          </View>
          <WhyCirquoCarousel />
        </View>

        {/* Closing Green Mascot CTA Banner */}
        <View style={styles.footerBanner}>
          <View style={styles.footerMain}>
            <Text style={styles.footerHeading}>
              Yuk, mulai selamatkan makanan baik hari ini!
            </Text>
            <Text style={styles.footerSub}>
              {isAuthenticated
                ? 'Temukan Rescue Item terdekat darimu sebelum waktu pickup berakhir.'
                : 'Buat akun Cirquo gratis dan temukan Rescue Item terdekat darimu.'}
            </Text>
            <Pressable
              onPress={() =>
                isAuthenticated
                  ? navigation.navigate('ConsumerMain', { screen: 'Explore' })
                  : navigation.navigate('Register')
              }
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.footerCta,
                pressed && { opacity: 0.9 },
              ]}
            >
              {isAuthenticated ? (
                <Compass size={17} color="#107333" />
              ) : (
                <UserPlus size={17} color="#107333" />
              )}
              <Text style={styles.footerCtaText}>
                {isAuthenticated ? 'Jelajahi Rescue Item' : 'Daftar gratis'}
              </Text>
            </Pressable>

            <Image
              source={MASCOT_WAVE_IMAGE}
              style={styles.footerMascot}
              resizeMode="contain"
            />
          </View>

          <View style={styles.footerBar}>
            <AppLogo size={22} inverted />
            <Pressable
              onPress={() => navigation.navigate('About')}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.footerAboutBtn,
                pressed && { opacity: 0.8 },
              ]}
            >
              <Text style={styles.footerAboutText}>Tentang Cirquo</Text>
              <ArrowRight size={14} color={colors.white} />
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingBottom: 0,
  },
  topBand: {
    backgroundColor: colors.brandGreen,
    paddingHorizontal: 16,
    paddingBottom: 42,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconGlass: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerIconSolid: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginPill: {
    height: 36,
    paddingHorizontal: 15,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginPillText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.leaf800,
  },
  badgePos: {
    position: 'absolute',
    top: -4,
    right: -4,
  },
  heroBannerRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroTextCol: {
    flex: 1,
    minWidth: 0,
  },
  heroTitle: {
    marginTop: 8,
    fontSize: 21,
    fontWeight: '800',
    lineHeight: 27,
    color: colors.white,
    letterSpacing: -0.4,
  },
  heroSubtitle: {
    marginTop: 4,
    fontSize: 12.5,
    lineHeight: 18,
    color: 'rgba(255,255,255,0.9)',
  },
  heroMascot: {
    width: 84,
    height: 76,
    flexShrink: 0,
  },
  floatingSearchWrap: {
    marginTop: -25,
    paddingHorizontal: 16,
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    paddingLeft: 16,
    paddingRight: 7,
    height: 50,
    borderWidth: 1,
    borderColor: 'rgba(15, 45, 25, 0.06)',
    ...shadowRaised,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.foreground,
    paddingVertical: 0,
  },
  searchGoBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickFilterRow: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 2,
    gap: 8,
    alignItems: 'center',
  },
  quickFilterIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: 'rgba(15, 45, 25, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickFilterPill: {
    height: 36,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: 'rgba(15, 45, 25, 0.1)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickFilterText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.foreground,
  },
  section: {
    marginTop: 22,
  },
  sectionPadded: {
    marginTop: 22,
    paddingHorizontal: 16,
  },
  sectionHeaderPadded: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.foreground,
    letterSpacing: -0.3,
  },
  sectionSub: {
    marginTop: 2,
    fontSize: 12,
    color: colors.ink600,
  },
  seeAllPill: {
    backgroundColor: colors.brandWhyCard,
    borderRadius: radius.pill,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  seeAllPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.leaf700,
  },
  categoryRow: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 4,
    gap: 14,
  },
  categoryItem: {
    width: 74,
    alignItems: 'center',
    gap: 7,
  },
  categoryCircle: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: colors.white,
    padding: 3,
    ...shadowCard,
  },
  categoryImage: {
    width: '100%',
    height: '100%',
    borderRadius: 30,
    backgroundColor: colors.muted,
  },
  categoryLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.foreground,
    textAlign: 'center',
    lineHeight: 15,
  },
  featuredBand: {
    marginTop: 22,
    marginHorizontal: 16,
    borderRadius: 22,
    backgroundColor: colors.leaf900,
    paddingTop: 16,
    paddingBottom: 16,
    overflow: 'hidden',
    ...shadowRaised,
  },
  featuredHeader: {
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  featuredTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  featuredTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -0.3,
  },
  featuredRadiusPill: {
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  featuredRadiusText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.leaf800,
  },
  featuredSub: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 16,
    color: 'rgba(255,255,255,0.84)',
  },
  featuredArrowBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featuredRow: {
    paddingHorizontal: 14,
    gap: 10,
  },
  featuredCard: {
    width: 172,
  },
  featuredEmpty: {
    marginHorizontal: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.12)',
    padding: 18,
    alignItems: 'center',
    gap: 6,
  },
  featuredEmptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.white,
    marginTop: 2,
  },
  featuredEmptySub: {
    fontSize: 12,
    lineHeight: 17,
    color: 'rgba(255,255,255,0.85)',
    textAlign: 'center',
  },
  featuredEmptyBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  featuredEmptyBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.leaf800,
  },
  emptyBox: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(15, 45, 25, 0.08)',
    backgroundColor: colors.card,
    padding: 22,
    alignItems: 'center',
    gap: 5,
  },
  emptyTitle: {
    marginTop: 4,
    fontSize: 14,
    fontWeight: '700',
    color: colors.foreground,
  },
  emptySub: {
    fontSize: 12.5,
    color: colors.ink600,
    textAlign: 'center',
    lineHeight: 18,
  },
  whyCarouselWrap: {
    marginTop: 12,
  },
  whySlide: {
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  whyCard: {
    width: '100%',
    borderRadius: 22,
    backgroundColor: colors.brandWhyCard,
    borderWidth: 1,
    borderColor: 'rgba(27, 172, 75, 0.14)',
    padding: 12,
    overflow: 'hidden',
  },
  whyImageWrap: {
    width: '100%',
    aspectRatio: 209 / 146,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.leaf100,
  },
  whyImage: {
    width: '100%',
    height: '100%',
  },
  whyTitle: {
    marginTop: 14,
    paddingHorizontal: 10,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 22,
    color: '#272727',
    textAlign: 'center',
  },
  whyBody: {
    marginTop: 6,
    paddingHorizontal: 10,
    paddingBottom: 10,
    fontSize: 13.5,
    fontWeight: '500',
    lineHeight: 20,
    color: '#5B5B5B',
    textAlign: 'center',
  },
  whyDotsRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  whyDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.leaf200,
  },
  whyDotActive: {
    width: 22,
    backgroundColor: colors.brandGreen,
  },
  footerBanner: {
    marginTop: 28,
    backgroundColor: colors.brandGreen,
  },
  footerMain: {
    paddingHorizontal: 20,
    paddingTop: 32,
    paddingBottom: 22,
  },
  footerHeading: {
    fontSize: 24,
    fontWeight: '800',
    lineHeight: 31,
    color: colors.white,
    letterSpacing: -0.4,
  },
  footerSub: {
    marginTop: 8,
    fontSize: 13.5,
    lineHeight: 20,
    color: 'rgba(255,255,255,0.92)',
  },
  footerCta: {
    marginTop: 18,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
  },
  footerCtaText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#107333',
  },
  footerMascot: {
    marginTop: 24,
    alignSelf: 'center',
    width: 164,
    height: 145,
  },
  footerBar: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.35)',
    paddingHorizontal: 20,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  footerAboutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  footerAboutText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.white,
  },
});
