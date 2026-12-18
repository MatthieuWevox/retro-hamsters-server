import { randomBytes } from 'node:crypto'
import type { Adapter, Physics, Rules } from '../contract.js'
import { type Broadcast, Room } from './room.js'
import { type Clock, digits, Random, requireThat, token } from './support.js'

// L'autorisation de chaque instance est calculée sur l'ensemble des sessions de cet adaptateur.
export type Rights = Map<string, 'player' | 'spectator'>
export interface Channels {
  grant(adapter: Adapter, instances: Rights): void
  revoke(adapter: Adapter): void
  publish(event: Broadcast): void
}
type Registration = { credentials: Adapter; instances: Rights; idleSince: number }
const adapterIdleMs = 15 * 60 * 1000

export class Directory {
  private rooms = new Map<string, Room>()
  private registry = new Map<string, Registration>()
  private readers = new Map<string, Rights>()

  constructor(
    private rules: Rules,
    readonly physics: Physics,
    private clock: Clock,
    private bus: Channels,
    private seed?: number,
  ) {}

  register() {
    this.cleanAdapters(this.clock.now())
    requireThat(this.registry.size < 512, 429, 'BUSY', 'Limite d’adaptateurs atteinte.')
    const credentials: Adapter = {
      version: 2,
      adapterToken: token(),
      username: 'rh_' + randomBytes(16).toString('hex'),
      redisPassword: token(),
    }
    const reg: Registration = { credentials, instances: new Map(), idleSince: this.clock.now() }
    this.registry.set(credentials.adapterToken, reg)
    this.bus.grant(credentials, reg.instances)
    return credentials
  }
  adapter(input?: string) {
    requireThat(input && this.registry.has(input), 401, 'ADAPTER_REQUIRED', 'Inscris ton adaptateur.')
    return input
  }

  private notify = (room: Room, event?: Broadcast) => {
    const id = room.instanceId
    const previous = this.readers.get(id) ?? new Map()
    const next = room.adapters
    for (const key of new Set([...previous.keys(), ...next.keys()])) {
      if (previous.get(key) === next.get(key)) continue
      const reg = this.registry.get(key)!
      if (next.has(key)) reg.instances.set(id, next.get(key)!)
      else reg.instances.delete(id)
      if (!reg.instances.size) reg.idleSince = this.clock.now()
      this.bus.grant(reg.credentials, reg.instances)
    }
    if (room.deleted) {
      this.readers.delete(id)
      this.rooms.delete(room.gameId)
    } else this.readers.set(id, next)
    if (event) this.bus.publish(event)
  }

  create(name: string, adapter: string) {
    requireThat(this.rooms.size < 500, 429, 'BUSY', 'Trop de parties ouvertes.')
    let id = digits(6)
    while (this.rooms.has(id)) id = digits(6)
    const room = new Room(id, this.rules, this.physics, new Random(this.seed), this.notify)
    const admission = room.create(name, this.adapter(adapter), this.clock.now())
    this.rooms.set(id, room)
    return admission
  }

  // Toutes les routes d'une partie traversent cette section synchrone avant toute E/S.
  inRoom<T>(id: string, fn: (room: Room, now: number) => T) {
    const now = this.clock.now()
    const room = this.rooms.get(id)
    room?.advance(now)
    requireThat(
      room && !room.deleted,
      404,
      'GAME_NOT_FOUND',
      'Partie introuvable, terminée ou serveur redémarré.',
    )
    return fn(room, now)
  }
  private cleanAdapters(now: number) {
    for (const [key, reg] of this.registry) {
      if (!reg.instances.size && now - reg.idleSince >= adapterIdleMs) {
        this.bus.revoke(reg.credentials)
        this.registry.delete(key)
      }
    }
  }
  tick() {
    const now = this.clock.now()
    for (const room of this.rooms.values()) room.advance(now)
    this.cleanAdapters(now)
  }
}
