import { readFile } from 'node:fs/promises'
import { Ajv } from 'ajv'
import protocol from '../protocol.v2.json' with { type: 'json' }
import { roofDistance, supportsBurrows } from '../engine/terrain.js'
import type { Pool } from 'pg'
import type { Physics, Rules } from '../contract.js'

const ajv = new Ajv({ strict: true }).addSchema(protocol)
const matchesPhysics = ajv.compile<Physics>({ $ref: protocol.$id + '#/definitions/Physics' })
const matchesContract = ajv.compile<Rules>({ $ref: protocol.$id + '#/definitions/Rules' })

// Lancer uniquement si les quatre profils peuvent accueillir le maximum de seize sprites.
export function checkRules(value: unknown): asserts value is Rules {
  if (
    !matchesContract(value) ||
    value.width % 2 !== 1 ||
    value.heartbeatMs >= value.absenceMs ||
    value.rocket.minPower > value.rocket.maxPower ||
    value.grenade.minPower > value.grenade.maxPower ||
    new Set(value.maps.map((m) => m.size)).size !== 4 ||
    value.maps.some((m) => m.width < 160 || m.height < 90 || m.width * 9 !== m.height * 16)
  )
    throw new Error('Catalogue incompatible avec le protocole v2.')
  if (value.burrowChance > 0 && !supportsBurrows(value))
    throw new Error('Géométrie ou dégâts incompatibles avec les terriers.')
}

const migrations = ['001_catalog.sql', '002_arsenal.sql', '003_physics.sql', '004_rocket_wave.sql']

export function checkPhysics(physics: unknown, rules: Rules): asserts physics is Physics {
  if (
    !matchesPhysics(physics) ||
    (rules.burrowChance > 0 && physics.rocket.waveRadius > roofDistance(rules))
  )
    throw new Error('Physique invalide ou incompatible avec les terriers.')
}

export async function catalog(pool: Pool, burrowChance?: string) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(777001)')
    await client.query('CREATE TABLE IF NOT EXISTS migrations (version integer PRIMARY KEY)')
    const applied = await client.query('SELECT version FROM migrations')
    for (const [index, path] of migrations.entries()) {
      const version = index + 1
      if (applied.rows.some((row) => row.version === version)) continue
      await client.query(await readFile(new URL('../../db/' + path, import.meta.url), 'utf8'))
      await client.query('INSERT INTO migrations VALUES ($1)', [version])
    }
    const rules = await client.query('SELECT config, physics FROM game_rules WHERE version=1')
    const items = await client.query('SELECT kind,config FROM items')
    const maps = await client.query('SELECT size,width,height FROM maps ORDER BY width')
    const config = {
      ...rules.rows[0].config,
      ...Object.fromEntries(items.rows.map((r) => [r.kind, r.config])),
      maps: maps.rows,
    }
    if (burrowChance) {
      if (!/^\d{1,3}$/.test(burrowChance)) throw new Error('BURROW_CHANCE invalide.')
      config.burrowChance = Number(burrowChance)
    }
    const result: unknown = config
    checkRules(result)
    const physics: unknown = rules.rows[0].physics
    checkPhysics(physics, result)
    await client.query('COMMIT')
    return { rules: result, physics }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
