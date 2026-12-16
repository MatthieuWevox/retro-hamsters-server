import { Redis } from 'ioredis'
import type { Adapter } from '../contract.js'
import type { Channels, Rights } from '../engine/directory.js'
import type { Broadcast } from '../engine/room.js'

const common = ['events', 'fx']
const prefix = (id: string) => 'rh:game:' + id + ':'

// Une seule connexion de commande préserve l'ordre ACL → PUBLISH. Pas de rejeu hors ligne.
// Si Redis redémarre, reconstruire uniquement les droits encore légitimes.
export class RedisBus implements Channels {
  private users = new Map<string, { adapter: Adapter; instances: Rights }>()
  private healthy = false
  private failures = 0
  private retry?: NodeJS.Timeout
  constructor(private redis: Redis) {
    redis.on('error', () => {
      this.healthy = false
    })
    redis.on('close', () => {
      this.healthy = false
    })
    redis.on('ready', () => this.restore())
  }
  private async restore() {
    try {
      const names = (await this.redis.acl('USERS')) as string[]
      const expired = names.filter((name) => /^rh_[0-9a-f]{32}$/.test(name) && !this.users.has(name))
      if (expired.length) await this.redis.acl('DELUSER', ...expired)
      await Promise.all(
        [...this.users.values()].map(({ adapter, instances }) => this.reload(adapter, instances)),
      )
      this.healthy = true
      this.failures = 0
    } catch {
      this.failed()
    }
  }
  private failed() {
    this.healthy = false
    if (!this.failures++) console.warn('Redis indisponible. Reprise des droits en attente.')
    if (!this.retry)
      this.retry = setTimeout(() => {
        this.retry = undefined
        if (this.redis.status === 'ready') void this.restore()
      }, 1000).unref()
  }
  private reload(adapter: Adapter, instances: Rights) {
    const permissions = [...instances].flatMap(([id, role]) => {
      const topics = role === 'player' ? [...common, 'social'] : common
      return topics.map((topic) => '&' + prefix(id) + topic)
    })
    return this.redis.acl(
      'SETUSER',
      adapter.username,
      'reset',
      'on',
      '>' + adapter.redisPassword,
      '-@all',
      '+ping',
      '+subscribe',
      '+unsubscribe',
      'resetchannels',
      ...permissions,
    )
  }
  grant(adapter: Adapter, instances: Rights) {
    const games = new Map(instances)
    this.users.set(adapter.username, { adapter, instances: games })
    void this.reload(adapter, games).catch(() => this.failed())
  }
  revoke(adapter: Adapter) {
    this.users.delete(adapter.username)
    void this.redis.acl('DELUSER', adapter.username).catch(() => this.failed())
  }
  publish(event: Broadcast) {
    if (!this.ready) return
    const topic = event.type === 'trajectory' ? 'fx' : event.type === 'social' ? 'social' : 'events'
    void this.redis
      .publish(prefix(event.instanceId) + topic, JSON.stringify(event))
      .catch(() => this.failed())
  }
  get ready() {
    return this.healthy && this.redis.status === 'ready'
  }
  async close() {
    if (this.retry) clearTimeout(this.retry)
    if (this.redis.status === 'ready' && this.users.size)
      await this.redis.acl('DELUSER', ...this.users.keys()).catch(() => {})
    this.redis.disconnect()
  }
}
