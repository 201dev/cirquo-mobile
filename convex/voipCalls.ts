/// <reference types="node" />
import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  action,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import { requireAuth } from './lib/guards';
import { createNotification } from './lib/notifications';
import {
  createLiveKitAccessToken,
  isLiveKitConfigured,
  LIVEKIT_API_KEY_PLACEHOLDER,
  LIVEKIT_API_SECRET_PLACEHOLDER,
  LIVEKIT_URL_PLACEHOLDER,
} from '../src/lib/livekit-token';

const RING_TIMEOUT_MS = 60_000;
const MAX_SDP_LENGTH = 32_768;
const MAX_ICE_CANDIDATES = 60;
const MAX_ICE_LENGTH = 2_048;

const participantRoleValidator = v.union(
  v.literal('consumer'),
  v.literal('merchant'),
  v.literal('driver'),
);

const callProviderValidator = v.union(
  v.literal('livekit'),
  v.literal('webrtc_p2p'),
);

const callStatusValidator = v.union(
  v.literal('ringing'),
  v.literal('connected'),
  v.literal('ended'),
  v.literal('declined'),
  v.literal('missed'),
);

type ParticipantRole = 'consumer' | 'merchant' | 'driver';

async function requireCallParticipant(
  ctx: QueryCtx | MutationCtx,
  callId: Id<'orderCalls'>,
  sessionToken: string | undefined,
): Promise<{ user: Doc<'users'>; call: Doc<'orderCalls'>; isCaller: boolean }> {
  const user = await requireAuth(ctx, sessionToken);
  const call = await ctx.db.get(callId);
  if (!call) {
    throw new ConvexError({
      code: 'NOT_FOUND',
      message: 'Panggilan tidak ditemukan.',
    });
  }
  const isCaller = call.callerId === user._id;
  const isCallee = call.calleeId === user._id;
  if (!isCaller && !isCallee) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Anda tidak memiliki akses ke panggilan ini.',
    });
  }
  return { user, call, isCaller };
}

function isCallStaleRinging(call: Doc<'orderCalls'>, now: number): boolean {
  return call.status === 'ringing' && now - call.createdAt > RING_TIMEOUT_MS;
}

async function findActiveCallForUser(
  ctx: QueryCtx | MutationCtx,
  userId: Id<'users'>,
  now: number,
): Promise<Doc<'orderCalls'> | null> {
  const [
    calleeConnected,
    callerConnected,
    calleeRinging,
    callerRinging,
  ] = await Promise.all([
    ctx.db
      .query('orderCalls')
      .withIndex('by_callee_and_status', (q) =>
        q.eq('calleeId', userId).eq('status', 'connected'),
      )
      .first(),
    ctx.db
      .query('orderCalls')
      .withIndex('by_caller_and_status', (q) =>
        q.eq('callerId', userId).eq('status', 'connected'),
      )
      .first(),
    ctx.db
      .query('orderCalls')
      .withIndex('by_callee_and_status', (q) =>
        q.eq('calleeId', userId).eq('status', 'ringing'),
      )
      .first(),
    ctx.db
      .query('orderCalls')
      .withIndex('by_caller_and_status', (q) =>
        q.eq('callerId', userId).eq('status', 'ringing'),
      )
      .first(),
  ]);

  if (calleeConnected) return calleeConnected;
  if (callerConnected) return callerConnected;
  if (calleeRinging && !isCallStaleRinging(calleeRinging, now)) {
    return calleeRinging;
  }
  if (callerRinging && !isCallStaleRinging(callerRinging, now)) {
    return callerRinging;
  }
  return null;
}

async function expireStaleRingingForUser(
  ctx: MutationCtx,
  userId: Id<'users'>,
  now: number,
) {
  const [calleeRinging, callerRinging] = await Promise.all([
    ctx.db
      .query('orderCalls')
      .withIndex('by_callee_and_status', (q) =>
        q.eq('calleeId', userId).eq('status', 'ringing'),
      )
      .take(10),
    ctx.db
      .query('orderCalls')
      .withIndex('by_caller_and_status', (q) =>
        q.eq('callerId', userId).eq('status', 'ringing'),
      )
      .take(10),
  ]);

  for (const call of [...calleeRinging, ...callerRinging]) {
    if (isCallStaleRinging(call, now)) {
      await ctx.db.patch(call._id, {
        status: 'missed',
        endedAt: now,
      });
    }
  }
}

export const startCall = mutation({
  args: {
    orderId: v.id('orders'),
    targetRole: v.optional(participantRoleValidator),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({
    callId: v.id('orderCalls'),
    provider: callProviderValidator,
  }),
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx, args.sessionToken);
    const order = await ctx.db.get(args.orderId);
    if (!order) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Pesanan tidak ditemukan.',
      });
    }
    if (order.status !== 'paid') {
      throw new ConvexError({
        code: 'CALL_CLOSED',
        message: 'Panggilan VoIP hanya tersedia untuk pesanan aktif.',
      });
    }
    if (order.fulfillmentMode !== 'delivery' || !order.driverId) {
      throw new ConvexError({
        code: 'CALL_UNAVAILABLE',
        message: 'Panggilan VoIP tersedia setelah driver mengambil pesanan.',
      });
    }

    const item = await ctx.db.get(order.surplusItemId);
    const merchant = item ? await ctx.db.get(item.merchantId) : null;
    if (!item || !merchant) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Data pesanan tidak lengkap.',
      });
    }

    let callerRole: ParticipantRole | null = null;
    let callerName = user.name;
    let calleeId: Id<'users'>;
    let calleeRole: ParticipantRole;
    let calleeName: string;

    if (user._id === order.userId) {
      callerRole = 'consumer';
      const driverUser = await ctx.db.get(order.driverId);
      if (!driverUser) {
        throw new ConvexError({
          code: 'NOT_FOUND',
          message: 'Data driver tidak ditemukan.',
        });
      }
      calleeId = driverUser._id;
      calleeRole = 'driver';
      calleeName = driverUser.name;
    } else if (user._id === merchant.ownerId) {
      callerRole = 'merchant';
      callerName = merchant.name;
      const driverUser = await ctx.db.get(order.driverId);
      if (!driverUser) {
        throw new ConvexError({
          code: 'NOT_FOUND',
          message: 'Data driver tidak ditemukan.',
        });
      }
      calleeId = driverUser._id;
      calleeRole = 'driver';
      calleeName = driverUser.name;
    } else if (user._id === order.driverId) {
      callerRole = 'driver';
      if (args.targetRole === 'merchant') {
        calleeId = merchant.ownerId;
        calleeRole = 'merchant';
        calleeName = merchant.name;
      } else {
        const consumerUser = await ctx.db.get(order.userId);
        if (!consumerUser) {
          throw new ConvexError({
            code: 'NOT_FOUND',
            message: 'Data konsumen tidak ditemukan.',
          });
        }
        calleeId = consumerUser._id;
        calleeRole = 'consumer';
        calleeName = consumerUser.name;
      }
    } else {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Anda tidak memiliki akses untuk menelepon pada pesanan ini.',
      });
    }

    const now = Date.now();
    await Promise.all([
      expireStaleRingingForUser(ctx, user._id, now),
      expireStaleRingingForUser(ctx, calleeId, now),
    ]);

    const existingCallerCall = await findActiveCallForUser(ctx, user._id, now);
    if (existingCallerCall) {
      if (
        existingCallerCall.orderId === order._id &&
        (existingCallerCall.calleeId === calleeId ||
          existingCallerCall.callerId === calleeId)
      ) {
        return {
          callId: existingCallerCall._id,
          provider: existingCallerCall.provider,
        };
      }
      throw new ConvexError({
        code: 'CALL_BUSY',
        message: 'Akhiri panggilan aktifmu sebelum memulai panggilan baru.',
      });
    }

    const existingCalleeCall = await findActiveCallForUser(ctx, calleeId, now);
    if (existingCalleeCall) {
      throw new ConvexError({
        code: 'CALLEE_BUSY',
        message: `${calleeName} sedang dalam panggilan lain. Coba sebentar lagi.`,
      });
    }

    const provider: 'livekit' | 'webrtc_p2p' = isLiveKitConfigured(
      process.env.LIVEKIT_URL ?? LIVEKIT_URL_PLACEHOLDER,
      process.env.LIVEKIT_API_KEY ?? LIVEKIT_API_KEY_PLACEHOLDER,
      process.env.LIVEKIT_API_SECRET ?? LIVEKIT_API_SECRET_PLACEHOLDER,
    )
      ? 'livekit'
      : 'webrtc_p2p';

    const roomName = `cirquo-order-${order._id}-${now}`;
    const callId = await ctx.db.insert('orderCalls', {
      orderId: order._id,
      callerId: user._id,
      callerRole,
      callerName,
      calleeId,
      calleeRole,
      calleeName,
      provider,
      roomName,
      status: 'ringing',
      callerIceCandidates: [],
      calleeIceCandidates: [],
      createdAt: now,
    });

    const href =
      calleeRole === 'driver'
        ? '/driver/active'
        : calleeRole === 'merchant'
          ? '/merchant/pickup'
          : `/orders/${order._id}`;

    await createNotification(ctx, {
      userId: calleeId,
      type: 'voip_call',
      title: `Panggilan VoIP dari ${callerName}`,
      body: `Membahas pesanan ${item.name}. Buka aplikasi untuk menerima panggilan.`,
      href,
    });

    return { callId, provider };
  },
});

export const getMyActiveCall = query({
  args: { sessionToken: v.optional(v.string()) },
  returns: v.union(
    v.null(),
    v.object({
      _id: v.id('orderCalls'),
      orderId: v.id('orders'),
      itemName: v.string(),
      provider: callProviderValidator,
      roomName: v.string(),
      status: callStatusValidator,
      isCaller: v.boolean(),
      counterpartyName: v.string(),
      counterpartyRole: participantRoleValidator,
      counterpartyPhone: v.optional(v.string()),
      offerSdp: v.optional(v.string()),
      answerSdp: v.optional(v.string()),
      callerIceCandidates: v.array(v.string()),
      calleeIceCandidates: v.array(v.string()),
      createdAt: v.number(),
      answeredAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, args) => {
    const user = await requireAuth(ctx, args.sessionToken);
    const now = Date.now();
    const call = await findActiveCallForUser(ctx, user._id, now);
    if (!call) return null;

    const isCaller = call.callerId === user._id;
    const counterpartyId = isCaller ? call.calleeId : call.callerId;
    const counterpartyRole = isCaller ? call.calleeRole : call.callerRole;
    const counterpartyName = isCaller ? call.calleeName : call.callerName;

    const [order, counterpartyUser] = await Promise.all([
      ctx.db.get(call.orderId),
      ctx.db.get(counterpartyId),
    ]);
    const item = order ? await ctx.db.get(order.surplusItemId) : null;
    const merchant =
      counterpartyRole === 'merchant' && item
        ? await ctx.db.get(item.merchantId)
        : null;

    return {
      _id: call._id,
      orderId: call.orderId,
      itemName: item?.name ?? 'Rescue Item',
      provider: call.provider,
      roomName: call.roomName,
      status: call.status,
      isCaller,
      counterpartyName,
      counterpartyRole,
      counterpartyPhone: merchant?.phone ?? counterpartyUser?.phone,
      offerSdp: call.offerSdp,
      answerSdp: call.answerSdp,
      callerIceCandidates: call.callerIceCandidates ?? [],
      calleeIceCandidates: call.calleeIceCandidates ?? [],
      createdAt: call.createdAt,
      answeredAt: call.answeredAt,
    };
  },
});

export const answerCall = mutation({
  args: {
    callId: v.id('orderCalls'),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({ status: v.literal('connected') }),
  handler: async (ctx, args) => {
    const { call, isCaller } = await requireCallParticipant(
      ctx,
      args.callId,
      args.sessionToken,
    );
    if (isCaller) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Hanya penerima yang dapat menerima panggilan.',
      });
    }
    if (call.status === 'connected') {
      return { status: 'connected' as const };
    }
    if (call.status !== 'ringing') {
      throw new ConvexError({
        code: 'CALL_ENDED',
        message: 'Panggilan sudah berakhir.',
      });
    }

    await ctx.db.patch(call._id, {
      status: 'connected',
      answeredAt: Date.now(),
    });
    return { status: 'connected' as const };
  },
});

export const declineCall = mutation({
  args: {
    callId: v.id('orderCalls'),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({ status: v.literal('declined') }),
  handler: async (ctx, args) => {
    const { user, call, isCaller } = await requireCallParticipant(
      ctx,
      args.callId,
      args.sessionToken,
    );
    if (isCaller) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Gunakan akhiri panggilan untuk membatalkan panggilan keluar.',
      });
    }
    if (call.status === 'ringing') {
      await ctx.db.patch(call._id, {
        status: 'declined',
        endedAt: Date.now(),
        endedBy: user._id,
      });
    }
    return { status: 'declined' as const };
  },
});

export const endCall = mutation({
  args: {
    callId: v.id('orderCalls'),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({ status: v.literal('ended') }),
  handler: async (ctx, args) => {
    const { user, call } = await requireCallParticipant(
      ctx,
      args.callId,
      args.sessionToken,
    );
    if (call.status === 'ringing' || call.status === 'connected') {
      await ctx.db.patch(call._id, {
        status: 'ended',
        endedAt: Date.now(),
        endedBy: user._id,
      });
    }
    return { status: 'ended' as const };
  },
});

export const submitSignal = mutation({
  args: {
    callId: v.id('orderCalls'),
    offerSdp: v.optional(v.string()),
    answerSdp: v.optional(v.string()),
    iceCandidate: v.optional(v.string()),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({ ok: v.literal(true) }),
  handler: async (ctx, args) => {
    const { call, isCaller } = await requireCallParticipant(
      ctx,
      args.callId,
      args.sessionToken,
    );
    if (call.provider !== 'webrtc_p2p') {
      return { ok: true as const };
    }
    if (call.status !== 'ringing' && call.status !== 'connected') {
      return { ok: true as const };
    }

    const patch: Partial<Doc<'orderCalls'>> = {};

    if (args.offerSdp !== undefined) {
      if (!isCaller) {
        throw new ConvexError({
          code: 'FORBIDDEN',
          message: 'Hanya penelepon yang dapat mengirim offer SDP.',
        });
      }
      if (args.offerSdp.length > MAX_SDP_LENGTH) {
        throw new ConvexError({
          code: 'VALIDATION_FAILED',
          message: 'Offer SDP terlalu besar.',
        });
      }
      patch.offerSdp = args.offerSdp;
    }

    if (args.answerSdp !== undefined) {
      if (isCaller) {
        throw new ConvexError({
          code: 'FORBIDDEN',
          message: 'Hanya penerima yang dapat mengirim answer SDP.',
        });
      }
      if (args.answerSdp.length > MAX_SDP_LENGTH) {
        throw new ConvexError({
          code: 'VALIDATION_FAILED',
          message: 'Answer SDP terlalu besar.',
        });
      }
      patch.answerSdp = args.answerSdp;
    }

    if (args.iceCandidate !== undefined) {
      if (args.iceCandidate.length > MAX_ICE_LENGTH) {
        throw new ConvexError({
          code: 'VALIDATION_FAILED',
          message: 'ICE candidate tidak valid.',
        });
      }
      if (isCaller) {
        const list = call.callerIceCandidates ?? [];
        if (list.length < MAX_ICE_CANDIDATES && !list.includes(args.iceCandidate)) {
          patch.callerIceCandidates = [...list, args.iceCandidate];
        }
      } else {
        const list = call.calleeIceCandidates ?? [];
        if (list.length < MAX_ICE_CANDIDATES && !list.includes(args.iceCandidate)) {
          patch.calleeIceCandidates = [...list, args.iceCandidate];
        }
      }
    }

    if (Object.keys(patch).length > 0) {
      await ctx.db.patch(call._id, patch);
    }

    return { ok: true as const };
  },
});

type LiveKitCallAuth = {
  roomName: string;
  identity: string;
  name: string;
};

export const getCallForLiveKitToken = internalQuery({
  args: {
    callId: v.id('orderCalls'),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({
    roomName: v.string(),
    identity: v.string(),
    name: v.string(),
  }),
  handler: async (ctx, args): Promise<LiveKitCallAuth> => {
    const { user, call, isCaller } = await requireCallParticipant(
      ctx,
      args.callId,
      args.sessionToken,
    );
    if (call.status !== 'ringing' && call.status !== 'connected') {
      throw new ConvexError({
        code: 'CALL_ENDED',
        message: 'Panggilan sudah berakhir.',
      });
    }
    if (call.provider !== 'livekit') {
      throw new ConvexError({
        code: 'INVALID_PROVIDER',
        message: 'Panggilan ini menggunakan mode WebRTC P2P.',
      });
    }
    return {
      roomName: call.roomName,
      identity: `${isCaller ? call.callerRole : call.calleeRole}-${user._id}`,
      name: isCaller ? call.callerName : call.calleeName,
    };
  },
});

export type LiveKitConnectionResult = {
  url: string;
  token: string;
  roomName: string;
};

export const getLiveKitConnection = action({
  args: {
    callId: v.id('orderCalls'),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({
    url: v.string(),
    token: v.string(),
    roomName: v.string(),
  }),
  handler: async (ctx, args): Promise<LiveKitConnectionResult> => {
    const url = (process.env.LIVEKIT_URL ?? LIVEKIT_URL_PLACEHOLDER).trim();
    const apiKey = (
      process.env.LIVEKIT_API_KEY ?? LIVEKIT_API_KEY_PLACEHOLDER
    ).trim();
    const apiSecret = (
      process.env.LIVEKIT_API_SECRET ?? LIVEKIT_API_SECRET_PLACEHOLDER
    ).trim();

    if (!isLiveKitConfigured(url, apiKey, apiSecret)) {
      throw new ConvexError({
        code: 'LIVEKIT_NOT_CONFIGURED',
        message: 'LiveKit Cloud belum dikonfigurasi di Convex Environment Variables.',
      });
    }

    const auth: LiveKitCallAuth = await ctx.runQuery(
      internal.voipCalls.getCallForLiveKitToken,
      {
        callId: args.callId,
        sessionToken: args.sessionToken,
      },
    );

    const token = await createLiveKitAccessToken({
      apiKey,
      apiSecret,
      identity: auth.identity,
      name: auth.name,
      roomName: auth.roomName,
      ttlSeconds: 15 * 60,
    });

    return {
      url,
      token,
      roomName: auth.roomName,
    };
  },
});
