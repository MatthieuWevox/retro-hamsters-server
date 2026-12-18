import assert from 'node:assert/strict'
import test from 'node:test'
import type { Action } from '../src/contract.js'
import { code, fixture, physics, rules } from './fixtures.js'

test('lobby à quatre, noms normalisés, mot de passe, couleurs et transfert dans l’ordre d’arrivée', () => {
  const { call, host, password, adapter, other, directory, state, bus } = fixture()
  assert.match(host.gameId, /^\d{6}$/)
  assert.match(password, /^\d{4}$/)
  assert.deepEqual(state().settings, { hamsters: 3, map: 'medium', spectators: 'public' })
  const viewer = call((r, t) => r.spectate(undefined, other, t))
  const next = password === '0007' ? '0008' : '0007'
  call((r, t) => r.configure(host.token, { password: next, spectators: 'private' }, t))
  assert.throws(() => state(viewer), code('SESSION_INVALID'))
  const join = (name: string, pass = next) => call((r, t) => r.join({ name, password: pass }, other, t))
  assert.throws(() => join('Lou', password), code('BAD_PASSWORD'))
  assert.throws(() => join('  le\u0301a  '), code('NAME_TAKEN'))
  assert.throws(() => join(' '), code('INVALID_REQUEST'))
  assert.throws(() => call((r, t) => r.spectate(undefined, adapter, t)), code('BAD_PASSWORD'))
  const max = join('Max')
  assert('token' in max)
  const zoe = join('Zoé')
  assert('token' in zoe)
  const sol = join('Sol')
  assert('token' in sol)
  assert.throws(() => join('Bob'), code('GAME_FULL'))
  assert.deepEqual(
    state().players.map((p) => p.color),
    ['red', 'blue', 'green', 'white'],
  )
  assert.throws(() => call((r, t) => r.edit(max.token, { color: 'red' }, t)), code('COLOR_TAKEN'))
  assert.throws(() => call((r, t) => r.start(max.token, t)), code('FORBIDDEN'))
  assert.throws(() => call((r, t) => r.start(host.token, t)), code('NOT_READY'))
  for (const person of [host, max, zoe, sol]) call((r, t) => r.edit(person.token, { ready: true }, t))
  call((r, t) => r.configure(host.token, { map: 'large' }, t))
  assert(state().players.every((p) => !p.ready))
  call((r, t) => r.leave(host.token, t))
  assert.equal(state(max).host, 2)
  assert.equal(
    call((r) => r.code(max.token).password),
    next,
  )
  const newPlayer = join('Fred')
  assert('token' in newPlayer)
  assert.deepEqual(state(max).order, [2, 3, 4, 1])
  for (const person of [max, zoe, sol, newPlayer]) call((r, t) => r.leave(person.token, t))
  assert.throws(() => state(viewer), code('GAME_NOT_FOUND'))
  assert.equal(bus.rights.get(adapter)?.size, 0)
  assert.equal(bus.rights.get(other)?.size, 0)
  assert.throws(() => directory.inRoom(host.gameId, () => {}), code('GAME_NOT_FOUND'))
})

test('lecture seule, même dans le lobby, messages et disponibilité interdits', () => {
  const { call, host, state, other, play } = fixture()
  const viewer = call((r, t) => r.spectate(undefined, other, t))
  const before = state()
  for (const attempt of [
    () => call((r) => r.code(viewer.token)),
    () => call((r, t) => r.edit(viewer.token, { ready: true }, t)),
    () => call((r, t) => r.configure(viewer.token, { hamsters: 1 }, t)),
    () => call((r, t) => r.start(viewer.token, t)),
    () => call((r, t) => r.social(viewer.token, { kind: 'emote', emote: 'gg' }, t)),
    () => call((r, t) => r.social(viewer.token, { kind: 'chat', message: 'Test' }, t)),
  ])
    assert.throws(attempt, code('FORBIDDEN'))
  assert.deepEqual(state(), before)
  play()
  assert.throws(
    () => call((r, t) => r.act(viewer.token, { kind: 'pass', commandId: 'x', turnId: 1 }, t)),
    code('FORBIDDEN'),
  )
  assert.deepEqual(state(viewer), state(host))
})

test('autorité des tours et déduplication des actions, même après rotation du jeton', () => {
  const { play, host, adapter, state, call, bus, advance } = fixture()
  const guest = play()
  const before = state()
  const move: Action = { kind: 'move', commandId: 'step.01', turnId: 1, direction: 'right', steps: 2 }
  assert.throws(() => call((r, t) => r.act(guest.token, move, t)), code('NOT_YOUR_TURN'))
  assert.throws(
    () => call((r, t) => r.act(host.token, { ...move, turnId: 7, commandId: 'stale' }, t)),
    code('STALE_TURN'),
  )
  assert.deepEqual(state(), before)
  const receipt = call((r, t) => r.act(host.token, move, t))
  const count = bus.history.length
  assert.deepEqual(
    call((r, t) => r.act(host.token, { ...move }, t)),
    receipt,
  )
  assert.equal(bus.history.length, count)
  assert.equal(state().players[0].hamsters[0].x, before.players[0].hamsters[0].x + 2)
  assert.throws(
    () => call((r, t) => r.act(host.token, { ...move, steps: 1 }, t)),
    code('COMMAND_CONFLICT'),
  )
  const renewed = call((r, t) => r.resume(host.token, adapter, t))
  assert.throws(() => state(), code('SESSION_INVALID'))
  assert.deepEqual(
    call((r, t) => r.act(renewed.token, move, t)),
    receipt,
  )
  const shot: Action = { kind: 'pistol', angle: 0, direction: 'right', turnId: 1, commandId: 'p1' }
  const ack = call((r, t) => r.act(renewed.token, shot, t))
  assert.equal(state(renewed).phase, 'resolving')
  assert.equal(state(renewed).players[0].inventory.pistol, 9)
  assert.throws(
    () => call((r, t) => r.act(renewed.token, { ...shot, commandId: 'p2' }, t)),
    code('WRONG_PHASE'),
  )
  advance(900)
  assert.equal(state(guest).turn?.seat, guest.seat)
  assert.equal(state(guest).players[1].hamsters[0].hp, 60)
  assert.deepEqual(
    call((r, t) => r.act(renewed.token, shot, t)),
    ack,
  )
  assert.equal(state(guest).players[0].inventory.pistol, 9)
  assert.equal(state(guest).players[1].inventory.pistol, 10)
  const events = bus.history.filter((e) => 'data' in e)
  assert(events.every((e, i) => e.revision === i + 1 && e.data.state.revision === e.revision))
  assert(!JSON.stringify(bus.history).includes(renewed.token))
  assert(!JSON.stringify(bus.history).includes('password'))
})

test('saut synchronisé, puis grenade au même tour, droits contrôlés et effets dédupliqués', () => {
  const { host, play, call, other, state, bus, advance } = fixture()
  const guest = play()
  const viewer = call((r, t) => r.spectate(undefined, other, t))
  advance(1250)
  const before = state()
  const inventory = { rocket: null, grenade: null, pistol: 10 }
  assert.equal(before.rules.defaultWeapon, 'rocket')
  for (const player of before.players) assert.deepEqual(player.inventory, inventory)
  const act = (token: string, action: Action) => call((r, t) => r.act(token, action, t))
  const jump: Action = { kind: 'jump', turnId: 1, commandId: 'j1', direction: 'right' }
  const grenade: Action = {
    kind: 'grenade',
    turnId: 1,
    commandId: 'g1',
    direction: 'right',
    angle: 90,
    power: 100,
  }
  for (const command of [jump, grenade]) {
    assert.throws(() => act(viewer.token, command), code('FORBIDDEN'))
    assert.throws(() => act(guest.token, command), code('NOT_YOUR_TURN'))
    assert.throws(
      () => act(host.token, { ...command, turnId: 2, commandId: 'stale-' + command.kind }),
      code('STALE_TURN'),
    )
  }
  assert.deepEqual(state(), before)
  function applyOnce(command: Action) {
    const n = bus.history.length
    const receipt = act(host.token, command)
    assert.deepEqual(act(host.token, command), receipt)
    const events = bus.history.slice(n)
    assert.equal(events.length, 2)
    const effect = events.find((e) => e.type === 'trajectory')
    const event = events.find((e) => e.type === 'actionResolved')
    assert(effect && event && 'data' in event)
    assert.equal(effect.revision, receipt.revision)
    assert.equal(event.revision, receipt.revision)
    assert.equal(event.data.action?.kind, command.kind)
    assert.deepEqual(event.data.state, state(viewer))
    assert.deepEqual(state(guest), state(host))
    assert.deepEqual(state(guest).players[0].inventory, inventory)
    return receipt
  }
  const receipt = applyOnce(jump)
  assert.equal(state().phase, 'playing')
  assert.deepEqual(state().turn, before.turn)
  assert.notDeepEqual(state().players[0].hamsters[0], before.players[0].hamsters[0])
  assert.throws(() => act(host.token, { ...jump, direction: 'left' }), code('COMMAND_CONFLICT'))
  applyOnce(grenade)
  assert.equal(state().phase, 'resolving')
  assert.deepEqual(act(host.token, jump), receipt)
  assert.throws(() => act(host.token, { ...jump, commandId: 'j2' }), code('WRONG_PHASE'))
})

test('tour à 60 s pile et absence hors tour, puis résolution avant la pause', () => {
  const { host, play, advance, state, call } = fixture()
  const guest = play()
  advance(59999, host, guest)
  assert.equal(state().turn?.remainingMs, 1)
  advance(1, host, guest)
  assert.equal(state().turn?.seat, guest.seat)
  call((r, t) => r.leave(host.token, t))
  assert.equal(state(guest).phase, 'playing')
  call((r, t) =>
    r.act(guest.token, { kind: 'pistol', angle: 0, direction: 'left', turnId: 2, commandId: 'x' }, t),
  )
  assert.equal(state(guest).phase, 'resolving')
  advance(800)
  const paused = state(guest)
  assert.equal(paused.phase, 'paused')
  assert.equal(paused.turn?.remainingMs, 60000)
  assert.equal(paused.players[0].hamsters[0].hp, 60)
  assert.equal(paused.pausedSeat, 1)
})

test('priorité au titulaire, un ancien jeton ne peut plus recevoir ni piloter la place', () => {
  const { host, play, advance, state, call, other, adapter, password, bus } = fixture()
  const guest = play()
  advance(14999, guest)
  assert.equal(state(guest).phase, 'playing')
  advance(1, guest)
  assert.equal(state(guest).phase, 'paused')
  assert.equal(bus.rights.get(adapter)?.size, 0)
  assert.throws(() => state(host), code('SESSION_AWAY'))
  const proposal = call((r, t) => r.join({ name: 'Hugo', password }, other, t))
  assert('confirm' in proposal)
  const renewed = call((r, t) => r.resume(host.token, adapter, t))
  assert.equal(state(renewed).turn?.remainingMs, 45000)
  assert.throws(
    () =>
      call((r, t) =>
        r.join(
          { name: 'Hugo', password, confirmSeat: proposal.seat, instanceId: proposal.instanceId },
          other,
          t,
        ),
      ),
    code('SEAT_TAKEN'),
  )
  assert.throws(() => call((r, t) => r.resume(host.token, other, t)), code('SESSION_INVALID'))
})

test('reprise par Hugo de la place de Léa, compteurs, terrain, tour et inventaire gelés', () => {
  const { host, play, advance, state, call, other, password } = fixture(12)
  const guest = play(2)
  call((r, t) =>
    r.act(host.token, { kind: 'pistol', direction: 'left', angle: 90, turnId: 1, commandId: 'p1' }, t),
  )
  advance(state().resolutionUntil! - state().serverTime, host, guest)
  // Deux actions ordinaires produisent 40 puis 17 points de dégâts sur le hamster nº 2.
  call((r, t) =>
    r.act(guest.token, { kind: 'pistol', direction: 'right', angle: 0, turnId: 2, commandId: 'p' }, t),
  )
  advance(state().resolutionUntil! - state().serverTime + 60000, host, guest)
  call((r, t) =>
    r.act(
      guest.token,
      { kind: 'rocket', direction: 'left', angle: 25, power: 29, turnId: 4, commandId: 'r' },
      t,
    ),
  )
  advance(state().resolutionUntil! - state().serverTime + 120000 + 28000, host, guest)
  assert.equal(state().players[0].hamsters[1].hp, 43)
  advance(15000, guest)
  const paused = state(guest)
  assert.equal(paused.phase, 'paused')
  assert.equal(paused.turn?.hamster, 2)
  assert.equal(paused.turn?.remainingMs, 17000)
  advance(175000, guest)
  const offer = call((r, t) => r.join({ name: 'Hugo', password }, other, t))
  assert('confirm' in offer && offer.name === 'Léa')
  assert.deepEqual(state(guest).turn, paused.turn)
  const take = () =>
    call((r, t) =>
      r.join(
        { name: 'Hugo', password, confirmSeat: offer.seat, instanceId: offer.instanceId },
        other,
        t,
      ),
    )
  const result = take()
  assert('token' in result && result.name === 'Léa')
  assert.throws(take, code('SEAT_TAKEN'))
  assert.throws(() => call((r, t) => r.resume(host.token, other, t)), code('SESSION_INVALID'))
  const after = state(result)
  assert.equal(after.turn?.remainingMs, 17000)
  assert.equal(after.elapsedMs, paused.elapsedMs)
  assert.deepEqual(after.terrain, paused.terrain)
  assert.deepEqual(after.players[0].inventory, { rocket: null, grenade: null, pistol: 9 })
  assert.deepEqual(after.players[0].inventory, paused.players[0].inventory)
  assert.deepEqual(after.players[0].hamsters, paused.players[0].hamsters)
  assert.deepEqual(after.order, paused.order)
  advance(17000, result, guest)
  assert.equal(state(guest).turn?.seat, 2)
})

test('partie vide conservée dix minutes, spectateur sans influence, droits retirés', () => {
  const { play, call, state, other, advance, bus, adapter } = fixture()
  play()
  const viewer = call((r, t) => r.spectate(undefined, other, t))
  advance(rules.absenceMs + rules.emptyMs - 1, viewer)
  assert.equal(state(viewer).phase, 'paused')
  advance(1)
  assert.throws(() => state(viewer), code('GAME_NOT_FOUND'))
  assert.equal(bus.rights.get(other)?.size, 0)
  advance(15 * 60000)
  assert(!bus.rights.has(other) && !bus.rights.has(adapter))
})

test('à 30 minutes exactement, attrition simultanée une fois par tour puis égalité', () => {
  const { host, play, state, advance, call, adapter } = fixture()
  const guest = play(4)
  advance(rules.suddenDeathMs - 1, host, guest)
  assert.equal(state().players[1].hamsters[3].hp, 100)
  advance(1, host, guest)
  assert(state().players.every((p) => p.hamsters.every((h) => h.hp === 95)))
  advance(15000, guest)
  assert.equal(state(guest).phase, 'paused')
  advance(120000, guest)
  const renewed = call((r, t) => r.resume(host.token, adapter, t))
  assert.equal(state(renewed).elapsedMs, rules.suddenDeathMs + 15000)
  assert(state(renewed).players.every((p) => p.hamsters.every((h) => h.hp === 95)))
  advance(19 * 60000 - 15000, guest, renewed)
  assert.deepEqual(state(guest).result, { kind: 'draw' })
  assert.equal(state(guest).phase, 'finished')
  assert.throws(
    () => call((r, t) => r.act(guest.token, { commandId: 'end', turnId: 49, kind: 'pass' }, t)),
    code('WRONG_PHASE'),
  )
})
test('la fin exacte des 60 secondes prime sur une absence simultanée', () => {
  const { play, host, advance, state } = fixture()
  const guest = play()
  advance(45000, host, guest)
  advance(15000, guest)
  const next = state(guest)
  assert.equal(next.phase, 'playing')
  assert.equal(next.turn?.seat, guest.seat)
  assert.equal(next.turn?.remainingMs, 60000)
  assert(!next.players[0].connected)
})

test('réponse de reprise perdue, preuve liée à la session et désactivée au premier battement', () => {
  const { play, host, adapter, other, state, call, bus } = fixture()
  play()
  const id = 'a'.repeat(43)
  const renew = (at = adapter, nonce: string | undefined = id) =>
    call((r, t) => r.resume(host.token, at, t, nonce))
  const admitted = renew()
  const count = bus.history.length
  assert(renew().token === admitted.token)
  assert.equal(renew().revision, admitted.revision)
  assert.equal(bus.history.length, count)
  assert(!JSON.stringify(bus.history).includes(id))
  assert.throws(() => renew(other), code('SESSION_INVALID'))
  assert.throws(() => renew(adapter, 'b'.repeat(43)), code('SESSION_INVALID'))
  assert.throws(() => call((r, t) => r.resume(host.token, adapter, t)), code('SESSION_INVALID'))
  assert.throws(() => state(host), code('SESSION_INVALID'))
  call((r, t) => r.heartbeat(admitted.token, t))
  assert.throws(() => renew(), code('SESSION_INVALID'))
})

test('une répétition de reprise ne réinitialise pas le délai d’absence', () => {
  const { play, host, adapter, state, call, advance } = fixture()
  const guest = play()
  const renew = () => call((r, t) => r.resume(host.token, adapter, t, 'x'.repeat(43)))
  renew()
  advance(14000, guest)
  renew()
  advance(1000, guest)
  assert.equal(state(guest).phase, 'paused')
  assert.throws(() => renew(), code('SESSION_INVALID'))
})

test('aucune anticipation ni double détonation malgré une reprise pendant la mèche', () => {
  const { play, host, call, advance, state, bus, other } = fixture()
  const guest = play()
  const input = {
    kind: 'grenade',
    turnId: 1,
    commandId: 'fuse',
    angle: -90,
    power: 10,
    direction: 'right',
  } as const
  const initial = state()
  const receipt = call((r, t) => r.act(host.token, input, t))
  const launch = state()
  assert.deepEqual(launch.terrain, initial.terrain)
  assert.equal(launch.resolutionUntil, launch.serverTime + physics.fuseMs + 580)
  const resumed = call((r, t) => r.resume(host.token, other, t))
  advance(physics.fuseMs - 1, resumed, guest)
  const before = state(guest)
  assert.deepEqual(before.players, launch.players)
  assert.deepEqual(before.terrain, initial.terrain)
  assert.equal(before.phase, 'resolving')
  advance(1, resumed, guest)
  const after = state(resumed)
  assert.equal(after.revision, before.revision + 1)
  assert.equal(after.phase, 'resolving')
  assert(after.players[0].hamsters[0].hp < 100)
  assert.notDeepEqual(after.terrain, initial.terrain)
  assert.deepEqual(
    call((r, t) => r.act(resumed.token, input, t)),
    receipt,
  )
  assert.deepEqual(state(guest), after)
  advance(580, resumed, guest)
  assert.equal(state(guest).turn?.seat, 2)
  assert.deepEqual(state(guest).terrain, after.terrain)
  assert.equal(bus.history.filter((e) => e.type === 'trajectory').length, 1)
  assert.equal(bus.history.filter((e) => e.type === 'actionResolved').length, 2)
})

test('une grenade mortelle termine la partie après la détonation même si le tireur part', () => {
  const { host, play, advance, state, call, bus } = fixture(42, { ...rules, hp: 30 })
  const guest = play()
  call((r, t) =>
    r.act(
      host.token,
      { kind: 'grenade', direction: 'left', power: 10, angle: -90, commandId: 'finale', turnId: 1 },
      t,
    ),
  )
  call((r, t) => r.leave(host.token, t))
  advance(physics.fuseMs - 1, guest)
  assert.equal(state(guest).players[0].hamsters[0].hp, 30)
  advance(1, guest)
  assert.equal(state(guest).players[0].hamsters[0].hp, 0)
  assert.equal(state(guest).result, null)
  advance(580, guest)
  assert.deepEqual(state(guest).result, { kind: 'winner', seat: 2, name: guest.name })
  assert.equal(bus.history.filter((e) => e.type === 'finished').length, 1)
})
