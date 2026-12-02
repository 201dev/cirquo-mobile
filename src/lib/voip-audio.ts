import { PermissionsAndroid, Platform } from 'react-native';

export type VoipProviderMode = 'livekit' | 'webrtc_p2p';

export const FREE_STUN_SERVERS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
] as const;

export const LIVEKIT_WEB_SDK_CDN =
  'https://cdn.jsdelivr.net/npm/livekit-client@2/dist/livekit-client.umd.min.js';

export async function requestMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const alreadyGranted = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    );
    if (alreadyGranted) return true;

    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      {
        title: 'Izin Mikrofon Cirquo VoIP',
        message:
          'Cirquo memerlukan akses mikrofon untuk melakukan panggilan suara internet (VoIP) terkait pesanan.',
        buttonPositive: 'Izinkan',
        buttonNegative: 'Batal',
      },
    );
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export function formatCallDuration(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1_000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Generates an HTTPS-origin HTML document executed inside React Native WebView
 * to handle real-time voice audio via either:
 *  - `webrtc_p2p`: Zero-cost WebRTC P2P using Convex signaling + public STUN
 *  - `livekit`: LiveKit Cloud Free Tier (SFU + TURN relay) via livekit-client UMD
 */
export function buildVoipEngineHtml(mode: VoipProviderMode): string {
  const stunConfig = JSON.stringify([{ urls: [...FREE_STUN_SERVERS] }]);
  const livekitScriptTag =
    mode === 'livekit'
      ? `<script src="${LIVEKIT_WEB_SDK_CDN}"></script>`
      : '';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
${livekitScriptTag}
</head>
<body>
<audio id="remoteAudio" autoplay playsinline></audio>
<script>
(function() {
  var MODE = ${JSON.stringify(mode)};
  var ICE_SERVERS = ${stunConfig};
  var pc = null;
  var localStream = null;
  var lkRoom = null;
  var pendingIce = [];
  var remoteDescApplied = false;
  var muted = false;

  function send(payload) {
    try {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    } catch (e) {}
  }

  async function ensureMic() {
    if (localStream) return localStream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Mikrofon WebRTC tidak didukung di WebView perangkat ini.');
    }
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video: false
    });
    localStream.getAudioTracks().forEach(function(t) { t.enabled = !muted; });
    return localStream;
  }

  function ensurePeerConnection() {
    if (pc) return pc;
    pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pc.onicecandidate = function(ev) {
      if (ev.candidate) {
        send({ type: 'ice', candidate: JSON.stringify(ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate) });
      }
    };
    pc.ontrack = function(ev) {
      var audioEl = document.getElementById('remoteAudio');
      if (audioEl && ev.streams && ev.streams[0]) {
        audioEl.srcObject = ev.streams[0];
        audioEl.play().catch(function() {});
      }
      send({ type: 'state', state: 'connected' });
    };
    pc.oniceconnectionstatechange = function() {
      var st = pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        send({ type: 'state', state: 'connected' });
      } else if (st === 'checking') {
        send({ type: 'state', state: 'connecting' });
      } else if (st === 'disconnected') {
        send({ type: 'state', state: 'disconnected' });
      } else if (st === 'failed') {
        send({ type: 'state', state: 'failed' });
      }
    };
    return pc;
  }

  async function flushPendingIce() {
    if (!pc || !remoteDescApplied) return;
    while (pendingIce.length > 0) {
      var raw = pendingIce.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(JSON.parse(raw)));
      } catch (e) {}
    }
  }

  window.__CIRQUO_VOIP = {
    startCaller: async function() {
      try {
        send({ type: 'state', state: 'connecting' });
        var stream = await ensureMic();
        var conn = ensurePeerConnection();
        stream.getTracks().forEach(function(track) { conn.addTrack(track, stream); });
        var offer = await conn.createOffer({ offerToReceiveAudio: true });
        await conn.setLocalDescription(offer);
        send({ type: 'offer', sdp: JSON.stringify(offer) });
      } catch (err) {
        send({ type: 'error', message: (err && err.message) ? err.message : 'Gagal memulai audio VoIP.' });
      }
    },

    handleOffer: async function(sdpJson) {
      try {
        if (remoteDescApplied) return;
        send({ type: 'state', state: 'connecting' });
        var stream = await ensureMic();
        var conn = ensurePeerConnection();
        stream.getTracks().forEach(function(track) { conn.addTrack(track, stream); });
        await conn.setRemoteDescription(new RTCSessionDescription(JSON.parse(sdpJson)));
        remoteDescApplied = true;
        await flushPendingIce();
        var answer = await conn.createAnswer();
        await conn.setLocalDescription(answer);
        send({ type: 'answer', sdp: JSON.stringify(answer) });
      } catch (err) {
        send({ type: 'error', message: (err && err.message) ? err.message : 'Gagal menerima audio VoIP.' });
      }
    },

    handleAnswer: async function(sdpJson) {
      try {
        if (!pc || remoteDescApplied) return;
        await pc.setRemoteDescription(new RTCSessionDescription(JSON.parse(sdpJson)));
        remoteDescApplied = true;
        await flushPendingIce();
      } catch (err) {
        send({ type: 'error', message: (err && err.message) ? err.message : 'Gagal menyambungkan audio VoIP.' });
      }
    },

    addIceCandidate: async function(candidateJson) {
      if (!pc || !remoteDescApplied) {
        pendingIce.push(candidateJson);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(JSON.parse(candidateJson)));
      } catch (e) {}
    },

    connectLiveKit: async function(url, token) {
      try {
        if (!window.LivekitClient || !window.LivekitClient.Room) {
          throw new Error('SDK LiveKit gagal dimuat. Periksa koneksi internet.');
        }
        send({ type: 'state', state: 'connecting' });
        var LK = window.LivekitClient;
        lkRoom = new LK.Room({ adaptiveStream: false, dynacast: false });
        lkRoom.on(LK.RoomEvent.TrackSubscribed, function(track) {
          if (track && track.kind === 'audio') {
            var el = track.attach();
            el.autoplay = true;
            el.playsInline = true;
            document.body.appendChild(el);
            el.play().catch(function() {});
            send({ type: 'state', state: 'connected' });
          }
        });
        lkRoom.on(LK.RoomEvent.TrackUnsubscribed, function(track) {
          if (track && track.detach) {
            track.detach().forEach(function(el) { el.remove(); });
          }
        });
        lkRoom.on(LK.RoomEvent.Connected, function() {
          send({ type: 'state', state: 'connected' });
        });
        lkRoom.on(LK.RoomEvent.Reconnecting, function() {
          send({ type: 'state', state: 'connecting' });
        });
        lkRoom.on(LK.RoomEvent.Disconnected, function() {
          send({ type: 'state', state: 'disconnected' });
        });
        await lkRoom.connect(url, token);
        await lkRoom.localParticipant.setMicrophoneEnabled(!muted);
      } catch (err) {
        send({ type: 'error', message: (err && err.message) ? err.message : 'Gagal terhubung ke LiveKit VoIP.' });
      }
    },

    setMuted: function(nextMuted) {
      muted = Boolean(nextMuted);
      if (localStream) {
        localStream.getAudioTracks().forEach(function(t) { t.enabled = !muted; });
      }
      if (lkRoom && lkRoom.localParticipant) {
        lkRoom.localParticipant.setMicrophoneEnabled(!muted).catch(function() {});
      }
    },

    hangup: function() {
      try {
        if (lkRoom) { lkRoom.disconnect(); lkRoom = null; }
        if (pc) { pc.close(); pc = null; }
        if (localStream) {
          localStream.getTracks().forEach(function(t) { t.stop(); });
          localStream = null;
        }
      } catch (e) {}
    }
  };

  send({ type: 'ready', mode: MODE });
})();
</script>
</body>
</html>`;
}
