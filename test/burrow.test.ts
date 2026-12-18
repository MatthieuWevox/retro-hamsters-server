import assert from 'node:assert/strict'
import test from 'node:test'
import type { MapProfile, Player, Turn } from '../src/contract.js'
import { living, Simulation } from '../src/engine/simulation.js'
import { Random } from '../src/engine/support.js'
import { generate } from '../src/engine/terrain.js'
import { fixture, rules, physics } from './fixtures.js'

function board(map: MapProfile, seats: number, count: number, seed: number, burrowChance = 100) {
  const players: Player[] = Array.from({ length: seats }, (_, i) => ({
    seat: i + 1,
    name: 'Équipe ' + (i + 1),
    color: rules.palette[i],
    connected: true,
    ready: true,
    inventory: { pistol: 10, rocket: null, grenade: null },
    hamsters: [],
  }))
  const random = new Random(seed)
  const ground = generate(map, players, count, { ...rules, burrowChance }, random)
  const pieces = living(players)
  const buried = pieces.filter(({ unit }) => {
    for (let row = 0; row < unit.y - rules.height; row++) if (ground.solid(unit.x, row)) return true
    return false
  })
  return { ground, players, pieces, buried, wind: random.between(-rules.maxWind, rules.maxWind) }
}

test('tirage par carte reproductible, sans modifier les manches sans terrier', () => {
  const small = rules.maps[0]
  assert.deepEqual(board(small, 2, 1, 42, 30), board(small, 2, 1, 42, 0))
  assert.equal(board(small, 2, 1, 5, 0).buried.length, 0)
  assert.deepEqual(board(small, 2, 1, 5, 30), board(small, 2, 1, 5, 100))
  assert.equal(board(small, 2, 1, 2, 30).buried[0].seat, 2)

  let count = 0
  const slots = new Set<string>()
  for (let seed = 0; seed < 256; seed++) {
    const { buried } = board(small, 4, 4, seed, 30)
    assert(buried.length <= 1)
    if (buried.length) {
      count++
      slots.add(buried[0].seat + '/' + buried[0].unit.number)
    }
  }
  assert(count > 256 * 0.25 && count < 256 * 0.35)
  assert.equal(slots.size, 16)
})

test('le plafond résiste au saut, puis le cratère et la remontée persistent aux tours suivants', () => {
  const { play, state, host, call, advance } = fixture(5, { ...rules, burrowChance: 30 })
  const guest = play()
  const before = state()
  const snapshot = structuredClone(before)
  const jump = { kind: 'jump', direction: 'right', turnId: 1, commandId: 'j1' } as const
  call((r, t) => r.act(host.token, jump, t))
  const inside = state().players[0].hamsters[0]
  assert.equal(inside.y, 57)
  assert.equal(inside.x, 41)
  call((r, t) =>
    r.act(host.token, { ...jump, commandId: 'r', kind: 'rocket', angle: 90, power: 100 }, t),
  )
  const shot = state()
  assert.equal(shot.phase, 'resolving')
  assert.equal(shot.players[0].hamsters[0].hp, rules.hp)
  assert.notDeepEqual(shot.terrain, before.terrain)
  assert.deepEqual(before, snapshot)
  advance(shot.resolutionUntil! - shot.serverTime, host, guest)
  call((r, t) => r.act(guest.token, { kind: 'pass', commandId: 'p', turnId: 2 }, t))
  advance(250, host, guest)
  call((r, t) => r.act(host.token, { ...jump, commandId: 'j2', turnId: 3 }, t))
  const after = state()
  assert.deepEqual(after.players[0].hamsters[0], { number: 1, x: 48, y: 43, hp: rules.hp })
  assert.equal(after.turn?.id, 3)
  assert.deepEqual(after.terrain, shot.terrain)
  assert.deepEqual(state(guest), after)
})

test('un terrier fermé, un sol intact et une sortie en un saut sur les 48 configurations', () => {
  for (const map of rules.maps)
    for (let seats = 2; seats <= 4; seats++)
      for (let count = 1; count <= 4; count++)
        for (let seed = 0; seed < 18; seed++) {
          const { ground, players, pieces, buried } = board(map, seats, count, seed)
          assert.equal(buried.length, 1)
          const { seat, unit } = buried[0]
          const { x, y } = unit
          const ceiling = y - 23
          assert(y - Math.floor(rules.height / 2) - ceiling > rules.rocket.radius)
          for (let i = x - 4; i <= x + 4; i++) {
            assert(ground.solid(i, ceiling))
            assert(ground.solid(i, y + 1))
          }
          for (let j = ceiling + 1; j <= y; j++) {
            for (let i = x - 3; i <= x + 3; i++) assert(!ground.solid(i, j))
            assert(ground.solid(x - 5, j))
            assert(ground.solid(x + 5, j))
          }
          for (const piece of pieces) {
            const h = piece.unit
            assert(ground.solid(h.x, h.y + 1))
            for (const other of pieces)
              if (other !== piece) assert(Math.abs(h.x - other.unit.x) >= rules.width)
          }

          const team = players[seat - 1]
          const turn: Turn = {
            id: 1,
            seat,
            hamster: unit.number,
            wind: seed % 2 ? -8 : 8,
            deadline: 60000,
            remainingMs: 60000,
          }
          const sim = new Simulation(ground, players, rules, physics)
          const offset = (seed % 3) - 1
          if (offset)
            sim.apply(
              {
                turnId: 1,
                commandId: 'm',
                kind: 'move',
                steps: 1,
                direction: offset > 0 ? 'right' : 'left',
              },
              team,
              turn,
            )
          const { report, endsTurn } = sim.apply(
            { turnId: 1, commandId: 'r', kind: 'rocket', angle: 90, power: 100, direction: 'right' },
            team,
            turn,
          )
          assert(endsTurn)
          assert.deepEqual(report.impact, { x: x + offset, y: ceiling })
          assert.deepEqual(report.falls, [])
          assert.deepEqual(report.damage, [])
          assert.equal(unit.hp, rules.hp)
          assert(ground.solid(unit.x, y + 1))
          for (let i = unit.x - 3; i <= unit.x + 3; i++)
            for (let j = 0; j <= y; j++) assert(!ground.solid(i, j))

          // Essayer les deux côtés du même cratère, sauf si le bord de carte l'interdit.
          let exits = 0
          for (const sign of [-1, 1]) {
            const end = x + sign * 7
            if (end < 3 || end + 3 >= map.width) continue
            unit.x = x + offset
            unit.y = y
            const direction = sign > 0 ? 'right' : 'left'
            const jump = sim.apply({ turnId: 2, commandId: 'j', kind: 'jump', direction }, team, {
              ...turn,
              id: 2,
            })
            assert(!jump.endsTurn)
            assert((unit.x - x) * sign >= 7)
            assert.equal(unit.y, y - 14)
            assert.equal(unit.hp, rules.hp)
            assert(ground.solid(unit.x, unit.y + 1))
            exits++
          }
          assert(exits >= 1)
          if (seats * count === 2) assert.equal(exits, 2)
        }
})

test('un hamster sur le rebord bloque ce côté, sans empêcher de repartir de l’autre', () => {
  const { ground, players, buried } = board(rules.maps[0], 2, 1, 5)
  const { unit } = buried[0]
  const sim = new Simulation(ground, players, rules, physics)
  const turn: Turn = { id: 1, seat: 1, hamster: 1, wind: 0, deadline: 60000, remainingMs: 60000 }
  sim.apply(
    { turnId: 1, commandId: 'r', kind: 'rocket', angle: 90, power: 100, direction: 'right' },
    players[0],
    turn,
  )
  const blocker = players[1].hamsters[0]
  blocker.x = 47
  const next = { ...turn, id: 3 }
  const jump = { kind: 'jump', direction: 'right', turnId: 3, commandId: 'j' } as const
  const { effects } = sim.apply(jump, players[0], next)
  assert(effects)
  for (const { x, y } of effects.points)
    assert(Math.abs(x - blocker.x) >= rules.width || Math.abs(y - blocker.y) >= rules.height)
  assert(unit.y > blocker.y)
  sim.apply({ turnId: 3, commandId: 'm', kind: 'move', steps: 1, direction: 'left' }, players[0], next)
  sim.apply({ ...jump, commandId: 'j2', direction: 'left' }, players[0], next)
  assert(unit.x < 40)
  assert.equal(unit.y, blocker.y)
  assert.equal(unit.hp, rules.hp)
})

test('le souffle de sa propre roquette blesse le hamster face aux parois du terrier', () => {
  for (const direction of ['left', 'right'] as const) {
    const { ground, players, buried } = board(rules.maps[0], 2, 1, 5)
    const { unit, seat } = buried[0]
    const { x, y } = unit
    const sim = new Simulation(ground, players, rules, physics)
    const { report } = sim.apply(
      { kind: 'rocket', angle: 0, direction, power: 100, turnId: 1, commandId: 'mur' },
      players[seat - 1],
      { id: 1, seat, hamster: unit.number, wind: 0, deadline: 60000, remainingMs: 60000 },
    )
    assert.deepEqual(report.impact, { x: x + (direction === 'right' ? 5 : -5), y: y - 4 })
    assert.deepEqual(report.damage, [{ seat, hamster: unit.number, cause: 'splash', amount: 47 }])
    assert.equal(unit.hp, 53)
    const shifted = x + (direction === 'right' ? -1 : 1)
    assert.equal(unit.x, shifted)
    assert.deepEqual(report.falls, [
      { seat, hamster: unit.number, from: { x: shifted, y }, to: { x: shifted, y: y + 2 } },
    ])
  }
})
