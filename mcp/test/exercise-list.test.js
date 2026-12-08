// list_custom_exercises reads the profile this server holds (seeded here, so in a file of its own:
// a seeded profile makes the write tools refuse a token for another one).
import { describe, test, expect } from 'vitest'
import { listCustomExercises } from '../src/exercise-tools.js'
import { _seedStateForTests } from '../src/state.js'

const profile = () => ({
  unit: 'kg',
  customEx: [{ id: 'imi1o57sfm83', n: 'développé couché avec haltères', bp: 'upper legs', eq: 'dumbbell' }],
  workouts: [
    { id: 'w1', d: '2026-11-27', start: 1, end: 2, entries: [{ id: 'imi1o57sfm83', sets: [{ w: 14, r: 13, done: true }, { w: 14, r: 12, done: true }] }] },
    { id: 'w2', d: '2026-04-06', start: 1, end: 2, entries: [{ id: 'imi1o57sfm83', sets: [{ w: 12, r: 12, done: true }] }] },
  ],
  routines: [],
  bodyweight: [],
})

describe('list_custom_exercises', () => {
  test('lists the own exercises with what is logged under each', () => {
    _seedStateForTests(profile())
    const r = listCustomExercises.handler({})
    expect(r.exercises).toEqual([{ id: 'imi1o57sfm83', name: 'développé couché avec haltères', body_part: 'upper legs', equipment: 'dumbbell', workouts: 2, sets: 3, last_logged: '2026-11-27' }])
  })
})

