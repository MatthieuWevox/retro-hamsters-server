import test from 'node:test'
import assert from 'node:assert/strict'
import type { Player, Turn, Action, Terrain } from '../src/contract.js'
import { Match } from '../src/engine/match.js'
import { generate, Ground } from '../src/engine/terrain.js'
import { Random } from '../src/engine/support.js'
import { Simulation } from '../src/engine/simulation.js'
import { rules, code } from './fixtures.js'

function teams(count = 2): Player[] {
  return Array.from({ length: count }, (_, i) => ({
    seat: i + 1,
    name: 'Joueur ' + (i + 1),
    connected: true,
    ready: true,
    color: rules.palette[i],
    inventory: { pistol: 10, rocket: null, grenade: null },
    hamsters: [],
  }))
}
const settings = { map: 'small' as const, hamsters: 3, spectators: 'public' as const }
const turn: Turn = { id: 1, seat: 1, hamster: 1, wind: 0, deadline: 60000, remainingMs: 60000 }
const ids = { commandId: 'test', turnId: 1 }
const occupied = (t: Terrain, x: number, y: number) =>
  t.rows[y].some(([start, len]) => x >= start && x < start + len)
function flat(y = 45) {
  const ground = new Ground(160, 90)
  ground.fill(Array(160).fill(y))
  const players = teams()
  players[0].hamsters = [{ number: 1, x: 32, y: y - 1, hp: 100 }]
  players[1].hamsters = [{ number: 1, x: 112, y: y - 1, hp: 100 }]
  return {
    ground,
    players,
    unit: players[0].hamsters[0],
    act: (a: Action, wind = 0) =>
      new Simulation(ground, players, rules).apply(a, players[0], { ...turn, wind }),
  }
}
test('quatre tailles, 2–4 équipes de 1–4 hamsters, 18 graines, aucun départ dans le vide ou en collision', () => {
  let cases = 0
  for (const map of rules.maps)
    for (let seats = 2; seats <= 4; seats++)
      for (let n = 1; n <= 4; n++)
        for (let seed = 0; seed < 18; seed++) {
          cases++
          const players = teams(seats)
          const board = generate(map, players, n, rules, new Random(seed))
          const terrain = board.terrain()
          assert.equal(terrain.width, map.width)
          assert.equal(terrain.rows.length, map.height)
          const cells = new Set<number>()
          for (const p of players) {
            assert.equal(p.hamsters.length, n)
            for (const unit of p.hamsters) {
              assert.equal(unit.hp, 100)
              for (let x = unit.x - 3; x <= unit.x + 3; x++) {
                assert(x >= 0 && x < map.width)
                assert(occupied(terrain, x, unit.y + 1))
                for (let y = unit.y - 7; y <= unit.y; y++) {
                  assert(!occupied(terrain, x, y))
                  const id = x + y * map.width
                  assert(!cells.has(id))
                  cells.add(id)
                }
              }
            }
          }
        }
  assert.equal(cases, 864)
})
test('géométrie reproductible, segments non contigus et ancien instantané intact après un cratère', () => {
  const { ground } = flat()
  const before = ground.terrain()
  const rows = ground.dig(50, 45, 11)
  const after = ground.terrain()
  assert.deepEqual(rows, [45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56])
  assert.deepEqual(before.rows[45], [[0, 160]])
  assert.deepEqual(after.rows[45], [
    [0, 39],
    [62, 98],
  ])
  for (let y = 0; y < 90; y++)
    for (let x = 0; x < 160; x++) assert.equal(occupied(after, x, y), ground.solid(x, y))
  assert.deepEqual(
    generate(rules.maps[0], teams(), 2, rules, new Random(4)).terrain(),
    generate(rules.maps[0], teams(), 2, rules, new Random(4)).terrain(),
  )
})
test('rotation 1, 2, 3, 1, saut du numéro 2, puis le dernier numéro subsiste', () => {
  const players = teams()
  const match = new Match(players, rules, settings, new Random(48), 0)
  const cycle = () => {
    match.next(match.due)
    match.next(match.due)
    assert.equal(match.turn.seat, 1)
    return match.turn.hamster
  }
  assert.deepEqual([match.turn.hamster, cycle(), cycle(), cycle()], [1, 2, 3, 1])
  players[0].hamsters[1].hp = 0
  assert.deepEqual([cycle(), cycle()], [3, 1])
  players[0].hamsters[0].hp = 0
  assert.deepEqual([cycle(), cycle()], [3, 3])
})
test('dix balles partagées entre trois hamsters, roquettes et grenades encore illimitées après épuisement', () => {
  const players = teams()
  const match = new Match(players, rules, settings, new Random(17), 0)
  // Tous les tirs sortent du plateau. Les ratés consomment aussi une balle.
  const shoot = (kind: 'pistol' | 'rocket' | 'grenade') => {
    const aim = {
      turnId: match.turn.id,
      commandId: kind + match.turn.id,
      angle: 90,
      direction: 'left',
    } as const
    const action: Action = kind === 'pistol' ? { ...aim, kind } : { ...aim, kind, power: 100 }
    const result = match.act(players[0], action, match.due - rules.turnMs)
    assert.equal(result.report.impact, null)
    assert.equal(result.endsTurn, true)
    match.next(match.due)
    match.next(match.due)
  }
  for (let i = 0; i < 10; i++) {
    assert.equal(match.turn.hamster, 1 + (i % 3))
    shoot('pistol')
    assert.equal(players[0].inventory.pistol, 9 - i)
  }
  const snapshot = () => ({
    ...match.state(match.due - rules.turnMs),
    players: structuredClone(players),
  })
  const before = snapshot()
  assert.throws(() => shoot('pistol'), code('NO_AMMO'))
  assert.deepEqual(snapshot(), before)
  for (let i = 0; i < 5; i++) {
    shoot('rocket')
    shoot('grenade')
  }
  assert.deepEqual(players[0].inventory, { pistol: 0, rocket: null, grenade: null })
  assert.deepEqual(players[1].inventory, { pistol: 10, rocket: null, grenade: null })
})
test('le vent dévie seulement la roquette. Les dégâts et la trajectoire sont calculés par le serveur', () => {
  const shot: Action = { ...ids, kind: 'pistol', angle: 0, direction: 'right' }
  const { players, act } = flat()
  const result = act(shot, 8)
  assert.deepEqual(result, flat().act(shot, -8))
  assert.equal(players[1].hamsters[0].hp, 60)
  assert.equal(players[0].inventory.pistol, 9)
  const rocket: Action = { ...ids, kind: 'rocket', angle: 25, direction: 'right', power: 40 }
  const a = flat().act(rocket, 8),
    b = flat().act(rocket, -8)
  assert.notDeepEqual(a.effects, b.effects)
  assert.notDeepEqual(a.report.impact, b.report.impact)
  assert(a.report.changedRows.length > 0)
  assert.throws(() => act({ ...rocket, power: 101 }), code('INVALID_REQUEST'))
  assert.throws(() => act({ ...rocket, kind: 'grenade', power: 9 }), code('INVALID_REQUEST'))
  assert.deepEqual(players[0].inventory, { pistol: 9, rocket: null, grenade: null })
})
test('deux rebonds de grenade puis explosion, sans effet du vent ni déformation du terrain', () => {
  const grenade: Action = { ...ids, kind: 'grenade', angle: 20, direction: 'right', power: 35 }
  const { act, ground } = flat()
  const before = ground.terrain()
  const result = act(grenade, 8)
  assert.deepEqual(result, flat().act(grenade, -8))
  const { report, effects } = result
  assert(effects && report.impact)
  const touches = effects.points.filter(({ y }, i, points) => y === 45 && points[i - 1].y < 45)
  assert.equal(touches.length, 3)
  assert.deepEqual(touches.at(-1), report.impact)
  assert.deepEqual(report.changedRows, [])
  assert.deepEqual(ground.terrain(), before)
  // Un hamster à côté du dernier contact est blessé par l’explosion même sans impact direct.
  const nearby = flat()
  nearby.players[1].hamsters[0].x = report.impact.x + 7
  const splash = nearby.act(grenade).report
  assert.deepEqual(splash.impact, report.impact)
  assert.equal(splash.damage[0].cause, 'splash')
  assert.equal(splash.damage[0].seat, 2)
  assert(splash.damage[0].amount > 0 && splash.damage[0].amount < rules.grenade.damage)
})
test('la grenade explose dès le contact direct avec un personnage', () => {
  const { act, players } = flat()
  const target = players[1].hamsters[0]
  target.x = 56
  const { report, effects } = act({ ...ids, kind: 'grenade', angle: 0, direction: 'right', power: 100 })
  assert.equal(report.impact?.x, target.x - 3)
  assert(effects?.points.every(({ y }) => y < 45))
  assert.deepEqual(report.damage[0], { seat: 2, hamster: 1, cause: 'hit', amount: rules.grenade.damage })
  assert.deepEqual(report.changedRows, [])
})
test('un saut sur sol plat ne consomme ni le tour ni les munitions et publie le trajet des pieds', () => {
  for (const direction of ['left', 'right'] as const) {
    const { unit, act, ground, players } = flat()
    const terrain = ground.terrain()
    const { report, effects, endsTurn } = act({ ...ids, kind: 'jump', direction })
    assert(!endsTurn && effects)
    assert.deepEqual(report.from, { x: 32, y: 44 })
    assert.deepEqual(effects.points[0], report.from)
    assert.equal(unit.x, 32 + (direction === 'right' ? rules.jumpDistance : -rules.jumpDistance))
    assert.equal(unit.y, 44)
    assert.deepEqual(effects.points.at(-1), { x: unit.x, y: unit.y })
    assert.equal(Math.min(...effects.points.map(({ y }) => y)), 44 - rules.jumpHeight)
    assert.equal(effects.durationMs, 500)
    assert.equal(unit.hp, rules.hp)
    assert.deepEqual(report.changedRows, [])
    assert.deepEqual(ground.terrain(), terrain)
    assert.deepEqual(players[0].inventory, { pistol: 10, rocket: null, grenade: null })
  }
})
test('le saut franchit une marche haute mais ne traverse jamais un mur', () => {
  const { unit, act, ground } = flat()
  const jump: Action = { ...ids, kind: 'jump', direction: 'right' }
  const profile = (wall: number, top: number) =>
    Array.from({ length: 160 }, (_, x) => (x === wall ? top : 45))
  ground.fill(profile(36, 0))
  const before = ground.terrain()
  assert.throws(() => act(jump), code('BLOCKED'))
  assert.deepEqual(ground.terrain(), before)
  assert.deepEqual([unit.x, unit.y, unit.hp], [32, 44, 100])
  ground.fill(profile(40, 35))
  const { effects } = act(jump)
  assert(effects && unit.x > 43)
  assert(effects.points.every(({ x, y }) => Math.abs(x - 40) > 3 || y < 35))
})
test('le sommet du saut n’entre pas dans le calcul des dégâts de chute', () => {
  for (const [descent, hp] of [
    [8, 100],
    [12, 95],
    [45, 0],
  ]) {
    const { unit, act, ground } = flat()
    ground.fill(Array.from({ length: 160 }, (_, x) => (x >= 37 ? 45 + descent : 45)))
    const { endsTurn } = act({ ...ids, kind: 'jump', direction: 'right' })
    assert.equal(unit.hp, hp)
    assert.equal(endsTurn, hp === 0)
  }
})
test('un obstacle arrête le tir et le mouvement, une marche de 3 cellules est franchissable', () => {
  const { unit, act, ground, players } = flat()
  ground.fill(Array.from({ length: 160 }, (_, x) => (x === 37 ? 42 : x === 40 ? 34 : 45)))
  const move: Action = { ...ids, kind: 'move', direction: 'right', steps: 8 }
  act(move)
  assert.deepEqual([unit.x, unit.y], [36, 41])
  assert.throws(() => act(move), code('BLOCKED'))
  const { report } = act({ ...ids, kind: 'pistol', direction: 'right', angle: 0 })
  assert.equal(report.impact?.x, 40)
  assert.equal(players[1].hamsters[0].hp, 100)
})
test('chutes et sortie par le bas, les demi-hauteurs incomplètes sont ignorées', () => {
  for (const [delta, health] of [
    [8, 100],
    [11, 100],
    [12, 95],
    [15, 95],
    [16, 90],
    [45, 0],
  ]) {
    const { unit, act, ground } = flat()
    ground.fill(Array.from({ length: 160 }, (_, x) => (x >= 33 && x <= 74 ? 45 + delta : 45)))
    const { report, endsTurn } = act({ ...ids, kind: 'move', direction: 'right', steps: 5 })
    assert.equal(unit.hp, health, 'hauteur ' + delta)
    assert.equal(endsTurn, health === 0)
    assert.equal(report.falls.length, 1)
    if (!health) assert.equal(report.falls[0].to, null)
  }
})
test('dernière équipe après mort subite et tour fermé avant attribution', () => {
  const players = teams()
  const match = new Match(players, rules, { ...settings, hamsters: 1 }, new Random(99), 0)
  players[0].hamsters[0].hp = 5
  const result = match.next(1800000)
  assert.equal(result.type, 'finished')
  assert.deepEqual(match.state(2000000).result, { kind: 'winner', seat: 2, name: 'Joueur 2' })
  assert.equal(match.state(2000000).elapsedMs, 1800000)
  assert.equal(players[1].hamsters[0].hp, 95)
})
test('mort subite simultanée, chute des survivants privés de support avant le résultat', () => {
  const players = teams()
  const match = new Match(players, rules, { ...settings, hamsters: 1 }, new Random(82), 0)
  match.ground.fill(Array(160).fill(50))
  players[0].hamsters = [{ number: 1, x: 40, y: 49, hp: 5 }]
  players[1].hamsters = [{ number: 1, x: 40, y: 41, hp: 100 }]
  const result = match.next(1800000)
  assert.equal(result.type, 'finished')
  assert.deepEqual(result.falls, [{ seat: 2, hamster: 1, from: { x: 40, y: 41 }, to: { x: 40, y: 49 } }])
  assert.equal(players[1].hamsters[0].hp, 95)
  assert.equal(players[1].hamsters[0].y, 49)
})

test('trajectoire régulière pour un trajet horizontal, même si deux échantillons partagent une cellule', () => {
  const { act } = flat()
  const { effects } = act({ ...ids, kind: 'pistol', direction: 'right', angle: 0 })
  assert(effects && effects.points.length > 30)
  assert.equal(effects.points[0].x, 32)
  assert.equal(effects.points.at(-1)?.x, 109)
  for (let i = 1; i < effects.points.length; i++) {
    assert(effects.points[i].x - effects.points[i - 1].x <= 2)
  }
})
