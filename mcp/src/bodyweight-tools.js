/* log_bodyweight: weigh-ins into the body-weight log, one or many at once (a morning weight the
   user says, or a list moved over from another app). Saved through the openGym api like
   log_workout, with a paired session or a scoped token that holds Body weight at "Change
   directly". The rules are the app's own (frontend/src/lib/weigh-ins.js addWeighIn): a reading at
   the same time on the same day is corrected, not added twice. */
import { z } from 'zod'
import { isoDate } from './tools.js'
import { writePlan } from './routine-tools.js'
import { addWeighIn, dailyModeOf, readingsOf } from '../../frontend/src/lib/weigh-ins.js'

const LB = 0.45359237
const MAX_ENTRIES = 400

export const logBodyweight = {
  name: 'log_bodyweight',
  description: [
    'Add weigh-ins to the user\'s body-weight log (it syncs to all their devices). One call takes one weigh-in or a whole list, e.g. history moved over from another app.',
    'A weigh-in at the same time on the same day replaces that reading; one without a time whose weight is already on that day is left out, so sending a list twice does not double it.',
    'Call with dry_run: true first when you had to interpret anything, and save once the user agrees.',
  ].join(' '),
  schema: {
    entries: z.array(z.object({
      date: isoDate().describe('YYYY-MM-DD of the weigh-in. Not in the future.'),
      weight: z.number().positive().max(1000).describe('Body weight in `unit`.'),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM, 24 h').optional().describe('Local time HH:MM, if known.'),
    })).min(1).max(MAX_ENTRIES),
    unit: z.enum(['kg', 'lb']).optional().describe('The unit the weights are given in; defaults to the profile\'s. Converted when it differs.'),
    dry_run: z.boolean().optional().describe('Return what would be saved without saving anything.'),
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => {
    const entries = p.entries || []
    return writePlan({
      env, fetchImpl, dryRun: p.dry_run === true,
      change: S => {
        const profileUnit = S.unit === 'lb' ? 'lb' : 'kg'
        const given = p.unit || profileUnit
        const factor = given === profileUnit ? 1 : given === 'lb' ? LB : 1 / LB
        const now = Date.now()
        const mode = dailyModeOf(S)
        const days = new Set()
        let skipped = 0
        for (const e of entries) {
          const w = Math.round(e.weight * factor * 10) / 10
          // Without a time, the same weight already on that day is this reading sent again.
          const day = (S.bodyweight || []).find(b => b && b.d === e.date)
          if (!e.time && day && readingsOf(day).some(r => Math.abs(r.w - w) < 0.05)) { skipped++; continue }
          addWeighIn(S, { d: e.date, at: e.time || null, w, t: now }, mode)
          days.add(e.date)
        }
        return { what: `${entries.length - skipped} weigh-ins`, days: [...days].sort(), unit: profileUnit, skipped }
      },
      view: (S, out) => ({
        unit: out.unit,
        weigh_ins: entries.length - out.skipped,
        ...(out.skipped ? { already_there: out.skipped } : {}),
        days: out.days.map(d => {
          const day = (S.bodyweight || []).find(b => b && b.d === d)
          return { date: d, weight: day?.w ?? null, readings: readingsOf(day).map(r => ({ time: r.at || null, weight: r.w })) }
        }),
      }),
    })
  },
}

export const BODYWEIGHT_TOOLS = [logBodyweight]
