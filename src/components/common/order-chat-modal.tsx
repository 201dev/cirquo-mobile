import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { useMutation, useQuery } from 'convex/react';
import { RootOverlay, useKeyboardHeight } from '@/components/ui/primitives';
import { MessageCircle, Phone, Send, X } from 'lucide-react-native';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { QueryErrorBoundary } from '@/components/common/common-chrome';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import {
  useStartVoipCall,
  type VoipTargetRole,
} from '@/features/delivery/use-start-voip-call';
import { isConvexConfigured } from '@/lib/convex';
import { getErrorMessage } from '@/lib/errors';
import { formatWibTime } from '@/lib/format';
import { colors, radius, shadowCard } from '@/theme/tokens';

export type OrderChatRole = 'consumer' | 'merchant' | 'driver';

export type OrderChatModalProps = {
  open: boolean;
  onClose: () => void;
  orderId: Id<'orders'> | null;
  viewerRole: OrderChatRole;
  counterpartyName: string;
  counterpartyLabel: string;
  counterpartyRole?: VoipTargetRole;
  itemName?: string;
};

const QUICK_REPLIES: Record<OrderChatRole, readonly string[]> = {
  consumer: [
    'Halo kak, posisi sudah di mana?',
    'Saya sudah di titik lokasi',
    'Titip di depan / satpam ya kak',
  ],
  merchant: [
    'Pesanan sudah siap diambil ya kak',
    'Silakan langsung ke kasir & tunjukkan kode',
    'Tunggu sebentar, sedang kami kemas',
  ],
  driver: [
    'Halo, saya sedang menuju lokasi',
    'Saya sudah sampai di depan',
    'Pesanan sudah saya ambil dari merchant',
  ],
};

const ROLE_BADGE_LABELS: Record<OrderChatRole, string> = {
  consumer: 'Konsumen',
  merchant: 'Merchant',
  driver: 'Driver',
};

const MAX_ORDER_MESSAGE_LENGTH = 500;

function OrderChatConnectedBody({
  orderId,
  viewerRole,
  counterpartyName,
  counterpartyLabel,
  counterpartyRole,
  itemName,
  keyboardHeight,
  onClose,
}: Omit<OrderChatModalProps, 'open' | 'orderId'> & {
  orderId: Id<'orders'>;
  keyboardHeight: number;
}) {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { sessionToken } = useAuth();
  const { startVoipCall, isStarting: isStartingCall } = useStartVoipCall();
  const chatData = useQuery(
    api.orderChat.listMessages,
    sessionToken ? { orderId, sessionToken } : 'skip',
  );
  const sendMessage = useMutation(api.orderChat.sendMessage);

  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const inputBarPaddingStyle = useMemo(
    () => ({
      paddingBottom: keyboardHeight > 0 ? 10 : Math.max(12, insets.bottom + 8),
    }),
    [insets.bottom, keyboardHeight],
  );

  const scheduleScrollToEnd = useCallback(() => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 60);
  }, []);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const messageCount = chatData?.messages.length ?? 0;
  useEffect(() => {
    if (messageCount > 0 || keyboardHeight > 0) {
      scheduleScrollToEnd();
    }
  }, [messageCount, keyboardHeight, scheduleScrollToEnd]);

  const handleVoipCall = useCallback(async () => {
    onClose();
    await startVoipCall(orderId, counterpartyRole);
  }, [counterpartyRole, onClose, orderId, startVoipCall]);

  const handleSend = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || !sessionToken || isSending) return;
      setIsSending(true);
      setDraft('');
      try {
        await sendMessage({ orderId, body: trimmed, sessionToken });
        scheduleScrollToEnd();
      } catch (error) {
        setDraft(trimmed);
        toast.error(getErrorMessage(error, 'Pesan gagal dikirim.'));
      } finally {
        setIsSending(false);
      }
    },
    [isSending, orderId, scheduleScrollToEnd, sendMessage, sessionToken, toast],
  );

  const canSend = chatData?.canSend ?? true;
  const quickReplies = QUICK_REPLIES[viewerRole];

  return (
    <View style={styles.sheetWrap}>
      <View style={styles.sheet}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.avatar}>
              <MessageCircle size={18} color={colors.primary} />
            </View>
            <View style={styles.headerTextCol}>
              <View style={styles.headerTitleRow}>
                <Text numberOfLines={1} style={styles.headerTitle}>
                  {counterpartyName}
                </Text>
                <View style={styles.rolePill}>
                  <Text style={styles.rolePillText}>{counterpartyLabel}</Text>
                </View>
              </View>
              {itemName ? (
                <Text numberOfLines={1} style={styles.headerSub}>
                  {itemName}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.headerActions}>
            {canSend ? (
              <Pressable
                disabled={isStartingCall}
                onPress={() => {
                  handleVoipCall().catch(() => undefined);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Telepon VoIP ${counterpartyName}`}
                style={({ pressed }) => [
                  styles.callBtn,
                  pressed && styles.callBtnPressed,
                ]}
              >
                <Phone size={16} color={colors.white} />
                <Text style={styles.callBtnText}>VoIP</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Tutup obrolan"
              style={styles.closeBtn}
            >
              <X size={20} color={colors.ink800} />
            </Pressable>
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.messagesScroll}
          contentContainerStyle={styles.messagesContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {chatData === undefined ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.stateText}>Memuat obrolan pesanan...</Text>
            </View>
          ) : chatData.messages.length === 0 ? (
            <View style={styles.centerState}>
              <Text style={styles.emptyTitle}>Belum ada pesan</Text>
              <Text style={styles.stateText}>
                Kirim pesan singkat untuk koordinasi pengambilan atau pengantaran
                pesanan.
              </Text>
            </View>
          ) : (
            chatData.messages.map((msg) => (
              <View
                key={msg._id}
                style={[
                  styles.msgRow,
                  msg.isMine ? styles.msgRowMine : styles.msgRowOther,
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    msg.isMine ? styles.bubbleMine : styles.bubbleOther,
                  ]}
                >
                  {!msg.isMine ? (
                    <Text style={styles.senderLabel}>
                      {msg.senderName} · {ROLE_BADGE_LABELS[msg.senderRole]}
                    </Text>
                  ) : null}
                  <Text
                    style={[
                      styles.bubbleText,
                      msg.isMine ? styles.bubbleTextMine : styles.bubbleTextOther,
                    ]}
                  >
                    {msg.body}
                  </Text>
                  <Text
                    style={[
                      styles.timeText,
                      msg.isMine ? styles.timeTextMine : styles.timeTextOther,
                    ]}
                  >
                    {formatWibTime(msg.createdAt)} WIB
                  </Text>
                </View>
              </View>
            ))
          )}
        </ScrollView>

        {canSend ? (
          <View style={styles.quickRowWrap}>
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickRow}
            >
              {quickReplies.map((text) => (
                <Pressable
                  key={text}
                  disabled={isSending}
                  onPress={() => {
                    handleSend(text).catch(() => undefined);
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.quickChip,
                    pressed && styles.quickChipPressed,
                  ]}
                >
                  <Text style={styles.quickChipText}>{text}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {canSend ? (
          <View style={[styles.inputBar, inputBarPaddingStyle]}>
            <View style={styles.inputWrap}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder="Tulis pesan untuk koordinasi..."
                placeholderTextColor={colors.ink500}
                maxLength={MAX_ORDER_MESSAGE_LENGTH}
                editable={!isSending}
                returnKeyType="send"
                onSubmitEditing={() => {
                  handleSend(draft).catch(() => undefined);
                }}
                style={styles.textInput}
              />
            </View>
            <Pressable
              disabled={isSending || draft.trim().length === 0}
              onPress={() => {
                handleSend(draft).catch(() => undefined);
              }}
              accessibilityRole="button"
              accessibilityLabel="Kirim pesan"
              style={({ pressed }) => [
                styles.sendBtn,
                (isSending || draft.trim().length === 0) &&
                  styles.sendBtnDisabled,
                pressed && styles.sendBtnPressed,
              ]}
            >
              <Send size={18} color={colors.white} />
            </Pressable>
          </View>
        ) : (
          <View style={[styles.closedBar, inputBarPaddingStyle]}>
            <Text style={styles.closedText}>
              Obrolan ditutup karena pesanan sudah selesai.
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

export function OrderChatModal({
  open,
  onClose,
  orderId,
  viewerRole,
  counterpartyName,
  counterpartyLabel,
  counterpartyRole,
  itemName,
}: OrderChatModalProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight(open);

  const backdropInsetStyle = useMemo(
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
      height: keyboardHeight > 0 ? 8 : Math.round(windowHeight * 0.16),
    }),
    [keyboardHeight, windowHeight],
  );

  if (!open || !orderId || !isConvexConfigured) {
    return null;
  }

  return (
    <RootOverlay visible={open} onRequestClose={onClose}>
      <View style={[styles.backdrop, backdropInsetStyle]}>
        <Pressable
          style={backdropDismissStyle}
          accessibilityLabel="Tutup jendela obrolan"
          onPress={onClose}
        />
        <QueryErrorBoundary title="Obrolan pesanan tidak tersedia">
          <OrderChatConnectedBody
            orderId={orderId}
            viewerRole={viewerRole}
            counterpartyName={counterpartyName}
            counterpartyLabel={counterpartyLabel}
            counterpartyRole={counterpartyRole}
            itemName={itemName}
            keyboardHeight={keyboardHeight}
            onClose={onClose}
          />
        </QueryErrorBoundary>
      </View>
    </RootOverlay>
  );
}

const styles = StyleSheet.create({
  backdrop: {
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.leaf100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.foreground,
    flexShrink: 1,
  },
  rolePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.secondary,
  },
  rolePillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  headerSub: {
    marginTop: 2,
    fontSize: 12,
    color: colors.ink600,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  callBtnPressed: {
    opacity: 0.85,
  },
  callBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.white,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink50,
  },
  messagesScroll: {
    flex: 1,
  },
  messagesContent: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 10,
  },
  centerState: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 20,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.foreground,
  },
  stateText: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.mutedForeground,
    textAlign: 'center',
  },
  msgRow: {
    flexDirection: 'row',
    width: '100%',
  },
  msgRowMine: {
    justifyContent: 'flex-end',
  },
  msgRowOther: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '82%',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bubbleMine: {
    backgroundColor: colors.primary,
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
    ...shadowCard,
  },
  senderLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: 3,
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20,
  },
  bubbleTextMine: {
    color: colors.white,
  },
  bubbleTextOther: {
    color: colors.foreground,
  },
  timeText: {
    marginTop: 4,
    fontSize: 10,
    alignSelf: 'flex-end',
  },
  timeTextMine: {
    color: 'rgba(255, 255, 255, 0.78)',
  },
  timeTextOther: {
    color: colors.ink500,
  },
  quickRowWrap: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.card,
    paddingVertical: 8,
  },
  quickRow: {
    paddingHorizontal: 12,
    gap: 8,
  },
  quickChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.leaf50,
    borderWidth: 1,
    borderColor: colors.leaf200,
  },
  quickChipPressed: {
    backgroundColor: colors.leaf100,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    backgroundColor: colors.card,
  },
  inputWrap: {
    flex: 1,
    backgroundColor: colors.ink50,
    borderWidth: 1,
    borderColor: colors.input,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
  },
  textInput: {
    fontSize: 14,
    color: colors.foreground,
    paddingVertical: Platform.OS === 'ios' ? 11 : 9,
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
  closedBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    alignItems: 'center',
  },
  closedText: {
    fontSize: 12,
    color: colors.mutedForeground,
  },
});
