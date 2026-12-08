import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

const crons = cronJobs()

crons.interval(
  'pickup window expiry',
  { minutes: 5 },
  internal.surplusItems.expirePickupWindows,
  {},
)

crons.interval(
  'midtrans pending payment sync',
  { minutes: 1 },
  internal.payments.syncPendingMidtransPayments,
  {},
)
export default crons
