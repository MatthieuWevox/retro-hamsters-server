import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../src/api/app.js'
import { fixture } from './fixtures.js'

test('Fastify vérifie le contrat avant exécution, ne reflète pas les données privées et plafonne les corps', async (t) => {
  const { directory, host, state, play } = fixture()
  const app = await api(directory, async () => true)
  t.after(() => app.close())
  const path = '/api/v2/games/' + host.gameId
  const headers = { authorization: 'Bearer ' + host.token }
  const bad = [
    { name: '12345678901234567' },
    { name: '' },
    { name: '\t' },
    { name: 32 },
    { name: 'Toto', seat: 4 },
  ]
  for (const payload of bad) {
    const reply = await app.inject({ method: 'POST', url: '/api/v2/games', payload })
    assert.equal(reply.statusCode, 400)
    assert.equal(reply.json().error.code, 'INVALID_REQUEST')
  }
  for (const payload of [
    { password: 7 },
    { password: '0' },
    { password: '00001' },
    { password: 'abc4' },
    {},
    { hamsters: '2' },
    { hamsters: 0 },
    { hamsters: 5 },
    { map: 'tiny' },
    { spectators: 'none' },
  ]) {
    const reply = await app.inject({ method: 'PATCH', url: path + '/settings', headers, payload })
    assert.equal(reply.statusCode, 400)
    assert(!reply.payload.includes(host.token))
  }
  const huge = await app.inject({
    method: 'PATCH',
    url: path + '/settings',
    headers,
    payload: { password: 'p'.repeat(2048) },
  })
  assert.equal(huge.statusCode, 413)
  assert.equal(huge.json().error.code, 'TOO_LARGE')
  assert.equal((await app.inject({ method: 'GET', url: path + '/state' })).statusCode, 401)
  assert.equal(
    (await app.inject({ method: 'GET', url: '/api/v2/games/123/state', headers })).statusCode,
    400,
  )
  const guest = play()
  const before = state()
  const fire = { kind: 'rocket', commandId: 'shot', turnId: 1, angle: 0, power: 10, direction: 'right' }
  for (const payload of [
    { ...fire, angle: 91 },
    { ...fire, power: 101 },
    { ...fire, power: 9 },
    { ...fire, power: undefined },
    { ...fire, angle: 4.7 },
    { ...fire, seat: 2 },
    { ...fire, turnId: 0 },
    { ...fire, commandId: '' },
    { ...fire, damage: 100 },
    { ...fire, kind: 'pistol' },
    { ...fire, kind: 'grenade', power: 101 },
    { ...fire, kind: 'grenade', power: 9 },
    { ...fire, kind: 'grenade', power: undefined },
    { kind: 'jump', turnId: 1, commandId: 'no-direction' },
    { kind: 'jump', direction: 'up', turnId: 1, commandId: 'vertical' },
    { kind: 'jump', direction: 'left', turnId: 1, commandId: 'distance', steps: 10 },
    { kind: 'dig', turnId: 1, commandId: 'dig' },
  ]) {
    const reply = await app.inject({ method: 'POST', url: path + '/actions', headers, payload })
    assert.equal(reply.statusCode, 400)
    assert.equal(reply.json().version, 2)
  }
  assert.deepEqual(state(), before)
  assert.equal(state(guest).turn?.seat, 1)
  const good = await app.inject({ method: 'POST', url: path + '/actions', headers, payload: fire })
  assert.equal(good.statusCode, 200)
  assert.equal(good.headers['cache-control'], 'no-store')
})
test('fréquence limitée, même format d’erreur pour les requêtes refusées', async (t) => {
  const { directory } = fixture()
  const app = await api(directory, async () => false)
  t.after(() => app.close())
  assert.equal((await app.inject('/health/ready')).statusCode, 503)
  for (let i = 0; i < 61; i++) {
    const result = await app.inject({ method: 'POST', url: '/api/v2/adapters', payload: {} })
    assert.equal(result.statusCode, i === 60 ? 429 : 201)
    if (i === 60) assert.equal(result.json().error.code, 'RATE_LIMITED')
  }
})

test('un quota commun épuisé laisse fonctionner présence, contrôle des droits et sondes', async (t) => {
  const { directory, host, adapter } = fixture()
  const app = await api(directory, async () => true)
  t.after(() => app.close())
  const path = '/api/v2/games/' + host.gameId
  const headers = { authorization: 'Bearer ' + host.token, 'x-adapter-token': adapter }
  const read = (suffix: string) => app.inject({ url: path + suffix, headers })
  for (let i = 0; i < 2400; i++) assert.equal((await read('/code')).statusCode, 200)
  assert.equal((await read('/state')).statusCode, 429)
  const check = await read('/access')
  assert.equal(check.statusCode, 200)
  assert.equal(Number(check.headers['x-ratelimit-limit']), 12000)
  const pulse = await app.inject({ method: 'POST', url: path + '/heartbeat', headers, payload: {} })
  assert.equal(pulse.statusCode, 200)
  assert.equal(Number(pulse.headers['x-ratelimit-remaining']), 2399)
  for (const name of ['ready', 'live'])
    assert.equal((await app.inject('/health/' + name)).statusCode, 200)
})
