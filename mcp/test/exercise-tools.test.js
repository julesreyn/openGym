// list_custom_exercises and merge_exercise, the second against a stand-in for the api (as
// bodyweight-tools.test.js does for log_bodyweight).
import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import http from 'node:http'
import { mergeExerciseTool } from '../src/exercise-tools.js'
import { _resetWriteWindow } from '../src/write-tools.js'
import { toolAllowed } from '../src/server.js'

const TOKEN = 'tok.secret-value'
let api
function stubApi(doc) {
  const s = { doc: structuredClone(doc), rev: 3, puts: [] }
  const server = http.createServer(async (req, res) => {
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return send(401, { error: 'not signed in' })
    if (req.url === '/api/me') return send(200, { user: { id: 'u1', name: 'Matt' } })
    if (req.url === '/api/data' && req.method === 'GET') return send(200, { state: s.doc, rev: s.rev })
    if (req.url === '/api/data' && req.method === 'PUT') {
      let raw = ''
      for await (const c of req) raw += c
      const body = JSON.parse(raw)
      s.puts.push(body)
      if (body.baseRev !== s.rev) return send(409, { error: 'conflict', rev: s.rev, state: s.doc })
      s.doc = body.state; s.rev++
      return send(200, { ok: true, rev: s.rev })
    }
    send(404, { error: 'not found' })
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    s.server = server
    s.env = { OPENGYM_URL: `http://127.0.0.1:${server.address().port}`, OPENGYM_TOKEN: TOKEN }
    resolve(s)
  }))
}
afterEach(() => api?.server.close())
beforeEach(() => _resetWriteWindow())

// "dumbbell bench press" in the catalogue, and a Liftoff import of it filed under the wrong body part.
const BENCH = '0289'
const profile = () => ({
  unit: 'kg',
  customEx: [{ id: 'imi1o57sfm83', n: 'développé couché avec haltères', bp: 'upper legs', eq: 'dumbbell' }],
  workouts: [
    { id: 'w1', d: '2026-11-27', start: 1, end: 2, entries: [{ id: 'imi1o57sfm83', sets: [{ w: 14, r: 13, done: true }, { w: 14, r: 12, done: true }] }], prs: ['imi1o57sfm83'] },
    { id: 'w2', d: '2026-04-06', start: 1, end: 2, entries: [{ id: 'imi1o57sfm83', sets: [{ w: 12, r: 12, done: true }] }] },
  ],
  routines: [],
  bodyweight: [],
})

describe('merge_exercise', () => {
  const call = p => mergeExerciseTool.handler(p, { env: api.env })

  test('dry_run says what would move and saves nothing', async () => {
    api = await stubApi(profile())
    const r = await call({ from: 'imi1o57sfm83', into: BENCH, dry_run: true })
    expect(r).toMatchObject({ saved: false, dry_run: true })
    expect(r.would_save.moved).toMatchObject({ workouts: 2, sets: 3 })
    expect(api.puts).toHaveLength(0)
  })

  test('every logged entry moves to the library exercise and the import goes', async () => {
    api = await stubApi(profile())
    const r = await call({ from: 'imi1o57sfm83', into: BENCH })
    expect(r.saved).toBe(true)
    expect(r.into.id).toBe(BENCH)
    expect(api.doc.workouts.flatMap(w => w.entries.map(e => e.id))).toEqual([BENCH, BENCH])
    expect(api.doc.workouts[0].prs).toEqual([BENCH])
    expect(api.doc.customEx).toEqual([])
    expect(api.doc.exMerged.imi1o57sfm83.into).toBe(BENCH)
  })

  test('an unknown source is a problem, not a save', async () => {
    api = await stubApi(profile())
    const r = await call({ from: 'nope', into: BENCH })
    expect(r.saved).toBe(false)
    expect(r.problems[0].field).toBe('from')
    expect(api.puts).toHaveLength(0)
  })

  test('merging an exercise into itself is refused', async () => {
    api = await stubApi(profile())
    const r = await call({ from: 'imi1o57sfm83', into: 'imi1o57sfm83' })
    expect(r.saved).toBe(false)
    expect(api.puts).toHaveLength(0)
  })

  test('offered only to a token that may change workouts', () => {
    expect(toolAllowed('merge_exercise', { workouts: 'view' })).toBe(false)
    expect(toolAllowed('merge_exercise', { workouts: 'apply' })).toBe(true)
    expect(toolAllowed('list_custom_exercises', { plans: 'view' })).toBe(true)
  })
})
