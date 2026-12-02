import { ConvexError, v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { mutation, query } from './_generated/server'
import { requireRole, requireVerifiedDriver } from './lib/guards'
import { recordLedgerEvent } from './lib/ledger'
import { createNotification } from './lib/notifications'
import {
  buildBatchedRoute,
  MAX_BATCH_ORDERS,
  summarizeConsumerProgress,
  type BatchOrderWaypoint,
} from '../src/lib/delivery-routing'
import { calculateHaversineDistanceMeters } from '../src/lib/geo'

function assertValidCoordinates(latitude: number, longitude: number) {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new ConvexError({
      code: 'VALIDATION_FAILED',
      message: 'Koordinat GPS tidak valid.',
    })
  }
}

export const listAvailableOrders = query({
  args: {
    sessionToken: v.optional(v.string()),
    driverLatitude: v.optional(v.number()),
    driverLongitude: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const driver = await requireRole(ctx, args.sessionToken, ['driver'])
    await requireVerifiedDriver(ctx, driver)

    const paidDeliveryOrders = await ctx.db
      .query('orders')
      .withIndex('by_status_and_fulfillment', (q) =>
        q.eq('status', 'paid').eq('fulfillmentMode', 'delivery'),
      )
      .take(100)

    const unassigned = paidDeliveryOrders.filter((order) => !order.deliveryBatchId)

    const enriched = await Promise.all(
      unassigned.map(async (order) => {
        if (
          order.deliveryLatitude === undefined ||
          order.deliveryLongitude === undefined
        ) {
          return null
        }
        const item = await ctx.db.get(order.surplusItemId)
        if (!item) return null
        const merchant = await ctx.db.get(item.merchantId)
        if (
          !merchant ||
          merchant.latitude === undefined ||
          merchant.longitude === undefined
        ) {
          return null
        }
        const consumer = await ctx.db.get(order.userId)

        const distanceFromDriverMeters =
          args.driverLatitude !== undefined &&
          args.driverLongitude !== undefined
            ? Math.round(
                calculateHaversineDistanceMeters(
                  args.driverLatitude,
                  args.driverLongitude,
                  merchant.latitude,
                  merchant.longitude,
                ),
              )
            : null

        const tripDistanceMeters = Math.round(
          calculateHaversineDistanceMeters(
            merchant.latitude,
            merchant.longitude,
            order.deliveryLatitude,
            order.deliveryLongitude,
          ),
        )

        return {
          _id: order._id,
          itemName: item.name,
          quantity: order.quantity,
          rescuedWeightGrams: order.rescuedWeightGrams,
          totalPrice: order.totalPrice,
          deliveryFeeIdr: order.deliveryFeeIdr ?? 0,
          merchantName: merchant.name,
          merchantAddress: merchant.address,
          merchantLatitude: merchant.latitude,
          merchantLongitude: merchant.longitude,
          consumerName: consumer?.name ?? 'Konsumen',
          deliveryAddress: order.deliveryAddress ?? 'Lokasi konsumen',
          deliveryLatitude: order.deliveryLatitude,
          deliveryLongitude: order.deliveryLongitude,
          distanceFromDriverMeters,
          tripDistanceMeters,
          pickupEndAt: item.pickupEndAt,
          createdAt: order.createdAt,
        }
      }),
    )

    return enriched
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort((a, b) => {
        if (
          a.distanceFromDriverMeters !== null &&
          b.distanceFromDriverMeters !== null
        ) {
          return a.distanceFromDriverMeters - b.distanceFromDriverMeters
        }
        return a.createdAt - b.createdAt
      })
  },
})

export const claimBatch = mutation({
  args: {
    orderIds: v.array(v.id('orders')),
    driverLatitude: v.number(),
    driverLongitude: v.number(),
    sessionToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const driver = await requireRole(ctx, args.sessionToken, ['driver'])
    await requireVerifiedDriver(ctx, driver)
    assertValidCoordinates(args.driverLatitude, args.driverLongitude)

    const uniqueOrderIds = [...new Set(args.orderIds)]
    if (uniqueOrderIds.length === 0 || uniqueOrderIds.length > MAX_BATCH_ORDERS) {
      throw new ConvexError({
        code: 'VALIDATION_FAILED',
        message: `Pilih antara 1 hingga ${MAX_BATCH_ORDERS} pesanan untuk satu batch pengantaran.`,
      })
    }

    const existingActive = await ctx.db
      .query('deliveryBatches')
      .withIndex('by_driver_and_status', (q) =>
        q.eq('driverId', driver._id).eq('status', 'active'),
      )
      .first()
    if (existingActive) {
      throw new ConvexError({
        code: 'ACTIVE_BATCH_EXISTS',
        message: 'Selesaikan batch pengantaran aktifmu sebelum mengambil batch baru.',
      })
    }

    const waypoints: BatchOrderWaypoint<Id<'orders'>>[] = []
    const orderDocs = []

    for (const orderId of uniqueOrderIds) {
      const order = await ctx.db.get(orderId)
      if (!order) {
        throw new ConvexError({ code: 'NOT_FOUND', message: 'Pesanan tidak ditemukan.' })
      }
      if (order.status !== 'paid' || order.fulfillmentMode !== 'delivery') {
        throw new ConvexError({
          code: 'INVALID_ORDER',
          message: 'Hanya pesanan antar yang sudah dibayar dapat diambil.',
        })
      }
      if (order.deliveryBatchId) {
        throw new ConvexError({
          code: 'ALREADY_CLAIMED',
          message: 'Salah satu pesanan sudah diambil driver lain.',
        })
      }
      if (
        order.deliveryLatitude === undefined ||
        order.deliveryLongitude === undefined
      ) {
        throw new ConvexError({
          code: 'INVALID_ORDER',
          message: 'Koordinat tujuan pesanan belum lengkap.',
        })
      }

      const item = await ctx.db.get(order.surplusItemId)
      const merchant = item ? await ctx.db.get(item.merchantId) : null
      if (
        !item ||
        !merchant ||
        merchant.latitude === undefined ||
        merchant.longitude === undefined
      ) {
        throw new ConvexError({
          code: 'INVALID_ORDER',
          message: 'Lokasi merchant pesanan tidak lengkap.',
        })
      }

      const consumer = await ctx.db.get(order.userId)
      orderDocs.push({ order, item, merchant })
      waypoints.push({
        orderId: order._id,
        merchantName: merchant.name,
        merchantAddress: merchant.address,
        merchantLatitude: merchant.latitude,
        merchantLongitude: merchant.longitude,
        consumerName: consumer?.name ?? 'Konsumen',
        deliveryAddress: order.deliveryAddress ?? 'Lokasi konsumen',
        deliveryLatitude: order.deliveryLatitude,
        deliveryLongitude: order.deliveryLongitude,
      })
    }

    const stops = buildBatchedRoute(
      { latitude: args.driverLatitude, longitude: args.driverLongitude },
      waypoints,
    )
    const now = Date.now()

    const batchId = await ctx.db.insert('deliveryBatches', {
      driverId: driver._id,
      status: 'active',
      orderIds: uniqueOrderIds,
      stops,
      createdAt: now,
    })

    for (const { order, item } of orderDocs) {
      await ctx.db.patch(order._id, {
        deliveryBatchId: batchId,
        driverId: driver._id,
        deliveryStatus: 'assigned',
      })
      await createNotification(ctx, {
        userId: order.userId,
        type: 'delivery_assigned',
        title: 'Driver sedang menuju merchant',
        body: `${driver.name} mengambil pesanan ${item.name} dalam batch pengantaran hemat.`,
        href: `/orders/${order._id}`,
      })
    }

    const existingLoc = await ctx.db
      .query('driverLocations')
      .withIndex('by_driver', (q) => q.eq('driverId', driver._id))
      .unique()
    if (existingLoc) {
      await ctx.db.patch(existingLoc._id, {
        batchId,
        latitude: args.driverLatitude,
        longitude: args.driverLongitude,
        updatedAt: now,
      })
    } else {
      await ctx.db.insert('driverLocations', {
        driverId: driver._id,
        batchId,
        latitude: args.driverLatitude,
        longitude: args.driverLongitude,
        updatedAt: now,
      })
    }

    return batchId
  },
})

export const updateLocation = mutation({
  args: {
    latitude: v.number(),
    longitude: v.number(),
    heading: v.optional(v.number()),
    speedMps: v.optional(v.number()),
    accuracyMeters: v.optional(v.number()),
    batchId: v.optional(v.id('deliveryBatches')),
    sessionToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const driver = await requireRole(ctx, args.sessionToken, ['driver'])
    await requireVerifiedDriver(ctx, driver)
    assertValidCoordinates(args.latitude, args.longitude)

    const now = Date.now()
    const existing = await ctx.db
      .query('driverLocations')
      .withIndex('by_driver', (q) => q.eq('driverId', driver._id))
      .unique()

    const fields = {
      batchId: args.batchId,
      latitude: args.latitude,
      longitude: args.longitude,
      heading: args.heading,
      speedMps: args.speedMps,
      accuracyMeters: args.accuracyMeters,
      updatedAt: now,
    }

    if (existing) {
      await ctx.db.patch(existing._id, fields)
    } else {
      await ctx.db.insert('driverLocations', {
        driverId: driver._id,
        ...fields,
      })
    }

    return { updatedAt: now }
  },
})

export const completeStop = mutation({
  args: {
    batchId: v.id('deliveryBatches'),
    orderId: v.id('orders'),
    kind: v.union(v.literal('pickup'), v.literal('dropoff')),
    sessionToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const driver = await requireRole(ctx, args.sessionToken, ['driver'])
    await requireVerifiedDriver(ctx, driver)
    const batch = await ctx.db.get(args.batchId)
    if (!batch || batch.driverId !== driver._id) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Batch pengantaran tidak ditemukan.' })
    }
    if (batch.status !== 'active') {
      throw new ConvexError({ code: 'INVALID_STATE', message: 'Batch pengantaran sudah selesai.' })
    }

    const stopIndex = batch.stops.findIndex(
      (s) => s.orderId === args.orderId && s.kind === args.kind,
    )
    if (stopIndex < 0) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Titik pengantaran tidak ditemukan.' })
    }
    if (batch.stops[stopIndex].status === 'completed') {
      return { batchCompleted: batch.status !== 'active' }
    }

    const order = await ctx.db.get(args.orderId)
    if (!order) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Pesanan tidak ditemukan.' })
    }
    const item = await ctx.db.get(order.surplusItemId)
    if (!item) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Rescue Item tidak ditemukan.' })
    }

    if (args.kind === 'dropoff') {
      const pickupStop = batch.stops.find(
        (s) => s.orderId === args.orderId && s.kind === 'pickup',
      )
      if (!pickupStop || pickupStop.status !== 'completed') {
        throw new ConvexError({
          code: 'PICKUP_REQUIRED',
          message: 'Ambil makanan dari merchant terlebih dahulu sebelum menyelesaikan pengantaran.',
        })
      }
    }

    const now = Date.now()
    const nextStops = batch.stops.map((stop, idx) =>
      idx === stopIndex
        ? { ...stop, status: 'completed' as const, completedAt: now }
        : stop,
    )

    if (args.kind === 'pickup') {
      await ctx.db.patch(order._id, {
        deliveryStatus: 'picked_up_by_driver',
      })
      await createNotification(ctx, {
        userId: order.userId,
        type: 'delivery_picked_up',
        title: 'Pesanan sudah diambil driver',
        body: `${driver.name} sudah mengambil ${item.name} dari merchant dan akan mengantar ke lokasimu.`,
        href: `/orders/${order._id}`,
      })
    } else {
      const hasOpenSibling =
        item.remainingQuantity === 0 &&
        (
          await ctx.db
            .query('orders')
            .withIndex('by_item', (q) => q.eq('surplusItemId', item._id))
            .collect()
        ).some(
          (sibling) =>
            sibling._id !== order._id &&
            (sibling.status === 'reserved' || sibling.status === 'paid'),
        )

      await ctx.db.patch(order._id, {
        status: 'picked_up',
        deliveryStatus: 'delivered',
        pickedUpAt: now,
        deliveredAt: now,
      })

      const deliveryFeeIdr = order.deliveryFeeIdr ?? 0
      const foodTotalPrice = Math.max(0, order.totalPrice - deliveryFeeIdr)

      await recordLedgerEvent(ctx, {
        surplusItemId: item._id,
        orderId: order._id,
        eventType: 'RESCUED',
        weightDeltaGrams: -order.rescuedWeightGrams,
        actorId: driver._id,
        actorRole: 'driver',
        metadata: {
          quantity: order.quantity,
          totalPrice: foodTotalPrice,
          deliveryFeeIdr,
          originalPriceSnapshot: order.originalPriceSnapshot,
          fulfillmentMode: 'delivery',
          deliveryBatchId: batch._id,
        },
      })

      if (item.remainingQuantity === 0 && !hasOpenSibling && item.status !== 'closed') {
        await ctx.db.patch(item._id, { status: 'closed' })
      }

      await createNotification(ctx, {
        userId: order.userId,
        type: 'delivery_completed',
        title: 'Pesanan sudah sampai!',
        body: `${item.name} telah diantar oleh ${driver.name}. Pesanan selesai dan tercatat sebagai Rescued.`,
        href: `/orders/${order._id}`,
      })
    }

    const allCompleted = nextStops.every((s) => s.status === 'completed')
    await ctx.db.patch(batch._id, {
      stops: nextStops,
      ...(allCompleted ? { status: 'completed' as const, completedAt: now } : {}),
    })

    return { batchCompleted: allCompleted }
  },
})

export const cancelBatch = mutation({
  args: {
    batchId: v.id('deliveryBatches'),
    sessionToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const driver = await requireRole(ctx, args.sessionToken, ['driver'])
    await requireVerifiedDriver(ctx, driver)
    const batch = await ctx.db.get(args.batchId)
    if (!batch || batch.driverId !== driver._id) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Batch pengantaran tidak ditemukan.' })
    }
    if (batch.status !== 'active') {
      throw new ConvexError({ code: 'INVALID_STATE', message: 'Batch pengantaran sudah tidak aktif.' })
    }
    if (batch.stops.some((s) => s.status === 'completed')) {
      throw new ConvexError({
        code: 'ALREADY_PICKED_UP',
        message: 'Batch tidak dapat dibatalkan setelah makanan diambil dari merchant.',
      })
    }

    const now = Date.now()
    await ctx.db.patch(batch._id, {
      status: 'cancelled',
      completedAt: now,
    })

    for (const orderId of batch.orderIds) {
      const order = await ctx.db.get(orderId)
      if (!order || order.deliveryBatchId !== batch._id) continue
      await ctx.db.patch(order._id, {
        deliveryBatchId: undefined,
        driverId: undefined,
        deliveryStatus: 'waiting_driver',
      })
      await createNotification(ctx, {
        userId: order.userId,
        type: 'delivery_reassigned',
        title: 'Mencari driver pengganti',
        body: 'Driver sebelumnya membatalkan batch sebelum pengambilan. Pesananmu kembali ke antrean driver.',
        href: `/orders/${order._id}`,
      })
    }

    return { status: 'cancelled' as const }
  },
})

export const getActiveBatch = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const driver = await requireRole(ctx, args.sessionToken, ['driver'])
    await requireVerifiedDriver(ctx, driver)
    const batch = await ctx.db
      .query('deliveryBatches')
      .withIndex('by_driver_and_status', (q) =>
        q.eq('driverId', driver._id).eq('status', 'active'),
      )
      .first()
    if (!batch) return null

    const driverLocation = await ctx.db
      .query('driverLocations')
      .withIndex('by_driver', (q) => q.eq('driverId', driver._id))
      .unique()

    const orderMeta = new Map<
      Id<'orders'>,
      {
        itemName: string
        quantity: number
        weightGrams: number
        pickupCode: string
        deliveryFeeIdr: number
        merchantPhone?: string
        consumerPhone?: string
      }
    >()
    let totalEarningsIdr = 0

    for (const orderId of batch.orderIds) {
      const order = await ctx.db.get(orderId)
      if (!order) continue
      const item = await ctx.db.get(order.surplusItemId)
      const [merchant, consumer] = await Promise.all([
        item ? ctx.db.get(item.merchantId) : Promise.resolve(null),
        ctx.db.get(order.userId),
      ])
      const merchantOwner =
        merchant && !merchant.phone ? await ctx.db.get(merchant.ownerId) : null
      const deliveryFeeIdr = order.deliveryFeeIdr ?? 0
      totalEarningsIdr += deliveryFeeIdr
      orderMeta.set(orderId, {
        itemName: item?.name ?? 'Rescue Item',
        quantity: order.quantity,
        weightGrams: order.rescuedWeightGrams,
        pickupCode: order.pickupCode,
        deliveryFeeIdr,
        merchantPhone: merchant?.phone ?? merchantOwner?.phone,
        consumerPhone: consumer?.phone,
      })
    }

    return {
      _id: batch._id,
      status: batch.status,
      orderCount: batch.orderIds.length,
      totalEarningsIdr,
      createdAt: batch.createdAt,
      driverLocation: driverLocation
        ? {
            latitude: driverLocation.latitude,
            longitude: driverLocation.longitude,
            accuracyMeters: driverLocation.accuracyMeters,
            updatedAt: driverLocation.updatedAt,
          }
        : null,
      stops: batch.stops.map((stop) => {
        const meta = orderMeta.get(stop.orderId)
        return {
          ...stop,
          itemName: meta?.itemName ?? 'Rescue Item',
          quantity: meta?.quantity ?? 1,
          weightGrams: meta?.weightGrams ?? 0,
          deliveryFeeIdr: meta?.deliveryFeeIdr ?? 0,
          pickupCode: stop.kind === 'pickup' ? meta?.pickupCode : undefined,
          contactPhone:
            stop.kind === 'pickup' ? meta?.merchantPhone : meta?.consumerPhone,
        }
      }),
    }
  },
})

export const listHistory = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const driver = await requireRole(ctx, args.sessionToken, ['driver'])
    await requireVerifiedDriver(ctx, driver)
    const batches = await ctx.db
      .query('deliveryBatches')
      .withIndex('by_driver_and_status', (q) =>
        q.eq('driverId', driver._id).eq('status', 'completed'),
      )
      .order('desc')
      .take(30)

    return Promise.all(
      batches.map(async (batch) => {
        let totalEarningsIdr = 0
        for (const orderId of batch.orderIds) {
          const order = await ctx.db.get(orderId)
          if (order) totalEarningsIdr += order.deliveryFeeIdr ?? 0
        }
        return {
          _id: batch._id,
          orderCount: batch.orderIds.length,
          stopCount: batch.stops.length,
          totalEarningsIdr,
          createdAt: batch.createdAt,
          completedAt: batch.completedAt,
          merchantLabels: [
            ...new Set(
              batch.stops.filter((s) => s.kind === 'pickup').map((s) => s.label),
            ),
          ],
        }
      }),
    )
  },
})

export const getOrderTracking = query({
  args: {
    orderId: v.id('orders'),
    sessionToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireRole(ctx, args.sessionToken, ['consumer'])
    const order = await ctx.db.get(args.orderId)
    if (!order || order.userId !== user._id) return null
    if (order.fulfillmentMode !== 'delivery') return null

    const item = await ctx.db.get(order.surplusItemId)
    const merchant = item ? await ctx.db.get(item.merchantId) : null
    if (!item || !merchant) return null

    const batch = order.deliveryBatchId
      ? await ctx.db.get(order.deliveryBatchId)
      : null
    const driver = order.driverId ? await ctx.db.get(order.driverId) : null
    const driverLocation = driver
      ? await ctx.db
          .query('driverLocations')
          .withIndex('by_driver', (q) => q.eq('driverId', driver._id))
          .unique()
      : null

    const driverCoords = driverLocation
      ? { latitude: driverLocation.latitude, longitude: driverLocation.longitude }
      : null

    const progress = batch
      ? summarizeConsumerProgress(order._id, batch.stops, driverCoords)
      : {
          stopsAhead: 0,
          isPickedUp: false,
          isDelivered: order.status === 'picked_up',
          remainingDistanceMeters: null,
          etaMinutes: null,
          statusHeadline:
            order.status === 'picked_up'
              ? 'Pesanan sudah sampai & selesai'
              : 'Mencari driver untuk batch pengantaran hemat...',
        }

    // Only expose merchant pickup locations & consumer's own destination (never other consumers' addresses).
    const merchantPoint =
      merchant.latitude !== undefined && merchant.longitude !== undefined
        ? {
            label: merchant.name,
            address: merchant.address,
            latitude: merchant.latitude,
            longitude: merchant.longitude,
          }
        : null

    const destinationPoint =
      order.deliveryLatitude !== undefined && order.deliveryLongitude !== undefined
        ? {
            address: order.deliveryAddress ?? 'Lokasi kamu',
            latitude: order.deliveryLatitude,
            longitude: order.deliveryLongitude,
          }
        : null

    return {
      orderId: order._id,
      orderStatus: order.status,
      deliveryStatus: order.deliveryStatus ?? 'waiting_driver',
      deliveredAt: order.deliveredAt,
      batchOrderCount: batch?.orderIds.length ?? 1,
      driver: driver
        ? {
            name: driver.name,
            phone: driver.phone,
          }
        : null,
      driverLocation: driverLocation
        ? {
            latitude: driverLocation.latitude,
            longitude: driverLocation.longitude,
            updatedAt: driverLocation.updatedAt,
          }
        : null,
      merchant: merchantPoint,
      destination: destinationPoint,
      progress,
    }
  },
})
