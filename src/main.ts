import { readFileSync } from 'node:fs'
import { Redis } from 'ioredis'
import { Pool } from 'pg'
import { clock } from './engine/support.js'
import { Directory } from './engine/directory.js'
import { catalog } from './infra/catalog.js'
import { RedisBus } from './infra/redis.js'
import { api } from './api/app.js'

const env = process.env
function credential(name: string) {
  const file = env[name + '_FILE']
  return file ? readFileSync(file, 'utf8').trim() : env[name]
}
async function run() {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    password: credential('PGPASSWORD'),
    connectionTimeoutMillis: 3000,
  })
  pool.on('error', () => console.warn('Connexion au catalogue interrompue.'))
  const { rules, physics } = await catalog(pool, env.BURROW_CHANCE)
  const redis = new Redis({
    host: env.REDIS_HOST ?? '127.0.0.1',
    port: Number(env.REDIS_PORT ?? 6379),
    password: credential('REDIS_PASSWORD'),
    enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false,
    maxRetriesPerRequest: 0,
    commandTimeout: 3000,
  })
  const bus = new RedisBus(redis)
  const directory = new Directory(
    rules,
    physics,
    clock,
    bus,
    env.GAME_SEED ? Number(env.GAME_SEED) : undefined,
  )
  const app = await api(
    directory,
    async () => bus.ready && (await pool.query('SELECT 1')).rowCount === 1,
  )
  await app.listen({ host: env.HOST ?? '127.0.0.1', port: Number(env.PORT ?? 3100) })
  const timer = setInterval(() => directory.tick(), 100)
  console.info('Retro Hamsters · API v2 prête.')
  async function stop() {
    clearInterval(timer)
    await app.close()
    await bus.close()
    await pool.end()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}
run().catch((err: unknown) => {
  console.error('Démarrage impossible. Vérifier la configuration et le catalogue.', (err as Error)?.name)
  process.exit(1)
})
