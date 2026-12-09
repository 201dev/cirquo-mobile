import { v, ConvexError } from 'convex/values'
import { internalMutation, mutation, query } from './_generated/server'
import type { Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { fulfillmentMode } from './schema'
import { requireRole, requireVerifiedMerchant } from './lib/guards'
import { recordLedgerEvent } from './lib/ledger'
import { internal } from './_generated/api'
import { createNotification } from './lib/notifications'
import {
  BASE_DELIVERY_FEE_IDR,
  calculateDeliveryFeeIdr,
} from '../src/lib/delivery-routing'
import { calculateHaversineDistanceMeters } from '../src/lib/geo'

const PAYMENT_HOLD_MS = 15 * 60 * 1000
const PICKUP_CODE_PATTERN = /^\d{6}$/

function generatePickupCode() {
  const value = new Uint32Array(1)
  crypto.getRandomValues(value)
  return (value[0] % 1_000_000).toString().padStart(6, '0')
}

function failPickup(code: string, message: string): never {
  throw new ConvexError({ code, message })
}

async function getPickupContext(ctx: MutationCtx, orderId: Id<'orders'>) {
  const order = await ctx.db.get(orderId)
  if (!order) failPickup('NOT_FOUND', 'Pesanan tidak ditemukan.')

  const item = await ctx.db.get(order.surplusItemId)
  if (!item) failPickup('NOT_FOUND', 'Rescue Item tidak ditemukan.')

  return { order, item }
}

async function completePickup(
  ctx: MutationCtx,
  args: {
    orderId: Id<'orders'>
    pickupCode: string
    actorId: Id<'users'>
    actorRole: 'merchant' | 'admin'
    bypassPickupWindow?: boolean
    overrideReason?: string
  },
) {
  const { order, item } = await getPickupContext(ctx, args.orderId)
  if (order.status !== 'paid') {
    failPickup('INVALID_TRANSITION', 'Hanya pesanan yang sudah dibayar dapat dikonfirmasi.')
  }
  if (!PICKUP_CODE_PATTERN.test(args.pickupCode) || args.pickupCode !== order.pickupCode) {
    failPickup('INVALID_PICKUP_CODE', 'Kode pickup tidak cocok.')
  }

  const now = Date.now()
  if (!args.bypassPickupWindow && (now < item.pickupStartAt || now > item.pickupEndAt)) {
    failPickup('PICKUP_WINDOW_CLOSED', 'Pickup harus dikonfirmasi di dalam waktu pickup.')
  }

  const hasOpenSibling = item.remainingQuantity === 0 && (
    await ctx.db
      .query('orders')
      .withIndex('by_item', (q) => q.eq('surplusItemId', item._id))
      .collect()
  ).some(
    (sibling) =>
      sibling._id !== order._id &&
      (sibling.status === 'reserved' || sibling.status === 'paid'),
  )

  await ctx.db.patch(order._id, { status: 'picked_up', pickedUpAt: now })
  const ledgerEventId = await recordLedgerEvent(ctx, {
    surplusItemId: item._id,
    orderId: order._id,
    eventType: 'RESCUED',
    weightDeltaGrams: -order.rescuedWeightGrams,
    actorId: args.actorId,
    actorRole: args.actorRole,
    metadata: {
      quantity: order.quantity,
      totalPrice: order.totalPrice,
      originalPriceSnapshot: order.originalPriceSnapshot,
      adminOverride: Boolean(args.overrideReason),
      ...(args.overrideReason ? { overrideReason: args.overrideReason } : {}),
    },
  })

  if (item.remainingQuantity === 0 && !hasOpenSibling && item.status !== 'closed') {
    await ctx.db.patch(item._id, { status: 'closed' })
  }

  return {
    orderId: order._id,
    pickedUpAt: now,
    rescuedWeightGrams: order.rescuedWeightGrams,
    ledgerEventId,
  }
}

export const reserve = mutation({
  args: {
    surplusItemId: v.id('surplusItems'),
    quantity: v.number(),
    fulfillmentMode: v.optional(fulfillmentMode),
    deliveryAddress: v.optional(v.string()),
    deliveryLatitude: v.optional(v.number()),
    deliveryLongitude: v.optional(v.number()),
    idempotencyKey: v.optional(v.string()),
    sessionToken: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const user = await requireRole(ctx, args.sessionToken, ['consumer'])
    const now = Date.now()
    const mode = args.fulfillmentMode ?? 'pickup'

    if (args.quantity <= 0 || !Number.isInteger(args.quantity)) {
      throw new ConvexError('Kuantitas tidak valid')
    }

    let deliveryAddress: string | undefined
    let deliveryLatitude: number | undefined
    let deliveryLongitude: number | undefined

    if (mode === 'delivery') {
      const trimmedAddress = args.deliveryAddress?.trim() ?? ''
      if (trimmedAddress.length < 2 || trimmedAddress.length > 250) {
        throw new ConvexError('Alamat pengantaran wajib diisi (2–250 karakter).')
      }
      if (
        args.deliveryLatitude === undefined ||
        args.deliveryLongitude === undefined ||
        !Number.isFinite(args.deliveryLatitude) ||
        !Number.isFinite(args.deliveryLongitude) ||
        args.deliveryLatitude < -90 ||
        args.deliveryLatitude > 90 ||
        args.deliveryLongitude < -180 ||
        args.deliveryLongitude > 180
      ) {
        throw new ConvexError('Koordinat GPS pengantaran tidak valid.')
      }
      deliveryAddress = trimmedAddress
      deliveryLatitude = args.deliveryLatitude
      deliveryLongitude = args.deliveryLongitude
    }

    if (args.idempotencyKey) {
      const existing = await ctx.db
        .query('orders')
        .withIndex('by_user_idempotency_key', (q) =>
          q.eq('userId', user._id).eq('idempotencyKey', args.idempotencyKey),
        )
        .unique()
      if (existing) {
        if (
          existing.surplusItemId !== args.surplusItemId ||
          existing.quantity !== args.quantity
        ) {
          throw new ConvexError('IDEMPOTENCY_CONFLICT')
        }
        return existing._id
      }
    }

    const openOrders = await Promise.all(
      (['reserved', 'paid'] as const).map((status) =>
        ctx.db
          .query('orders')
          .withIndex('by_user_item_status', (q) =>
            q
              .eq('userId', user._id)
              .eq('surplusItemId', args.surplusItemId)
              .eq('status', status),
          )
          .first(),
      ),
    )
    if (openOrders.some(Boolean)) throw new ConvexError('ALREADY_RESERVED')

    const item = await ctx.db.get(args.surplusItemId)
    if (!item) throw new ConvexError('NOT_FOUND')
    if (item.status !== 'active') throw new ConvexError('Item tidak tersedia')
    if (item.processingOnly) throw new ConvexError('Item tidak tersedia untuk dibeli')
    if (item.remainingQuantity < args.quantity) throw new ConvexError('Kuantitas tidak mencukupi')
    if (item.pickupEndAt <= now) throw new ConvexError('Waktu pickup sudah habis')

    const merchant = await ctx.db.get(item.merchantId)
    if (!merchant || merchant.verificationStatus !== 'verified') {
      throw new ConvexError('Merchant tidak terverifikasi')
    }

    const foodSubtotal = item.currentPrice * args.quantity
    let deliveryFeeIdr = 0
    if (mode === 'delivery') {
      if (
        merchant.latitude !== undefined &&
        merchant.longitude !== undefined &&
        deliveryLatitude !== undefined &&
        deliveryLongitude !== undefined
      ) {
        const distMeters = calculateHaversineDistanceMeters(
          merchant.latitude,
          merchant.longitude,
          deliveryLatitude,
          deliveryLongitude,
        )
        deliveryFeeIdr = calculateDeliveryFeeIdr(distMeters)
      } else {
        deliveryFeeIdr = BASE_DELIVERY_FEE_IDR
      }
    }
    const totalPrice = foodSubtotal + deliveryFeeIdr
    const originalPriceSnapshot = item.originalPrice
    const rescuedWeightGrams = item.weightPerItemGrams * args.quantity
    
    const remainingQuantity = item.remainingQuantity - args.quantity
    const paymentHoldExpiresAt = now + PAYMENT_HOLD_MS
    const pickupCode = generatePickupCode()

    await ctx.db.patch(item._id, {
      remainingQuantity,
      status: remainingQuantity === 0 ? 'sold_out' : 'active',
    })

    const orderId = await ctx.db.insert('orders', {
      userId: user._id,
      surplusItemId: item._id,
      quantity: args.quantity,
      totalPrice,
      originalPriceSnapshot,
      rescuedWeightGrams,
      pickupCode,
      status: 'reserved',
      fulfillmentMode: mode,
      deliveryFeeIdr,
      deliveryAddress,
      deliveryLatitude,
      deliveryLongitude,
      paymentHoldExpiresAt,
      idempotencyKey: args.idempotencyKey,
      createdAt: now,
    })

    await recordLedgerEvent(ctx, {
      surplusItemId: item._id,
      orderId,
      eventType: 'RESERVED',
      weightDeltaGrams: 0,
      actorId: user._id,
      actorRole: 'consumer',
    })

    await Promise.all([
      createNotification(ctx, {
        userId: user._id, type: 'reservation_confirmed', title: 'Reservasi berhasil',
        body: `${item.name} sudah direservasi. Selesaikan pembayaran sebelum batas waktu.`, href: `/orders/${orderId}`,
      }),
      createNotification(ctx, {
        userId: merchant.ownerId, type: 'merchant_reservation', title: 'Reservasi baru',
        body: `${args.quantity} porsi ${item.name} baru saja direservasi.`, href: '/merchant/pickup',
      }),
      createNotification(ctx, {
        userId: user._id, type: 'pickup_reminder', title: 'Pengingat pickup',
        body: `Waktu pickup ${item.name} segera dimulai. Buka pesanan untuk melihat detail.`, href: `/orders/${orderId}`,
        visibleAt: Math.max(now, item.pickupStartAt - 60 * 60 * 1_000),
      }),
    ])

    await ctx.scheduler.runAt(paymentHoldExpiresAt, internal.orders.expireHold, { orderId })

    return orderId
  }
})

export const expireHold = internalMutation({
  args: { orderId: v.id('orders') },
  handler: async (ctx, args) => {
    const order = await ctx.db.get(args.orderId)
    if (!order) return
    if (order.status !== 'reserved') return
    const paymentHoldExpiresAt = order.paymentHoldExpiresAt ?? order.createdAt + PAYMENT_HOLD_MS
    if (paymentHoldExpiresAt > Date.now()) return

    const item = await ctx.db.get(order.surplusItemId)
    if (!item) return
    // M4 only moves items to recovery after all reserved holds were released.
    // Keep a stale M3 timer from reviving an already-recovered item.
    if (item.status === 'recovery_pending') return

    await ctx.db.patch(order._id, {
      status: 'expired'
    })

    await ctx.db.patch(item._id, {
      remainingQuantity: item.remainingQuantity + order.quantity,
      status: 'active',
    })

    await recordLedgerEvent(ctx, {
      surplusItemId: item._id,
      orderId: order._id,
      eventType: 'CANCELLED',
      weightDeltaGrams: 0,
      metadata: { reason: 'PAYMENT_HOLD_EXPIRED' },
    })
  }
})

export const cancelReservation = mutation({
  args: { orderId: v.id('orders'), sessionToken: v.optional(v.string()) },
  returns: v.object({ status: v.literal('cancelled') }),
  handler: async (ctx, args) => {
    const user = await requireRole(ctx, args.sessionToken, ['consumer'])
    const order = await ctx.db.get(args.orderId)
    if (!order || order.userId !== user._id) throw new ConvexError('NOT_FOUND')
    if (order.status !== 'reserved') throw new ConvexError('CANCEL_WINDOW_CLOSED')
    const item = await ctx.db.get(order.surplusItemId)
    if (!item) throw new ConvexError('NOT_FOUND')
    const holdExpiresAt = order.paymentHoldExpiresAt ?? order.createdAt + PAYMENT_HOLD_MS
    if (holdExpiresAt <= Date.now()) throw new ConvexError('CANCEL_WINDOW_CLOSED')

    await ctx.db.patch(order._id, { status: 'cancelled' })
    await ctx.db.patch(item._id, {
      remainingQuantity: item.remainingQuantity + order.quantity,
      status: 'active',
    })
    await recordLedgerEvent(ctx, {
      surplusItemId: item._id,
      orderId: order._id,
      eventType: 'CANCELLED',
      weightDeltaGrams: 0,
      actorId: user._id,
      actorRole: 'consumer',
      metadata: { reason: 'CONSUMER_CANCELLED' },
    })
    return { status: 'cancelled' as const }
  },
})

export const listMine = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireRole(ctx, args.sessionToken, ['consumer'])
    const orders = await ctx.db
      .query('orders')
      .withIndex('by_user', (q) => q.eq('userId', user._id))
      .order('desc')
      .collect()

    const enriched = await Promise.all(
      orders.map(async (order) => {
        const item = await ctx.db.get(order.surplusItemId)
        if (!item) return null

        const merchant = await ctx.db.get(item.merchantId)
        if (!merchant) return null
        const resolvedImageUrl = item.imageStorageId
          ? ((await ctx.storage.getUrl(item.imageStorageId)) ?? item.imageUrl)
          : item.imageUrl
        const payment = order.status === 'expired'
          ? await ctx.db
            .query('payments')
            .withIndex('by_order', (q) => q.eq('orderId', order._id))
            .first()
          : null

        // Timestamps stay raw epoch ms UTC; WIB is applied by the client at
        // render time. Formatting here would use the UTC server clock.
        return {
          _id: order._id,
          itemName: item.name,
          merchantName: merchant.name,
          totalPrice: order.totalPrice,
          status: order.status,
          quantity: order.quantity,
          rescuedWeightGrams: order.rescuedWeightGrams,
          materialType: item.materialType,
          imageUrl: resolvedImageUrl,
          pickupStartAt: item.pickupStartAt,
          pickupEndAt: item.pickupEndAt,
          paymentHoldExpiresAt: order.paymentHoldExpiresAt,
          createdAt: order.createdAt,
          pickedUpAt: order.pickedUpAt,
          fulfillmentMode: order.fulfillmentMode ?? 'pickup',
          deliveryFeeIdr: order.deliveryFeeIdr ?? 0,
          deliveryStatus: order.deliveryStatus,
          deliveryAddress: order.deliveryAddress,
          deliveredAt: order.deliveredAt,
          refundStatus: payment?.refundStatus,
          // Explicitly NOT returning pickupCode here
        }
      })
    )

    return enriched.filter((o): o is NonNullable<typeof o> => o !== null)
  }
})

export const listForMerchant = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireRole(ctx, args.sessionToken, ['merchant'])
    const merchant = await requireVerifiedMerchant(ctx, user)
    const items = await ctx.db
      .query('surplusItems')
      .withIndex('by_merchant', (q) => q.eq('merchantId', merchant._id))
      .collect()

    // ponytail: one indexed lookup per Rescue Item keeps the M4 counter queue simple.
    // Add an order.merchantId snapshot plus by_merchant_status before pagination is needed.
    return (await Promise.all(items.map(async (item) => {
      const paidOrders = await ctx.db
        .query('orders')
        .withIndex('by_item_status', (q) =>
          q.eq('surplusItemId', item._id).eq('status', 'paid'),
        )
        .collect()

      return Promise.all(paidOrders.map(async (order) => {
        const [consumer, driver] = await Promise.all([
          ctx.db.get(order.userId),
          order.driverId ? ctx.db.get(order.driverId) : Promise.resolve(null),
        ])
        return {
          _id: order._id,
          consumerName: consumer?.name ?? 'Konsumen',
          itemName: item.name,
          quantity: order.quantity,
          totalPrice: order.totalPrice,
          rescuedWeightGrams: order.rescuedWeightGrams,
          pickupStartAt: item.pickupStartAt,
          pickupEndAt: item.pickupEndAt,
          createdAt: order.createdAt,
          fulfillmentMode: order.fulfillmentMode ?? 'pickup',
          deliveryFeeIdr: order.deliveryFeeIdr ?? 0,
          deliveryStatus: order.deliveryStatus,
          driverId: order.driverId,
          driverName: driver?.name,
          driverPhone: driver?.phone,
          // pickupCode is intentionally never projected to Merchant clients.
        }
      }))
    }))).flat()
  },
})

export const confirmPickup = mutation({
  args: {
    orderId: v.id('orders'),
    pickupCode: v.string(),
    sessionToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireRole(ctx, args.sessionToken, ['merchant'])
    const merchant = await requireVerifiedMerchant(ctx, user)
    const { order, item } = await getPickupContext(ctx, args.orderId)
    if (item.merchantId !== merchant._id) {
      failPickup('FORBIDDEN', 'Pesanan ini bukan milik Merchant Anda.')
    }
    if (order.fulfillmentMode === 'delivery') {
      failPickup(
        'DELIVERY_ORDER',
        'Pesanan ini diantar oleh Driver. Penyelesaian dilakukan saat pesanan tiba di konsumen.',
      )
    }

    return completePickup(ctx, {
      orderId: args.orderId,
      pickupCode: args.pickupCode,
      actorId: user._id,
      actorRole: 'merchant',
    })
  },
})

export const adminOverridePickup = mutation({
  args: {
    orderId: v.id('orders'),
    pickupCode: v.string(),
    reason: v.string(),
    sessionToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireRole(ctx, args.sessionToken, ['admin'])
    const reason = args.reason.trim()
    if (reason.length < 2 || reason.length > 500) {
      failPickup('VALIDATION_FAILED', 'Alasan override harus 2-500 karakter.')
    }

    return completePickup(ctx, {
      orderId: args.orderId,
      pickupCode: args.pickupCode,
      actorId: user._id,
      actorRole: 'admin',
      bypassPickupWindow: true,
      overrideReason: reason,
    })
  },
})

export const get = query({
  args: { 
    orderId: v.id('orders'),
    sessionToken: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const user = await requireRole(ctx, args.sessionToken, ['consumer'])
    
    const order = await ctx.db.get(args.orderId)
    if (!order) return null
    if (order.userId !== user._id) return null

    const item = await ctx.db.get(order.surplusItemId)
    if (!item) return null

    const merchant = await ctx.db.get(item.merchantId)
    if (!merchant) return null
    const resolvedImageUrl = item.imageStorageId
      ? ((await ctx.storage.getUrl(item.imageStorageId)) ?? item.imageUrl)
      : item.imageUrl
    const payment = order.status === 'expired'
      ? await ctx.db
        .query('payments')
        .withIndex('by_order', (q) => q.eq('orderId', order._id))
        .first()
      : null

    return {
      _id: order._id,
      itemName: item.name,
      merchantName: merchant.name,
      merchantAddress: merchant.address,
      merchantLatitude: merchant.latitude,
      merchantLongitude: merchant.longitude,
      totalPrice: order.totalPrice,
      status: order.status,
      fulfillmentMode: order.fulfillmentMode ?? 'pickup',
      deliveryFeeIdr: order.deliveryFeeIdr ?? 0,
      deliveryStatus: order.deliveryStatus,
      deliveryAddress: order.deliveryAddress,
      deliveryLatitude: order.deliveryLatitude,
      deliveryLongitude: order.deliveryLongitude,
      deliveryBatchId: order.deliveryBatchId,
      deliveredAt: order.deliveredAt,
      quantity: order.quantity,
      rescuedWeightGrams: order.rescuedWeightGrams,
      materialType: item.materialType,
      imageUrl: resolvedImageUrl,
      pickupStartAt: item.pickupStartAt,
      pickupEndAt: item.pickupEndAt,
      paymentHoldExpiresAt: order.paymentHoldExpiresAt,
      createdAt: order.createdAt,
      pickedUpAt: order.pickedUpAt,
      refundStatus: payment?.refundStatus,
      // Only reveal pickupCode for self-pickup orders when paid
      pickupCode:
        order.status === 'paid' && order.fulfillmentMode !== 'delivery'
          ? order.pickupCode
          : undefined,
    }
  }
})
