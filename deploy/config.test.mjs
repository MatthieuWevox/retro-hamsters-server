import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const cwd = new URL('../', import.meta.url)

test('le serveur local reste autonome, seuls les ports web sont publiés en ligne', () => {
  function config(...files) {
    return JSON.parse(
      execFileSync(
        'docker',
        [
          'compose',
          '--env-file',
          'deploy/.env.example',
          ...files.flatMap((f) => ['-f', f]),
          'config',
          '--format',
          'json',
        ],
        { cwd, env: { ...process.env, RH_BIND: '0.0.0.0' } },
      ),
    )
  }
  const local = config('compose.yaml')
  assert.equal(local.services.web, undefined)
  assert.equal(local.services.api.ports[0].target, 3100)
  assert.equal(local.services.redis.ports[0].target, 6379)
  const { services, networks } = config('compose.yaml', 'deploy/compose.yaml')
  const published = Object.keys(services).filter((name) => services[name].ports?.length)
  assert.deepEqual(published, ['caddy'])
  assert.deepEqual(
    services.caddy.ports.map((p) => p.target).sort((a, b) => a - b),
    [80, 443],
  )
  assert.equal(networks.default.internal, true)
  assert.deepEqual(Object.keys(services.caddy.networks), ['front'])
  assert.equal(services.web.environment.API_URL, 'http://api:3100')
  assert.equal(services.web.environment.REDIS_HOST, 'redis')
  assert.equal(services.web.volumes, undefined)
  for (const name of ['postgres', 'redis', 'api', 'web', 'caddy']) {
    assert.equal(services[name].restart, 'unless-stopped')
    assert.ok(services[name].healthcheck)
  }
})

test('la création refuse un domaine incorrect, protège la liste des IP et préserve le fichier existant', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'retro-deploy-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'deploy'))
  const script = join(dir, 'deploy/scaleway')
  const file = join(dir, 'deploy/.env')
  copyFileSync(new URL('./scaleway', import.meta.url), script)
  function init(...args) {
    return spawnSync('bash', [script, 'init', ...args], {
      env: { ...process.env, SSH_CONNECTION: '192.0.2.1 59999 192.0.2.2 22' },
    }).status
  }
  for (const args of [
    ['https://example.org'],
    ['test.example.org', '999.0.0.1'],
    ['test.example.org', '0.0.0.0/0'],
  ]) {
    assert.equal(init(...args), 1)
  }
  assert.equal(init('test.example.org'), 0)
  assert.equal(init('test.example.org', '--public'), 1)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(readFileSync(file, 'utf8'), 'RH_DOMAIN=test.example.org\nRH_ALLOWED_IPS="192.0.2.1"\n')
})
