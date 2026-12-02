import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAction, useMutation, useQuery } from 'convex/react';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Radio,
  Wifi,
} from 'lucide-react-native';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { isConvexConfigured } from '@/lib/convex';
import { getErrorMessage } from '@/lib/errors';
import { openPhoneDialer, sanitizePhoneForDial } from '@/lib/phone';
import {
  buildVoipEngineHtml,
  formatCallDuration,
  requestMicrophonePermission,
} from '@/lib/voip-audio';
import { colors, radius, shadowRaised } from '@/theme/tokens';

const ROLE_LABELS = {
  consumer: 'Konsumen',
  merchant: 'Merchant',
  driver: 'Driver',
} as const;

const OUTGOING_RING_AUTO_END_MS = 50_000;

type AudioState = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'failed';

function VoipCallOverlayConnected() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { sessionToken, isAuthenticated } = useAuth();

  const call = useQuery(
    api.voipCalls.getMyActiveCall,
    sessionToken && isAuthenticated ? { sessionToken } : 'skip',
  );
  const answerCall = useMutation(api.voipCalls.answerCall);
  const declineCall = useMutation(api.voipCalls.declineCall);
  const endCall = useMutation(api.voipCalls.endCall);
  const submitSignal = useMutation(api.voipCalls.submitSignal);
  const getLiveKitConnection = useAction(api.voipCalls.getLiveKitConnection);

  const webViewRef = useRef<React.ComponentRef<typeof WebView> | null>(null);
  const offerStartedRef = useRef(false);
  const offerHandledRef = useRef(false);
  const answerHandledRef = useRef(false);
  const liveKitStartedRef = useRef(false);
  const appliedIceRef = useRef<Set<string>>(new Set());

  const [webReady, setWebReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [audioState, setAudioState] = useState<AudioState>('idle');
  const [audioError, setAudioError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activeCallId = call?._id ?? null;
  const provider = call?.provider ?? 'webrtc_p2p';
  const shouldRunAudio = Boolean(
    call && (call.isCaller || call.status === 'connected'),
  );

  // Reset per-call signaling flags whenever a new call starts or closes.
  useEffect(() => {
    offerStartedRef.current = false;
    offerHandledRef.current = false;
    answerHandledRef.current = false;
    liveKitStartedRef.current = false;
    appliedIceRef.current = new Set();
    setWebReady(false);
    setMuted(false);
    setAudioState('idle');
    setAudioError(null);
  }, [activeCallId]);

  // Live duration clock while connected.
  useEffect(() => {
    if (!call || call.status !== 'connected') return;
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1_000);
    return () => clearInterval(interval);
  }, [call]);

  // Auto-end unanswered outgoing call cleanly so neither side gets stuck ringing.
  useEffect(() => {
    if (!call || !call.isCaller || call.status !== 'ringing' || !sessionToken) {
      return;
    }
    const elapsed = Date.now() - call.createdAt;
    const remaining = Math.max(1_000, OUTGOING_RING_AUTO_END_MS - elapsed);
    const timer = setTimeout(() => {
      endCall({ callId: call._id, sessionToken })
        .then(() => {
          toast.error(`${call.counterpartyName} belum menjawab panggilan VoIP.`);
        })
        .catch(() => undefined);
    }, remaining);
    return () => clearTimeout(timer);
  }, [call, endCall, sessionToken, toast]);

  const engineHtml = useMemo(
    () => (shouldRunAudio ? buildVoipEngineHtml(provider) : ''),
    [provider, shouldRunAudio],
  );

  const injectVoip = useCallback((script: string) => {
    webViewRef.current?.injectJavaScript(`${script}; true;`);
  }, []);

  // Drive WebRTC P2P signaling inside WebView once ready.
  useEffect(() => {
    if (!call || !webReady || !shouldRunAudio || call.provider !== 'webrtc_p2p') {
      return;
    }

    if (call.isCaller && !offerStartedRef.current) {
      offerStartedRef.current = true;
      injectVoip(
        'window.__CIRQUO_VOIP && window.__CIRQUO_VOIP.startCaller()',
      );
    }

    if (
      !call.isCaller &&
      call.status === 'connected' &&
      call.offerSdp &&
      !offerHandledRef.current
    ) {
      offerHandledRef.current = true;
      injectVoip(
        `window.__CIRQUO_VOIP && window.__CIRQUO_VOIP.handleOffer(${JSON.stringify(call.offerSdp)})`,
      );
    }

    if (call.isCaller && call.answerSdp && !answerHandledRef.current) {
      answerHandledRef.current = true;
      injectVoip(
        `window.__CIRQUO_VOIP && window.__CIRQUO_VOIP.handleAnswer(${JSON.stringify(call.answerSdp)})`,
      );
    }

    const remoteCandidates = call.isCaller
      ? call.calleeIceCandidates
      : call.callerIceCandidates;
    for (const candidate of remoteCandidates) {
      if (!appliedIceRef.current.has(candidate)) {
        appliedIceRef.current.add(candidate);
        injectVoip(
          `window.__CIRQUO_VOIP && window.__CIRQUO_VOIP.addIceCandidate(${JSON.stringify(candidate)})`,
        );
      }
    }
  }, [call, injectVoip, shouldRunAudio, webReady]);

  // Drive LiveKit Cloud connection when LiveKit free tier is configured.
  useEffect(() => {
    if (
      !call ||
      !webReady ||
      !shouldRunAudio ||
      call.provider !== 'livekit' ||
      !sessionToken ||
      liveKitStartedRef.current
    ) {
      return;
    }

    liveKitStartedRef.current = true;
    getLiveKitConnection({ callId: call._id, sessionToken })
      .then((conn) => {
        injectVoip(
          `window.__CIRQUO_VOIP && window.__CIRQUO_VOIP.connectLiveKit(${JSON.stringify(conn.url)}, ${JSON.stringify(conn.token)})`,
        );
      })
      .catch((error) => {
        setAudioState('failed');
        setAudioError(
          getErrorMessage(error, 'Gagal mengambil token LiveKit Cloud.'),
        );
      });
  }, [call, getLiveKitConnection, injectVoip, sessionToken, shouldRunAudio, webReady]);

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      if (!call || !sessionToken) return;
      try {
        const msg = JSON.parse(event.nativeEvent.data) as {
          type?: string;
          sdp?: string;
          candidate?: string;
          state?: AudioState;
          message?: string;
        };

        if (msg.type === 'ready') {
          setWebReady(true);
        } else if (msg.type === 'offer' && typeof msg.sdp === 'string') {
          submitSignal({
            callId: call._id,
            offerSdp: msg.sdp,
            sessionToken,
          }).catch(() => undefined);
        } else if (msg.type === 'answer' && typeof msg.sdp === 'string') {
          submitSignal({
            callId: call._id,
            answerSdp: msg.sdp,
            sessionToken,
          }).catch(() => undefined);
        } else if (msg.type === 'ice' && typeof msg.candidate === 'string') {
          submitSignal({
            callId: call._id,
            iceCandidate: msg.candidate,
            sessionToken,
          }).catch(() => undefined);
        } else if (msg.type === 'state' && msg.state) {
          setAudioState(msg.state);
          if (msg.state === 'connected') setAudioError(null);
        } else if (msg.type === 'error' && msg.message) {
          setAudioState('failed');
          setAudioError(msg.message);
        }
      } catch {
        // Ignore malformed bridge payloads.
      }
    },
    [call, sessionToken, submitSignal],
  );

  const handleAccept = useCallback(async () => {
    if (!call || !sessionToken || isBusy) return;
    setIsBusy(true);
    try {
      const micOk = await requestMicrophonePermission();
      if (!micOk) {
        toast.error(
          'Izin mikrofon ditolak. Aktifkan mikrofon untuk menerima panggilan VoIP.',
        );
        return;
      }
      await answerCall({ callId: call._id, sessionToken });
    } catch (error) {
      toast.error(getErrorMessage(error, 'Gagal menerima panggilan.'));
    } finally {
      setIsBusy(false);
    }
  }, [answerCall, call, isBusy, sessionToken, toast]);

  const handleDecline = useCallback(async () => {
    if (!call || !sessionToken || isBusy) return;
    setIsBusy(true);
    try {
      await declineCall({ callId: call._id, sessionToken });
    } catch (error) {
      toast.error(getErrorMessage(error, 'Gagal menolak panggilan.'));
    } finally {
      setIsBusy(false);
    }
  }, [call, declineCall, isBusy, sessionToken, toast]);

  const handleHangup = useCallback(async () => {
    if (!call || !sessionToken || isBusy) return;
    setIsBusy(true);
    injectVoip('window.__CIRQUO_VOIP && window.__CIRQUO_VOIP.hangup()');
    try {
      await endCall({ callId: call._id, sessionToken });
    } catch (error) {
      toast.error(getErrorMessage(error, 'Gagal mengakhiri panggilan.'));
    } finally {
      setIsBusy(false);
    }
  }, [call, endCall, injectVoip, isBusy, sessionToken, toast]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    injectVoip(
      `window.__CIRQUO_VOIP && window.__CIRQUO_VOIP.setMuted(${String(nextMuted)})`,
    );
  }, [injectVoip, muted]);

  const handleFallbackGsm = useCallback(
    async (phone: string | undefined, callId: Id<'orderCalls'>) => {
      injectVoip('window.__CIRQUO_VOIP && window.__CIRQUO_VOIP.hangup()');
      if (sessionToken) {
        endCall({ callId, sessionToken }).catch(() => undefined);
      }
      const res = await openPhoneDialer(phone);
      if (!res.ok) toast.error(res.message);
    },
    [endCall, injectVoip, sessionToken, toast],
  );

  const safeCardStyle = useMemo(
    () => ({
      paddingTop: Math.max(28, insets.top + 18),
      paddingBottom: Math.max(28, insets.bottom + 20),
    }),
    [insets.bottom, insets.top],
  );

  if (!call) return null;

  const isIncomingRinging = !call.isCaller && call.status === 'ringing';
  const durationLabel =
    call.status === 'connected'
      ? formatCallDuration(nowMs - (call.answeredAt ?? call.createdAt))
      : null;

  const statusHeadline = isIncomingRinging
    ? 'Panggilan suara VoIP masuk...'
    : call.status === 'ringing'
      ? 'Memanggil via internet...'
      : audioState === 'connected'
        ? `Terhubung · ${durationLabel ?? '00:00'}`
        : audioState === 'failed'
          ? 'Koneksi audio VoIP terkendala'
          : `Menghubungkan audio · ${durationLabel ?? '00:00'}`;

  const providerBadgeText =
    call.provider === 'livekit'
      ? 'VoIP · LiveKit Cloud'
      : 'VoIP · WebRTC P2P Gratis';

  const canFallbackGsm = Boolean(sanitizePhoneForDial(call.counterpartyPhone));

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (isIncomingRinging) {
          handleDecline().catch(() => undefined);
        } else {
          handleHangup().catch(() => undefined);
        }
      }}
    >
      <View style={[styles.backdrop, safeCardStyle]}>
        <View style={styles.topPill}>
          <Wifi size={14} color={colors.leaf300} />
          <Text style={styles.topPillText}>{providerBadgeText}</Text>
        </View>

        <View style={styles.centerIdentity}>
          <View style={styles.avatarRing}>
            {isIncomingRinging ? (
              <PhoneIncoming size={34} color={colors.white} />
            ) : (
              <Radio size={34} color={colors.white} />
            )}
          </View>
          <View style={styles.roleTag}>
            <Text style={styles.roleTagText}>
              {ROLE_LABELS[call.counterpartyRole]}
            </Text>
          </View>
          <Text style={styles.callerName}>{call.counterpartyName}</Text>
          <Text style={styles.itemSub} numberOfLines={1}>
            Pesanan: {call.itemName}
          </Text>

          <View style={styles.statusRow}>
            {call.status === 'ringing' || audioState === 'connecting' ? (
              <ActivityIndicator size="small" color={colors.leaf300} />
            ) : null}
            <Text style={styles.statusText}>{statusHeadline}</Text>
          </View>

          {audioError ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{audioError}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.controlsWrap}>
          {isIncomingRinging ? (
            <View style={styles.controlsRow}>
              <View style={styles.controlItem}>
                <Pressable
                  disabled={isBusy}
                  onPress={() => {
                    handleDecline().catch(() => undefined);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Tolak panggilan VoIP"
                  style={({ pressed }) => [
                    styles.roundBtn,
                    styles.rejectBtn,
                    pressed && styles.btnPressed,
                  ]}
                >
                  <PhoneOff size={26} color={colors.white} />
                </Pressable>
                <Text style={styles.controlLabel}>Tolak</Text>
              </View>

              <View style={styles.controlItem}>
                <Pressable
                  disabled={isBusy}
                  onPress={() => {
                    handleAccept().catch(() => undefined);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Terima panggilan VoIP"
                  style={({ pressed }) => [
                    styles.roundBtn,
                    styles.acceptBtn,
                    pressed && styles.btnPressed,
                  ]}
                >
                  <Phone size={26} color={colors.white} />
                </Pressable>
                <Text style={styles.controlLabel}>Terima</Text>
              </View>
            </View>
          ) : (
            <View style={styles.controlsRow}>
              <View style={styles.controlItem}>
                <Pressable
                  onPress={handleToggleMute}
                  accessibilityRole="button"
                  accessibilityLabel={muted ? 'Aktifkan mikrofon' : 'Bisukan mikrofon'}
                  style={({ pressed }) => [
                    styles.roundBtn,
                    muted ? styles.muteBtnActive : styles.muteBtn,
                    pressed && styles.btnPressed,
                  ]}
                >
                  {muted ? (
                    <MicOff size={24} color={colors.foreground} />
                  ) : (
                    <Mic size={24} color={colors.white} />
                  )}
                </Pressable>
                <Text style={styles.controlLabel}>
                  {muted ? 'Dibisukan' : 'Mikrofon'}
                </Text>
              </View>

              <View style={styles.controlItem}>
                <Pressable
                  disabled={isBusy}
                  onPress={() => {
                    handleHangup().catch(() => undefined);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Akhiri panggilan VoIP"
                  style={({ pressed }) => [
                    styles.roundBtn,
                    styles.rejectBtn,
                    pressed && styles.btnPressed,
                  ]}
                >
                  <PhoneOff size={26} color={colors.white} />
                </Pressable>
                <Text style={styles.controlLabel}>Akhiri</Text>
              </View>
            </View>
          )}

          {canFallbackGsm ? (
            <Pressable
              onPress={() => {
                handleFallbackGsm(call.counterpartyPhone, call._id).catch(
                  () => undefined,
                );
              }}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.gsmFallbackBtn,
                pressed && styles.btnPressed,
              ]}
            >
              <Phone size={14} color={colors.leaf200} />
              <Text style={styles.gsmFallbackText}>
                Beralih ke Telepon Seluler (GSM)
              </Text>
            </Pressable>
          ) : null}
        </View>

        {shouldRunAudio ? (
          <View pointerEvents="none" style={styles.hiddenEngine}>
            <WebView
              ref={webViewRef}
              source={{ html: engineHtml, baseUrl: 'https://cirquo.app' }}
              originWhitelist={['*']}
              javaScriptEnabled
              domStorageEnabled
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              mediaCapturePermissionGrantType="grant"
              onMessage={handleWebViewMessage}
            />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

export function VoipCallOverlay() {
  if (!isConvexConfigured) {
    return null;
  }
  return <VoipCallOverlayConnected />;
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#0A2515',
    paddingHorizontal: 24,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(187, 234, 202, 0.25)',
  },
  topPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.leaf200,
  },
  centerIdentity: {
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  avatarRing: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: colors.primary,
    borderWidth: 4,
    borderColor: 'rgba(138, 218, 166, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadowRaised,
  },
  roleTag: {
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(27, 172, 75, 0.22)',
  },
  roleTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.leaf200,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  callerName: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.white,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  itemSub: {
    fontSize: 13,
    color: 'rgba(240, 250, 243, 0.78)',
    textAlign: 'center',
  },
  statusRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.leaf300,
  },
  errorBox: {
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(217, 48, 37, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(244, 184, 180, 0.45)',
    maxWidth: '92%',
  },
  errorText: {
    fontSize: 12,
    lineHeight: 17,
    color: '#FDECEB',
    textAlign: 'center',
  },
  controlsWrap: {
    width: '100%',
    alignItems: 'center',
    gap: 20,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 44,
  },
  controlItem: {
    alignItems: 'center',
    gap: 8,
  },
  roundBtn: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadowRaised,
  },
  acceptBtn: {
    backgroundColor: colors.brandGreen,
  },
  rejectBtn: {
    backgroundColor: colors.destructive,
  },
  muteBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  muteBtnActive: {
    backgroundColor: colors.white,
  },
  btnPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  controlLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.leaf100,
  },
  gsmFallbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  gsmFallbackText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.leaf200,
  },
  hiddenEngine: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    left: -10,
    top: -10,
  },
});
