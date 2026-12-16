import { test, type TestContext } from 'node:test'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Ajv } from 'ajv'
import { Redis } from 'ioredis'
import type { Adapter, Admission, Models, GameEvent, FxEvent, SocialEvent } from '../src/contract.js'
import protocol from '../src/protocol.v1.json' with { type: 'json' }
import { rules } from './fixtures.js'

const base = process.env.API_URL ?? 'http://127.0.0.1:' + (process.env.RH_API_PORT ?? 3100)
const ajv = new Ajv({ strict: true, allErrors: true })
ajv.addSchema(protocol)
function check<K extends keyof Models>(name: K, value: unknown): Models[K] {
  const validate = ajv.getSchema(protocol.$id + '#/definitions/' + name)!
  assert(validate(value), name + ' : ' + ajv.errorsText(validate.errors))
  return value as Models[K]
}
type Options = { credentials?: Adapter; session?: Admission; body?: object; method?: string }
async function raw(path: string, { credentials, session, body = {}, method = 'POST' }: Options = {}) {
  const res = await fetch(base + '/api/v1/' + path, {
    method,
    signal: AbortSignal.timeout(6000),
    headers: {
      ...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
      ...(credentials ? { 'x-adapter-token': credentials.adapterToken } : {}),
      ...(session ? { authorization: 'Bearer ' + session.token } : {}),
    },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  })
  return { status: res.status, data: (await res.json()) as unknown }
}
async function send<K extends keyof Models>(
  model: K,
  status: number,
  path: string,
  options: Options = {},
) {
  const result = await raw(path, options)
  assert.equal(result.status, status, model + ' · ' + path.split('/').at(-1))
  return check(model, result.data)
}
const adapter = () => send('Adapter', 201, 'adapters')
const create = (credentials: Adapter, name = 'Léa') =>
  send('Admission', 201, 'games', { credentials, body: { name } })
const route = (p: Admission, suffix: string) => 'games/' + p.gameId + '/' + suffix
const prefix = (p: Admission) => 'rh:game:' + p.instanceId + ':'
const state = (session: Admission) =>
  send('State', 200, route(session, 'state'), { session, method: 'GET' })
const update = (session: Admission, body: object, endpoint = 'me') =>
  send('Ack', 200, route(session, endpoint), { method: 'PATCH', session, body })
const leave = (session: Admission) => send('Ack', 200, route(session, 'leave'), { session })
const start = (session: Admission) => send('Ack', 200, route(session, 'start'), { session })
function password(p: Admission) {
  assert(p.role === 'player' && p.password)
  return p.password
}
const join = (p: Admission, credentials: Adapter, name = 'Hugo') =>
  send('Admission', 200, route(p, 'join'), { credentials, body: { name, password: password(p) } })
async function reader(t: TestContext, a: Adapter) {
  const redis = new Redis({
    host: process.env.REDIS_HOST ?? '127.0.0.1',
    port: Number(process.env.RH_REDIS_PORT ?? 6379),
    username: a.username,
    password: a.redisPassword,
    lazyConnect: true,
    enableReadyCheck: false,
    enableOfflineQueue: false,
    retryStrategy: () => null,
    commandTimeout: 2000,
  })
  redis.on('error', () => {})
  t.after(() => redis.disconnect())
  await redis.connect()
  return redis
}
async function until(test: () => boolean) {
  for (let i = 0; i < 80; i++) {
    if (test()) return
    await delay(35)
  }
  assert.fail('Événement attendu absent')
}

test('Compose · santé, migration PostgreSQL et règles effectivement publiées', async () => {
  assert.equal((await fetch(base + '/health/ready')).status, 200)
  const sql =
    'SELECT (SELECT count(*) FROM maps),(SELECT count(*) FROM items),(SELECT count(*) FROM game_rules),(SELECT count(*) FROM migrations WHERE version=1)'
  const rows = execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'hamsters', '-d', 'hamsters', '-tAc', sql],
    { encoding: 'utf8' },
  )
  assert.equal(rows.trim(), '4|2|1|1')
  const host = await create(await adapter())
  assert.deepEqual((await state(host)).rules, rules)
  await leave(host)
})

test('ACL de lecture par partie et rôle, promotion, révocation du dernier accès et cloisonnement', async (t) => {
  const a = await adapter(),
    b = await adapter(),
    c = await adapter()
  const one = await create(a),
    two = await create(a, 'Milo')
  const events = prefix(one) + 'events'
  const first = await reader(t, a)
  await assert.rejects(first.publish(events, '{}'), /NOPERM/)
  await assert.rejects(first.get('test'), /NOPERM/)
  await assert.rejects(first.psubscribe(prefix(one) + '*'), /NOPERM/)
  assert.equal(await first.subscribe(events, prefix(two) + 'events'), 2)
  await assert.rejects((await reader(t, b)).subscribe(events), /NOPERM/)
  const viewer = await send('Admission', 200, route(one, 'spectate'), { credentials: b })
  await assert.rejects((await reader(t, b)).subscribe(prefix(two) + 'events'), /NOPERM/)
  await assert.rejects((await reader(t, b)).subscribe(prefix(one) + 'social'), /NOPERM/)
  assert.equal(await (await reader(t, b)).subscribe(events), 1)
  await update(one, { spectators: 'private' }, 'settings')
  await send('Problem', 401, route(one, 'state'), { session: viewer, method: 'GET' })
  await send('Problem', 403, route(one, 'spectate'), { credentials: b })
  await assert.rejects((await reader(t, b)).subscribe(events), /NOPERM/)
  const privateViewer = await send('Admission', 200, route(one, 'spectate'), {
    credentials: b,
    body: { password: password(one) },
  })
  const guest = await join(one, b)
  const promoted = await reader(t, b)
  await promoted.subscribe(events, prefix(one) + 'social')
  const access = await send('Access', 200, route(one, 'access'), {
    credentials: b,
    session: guest,
    method: 'GET',
  })
  assert.equal(access.role, 'player')
  await send('Problem', 403, route(one, 'access'), { credentials: c, session: guest, method: 'GET' })
  await send('Problem', 401, route(two, 'state'), { session: guest, method: 'GET' })
  const resumed = await send('Admission', 200, route(one, 'resume'), { credentials: c, session: guest })
  await send('Problem', 401, route(one, 'heartbeat'), { session: guest })
  await until(() => promoted.status === 'end')
  await assert.rejects((await reader(t, b)).subscribe(prefix(one) + 'social'), /NOPERM/)
  const spectatorSocket = await reader(t, b)
  await spectatorSocket.subscribe(events)
  await leave(one)
  assert.equal((await state(resumed)).host, resumed.seat)
  assert.equal(
    (await send('PrivateCode', 200, route(one, 'code'), { method: 'GET', session: resumed })).password,
    password(one),
  )
  await leave(resumed)
  await until(() => spectatorSocket.status === 'end')
  await send('Problem', 404, route(one, 'state'), { session: privateViewer, method: 'GET' })
  await assert.rejects((await reader(t, a)).subscribe(events), /NOPERM/)
  assert.equal(await (await reader(t, a)).subscribe(prefix(two) + 'events'), 1)
  await leave(two)
})

test('HTTP + Redis réels · révisions, chat, mouvement, tir, inventaire et reprise après perte du dernier événement', async (t) => {
  const a = await adapter(),
    b = await adapter()
  const host = await create(a)
  const client = await reader(t, a)
  const logical: GameEvent[] = [],
    fx: FxEvent[] = [],
    social: SocialEvent[] = []
  const baseChannel = prefix(host)
  const channel = baseChannel + 'events'
  await client.subscribe(channel, baseChannel + 'fx', baseChannel + 'social')
  let leaked = false
  client.on('message', (ch, raw) => {
    if ([host.token, a.adapterToken, a.redisPassword, '"password":'].some((s) => raw.includes(s)))
      leaked = true
    const event = JSON.parse(raw)
    if (ch === channel) logical.push(event)
    else if (ch.endsWith(':fx')) fx.push(event)
    else social.push(event)
  })
  const guest = await join(host, b)
  await update(host, { hamsters: 1, map: 'small' }, 'settings')
  await update(host, { ready: true })
  const ack = await update(guest, { ready: true, color: 'black' })
  await send('Ack', 200, route(host, 'social'), { session: host, body: { kind: 'emote', emote: 'gg' } })
  await send('Ack', 200, route(guest, 'social'), {
    session: guest,
    body: { kind: 'chat', message: 'Bonne partie !' },
  })
  assert.equal((await state(guest)).revision, ack.revision)
  await start(host)
  const old = await state(host)
  const requestMove = () =>
    send('ActionAck', 200, route(host, 'actions'), {
      session: host,
      body: { kind: 'move', direction: 'right', steps: 2, turnId: 1, commandId: 'move1' },
    })
  const [m1, m2] = await Promise.all([requestMove(), requestMove()])
  assert.deepEqual(m1, m2)
  assert.equal((await state(guest)).revision, old.revision + 1)
  const body = { kind: 'rocket', direction: 'right', power: 55, angle: -35, commandId: 'r1', turnId: 1 }
  const shot = await send('ActionAck', 200, route(host, 'actions'), { session: host, body })
  // La trajectoire peut arriver avant l’état du tir, alors que le dernier état est encore
  // celui du déplacement. Seule la révision de l’accusé identifie les deux messages attendus.
  await until(
    () =>
      logical.some((event) => event.revision === shot.revision) &&
      fx.some((event) => event.revision === shot.revision),
  )
  client.disconnect()
  const last = logical.at(-1)!
  assert.equal(last.revision, shot.revision)
  assert.equal(last.type, 'actionResolved')
  assert.equal(last.data.action?.kind, 'rocket')
  assert(last.data.action.changedRows.length > 0)
  assert.equal(social.length, 2)
  for (const s of social) check('SocialEvent', s)
  assert.equal(fx.length, 1)
  check('FxEvent', fx[0])
  for (const [i, event] of logical.entries()) {
    check('GameEvent', event)
    assert.equal(event.revision, host.revision + i + 1)
    assert.equal(event.data.state.revision, event.revision)
  }
  assert(!leaked)
  const { resolutionUntil, serverTime } = last.data.state
  assert(resolutionUntil && resolutionUntil > serverTime)
  await delay(resolutionUntil - serverTime + 50)
  const heartbeat = await send('Ack', 200, route(host, 'heartbeat'), { session: host })
  assert.equal(heartbeat.revision, last.revision + 1)
  const fresh = await reader(t, a)
  await fresh.subscribe(channel)
  const recovered = await state(guest)
  assert.equal(recovered.turn?.id, 2)
  assert.notDeepEqual(recovered.terrain, old.terrain)
  assert.deepEqual(recovered.terrain, last.data.state.terrain)
  assert.equal(recovered.players[0].inventory.rocket, 2)
  assert.equal(recovered.revision, heartbeat.revision)
  await leave(host)
  await leave(guest)
})

test('deux confirmations concurrentes réelles · une seule équipe attribuée et une seule reprise', async () => {
  const a = await adapter(),
    b = await adapter(),
    c = await adapter()
  const host = await create(a),
    guest = await join(host, b)
  await update(host, { ready: true })
  await update(guest, { ready: true })
  await start(host)
  await leave(host)
  const waiting = await state(guest)
  assert.equal(waiting.phase, 'paused')
  const joinPath = route(host, 'join')
  const input = { name: 'Zora', password: password(host) }
  const offer = await send('Offer', 202, joinPath, { credentials: a, body: input })
  assert.equal(offer.name, 'Léa')
  const body = { ...input, confirmSeat: offer.seat, instanceId: offer.instanceId }
  const answers = await Promise.all([
    raw(joinPath, { credentials: a, body }),
    raw(joinPath, { credentials: c, body }),
  ])
  assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409])
  const winner = check('Admission', answers.find((r) => r.status === 200)!.data)
  assert.equal(check('Problem', answers.find((r) => r.status === 409)!.data).error.code, 'SEAT_TAKEN')
  assert.equal(winner.name, 'Léa')
  const now = await state(winner)
  assert.equal(now.players.length, 2)
  assert.equal(now.revision, waiting.revision + 1)
  assert.equal(now.phase, 'playing')
  assert.equal(now.turn?.id, waiting.turn?.id)
  assert.deepEqual(now.terrain, waiting.terrain)
  await send('Problem', 401, route(host, 'resume'), { credentials: a, session: host })
  await leave(winner)
  await leave(guest)
})
