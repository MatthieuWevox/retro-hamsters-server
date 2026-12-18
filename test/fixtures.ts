import assert from 'node:assert/strict'
import type { Adapter, Admission, Physics, Rules } from '../src/contract.js'
import { Directory, type Channels, type Rights } from '../src/engine/directory.js'
import type { Broadcast, Room } from '../src/engine/room.js'
import { GameError } from '../src/engine/support.js'

export const physics: Physics = {
  version: 2,
  fallHeights: 4,
  waveMs: 180,
  rocket: { waveRadius: 14, push: 10, lift: 5 },
  grenade: { waveRadius: 11, push: 7, lift: 3 },
  fuseMs: 3000,
  pistol: { recoil: 3 },
}

export const rules: Rules = {
  palette: ['red', 'blue', 'green', 'white', 'black', 'yellow', 'orange'],
  maps: [
    { size: 'small', width: 160, height: 90 },
    { size: 'medium', width: 240, height: 135 },
    { size: 'large', width: 320, height: 180 },
    { size: 'giant', width: 480, height: 270 },
  ],
  theme: 'Le bureau',
  turnMs: 60000,
  heartbeatMs: 5000,
  absenceMs: 15000,
  emptyMs: 600000,
  suddenDeathMs: 1800000,
  suddenDeathDamage: 5,
  width: 7,
  height: 8,
  hp: 100,
  maxSteps: 8,
  climb: 3,
  fallDamage: 5,
  maxWind: 8,
  jumpHeight: 16,
  jumpDistance: 16,
  burrowChance: 0,
  defaultWeapon: 'rocket',
  pistol: { stock: 10, damage: 40 },
  rocket: { stock: null, damage: 65, minPower: 10, maxPower: 100, radius: 18, crater: 11 },
  grenade: { stock: null, damage: 55, minPower: 10, maxPower: 100, radius: 15, bounces: 2 },
}

class MemoryChannels implements Channels {
  rights = new Map<string, Rights>()
  history: Broadcast[] = []
  grant(adapter: Adapter, instances: Rights) {
    this.rights.set(adapter.adapterToken, new Map(instances))
  }
  revoke(adapter: Adapter) {
    this.rights.delete(adapter.adapterToken)
  }
  publish(event: Broadcast) {
    this.history.push(event)
  }
}

export function code(expected: string) {
  return (error: unknown) => error instanceof GameError && error.code === expected
}

export function fixture(seed = 42, config = rules) {
  let now = 1000000
  const bus = new MemoryChannels()
  const directory = new Directory(config, physics, { now: () => now }, bus, seed)
  const adapter = directory.register().adapterToken
  const other = directory.register().adapterToken
  const host = directory.create('Léa', adapter)
  assert(host.role === 'player' && host.password)
  const password = host.password
  const call = <T>(fn: (r: Room, t: number) => T) => directory.inRoom(host.gameId, fn)
  const join = (name: string, terminal = other) => {
    const result = call((r, t) => r.join({ name, password }, terminal, t))
    assert('token' in result)
    return result
  }
  const state = (who: Admission = host) => call((r, t) => r.read(who.token, t))
  const play = (hamsters = 1) => {
    const guest = join('Max')
    call((r, t) => {
      r.configure(host.token, { map: 'small', hamsters }, t)
      r.edit(host.token, { ready: true }, t)
      r.edit(guest.token, { ready: true }, t)
      r.start(host.token, t)
    })
    return guest
  }
  function advance(ms: number, ...keep: Admission[]) {
    const end = now + ms
    while (now < end) {
      now = Math.min(end, now + (keep.length ? 5000 : ms))
      directory.tick()
      for (const player of keep) call((r, t) => r.heartbeat(player.token, t))
    }
  }
  return { directory, host, adapter, other, password, bus, call, state, join, play, advance }
}
