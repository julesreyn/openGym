// import_bodyweight against a stand-in for the api (as write-tools.test.js does for log_workout).
import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import http from 'node:http'
import { importBodyweight } from '../src/bodyweight-import-tool.js'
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
const call = p => importBodyweight.handler(p, { env: api.env })

describe('import_bodyweight', () => {
  test('a list of weigh-ins lands in the log, one day each, sorted', async () => {
    api = await stubApi({ unit: 'kg', workouts: [], bodyweight: [{ d: '2026-01-02', w: 80, t: 1 }] })
    const r = await call({ entries: [{ date: '2026-01-05', weight: 79.4 }, { date: '2026-01-01', weight: 80.6, time: '07:10' }] })
    expect(r.saved).toBe(true)
    expect(r.weigh_ins).toBe(2)
    expect(api.doc.bodyweight.map(b => [b.d, b.w])).toEqual([['2026-01-01', 80.6], ['2026-01-02', 80], ['2026-01-05', 79.4]])
    expect(api.doc.bodyweight[0].ins[0].at).toBe('07:10')
  })

  test('pounds go into a kg profile converted', async () => {
    api = await stubApi({ unit: 'kg', workouts: [], bodyweight: [] })
    await call({ entries: [{ date: '2026-01-01', weight: 180 }], unit: 'lb' })
    expect(api.doc.bodyweight[0].w).toBe(81.6)
  })

  test('the same list sent twice is not doubled', async () => {
    api = await stubApi({ unit: 'kg', workouts: [], bodyweight: [] })
    const list = { entries: [{ date: '2026-01-01', weight: 80 }, { date: '2026-01-02', weight: 79.8 }] }
    await call(list)
    const again = await call(list)
    expect(again.already_there).toBe(2)
    expect(api.doc.bodyweight.flatMap(b => b.ins || [b])).toHaveLength(2)
  })

  test('dry_run saves nothing', async () => {
    api = await stubApi({ unit: 'kg', workouts: [], bodyweight: [] })
    const r = await call({ entries: [{ date: '2026-01-01', weight: 80 }], dry_run: true })
    expect(r).toMatchObject({ saved: false, dry_run: true })
    expect(api.puts).toHaveLength(0)
  })

  test('offered only to a token that may change body weight', () => {
    expect(toolAllowed('import_bodyweight', { bodyweight: 'view' })).toBe(false)
    expect(toolAllowed('import_bodyweight', { bodyweight: 'apply' })).toBe(true)
  })
})
