import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

for (const service of ['postgres', 'redis']) {
  const path = '/run/' + service + '/password'
  if (!existsSync(path))
    writeFileSync(path, randomBytes(32).toString('hex'), { mode: 0o444, flag: 'wx' })
}
const password = readFileSync('/run/redis/password', 'utf8').trim()
writeFileSync(
  '/run/redis/local.conf',
  ['bind 0.0.0.0', 'protected-mode yes', 'save ""', 'appendonly no', 'requirepass ' + password, ''].join(
    '\n',
  ),
  { mode: 0o444 },
)
