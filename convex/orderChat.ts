import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { requireAuth } from './lib/guards';
import { createNotification } from './lib/notifications';

const MAX_MESSAGE_LENGTH = 500;
const MAX_MESSAGES_PER_ORDER = 100;

type ParticipantRole = 'consumer' | 'merchant' | 'driver';

type ParticipantContext = {
  user: Doc<'users'>;
  role: ParticipantRole;
  order: Doc<'orders'>;
  item: Doc<'surplusItems'>;
  merchant: Doc<'merchants'>;
  driverId: Id<'users'>;
};

async function requireOrderChatParticipant(
  ctx: QueryCtx | MutationCtx,
  orderId: Id<'orders'>,
  sessionToken: string | undefined,
): Promise<ParticipantContext> {
  const user = await requireAuth(ctx, sessionToken);
  const order = await ctx.db.get(orderId);
  if (!order) {
    throw new ConvexError({
      code: 'NOT_FOUND',
      message: 'Pesanan tidak ditemukan.',
    });
  }
  if (order.fulfillmentMode !== 'delivery' || !order.driverId) {
    throw new ConvexError({
      code: 'CHAT_UNAVAILABLE',
      message: 'Obrolan tersedia setelah driver mengambil pesanan pengantaran.',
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

  let role: ParticipantRole | null = null;
  if (user._id === order.userId) {
    role = 'consumer';
  } else if (user._id === order.driverId) {
    role = 'driver';
  } else if (user._id === merchant.ownerId) {
    role = 'merchant';
  }

  if (!role) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Anda tidak memiliki akses ke obrolan pesanan ini.',
    });
  }

  return {
    user,
    role,
    order,
    item,
    merchant,
    driverId: order.driverId,
  };
}

const chatMessageValidator = v.object({
  _id: v.id('orderMessages'),
  senderId: v.id('users'),
  senderRole: v.union(
    v.literal('consumer'),
    v.literal('merchant'),
    v.literal('driver'),
  ),
  senderName: v.string(),
  body: v.string(),
  createdAt: v.number(),
  isMine: v.boolean(),
});

export const listMessages = query({
  args: {
    orderId: v.id('orders'),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({
    canSend: v.boolean(),
    messages: v.array(chatMessageValidator),
  }),
  handler: async (ctx, args) => {
    const { user, order } = await requireOrderChatParticipant(
      ctx,
      args.orderId,
      args.sessionToken,
    );

    const rows = await ctx.db
      .query('orderMessages')
      .withIndex('by_order_and_created_at', (q) =>
        q.eq('orderId', args.orderId),
      )
      .order('asc')
      .take(MAX_MESSAGES_PER_ORDER);

    return {
      canSend: order.status === 'paid',
      messages: rows.map((row) => ({
        _id: row._id,
        senderId: row.senderId,
        senderRole: row.senderRole,
        senderName: row.senderName,
        body: row.body,
        createdAt: row.createdAt,
        isMine: row.senderId === user._id,
      })),
    };
  },
});

export const sendMessage = mutation({
  args: {
    orderId: v.id('orders'),
    body: v.string(),
    sessionToken: v.optional(v.string()),
  },
  returns: v.id('orderMessages'),
  handler: async (ctx, args) => {
    const { user, role, order, item, merchant, driverId } =
      await requireOrderChatParticipant(ctx, args.orderId, args.sessionToken);

    if (order.status !== 'paid') {
      throw new ConvexError({
        code: 'CHAT_CLOSED',
        message: 'Obrolan ditutup karena pesanan sudah selesai atau dibatalkan.',
      });
    }

    const trimmed = args.body.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_MESSAGE_LENGTH) {
      throw new ConvexError({
        code: 'VALIDATION_FAILED',
        message: `Pesan harus terdiri dari 1–${MAX_MESSAGE_LENGTH} karakter.`,
      });
    }

    const now = Date.now();
    const messageId = await ctx.db.insert('orderMessages', {
      orderId: order._id,
      senderId: user._id,
      senderRole: role,
      senderName: role === 'merchant' ? merchant.name : user.name,
      body: trimmed,
      createdAt: now,
    });

    const preview = trimmed.length > 80 ? `${trimmed.slice(0, 79)}…` : trimmed;
    if (role === 'driver') {
      await createNotification(ctx, {
        userId: order.userId,
        type: 'order_chat',
        title: `Pesan dari Driver · ${item.name}`,
        body: `${user.name}: ${preview}`,
        href: `/orders/${order._id}`,
      });
      if (order.deliveryStatus === 'assigned') {
        await createNotification(ctx, {
          userId: merchant.ownerId,
          type: 'order_chat',
          title: `Pesan dari Driver · ${item.name}`,
          body: `${user.name}: ${preview}`,
          href: '/merchant/pickup',
        });
      }
    } else {
      const senderLabel = role === 'merchant' ? merchant.name : user.name;
      await createNotification(ctx, {
        userId: driverId,
        type: 'order_chat',
        title: `Pesan baru · ${item.name}`,
        body: `${senderLabel}: ${preview}`,
        href: '/driver/active',
      });
    }

    return messageId;
  },
});
