import test from 'node:test'
import assert from 'node:assert/strict'
import type { Action, Player } from '../src/contract.js'
import { Match } from '../src/engine/match.js'
import { living } from '../src/engine/simulation.js'
import { GameError, Random } from '../src/engine/support.js'
import { checkRules } from '../src/infra/catalog.js'
import { rules } from './fixtures.js'

test('validation du catalogue avant ouverture de l’API', () => {
  checkRules(rules)
  for (const override of [
    { maps: [rules.maps[0], ...rules.maps.slice(0, 3)] },
    { maps: rules.maps.map((m) => ({ ...m, width: m.width - 1 })) },
    { palette: rules.palette.map(() => 'black') },
    { theme: undefined },
    { hp: 101 },
    { width: 6 },
    { heartbeatMs: 15000 },
    { rocket: { ...rules.rocket, minPower: 71, maxPower: 70 } },
  ])
    assert.throws(() => checkRules({ ...rules, ...override }))
})

function verify(match: Match, players: Player[]) {
  const livingUnits = living(players)
  const { ground } = match
  for (const { unit } of livingUnits) {
    assert(unit.hp > 0 && unit.hp <= rules.hp)
    assert(unit.x >= 3 && unit.x + 3 < ground.width && unit.y >= 7 && unit.y < ground.height - 1)
    let support = false
    for (const { unit: other } of livingUnits) {
      if (other === unit) continue
      const dx = Math.abs(other.x - unit.x)
      assert(dx >= 7 || Math.abs(other.y - unit.y) >= 8)
      if (dx < 7 && other.y - unit.y === 8) support = true
    }
    for (let x = unit.x - 3; x <= unit.x + 3; x++) {
      if (ground.solid(x, unit.y + 1)) support = true
      for (let y = unit.y - 7; y <= unit.y; y++) assert(!ground.solid(x, y))
    }
    assert(support)
  }
  if (match.phase === 'playing')
    assert(livingUnits.some((p) => p.seat === match.turn.seat && p.unit.number === match.turn.hamster))
}

// Parcours déterministes avec mouvements partiels, tirs, fins de tour et mort subite.
test('64 manches complètes générées, cohérence des collisions et terminaison', () => {
  let turns = 0
  for (const profile of rules.maps)
    for (let seed = 1; seed <= 16; seed++) {
      const random = new Random(seed * 91)
      const players: Player[] = Array.from({ length: 2 + (seed % 3) }, (_, i) => ({
        seat: i + 1,
        name: 'P' + (i + 1),
        color: rules.palette[i],
        ready: true,
        connected: true,
        hamsters: [],
        inventory: { pistol: null, rocket: 3 },
      }))
      const match = new Match(
        players,
        { ...rules, suddenDeathMs: 28000 },
        { map: profile.size, hamsters: 1 + (seed % 4), spectators: 'public' },
        random,
        0,
      )
      let now = 0
      while (match.phase !== 'finished') {
        turns++
        assert(match.turn.id < 65)
        verify(match, players)
        const player = players[match.turn.seat - 1]
        const direction = random.between(0, 1) ? 'left' : 'right'
        const command = { turnId: match.turn.id, commandId: String(turns) }
        try {
          match.act(
            player,
            { ...command, kind: 'move', direction, steps: random.between(1, 8) },
            (now += 250),
          )
        } catch (error) {
          assert(error instanceof GameError && error.code === 'BLOCKED')
        }
        verify(match, players)
        if (match.phase === 'playing') {
          const aim = { ...command, direction, angle: random.between(-70, 70) } as const
          const action: Action =
            player.inventory.rocket && random.between(0, 1)
              ? { ...aim, kind: 'rocket', power: random.between(10, 100) }
              : { ...aim, kind: 'pistol' }
          const { effects } = match.act(player, action, (now += 500))
          assert(effects && effects.points.length <= 1024)
          verify(match, players)
        }
        now = match.due
        match.next(now)
      }
      const survivors = players.filter((p) => p.hamsters.some((h) => h.hp))
      assert(survivors.length <= 1)
      const result = match.state(now).result
      if (!survivors.length) assert.equal(result?.kind, 'draw')
      else assert(result?.kind === 'winner' && result.seat === survivors[0].seat)
    }
  assert(turns > 1000)
})
