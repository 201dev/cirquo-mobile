import { useCallback, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { getErrorMessage } from '@/lib/errors';
import { requestMicrophonePermission } from '@/lib/voip-audio';

export type VoipTargetRole = 'driver' | 'consumer' | 'merchant';

export function useStartVoipCall() {
  const { sessionToken } = useAuth();
  const toast = useToast();
  const startCall = useMutation(api.voipCalls.startCall);
  const [isStarting, setIsStarting] = useState(false);

  const startVoipCall = useCallback(
    async (orderId: Id<'orders'>, targetRole?: VoipTargetRole) => {
      if (!sessionToken || isStarting) return;
      setIsStarting(true);
      try {
        const micGranted = await requestMicrophonePermission();
        if (!micGranted) {
          toast.error(
            'Izin mikrofon ditolak. Aktifkan izin mikrofon agar panggilan VoIP dapat berjalan.',
          );
          return;
        }
        await startCall({
          orderId,
          targetRole,
          sessionToken,
        });
      } catch (error) {
        toast.error(
          getErrorMessage(error, 'Panggilan VoIP gagal dimulai. Coba lagi.'),
        );
      } finally {
        setIsStarting(false);
      }
    },
    [isStarting, sessionToken, startCall, toast],
  );

  return { startVoipCall, isStarting };
}
