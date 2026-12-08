/* The user's own exercises: list_custom_exercises (read) and merge_exercise (write).

   An import from Liftoff, Strong or FitNotes leaves each lift as a custom exercise ("développé
   couché avec haltères", filed under whatever body part the import guessed) next to the catalogue
   one it means. Its history then counts for no catalogue exercise: muscle_balance reads the wrong
   muscles and the progression never links the two. merge_exercise does what the app's Merge sheet
   does (frontend/src/lib/exercise-merge.js mergeExercise): every logged entry, routine slot and
   programme target moves to the target, the source custom exercise goes, and `S.exMerged` records
   it so every device applies the same merge. Saved through the openGym api like the routine tools,
   with a paired session or a scoped token that holds Workouts at "Change directly". */
import { z } from 'zod'
import { getState } from './state.js'
import { writePlan } from './routine-tools.js'
import { resolveExercise } from '../../frontend/src/lib/log-workout.js'
import { mergeExercise, mergeBlocked, mergePreview } from '../../frontend/src/lib/exercise-merge.js'
import { EXIDX } from '../../frontend/src/lib/exercises.js'

const list = v => (Array.isArray(v) ? v : [])
const noState = () => ({ error: 'no synced data for this profile yet' })

/** How often each exercise id is logged: workouts it appears in, done sets, last date. */
function usageOf(S) {
  const out = new Map()
  for (const w of list(S.workouts)) {
    for (const e of list(w?.entries)) {
      if (!e?.id) continue
      const u = out.get(e.id) || { workouts: new Set(), sets: 0, last: null }
      u.workouts.add(w.id ?? `${w.d}|${w.start}`)
      u.sets += list(e.sets).filter(s => s?.done).length
      if (w.d && (!u.last || w.d > u.last)) u.last = w.d
      out.set(e.id, u)
    }
  }
  return out
}

export const listCustomExercises = {
  name: 'list_custom_exercises',
  description: [
    'List the user\'s own (custom) exercises, the ones not in the openGym library: made in the app or left by an import from another app (Liftoff, Strong, Hevy...).',
    'Each comes with its id, name, body part and equipment, how many workouts and sets are logged under it and the last date.',
    'Use it to find imported duplicates of library exercises before merge_exercise.',
  ].join(' '),
  schema: {},
  handler: () => {
    const S = getState()
    if (!S) return noState()
    const usage = usageOf(S)
    return {
      exercises: list(S.customEx).filter(c => c?.id).map(c => {
        const u = usage.get(c.id)
        return {
          id: c.id,
          name: c.n || null,
          body_part: c.bp || null,
          equipment: c.eq || null,
          workouts: u ? u.workouts.size : 0,
          sets: u ? u.sets : 0,
          last_logged: u?.last || null,
        }
      }).sort((a, b) => b.sets - a.sets),
    }
  },
}

export const mergeExerciseTool = {
  name: 'merge_exercise',
  description: [
    'Merge one exercise into another, the way the app\'s Merge sheet does: every logged set, routine slot and programme target of `from` moves to `into`, the working weight and notes come along, and `from` goes (a custom exercise is deleted, a library one hidden). The app can undo it, MCP cannot.',
    'Typical use: an exercise imported from another app (list_custom_exercises) merged into the library exercise it means (search_exercises), so its history counts for the right muscles and the progression.',
    '`from` takes an id; `into` takes an id or a library name. Call with dry_run: true first, show the user what moves, and save only after they agree.',
  ].join(' '),
  schema: {
    from: z.string().min(1).max(120).describe('Id of the exercise to merge away (from list_custom_exercises, get_workout or search_exercises).'),
    into: z.string().min(1).max(120).describe('The exercise that keeps the history: an id, or a name that means exactly one library exercise.'),
    dry_run: z.boolean().optional().describe('Return what would move without saving anything.'),
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => writePlan({
    env, fetchImpl, dryRun: p.dry_run === true,
    change: S => {
      const fromId = String(p.from).trim()
      const fromEx = list(S.customEx).find(c => c?.id === fromId) || (Object.hasOwn(EXIDX, fromId) ? EXIDX[fromId] : null)
      if (!fromEx) return { problems: [{ field: 'from', problem: 'no exercise with this id in the profile or the library; pass an id from list_custom_exercises or get_workout' }] }
      const target = resolveExercise(S, p.into)
      if (target.problem) return { problems: [{ field: 'into', problem: target.problem, ...(target.candidates ? { candidates: target.candidates } : {}) }] }
      const blocked = mergeBlocked(S, fromId, target.id)
      if (blocked) return { problems: [{ field: 'into', problem: blocked === 'Finish your current workout first' ? 'a workout is in progress on a device with this exercise in it: finish it first' : 'pick a different exercise than the one merged away' }] }
      const preview = mergePreview(S, fromId, target.id)
      mergeExercise(S, fromId, target.id)
      return { what: `exercise ${fromId} merged into ${target.id}`, from: { id: fromId, name: fromEx.n || null, custom: preview.custom }, into: { id: target.id, name: target.name }, preview }
    },
    view: (S, out) => ({
      from: out.from,
      into: out.into,
      moved: { workouts: out.preview.workouts, sets: out.preview.sets, routines: out.preview.routines, programmes: out.preview.programmes, note: out.preview.note },
      source: out.from.custom ? 'deleted (custom exercise)' : 'hidden (library exercise)',
    }),
  }),
}

export const EXERCISE_READ_TOOLS = [listCustomExercises]
export const EXERCISE_WRITE_TOOLS = [mergeExerciseTool]
