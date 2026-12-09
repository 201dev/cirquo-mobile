import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAction } from 'convex/react';
import { RootOverlay, useKeyboardHeight } from '@/components/ui/primitives';
import {
  ChevronRight,
  Compass,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react-native';
import { api } from '../../../convex/_generated/api';
import { useAuth } from '@/contexts/auth-context';
import { useCurrentLocation } from '@/features/discovery/use-current-location';
import { isConvexConfigured } from '@/lib/convex';
import {
  buildExploreParamsFromPreferences,
  buildPlaceholderReply,
  CIKO_MAX_HISTORY_TURNS,
  CIKO_MAX_MESSAGE_LENGTH,
  CIKO_NAME,
  evaluateCikoInput,
  extractFoodPreferences,
  shouldRecommendItems,
  type CikoCatalogItem,
  type CikoExploreParams,
  type CikoHistoryEntry,
} from '@/lib/ciko-guardrails';
import { formatDistance, formatIdr, formatPickupWindow } from '@/lib/format';
import { MASCOT_WAVE_IMAGE } from '@/lib/rescue-item-images';
import { colors, radius, shadowCard, shadowRaised } from '@/theme/tokens';

type ChatResponse = {
  reply: string;
  mode: 'gemini' | 'placeholder' | 'guardrail' | 'fallback';
  blocked: boolean;
  recommendedItems: CikoCatalogItem[];
  exploreParams?: CikoExploreParams;
};

type ChatMessage = {
  id: string;
  role: 'user' | 'model';
  text: string;
  blocked?: boolean;
  excludeFromHistory?: boolean;
  recommendedItems?: CikoCatalogItem[];
  exploreParams?: CikoExploreParams;
};

type SendToBackend = (payload: {
  message: string;
  history: CikoHistoryEntry[];
}) => Promise<ChatResponse>;

export type CikoChatbotProps = {
  currentRouteName?: string;
  onNavigateItem: (itemId: string) => void;
  onNavigateExplore: (params: CikoExploreParams) => void;
};

const HIDDEN_ROUTES = new Set([
  'Checkout',
  'ItemDetail',
  'OrderDetail',
  'MerchantProfile',
  'Category',
  'Notifications',
  'About',
  'SurplusDetail',
  'CreateSurplus',
  'Login',
  'Register',
  'RegisterForm',
  'Onboarding',
  'PendingVerification',
]);

const TAB_ROUTES = new Set([
  'ConsumerMain',
  'ConsumerHome',
  'Explore',
  'Orders',
  'ConsumerImpact',
  'ConsumerProfile',
  'GuestLoginTab',
  'MerchantMain',
  'MerchantDashboard',
  'MerchantSurplus',
  'MerchantPickup',
  'MerchantImpact',
  'MerchantNotifications',
  'ProcessorMain',
  'ProcessorDashboard',
  'ProcessorRecovery',
  'ProcessorHistory',
  'ProcessorProfile',
  'ProcessorNotifications',
  'DriverMain',
  'DriverOrders',
  'DriverActive',
  'DriverHistory',
  'AdminMain',
  'AdminDashboard',
  'AdminVerifications',
  'AdminModeration',
  'AdminLedger',
  'AdminOperations',
  'AdminNotifications',
]);

const STARTER_PROMPTS = [
  'Cari roti di bawah 15rb',
  'Makanan halal terdekat',
  'Cara pakai kode pickup 6 digit',
  'Cara kerja antar Driver Batch Hemat',
] as const;

const WELCOME_ID = 'ciko-welcome';

function createWelcomeMessage(): ChatMessage {
  return {
    id: WELCOME_ID,
    role: 'model',
    text: 'Halo! Aku Ciko, maskot asisten Cirquo Mobile. Aku siap bantu pertanyaan seputar aplikasi Cirquo atau carikan Rescue Item sesuai seleramu (kategori, halal/vegetarian/alergi, budget, dan jarak). Mau tanya apa hari ini?',
    excludeFromHistory: true,
  };
}

function getFabBottomOffset(
  routeName: string | undefined,
  bottomInset: number,
): number {
  if (routeName === 'ItemDetail') {
    return Math.max(14, bottomInset + 8) + 84;
  }
  if (!routeName || TAB_ROUTES.has(routeName)) {
    return 58 + Math.max(10, bottomInset) + 14;
  }
  return Math.max(16, bottomInset + 14);
}

type CikoShellProps = CikoChatbotProps & {
  sendToBackend: SendToBackend | null;
};

function CikoChatbotShell({
  currentRouteName,
  onNavigateItem,
  onNavigateExplore,
  sendToBackend,
}: CikoShellProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const keyboardHeight = useKeyboardHeight(open);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [lastMode, setLastMode] = useState<
    'idle' | 'gemini' | 'placeholder' | 'offline'
  >(sendToBackend ? 'idle' : 'offline');
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    createWelcomeMessage(),
  ]);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageSeqRef = useRef(0);

  const isHidden =
    currentRouteName !== undefined && HIDDEN_ROUTES.has(currentRouteName);
  const canOpenExplore = !user || user.role === 'consumer';

  useEffect(() => {
    if (isHidden && open) {
      setOpen(false);
    }
  }, [isHidden, open]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  const fabOffsetStyle = useMemo(
    () => ({
      bottom: getFabBottomOffset(currentRouteName, insets.bottom),
    }),
    [currentRouteName, insets.bottom],
  );

  const inputBarPaddingStyle = useMemo(
    () => ({
      paddingBottom: keyboardHeight > 0 ? 10 : Math.max(12, insets.bottom + 8),
    }),
    [insets.bottom, keyboardHeight],
  );

  const modalBackdropInsetStyle = useMemo(
    () => ({
      paddingTop: insets.top + 8,
      paddingBottom:
        keyboardHeight > 0
          ? keyboardHeight + (Platform.OS === 'android' ? insets.bottom : 0)
          : 0,
    }),
    [insets.bottom, insets.top, keyboardHeight],
  );

  const backdropDismissStyle = useMemo(
    () => ({
      height: keyboardHeight > 0 ? 8 : Math.round(windowHeight * 0.14),
    }),
    [keyboardHeight, windowHeight],
  );

  const nextId = useCallback((prefix: string) => {
    messageSeqRef.current += 1;
    return `${prefix}-${Date.now()}-${messageSeqRef.current}`;
  }, []);

  const scrollToEndSoon = useCallback(() => {
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 60);
  }, []);

  useEffect(() => {
    if (open && keyboardHeight > 0) {
      scrollToEndSoon();
    }
  }, [open, keyboardHeight, scrollToEndSoon]);

  const handleReset = useCallback(() => {
    if (isSending) return;
    setMessages([createWelcomeMessage()]);
    setInput('');
    setLastMode(sendToBackend ? 'idle' : 'offline');
  }, [isSending, sendToBackend]);

  const submitMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSending) return;

      const history: CikoHistoryEntry[] = messages
        .filter((msg) => !msg.excludeFromHistory)
        .slice(-CIKO_MAX_HISTORY_TURNS)
        .map((msg) => ({ role: msg.role, text: msg.text }));

      setInput('');

      // Client-side pre-check for instant guardrail feedback (server enforces independently too).
      const localCheck = evaluateCikoInput(trimmed, history);
      if (!localCheck.allowed) {
        setMessages((prev) => [
          ...prev,
          {
            id: nextId('user'),
            role: 'user',
            text: trimmed,
            excludeFromHistory: true,
          },
          {
            id: nextId('ciko'),
            role: 'model',
            text: localCheck.refusal,
            blocked: true,
            excludeFromHistory: true,
          },
        ]);
        scrollToEndSoon();
        return;
      }

      const userMessageId = nextId('user');
      setMessages((prev) => [
        ...prev,
        { id: userMessageId, role: 'user', text: trimmed },
      ]);
      scrollToEndSoon();

      if (!sendToBackend) {
        const prefs = extractFoodPreferences(trimmed);
        const exploreParams = shouldRecommendItems(localCheck.intent)
          ? buildExploreParamsFromPreferences(prefs)
          : undefined;
        const reply = buildPlaceholderReply(
          localCheck.intent,
          localCheck.normalized,
          prefs,
          [],
        );
        setLastMode('offline');
        setMessages((prev) => [
          ...prev,
          {
            id: nextId('ciko'),
            role: 'model',
            text: reply,
            exploreParams,
          },
        ]);
        scrollToEndSoon();
        return;
      }

      setIsSending(true);
      try {
        const res = await sendToBackend({ message: trimmed, history });
        if (res.mode === 'gemini') setLastMode('gemini');
        else if (res.mode === 'placeholder' || res.mode === 'fallback') {
          setLastMode('placeholder');
        }

        setMessages((prev) => {
          const updated = res.blocked
            ? prev.map((m) =>
                m.id === userMessageId
                  ? { ...m, excludeFromHistory: true }
                  : m,
              )
            : prev;
          return [
            ...updated,
            {
              id: nextId('ciko'),
              role: 'model',
              text: res.reply,
              blocked: res.blocked,
              excludeFromHistory: res.blocked,
              recommendedItems: res.recommendedItems,
              exploreParams: res.exploreParams,
            },
          ];
        });
      } catch {
        const prefs = extractFoodPreferences(trimmed);
        const exploreParams = shouldRecommendItems(localCheck.intent)
          ? buildExploreParamsFromPreferences(prefs)
          : undefined;
        setMessages((prev) => [
          ...prev,
          {
            id: nextId('ciko'),
            role: 'model',
            text: buildPlaceholderReply(
              localCheck.intent,
              localCheck.normalized,
              prefs,
              [],
            ),
            exploreParams,
          },
        ]);
      } finally {
        setIsSending(false);
        scrollToEndSoon();
      }
    },
    [isSending, messages, nextId, scrollToEndSoon, sendToBackend],
  );

  const handlePressSend = useCallback(() => {
    submitMessage(input).catch(() => undefined);
  }, [input, submitMessage]);

  const handleStarterPress = useCallback(
    (prompt: string) => {
      submitMessage(prompt).catch(() => undefined);
    },
    [submitMessage],
  );

  const handleOpenItem = useCallback(
    (itemId: string) => {
      setOpen(false);
      onNavigateItem(itemId);
    },
    [onNavigateItem],
  );

  const handleOpenExplore = useCallback(
    (params: CikoExploreParams) => {
      setOpen(false);
      onNavigateExplore(params);
    },
    [onNavigateExplore],
  );

  if (isHidden) {
    return null;
  }

  const scopeBannerText =
    lastMode === 'offline'
      ? 'Mode offline · hubungkan Convex & GEMINI_API_KEY untuk rekomendasi katalog live.'
      : lastMode === 'placeholder'
        ? 'Mode placeholder · isi GEMINI_API_KEY di Convex untuk respons Gemini AI Studio.'
        : 'Khusus bantuan aplikasi Cirquo Mobile & preferensi Rescue Item.';

  const showStarterChips = messages.length === 1 && !isSending;

  return (
    <>
      {!open ? (
        <View pointerEvents="box-none" style={[styles.fabWrap, fabOffsetStyle]}>
          <Pressable
            testID="ciko-fab-button"
            accessibilityRole="button"
            accessibilityLabel="Buka chatbot AI Ciko"
            onPress={() => setOpen(true)}
            style={({ pressed }) => [
              styles.fabButton,
              pressed && styles.fabPressed,
            ]}
          >
            <View style={styles.fabAvatarWrap}>
              <Image
                source={MASCOT_WAVE_IMAGE}
                style={styles.fabAvatar}
                resizeMode="contain"
              />
            </View>
            <View style={styles.fabLabelWrap}>
              <Text style={styles.fabTitle}>Tanya {CIKO_NAME}</Text>
              <View style={styles.fabSubRow}>
                <Sparkles size={10} color={colors.brandYellow} />
                <Text style={styles.fabSubtitle}>AI Cirquo</Text>
              </View>
            </View>
          </Pressable>
        </View>
      ) : null}

      <RootOverlay visible={open} onRequestClose={() => setOpen(false)}>
        <View style={[styles.modalBackdrop, modalBackdropInsetStyle]}>
          <Pressable
            style={backdropDismissStyle}
            accessibilityLabel="Tutup jendela chatbot Ciko"
            onPress={() => setOpen(false)}
          />
          <View style={styles.sheetWrap}>
            <View style={styles.sheet}>
              <View style={styles.sheetHeader}>
                <View style={styles.headerIdentity}>
                  <View style={styles.headerAvatarWrap}>
                    <Image
                      source={MASCOT_WAVE_IMAGE}
                      style={styles.headerAvatar}
                      resizeMode="contain"
                    />
                  </View>
                  <View style={styles.headerTextWrap}>
                    <View style={styles.headerTitleRow}>
                      <Text style={styles.headerTitle}>{CIKO_NAME}</Text>
                      <View style={styles.aiBadge}>
                        <Text style={styles.aiBadgeText}>Asisten Cirquo</Text>
                      </View>
                    </View>
                    <Text style={styles.headerSubtitle} numberOfLines={1}>
                      Tanya fitur aplikasi & cari makanan surplus
                    </Text>
                  </View>
                </View>

                <View style={styles.headerActions}>
                  <Pressable
                    onPress={handleReset}
                    accessibilityRole="button"
                    accessibilityLabel="Mulai ulang obrolan Ciko"
                    style={styles.iconBtn}
                  >
                    <RotateCcw size={18} color={colors.ink700} />
                  </Pressable>
                  <Pressable
                    onPress={() => setOpen(false)}
                    accessibilityRole="button"
                    accessibilityLabel="Tutup chatbot Ciko"
                    style={styles.iconBtn}
                  >
                    <X size={20} color={colors.ink800} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.scopeBanner}>
                <ShieldCheck size={14} color={colors.primary} />
                <Text style={styles.scopeBannerText}>{scopeBannerText}</Text>
              </View>

              <ScrollView
                ref={scrollRef}
                style={styles.messageList}
                contentContainerStyle={styles.messageListContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const items = msg.recommendedItems ?? [];
                  return (
                    <View
                      key={msg.id}
                      style={[
                        styles.messageRow,
                        isUser ? styles.messageRowUser : styles.messageRowModel,
                      ]}
                    >
                      <View
                        style={[
                          styles.bubble,
                          isUser
                            ? styles.bubbleUser
                            : msg.blocked
                              ? styles.bubbleGuardrail
                              : styles.bubbleModel,
                        ]}
                      >
                        <Text
                          style={[
                            styles.bubbleText,
                            isUser
                              ? styles.bubbleTextUser
                              : msg.blocked
                                ? styles.bubbleTextGuardrail
                                : styles.bubbleTextModel,
                          ]}
                        >
                          {msg.text}
                        </Text>

                        {!isUser && items.length > 0 ? (
                          <View style={styles.recList}>
                            {items.map((item) => (
                              <Pressable
                                key={item.id}
                                onPress={() => handleOpenItem(item.id)}
                                accessibilityRole="button"
                                accessibilityLabel={`Lihat detail ${item.name}`}
                                style={({ pressed }) => [
                                  styles.recCard,
                                  pressed && styles.recCardPressed,
                                ]}
                              >
                                <View style={styles.recCardInfo}>
                                  <Text
                                    style={styles.recItemName}
                                    numberOfLines={1}
                                  >
                                    {item.name}
                                  </Text>
                                  <Text
                                    style={styles.recMerchant}
                                    numberOfLines={1}
                                  >
                                    {item.merchantName} ·{' '}
                                    {formatDistance(item.distanceMeters)}
                                  </Text>
                                  <View style={styles.recMetaRow}>
                                    <Text style={styles.recPrice}>
                                      {formatIdr(item.currentPrice)}
                                    </Text>
                                    <Text style={styles.recPickup}>
                                      {formatPickupWindow(
                                        item.pickupStartAt,
                                        item.pickupEndAt,
                                      )}
                                    </Text>
                                  </View>
                                </View>
                                <ChevronRight
                                  size={16}
                                  color={colors.primary}
                                />
                              </Pressable>
                            ))}
                          </View>
                        ) : null}

                        {!isUser && msg.exploreParams && canOpenExplore ? (
                          <Pressable
                            onPress={() =>
                              handleOpenExplore(msg.exploreParams!)
                            }
                            accessibilityRole="button"
                            accessibilityLabel="Buka filter preferensi di tab Jelajah"
                            style={({ pressed }) => [
                              styles.exploreChipBtn,
                              pressed && styles.exploreChipPressed,
                            ]}
                          >
                            <Compass size={14} color={colors.primary} />
                            <Text style={styles.exploreChipText}>
                              Buka filter di Jelajah
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  );
                })}

                {showStarterChips ? (
                  <View style={styles.starterWrap}>
                    <Text style={styles.starterTitle}>Coba tanyakan:</Text>
                    <View style={styles.starterChips}>
                      {STARTER_PROMPTS.map((prompt) => (
                        <Pressable
                          key={prompt}
                          onPress={() => handleStarterPress(prompt)}
                          accessibilityRole="button"
                          style={({ pressed }) => [
                            styles.starterChip,
                            pressed && styles.starterChipPressed,
                          ]}
                        >
                          <Text style={styles.starterChipText}>{prompt}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}

                {isSending ? (
                  <View style={[styles.messageRow, styles.messageRowModel]}>
                    <View style={[styles.bubble, styles.bubbleModel, styles.typingRow]}>
                      <ActivityIndicator size="small" color={colors.primary} />
                      <Text style={styles.typingText}>
                        {CIKO_NAME} sedang mencari jawaban...
                      </Text>
                    </View>
                  </View>
                ) : null}
              </ScrollView>

              <View style={[styles.inputBar, inputBarPaddingStyle]}>
                <View style={styles.inputWrap}>
                  <TextInput
                    testID="ciko-chat-input"
                    value={input}
                    onChangeText={setInput}
                    placeholder="Tanya Cirquo atau cari makanan..."
                    placeholderTextColor={colors.ink500}
                    maxLength={CIKO_MAX_MESSAGE_LENGTH}
                    editable={!isSending}
                    returnKeyType="send"
                    onSubmitEditing={handlePressSend}
                    style={styles.textInput}
                  />
                  {input.length > 400 ? (
                    <Text style={styles.charCount}>
                      {input.length}/{CIKO_MAX_MESSAGE_LENGTH}
                    </Text>
                  ) : null}
                </View>

                <Pressable
                  testID="ciko-send-button"
                  onPress={handlePressSend}
                  disabled={isSending || input.trim().length === 0}
                  accessibilityRole="button"
                  accessibilityLabel="Kirim pesan ke Ciko"
                  style={({ pressed }) => [
                    styles.sendBtn,
                    (isSending || input.trim().length === 0) &&
                      styles.sendBtnDisabled,
                    pressed && styles.sendBtnPressed,
                  ]}
                >
                  <Send size={18} color={colors.white} />
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </RootOverlay>
    </>
  );
}

function CikoChatbotConnected(props: CikoChatbotProps) {
  const { sessionToken } = useAuth();
  const { latitude, longitude } = useCurrentLocation();
  const chatAction = useAction(api.ciko.chat);

  const sendToBackend: SendToBackend = useCallback(
    async ({ message, history }) => {
      return await chatAction({
        message,
        history,
        latitude,
        longitude,
        sessionToken: sessionToken ?? undefined,
      });
    },
    [chatAction, latitude, longitude, sessionToken],
  );

  return <CikoChatbotShell {...props} sendToBackend={sendToBackend} />;
}

export function CikoChatbot(props: CikoChatbotProps) {
  if (!isConvexConfigured) {
    return <CikoChatbotShell {...props} sendToBackend={null} />;
  }
  return <CikoChatbotConnected {...props} />;
}

const styles = StyleSheet.create({
  fabWrap: {
    position: 'absolute',
    right: 16,
    zIndex: 40,
  },
  fabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingLeft: 6,
    paddingRight: 14,
    paddingVertical: 6,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    ...shadowRaised,
  },
  fabPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.97 }],
  },
  fabAvatarWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.leaf50,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fabAvatar: {
    width: 32,
    height: 32,
  },
  fabLabelWrap: {
    justifyContent: 'center',
  },
  fabTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -0.2,
  },
  fabSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  fabSubtitle: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.leaf100,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 46, 23, 0.45)',
  },
  sheetWrap: {
    flex: 1,
    width: '100%',
  },
  sheet: {
    flex: 1,
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerIdentity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  headerAvatarWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.leaf100,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.leaf200,
    overflow: 'hidden',
  },
  headerAvatar: {
    width: 36,
    height: 36,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.foreground,
  },
  aiBadge: {
    backgroundColor: colors.leaf100,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  aiBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  headerSubtitle: {
    fontSize: 12,
    color: colors.ink600,
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 8,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink50,
  },
  scopeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: colors.leaf50,
    borderBottomWidth: 1,
    borderBottomColor: colors.leaf100,
  },
  scopeBannerText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: colors.leaf800,
    lineHeight: 15,
  },
  messageList: {
    flex: 1,
  },
  messageListContent: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 10,
  },
  messageRow: {
    flexDirection: 'row',
    width: '100%',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowModel: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '86%',
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  bubbleUser: {
    backgroundColor: colors.primary,
    borderBottomRightRadius: 4,
  },
  bubbleModel: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
    ...shadowCard,
  },
  bubbleGuardrail: {
    backgroundColor: colors.warning,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderBottomLeftRadius: 4,
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20,
  },
  bubbleTextUser: {
    color: colors.white,
    fontWeight: '500',
  },
  bubbleTextModel: {
    color: colors.foreground,
  },
  bubbleTextGuardrail: {
    color: colors.warningForeground,
    fontWeight: '500',
  },
  recList: {
    marginTop: 10,
    gap: 8,
  },
  recCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: radius.lg,
    backgroundColor: colors.leaf50,
    borderWidth: 1,
    borderColor: colors.leaf200,
  },
  recCardPressed: {
    backgroundColor: colors.leaf100,
  },
  recCardInfo: {
    flex: 1,
    minWidth: 0,
  },
  recItemName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.foreground,
  },
  recMerchant: {
    fontSize: 11,
    color: colors.ink600,
    marginTop: 2,
  },
  recMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  recPrice: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
  },
  recPickup: {
    fontSize: 11,
    color: colors.ink700,
  },
  exploreChipBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.secondary,
    borderWidth: 1,
    borderColor: colors.leaf200,
  },
  exploreChipPressed: {
    backgroundColor: colors.leaf100,
  },
  exploreChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  starterWrap: {
    marginTop: 4,
    gap: 8,
  },
  starterTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink600,
    marginLeft: 2,
  },
  starterChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  starterChip: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.leaf200,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  starterChipPressed: {
    backgroundColor: colors.leaf50,
  },
  starterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  typingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  typingText: {
    fontSize: 13,
    color: colors.ink600,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.ink50,
    borderWidth: 1,
    borderColor: colors.input,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    color: colors.foreground,
    paddingVertical: Platform.OS === 'ios' ? 11 : 9,
  },
  charCount: {
    fontSize: 11,
    color: colors.ink500,
    marginLeft: 6,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: colors.ink400,
  },
  sendBtnPressed: {
    opacity: 0.85,
  },
});
