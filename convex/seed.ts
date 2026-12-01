import { v } from 'convex/values'
import { internal } from './_generated/api'
import { internalAction, internalMutation } from './_generated/server'
import { recordLedgerEvent } from './lib/ledger'
import { hashPassword } from './lib/password'

const HOUR_MS = 3_600_000

// Pilot coordinates around Kampus ITS, Sukolilo / Keputih, Surabaya
const SURABAYA_ITS = {
  city: 'Surabaya',
  merchant1: {
    name: 'Roti Hangat Keputih',
    address: 'Jl. Keputih Tegal No. 18, Sukolilo, Surabaya',
    latitude: -7.2886,
    longitude: 112.8012,
  },
  merchant2: {
    name: 'Warung Sejahtera ITS',
    address: 'Jl. Gebang Lor No. 45, Sukolilo, Surabaya',
    latitude: -7.2804,
    longitude: 112.7914,
  },
  processor: {
    name: 'BSF Farm Sukolilo',
    latitude: -7.2935,
    longitude: 112.8085,
  },
  consumer: {
    latitude: -7.2845,
    longitude: 112.7968,
    order1Addr: 'Asrama Mahasiswa ITS, Jl. Raya ITS, Keputih, Sukolilo',
    order1Lat: -7.2845,
    order1Lng: 112.7968,
    order2Addr: 'Jl. Teknik Kimia No. 12, Kampus ITS Sukolilo',
    order2Lat: -7.2823,
    order2Lng: 112.7949,
  },
} as const

export const applyDemoSeed = internalMutation({
  args: {
    adminHash: v.string(),
    merchantHash: v.string(),
    processorHash: v.string(),
    consumerHash: v.string(),
    driverHash: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now()
    const created: string[] = []
    const updated: string[] = []

    const ensureUser = async (input: {
      email: string
      name: string
      passwordHash: string
      role: 'admin' | 'merchant' | 'processor' | 'consumer' | 'driver'
      phone?: string
      city?: string
      latitude?: number
      longitude?: number
    }) => {
      const existing = await ctx.db
        .query('users')
        .withIndex('by_email', (q) => q.eq('email', input.email))
        .unique()
      if (existing) {
        if (existing.city !== SURABAYA_ITS.city || (input.latitude !== undefined && existing.latitude !== input.latitude)) {
          await ctx.db.patch(existing._id, {
            city: SURABAYA_ITS.city,
            ...(input.latitude !== undefined ? { latitude: input.latitude, longitude: input.longitude } : {}),
          })
          updated.push(`user:${input.email}`)
        }
        return existing._id
      }
      created.push(`user:${input.email}`)
      return ctx.db.insert('users', {
        name: input.name,
        email: input.email,
        passwordHash: input.passwordHash,
        role: input.role,
        phone: input.phone,
        city: input.city ?? SURABAYA_ITS.city,
        latitude: input.latitude,
        longitude: input.longitude,
        status: 'active',
        createdAt: now,
      })
    }

    await ensureUser({
      email: 'admin@cirquo.id',
      name: 'Admin Cirquo',
      passwordHash: args.adminHash,
      role: 'admin',
    })

    const merchant1OwnerId = await ensureUser({
      email: 'merchant@cirquo.id',
      name: 'Budi Santoso',
      passwordHash: args.merchantHash,
      role: 'merchant',
      phone: '081234567801',
    })
    const merchant2OwnerId = await ensureUser({
      email: 'merchant2@cirquo.id',
      name: 'Rina Wijaya',
      passwordHash: args.merchantHash,
      role: 'merchant',
      phone: '081234567802',
    })
    const processorOwnerId = await ensureUser({
      email: 'processor@cirquo.id',
      name: 'Hendra Organik',
      passwordHash: args.processorHash,
      role: 'processor',
      phone: '081234567803',
    })
    const consumerId = await ensureUser({
      email: 'consumer@cirquo.id',
      name: 'Dina Konsumen',
      passwordHash: args.consumerHash,
      role: 'consumer',
      phone: '081234567804',
      latitude: SURABAYA_ITS.consumer.latitude,
      longitude: SURABAYA_ITS.consumer.longitude,
    })
    const driverVerifiedUserId = await ensureUser({
      email: 'driver@cirquo.id',
      name: 'Raka Driver Hemat',
      passwordHash: args.driverHash,
      role: 'driver',
      phone: '081234567805',
    })
    const driverPendingUserId = await ensureUser({
      email: 'driver.pending@cirquo.id',
      name: 'Siti Calon Driver',
      passwordHash: args.driverHash,
      role: 'driver',
      phone: '081234567806',
    })

    let merchant1 = await ctx.db
      .query('merchants')
      .withIndex('by_owner', (q) => q.eq('ownerId', merchant1OwnerId))
      .unique()
    if (!merchant1) {
      const id = await ctx.db.insert('merchants', {
        ownerId: merchant1OwnerId,
        name: SURABAYA_ITS.merchant1.name,
        businessType: 'bakery',
        address: SURABAYA_ITS.merchant1.address,
        city: SURABAYA_ITS.city,
        latitude: SURABAYA_ITS.merchant1.latitude,
        longitude: SURABAYA_ITS.merchant1.longitude,
        phone: '081234567801',
        verificationStatus: 'verified',
        verifiedAt: now,
        createdAt: now,
      })
      merchant1 = await ctx.db.get(id)
      created.push(`merchant:${SURABAYA_ITS.merchant1.name}`)
    } else if (merchant1.city !== SURABAYA_ITS.city) {
      await ctx.db.patch(merchant1._id, {
        name: SURABAYA_ITS.merchant1.name,
        address: SURABAYA_ITS.merchant1.address,
        city: SURABAYA_ITS.city,
        latitude: SURABAYA_ITS.merchant1.latitude,
        longitude: SURABAYA_ITS.merchant1.longitude,
      })
      merchant1 = await ctx.db.get(merchant1._id)
      updated.push(`merchant:${SURABAYA_ITS.merchant1.name}`)
    }

    let merchant2 = await ctx.db
      .query('merchants')
      .withIndex('by_owner', (q) => q.eq('ownerId', merchant2OwnerId))
      .unique()
    if (!merchant2) {
      const id = await ctx.db.insert('merchants', {
        ownerId: merchant2OwnerId,
        name: SURABAYA_ITS.merchant2.name,
        businessType: 'warung',
        address: SURABAYA_ITS.merchant2.address,
        city: SURABAYA_ITS.city,
        latitude: SURABAYA_ITS.merchant2.latitude,
        longitude: SURABAYA_ITS.merchant2.longitude,
        phone: '081234567802',
        verificationStatus: 'verified',
        verifiedAt: now,
        createdAt: now,
      })
      merchant2 = await ctx.db.get(id)
      created.push(`merchant:${SURABAYA_ITS.merchant2.name}`)
    } else if (merchant2.city !== SURABAYA_ITS.city) {
      await ctx.db.patch(merchant2._id, {
        name: SURABAYA_ITS.merchant2.name,
        address: SURABAYA_ITS.merchant2.address,
        city: SURABAYA_ITS.city,
        latitude: SURABAYA_ITS.merchant2.latitude,
        longitude: SURABAYA_ITS.merchant2.longitude,
      })
      merchant2 = await ctx.db.get(merchant2._id)
      updated.push(`merchant:${SURABAYA_ITS.merchant2.name}`)
    }

    const existingProc = await ctx.db
      .query('processors')
      .withIndex('by_owner', (q) => q.eq('ownerId', processorOwnerId))
      .unique()
    if (!existingProc) {
      await ctx.db.insert('processors', {
        ownerId: processorOwnerId,
        name: SURABAYA_ITS.processor.name,
        facilityType: 'bsf_farm',
        city: SURABAYA_ITS.city,
        latitude: SURABAYA_ITS.processor.latitude,
        longitude: SURABAYA_ITS.processor.longitude,
        acceptedMaterialTypes: ['prepared_food', 'bakery', 'produce', 'mixed'],
        dailyCapacityGrams: 100_000,
        maxPickupRadiusMeters: 20_000,
        outputTypes: ['bsf_larvae', 'compost'],
        operatingHoursStart: 480,
        operatingHoursEnd: 1020,
        verificationStatus: 'verified',
        verifiedAt: now,
        createdAt: now,
      })
      created.push(`processor:${SURABAYA_ITS.processor.name}`)
    } else if (existingProc.city !== SURABAYA_ITS.city) {
      await ctx.db.patch(existingProc._id, {
        name: SURABAYA_ITS.processor.name,
        city: SURABAYA_ITS.city,
        latitude: SURABAYA_ITS.processor.latitude,
        longitude: SURABAYA_ITS.processor.longitude,
      })
      updated.push(`processor:${SURABAYA_ITS.processor.name}`)
    }

    const existingVerifiedDriver = await ctx.db
      .query('drivers')
      .withIndex('by_owner', (q) => q.eq('ownerId', driverVerifiedUserId))
      .unique()
    if (!existingVerifiedDriver) {
      await ctx.db.insert('drivers', {
        ownerId: driverVerifiedUserId,
        name: 'Raka Driver Hemat',
        city: SURABAYA_ITS.city,
        vehicleType: 'motorcycle',
        licensePlate: 'L 4219 CRQ',
        verificationStatus: 'verified',
        verifiedAt: now,
        createdAt: now,
      })
      created.push('driver:Raka Driver Hemat')
    } else if (existingVerifiedDriver.city !== SURABAYA_ITS.city) {
      await ctx.db.patch(existingVerifiedDriver._id, {
        city: SURABAYA_ITS.city,
        licensePlate: 'L 4219 CRQ',
      })
      updated.push('driver:Raka Driver Hemat')
    }

    const existingPendingDriver = await ctx.db
      .query('drivers')
      .withIndex('by_owner', (q) => q.eq('ownerId', driverPendingUserId))
      .unique()
    if (!existingPendingDriver) {
      await ctx.db.insert('drivers', {
        ownerId: driverPendingUserId,
        name: 'Siti Calon Driver',
        city: SURABAYA_ITS.city,
        vehicleType: 'motorcycle',
        licensePlate: 'L 8891 ITS',
        verificationStatus: 'pending',
        createdAt: now,
      })
      created.push('driver:Siti Calon Driver (pending)')
    } else if (existingPendingDriver.city !== SURABAYA_ITS.city) {
      await ctx.db.patch(existingPendingDriver._id, {
        city: SURABAYA_ITS.city,
        licensePlate: 'L 8891 ITS',
      })
      updated.push('driver:Siti Calon Driver')
    }

    const seedItems: Array<{
      merchantId: NonNullable<typeof merchant1>['_id']
      ownerId: typeof merchant1OwnerId
      name: string
      description: string
      materialType: 'bakery' | 'prepared_food'
      dietaryTags: string[]
      originalPrice: number
      floorPrice: number
      currentPrice: number
      initialQuantity: number
      weightPerItemGrams: number
    }> = []

    if (merchant1) {
      seedItems.push(
        {
          merchantId: merchant1._id,
          ownerId: merchant1OwnerId,
          name: 'Paket Roti Artisan Sore',
          description: 'Berisi 3 potong croissant & roti gandum panggang hari ini.',
          materialType: 'bakery',
          dietaryTags: ['halal', 'vegetarian'],
          originalPrice: 42_000,
          floorPrice: 14_000,
          currentPrice: 18_000,
          initialQuantity: 8,
          weightPerItemGrams: 420,
        },
        {
          merchantId: merchant1._id,
          ownerId: merchant1OwnerId,
          name: 'Pastry Mix Hemat',
          description: 'Campuran danish dan roti manis layak santap akhir shift.',
          materialType: 'bakery',
          dietaryTags: ['halal'],
          originalPrice: 35_000,
          floorPrice: 12_000,
          currentPrice: 15_000,
          initialQuantity: 6,
          weightPerItemGrams: 350,
        },
      )
    }
    if (merchant2) {
      seedItems.push({
        merchantId: merchant2._id,
        ownerId: merchant2OwnerId,
        name: 'Nasi Box Lauk Rumahan',
        description: 'Nasi hangat, ayam suwir, sayur capcay, dan tempe orek.',
        materialType: 'prepared_food',
        dietaryTags: ['halal'],
        originalPrice: 28_000,
        floorPrice: 10_000,
        currentPrice: 13_000,
        initialQuantity: 10,
        weightPerItemGrams: 500,
      })
    }

    for (const item of seedItems) {
      const existing = (
        await ctx.db
          .query('surplusItems')
          .withIndex('by_merchant', (q) => q.eq('merchantId', item.merchantId))
          .collect()
      ).find((row) => row.name === item.name && row.status === 'active')
      if (existing) {
        if (existing.city !== SURABAYA_ITS.city || existing.pickupEndAt < now + 2 * HOUR_MS) {
          await ctx.db.patch(existing._id, {
            city: SURABAYA_ITS.city,
            pickupStartAt: now + HOUR_MS,
            pickupEndAt: now + 8 * HOUR_MS,
          })
          updated.push(`item:${item.name}`)
        }
        continue
      }

      const itemId = await ctx.db.insert('surplusItems', {
        merchantId: item.merchantId,
        city: SURABAYA_ITS.city,
        name: item.name,
        description: item.description,
        originalPrice: item.originalPrice,
        floorPrice: item.floorPrice,
        currentPrice: item.currentPrice,
        initialQuantity: item.initialQuantity,
        remainingQuantity: item.initialQuantity,
        weightPerItemGrams: item.weightPerItemGrams,
        pickupStartAt: now + HOUR_MS,
        pickupEndAt: now + 8 * HOUR_MS,
        materialType: item.materialType,
        dietaryTags: item.dietaryTags,
        processingOnly: false,
        status: 'active',
        publishedAt: now,
        createdAt: now,
      })
      await recordLedgerEvent(ctx, {
        surplusItemId: itemId,
        eventType: 'LISTED',
        weightDeltaGrams: item.initialQuantity * item.weightPerItemGrams,
        actorId: item.ownerId,
        actorRole: 'merchant',
        metadata: {
          originalPrice: item.originalPrice,
          currentPrice: item.currentPrice,
          floorPrice: item.floorPrice,
          materialType: item.materialType,
          initialQuantity: item.initialQuantity,
          weightPerItemGrams: item.weightPerItemGrams,
        },
      })
      created.push(`item:${item.name}`)
    }

    // Seed or migrate 2 paid delivery orders around Kampus ITS Sukolilo for Driver batch demo.
    const existingConsumerOrders = await ctx.db
      .query('orders')
      .withIndex('by_user', (q) => q.eq('userId', consumerId))
      .collect()

    if (existingConsumerOrders.length === 0 && merchant1 && merchant2) {
      const m1Item = await ctx.db
        .query('surplusItems')
        .withIndex('by_merchant', (q) => q.eq('merchantId', merchant1._id))
        .first()
      const m2Item = await ctx.db
        .query('surplusItems')
        .withIndex('by_merchant', (q) => q.eq('merchantId', merchant2._id))
        .first()

      for (const pair of [
        {
          item: m1Item,
          code: '410293',
          addr: SURABAYA_ITS.consumer.order1Addr,
          lat: SURABAYA_ITS.consumer.order1Lat,
          lng: SURABAYA_ITS.consumer.order1Lng,
        },
        {
          item: m2Item,
          code: '729104',
          addr: SURABAYA_ITS.consumer.order2Addr,
          lat: SURABAYA_ITS.consumer.order2Lat,
          lng: SURABAYA_ITS.consumer.order2Lng,
        },
      ]) {
        if (!pair.item || pair.item.remainingQuantity < 1) continue
        await ctx.db.patch(pair.item._id, {
          remainingQuantity: pair.item.remainingQuantity - 1,
        })
        const orderId = await ctx.db.insert('orders', {
          userId: consumerId,
          surplusItemId: pair.item._id,
          quantity: 1,
          totalPrice: pair.item.currentPrice + 4_000,
          originalPriceSnapshot: pair.item.originalPrice,
          rescuedWeightGrams: pair.item.weightPerItemGrams,
          pickupCode: pair.code,
          status: 'paid',
          fulfillmentMode: 'delivery',
          deliveryFeeIdr: 4_000,
          deliveryAddress: pair.addr,
          deliveryLatitude: pair.lat,
          deliveryLongitude: pair.lng,
          deliveryStatus: 'waiting_driver',
          createdAt: now,
        })
        await recordLedgerEvent(ctx, {
          surplusItemId: pair.item._id,
          orderId,
          eventType: 'RESERVED',
          weightDeltaGrams: 0,
          actorId: consumerId,
          actorRole: 'consumer',
        })
        await recordLedgerEvent(ctx, {
          surplusItemId: pair.item._id,
          orderId,
          eventType: 'PAID',
          weightDeltaGrams: 0,
          actorId: consumerId,
          actorRole: 'consumer',
        })
        created.push(`paidDeliveryOrder:${pair.item.name}`)
      }
    } else {
      // Migrate previously seeded Semarang coordinates to Kampus ITS Sukolilo.
      for (const order of existingConsumerOrders) {
        if (order.pickupCode === '410293' && order.deliveryLatitude !== SURABAYA_ITS.consumer.order1Lat) {
          await ctx.db.patch(order._id, {
            deliveryAddress: SURABAYA_ITS.consumer.order1Addr,
            deliveryLatitude: SURABAYA_ITS.consumer.order1Lat,
            deliveryLongitude: SURABAYA_ITS.consumer.order1Lng,
          })
          updated.push(`order:${order.pickupCode}`)
        } else if (order.pickupCode === '729104' && order.deliveryLatitude !== SURABAYA_ITS.consumer.order2Lat) {
          await ctx.db.patch(order._id, {
            deliveryAddress: SURABAYA_ITS.consumer.order2Addr,
            deliveryLatitude: SURABAYA_ITS.consumer.order2Lat,
            deliveryLongitude: SURABAYA_ITS.consumer.order2Lng,
          })
          updated.push(`order:${order.pickupCode}`)
        }
      }

      // Also refresh any active seeded driver batch stops that still hold Semarang coordinates.
      const activeBatches = await ctx.db
        .query('deliveryBatches')
        .withIndex('by_driver_and_status', (q) =>
          q.eq('driverId', driverVerifiedUserId).eq('status', 'active'),
        )
        .collect()
      for (const batch of activeBatches) {
        if (!batch.stops.some((stop) => stop.longitude < 111.5)) continue
        const patchedStops = await Promise.all(
          batch.stops.map(async (stop) => {
            if (stop.longitude >= 111.5) return stop
            const order = await ctx.db.get(stop.orderId)
            if (!order) return stop
            if (stop.kind === 'pickup') {
              const item = await ctx.db.get(order.surplusItemId)
              const merchant = item ? await ctx.db.get(item.merchantId) : null
              if (!merchant || merchant.latitude === undefined || merchant.longitude === undefined) return stop
              return {
                ...stop,
                label: merchant.name,
                address: merchant.address,
                latitude: merchant.latitude,
                longitude: merchant.longitude,
              }
            }
            if (order.deliveryLatitude === undefined || order.deliveryLongitude === undefined) {
              return stop
            }
            return {
              ...stop,
              address: order.deliveryAddress ?? stop.address,
              latitude: order.deliveryLatitude,
              longitude: order.deliveryLongitude,
            }
          }),
        )
        await ctx.db.patch(batch._id, { stops: patchedStops })
        updated.push(`deliveryBatch:${batch._id}`)
      }
    }

    return {
      area: 'Kampus ITS, Sukolilo / Keputih, Surabaya',
      createdCount: created.length,
      updatedCount: updated.length,
      created,
      updated,
      accounts: {
        admin: 'admin@cirquo.id / Admin12345',
        merchant1: 'merchant@cirquo.id / Merchant1234',
        merchant2: 'merchant2@cirquo.id / Merchant1234',
        processor: 'processor@cirquo.id / Processor123',
        consumer: 'consumer@cirquo.id / Consumer1234',
        driverVerified: 'driver@cirquo.id / Driver12345',
        driverPending: 'driver.pending@cirquo.id / Driver12345',
      },
    }
  },
})

/**
 * Run via: `npx convex run seed:demo`
 * Idempotently populates/updates demo accounts, active Rescue Items, and 2 paid delivery orders
 * around Kampus ITS, Sukolilo / Keputih, Surabaya.
 */
export const demo = internalAction({
  args: {},
  handler: async (ctx): Promise<unknown> => {
    const adminHash = hashPassword('Admin12345')
    const merchantHash = hashPassword('Merchant1234')
    const processorHash = hashPassword('Processor123')
    const consumerHash = hashPassword('Consumer1234')
    const driverHash = hashPassword('Driver12345')
    return ctx.runMutation(internal.seed.applyDemoSeed, {
      adminHash,
      merchantHash,
      processorHash,
      consumerHash,
      driverHash,
    })
  },
})
