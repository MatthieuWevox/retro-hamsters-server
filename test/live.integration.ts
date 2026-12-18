import { test, type TestContext } from 'node:test'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Ajv } from 'ajv'
import { Redis } from 'ioredis'
import type { Adapter, Admission, Models, GameEvent, FxEvent, SocialEvent } from '../src/contract.js'
import protocol from '../src/protocol.v2.json' with { type: 'json' }
import { physics, rules } from './fixtures.js'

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
  const res = await fetch(base + '/api/v2/' + path, {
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

async function observe(t: TestContext, a: Adapter, host: Admission) {
  const client = await reader(t, a)
  const logical: GameEvent[] = [],
    fx: FxEvent[] = [],
    social: SocialEvent[] = []
  let leaked = false
  const secrets = [host.token, a.adapterToken, a.redisPassword, '"password":']
  client.on('message', (channel, raw) => {
    if (secrets.some((s) => raw.includes(s))) leaked = true
    const event = JSON.parse(raw)
    if (channel.endsWith(':events')) logical.push(event)
    else if (channel.endsWith(':fx')) fx.push(event)
    else social.push(event)
  })
  await client.subscribe(prefix(host) + 'events', prefix(host) + 'fx', prefix(host) + 'social')

  // HTTP, état et trajectoire peuvent arriver dans n’importe quel ordre. Seule la révision les relie.
  async function resolved(revision: number) {
    const matches = (e: GameEvent | FxEvent) => e.revision === revision
    await until(() => logical.some(matches) && fx.some(matches))
    const events = logical.filter(matches)
    const effects = fx.filter(matches)
    assert.equal(events.length, 1)
    assert.equal(effects.length, 1)
    assert(!leaked)
    const event = check('GameEvent', events[0])
    assert.equal(event.type, 'actionResolved')
    return { event, effect: check('FxEvent', effects[0]) }
  }
  return { client, logical, fx, social, resolved }
}

test('Compose · santé, migration PostgreSQL et règles effectivement publiées', async () => {
  assert.equal((await fetch(base + '/health/ready')).status, 200)
  const sql =
    'SELECT (SELECT count(*) FROM maps),(SELECT count(*) FROM items),(SELECT count(*) FROM game_rules),(SELECT count(*) FROM migrations WHERE version IN (1,2,3,4))'
  const rows = execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'hamsters', '-d', 'hamsters', '-tAc', sql],
    { encoding: 'utf8' },
  )
  assert.equal(rows.trim(), '4|3|1|4')
  assert.deepEqual(await send('Physics', 200, 'physics', { method: 'GET' }), physics)
  const host = await create(await adapter())
  assert.deepEqual((await state(host)).rules, {
    ...rules,
    burrowChance: Number(process.env.BURROW_CHANCE || 30),
  })
  await leave(host)
})

test('migration du souffle sur un ancien catalogue et conservation des valeurs personnalisées', () => {
  const migration = readFileSync(new URL('../db/004_rocket_wave.sql', import.meta.url), 'utf8')
  // La table temporaire masque le catalogue sans toucher aux parties de la pile.
  const input = `BEGIN;
CREATE TEMP TABLE game_rules (version integer, original integer, physics jsonb);
INSERT INTO game_rules
SELECT 1, r, jsonb_set('${JSON.stringify(physics)}'::jsonb, '{rocket,waveRadius}',to_jsonb(r))
FROM unnest(ARRAY[0,7,9,14,16]) AS r;
${migration}
${migration}
SELECT original, physics FROM game_rules ORDER BY original;
ROLLBACK;`
  const rows = execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'postgres',
      'psql',
      '-X',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'hamsters',
      '-d',
      'hamsters',
      '-qAt',
    ],
    { input, encoding: 'utf8' },
  )
    .trim()
    .split('\n')
  assert.equal(rows.length, 5)
  for (const row of rows) {
    const [original, value] = row.split('|')
    assert.deepEqual(JSON.parse(value), {
      ...physics,
      rocket: { ...physics.rocket, waveRadius: original === '14' ? 9 : Number(original) },
    })
  }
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
  const { client, logical, fx, social, resolved } = await observe(t, a, host)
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
      body: { kind: 'move', direction: 'right', steps: 1, turnId: 1, commandId: 'move1' },
    })
  const [m1, m2] = await Promise.all([requestMove(), requestMove()])
  assert.deepEqual(m1, m2)
  assert.equal((await state(guest)).revision, old.revision + 1)
  const body = { kind: 'rocket', direction: 'right', power: 55, angle: -35, commandId: 'r1', turnId: 1 }
  const shot = await send('ActionAck', 200, route(host, 'actions'), { session: host, body })
  const { event: last } = await resolved(shot.revision)
  client.disconnect()
  assert.equal(last.revision, shot.revision)
  assert.equal(last.data.action?.kind, 'rocket')
  assert(last.data.action.changedRows.length > 0)
  assert.equal(social.length, 2)
  for (const s of social) check('SocialEvent', s)
  assert.equal(fx.length, 1)
  for (const [i, event] of logical.entries()) {
    check('GameEvent', event)
    assert.equal(event.revision, host.revision + i + 1)
    assert.equal(event.data.state.revision, event.revision)
  }
  const { resolutionUntil, serverTime } = last.data.state
  assert(resolutionUntil && resolutionUntil > serverTime)
  await delay(resolutionUntil - serverTime + 50)
  const heartbeat = await send('Ack', 200, route(host, 'heartbeat'), { session: host })
  assert.equal(heartbeat.revision, last.revision + 1)
  const fresh = await observe(t, a, host)
  const recovered = await state(guest)
  assert.equal(recovered.turn?.id, 2)
  assert.notDeepEqual(recovered.terrain, old.terrain)
  assert.deepEqual(recovered.terrain, last.data.state.terrain)
  const full = { rocket: null, grenade: null, pistol: 10 }
  assert.deepEqual(recovered.players[0].inventory, full)
  assert.equal(recovered.revision, heartbeat.revision)
  // La reconnexion doit aussi permettre de recevoir les nouvelles actions, une fois chacune.
  let terrain = recovered.terrain
  for (const [session, body] of [
    [guest, { kind: 'grenade', direction: 'left', power: 10, angle: -90, commandId: 'g1', turnId: 2 }],
    [host, { kind: 'pistol', direction: 'right', angle: 90, commandId: 'p1', turnId: 3 }],
  ] as const) {
    const fire = () => send('ActionAck', 200, route(session, 'actions'), { session, body })
    const receipt = await fire()
    assert.deepEqual(await fire(), receipt)
    const { event } = await fresh.resolved(receipt.revision)
    assert.equal(event.data.action?.kind, body.kind)
    assert.deepEqual(event.data.action.changedRows, [])
    const snapshot = event.data.state
    assert.deepEqual(snapshot.players[1].inventory, full)
    assert.equal(snapshot.players[0].inventory.pistol, body.kind === 'pistol' ? 9 : 10)
    assert.deepEqual(snapshot.terrain, terrain)
    if (body.kind === 'grenade') {
      await delay(snapshot.resolutionUntil! - snapshot.serverTime + 50)
      const next = await state(host)
      assert.equal(next.turn?.id, 3)
      await until(() => fresh.logical.some((e) => e.revision === receipt.revision + 1))
      const blast = fresh.logical.find((e) => e.revision === receipt.revision + 1)
      assert(blast && blast.type === 'actionResolved')
      const { action, state: result } = check('GameEvent', blast).data
      assert(action?.kind === 'grenade' && action.impact)
      assert(action.changedRows.length > 0 && action.falls.length > 0)
      assert.notDeepEqual(result.terrain, terrain)
      assert.deepEqual(next.terrain, result.terrain)
      terrain = next.terrain
    }
  }
  await leave(host)
  await leave(guest)
})

test('HTTP + Redis réels · un saut autorisé synchronise position et animation sans fermer le tour', async (t) => {
  const credentials = await adapter()
  const host = await create(credentials)
  const guest = await join(host, credentials)
  await update(host, { hamsters: 1, map: 'small' }, 'settings')
  await update(host, { ready: true })
  await update(guest, { ready: true })
  await start(host)
  let before = await state(host)
  // En duel, au moins une des deux places est à la surface.
  if (before.players[0].hamsters[0].y > before.players[1].hamsters[0].y) {
    await send('ActionAck', 200, route(host, 'actions'), {
      session: host,
      body: { kind: 'pass', commandId: 'pass', turnId: 1 },
    })
    const pending = await state(host)
    if (pending.resolutionUntil) await delay(pending.resolutionUntil - pending.serverTime + 50)
    before = await state(guest)
  }
  assert.equal(before.phase, 'playing')
  const turn = before.turn!
  const session = turn.seat === 1 ? host : guest
  const { resolved } = await observe(t, credentials, host)
  const direction = turn.seat === 1 ? 'right' : 'left'
  const jump = await send('ActionAck', 200, route(host, 'actions'), {
    session,
    body: { kind: 'jump', direction, commandId: 'jump', turnId: turn.id },
  })
  const { event, effect } = await resolved(jump.revision)
  assert.equal(event.data.action?.kind, 'jump')
  const after = await state(session === host ? guest : host)
  assert.equal(after.turn?.deadline, turn.deadline)
  assert.equal(after.turn?.id, turn.id)
  assert.deepEqual(after.players, event.data.state.players)
  assert.deepEqual(effect.points[0], event.data.action.from)
  const { x, y } = after.players[turn.seat - 1].hamsters[0]
  assert.notEqual(x, event.data.action.from.x)
  assert.deepEqual(effect.points.at(-1), { x, y })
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
