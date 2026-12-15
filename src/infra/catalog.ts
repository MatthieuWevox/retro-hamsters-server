import { readFile } from 'node:fs/promises'
import { Pool } from 'pg'
import type { Rules } from '../contract.js'

export async function catalog(pool: Pool): Promise<Rules> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(777001)')
    await client.query('CREATE TABLE IF NOT EXISTS migrations (version integer PRIMARY KEY)')
    const applied = await client.query('SELECT version FROM migrations WHERE version=1')
    if (!applied.rowCount) {
      await client.query(await readFile(new URL('../../db/001_catalog.sql', import.meta.url), 'utf8'))
      await client.query('INSERT INTO migrations VALUES(1)')
    }
    const rules = await client.query('SELECT config FROM game_rules WHERE version=1')
    const items = await client.query('SELECT kind,config FROM items')
    const maps = await client.query('SELECT size,width,height FROM maps ORDER BY width')
    const result = {
      ...rules.rows[0].config,
      ...Object.fromEntries(items.rows.map((r) => [r.kind, r.config])),
      maps: maps.rows,
    }
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
