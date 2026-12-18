import Fastify, { type FastifyRequest } from 'fastify'
import rateLimit from '@fastify/rate-limit'
import type {
  Action,
  Create,
  EditPlayer,
  EditSettings,
  Join,
  Problem,
  Resume,
  Social,
  Spectate,
} from '../contract.js'
import protocol from '../protocol.v2.json' with { type: 'json' }
import type { Directory } from '../engine/directory.js'
import { GameError, requireThat } from '../engine/support.js'

const path = '/api/v2/games'
const scope = path + '/:id/'
const body = (name: keyof typeof protocol.definitions) => ({
  $ref: protocol.$id + '#/definitions/' + name,
})
const params = {
  type: 'object',
  properties: { id: body('GameId') },
  required: ['id'],
  additionalProperties: false,
}
const schema = (name: keyof typeof protocol.definitions = 'Empty') => ({
  schema: { body: body(name), params },
})
const session = (req: FastifyRequest) => {
  const key = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
  requireThat(key, 401, 'SESSION_INVALID', 'Session requise.')
  return key
}
const adapterToken = (req: FastifyRequest) => req.headers['x-adapter-token'] as string | undefined
type Route<T = unknown> = { Params: { id: string }; Body: T }
const errorBody = (code: Problem['error']['code'], message: string): Problem => ({
  version: 2,
  error: { code, message },
})

export async function api(directory: Directory, health: () => Promise<boolean>) {
  const app = Fastify({
    logger: false,
    bodyLimit: 2048,
    requestTimeout: 10000,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } },
  })
  app.addSchema(protocol)
  await app.register(rateLimit, {
    max: 2400,
    timeWindow: '1 minute',
    errorResponseBuilder: () =>
      new GameError(429, 'RATE_LIMITED', 'Trop de requêtes. Réessaie dans un instant.'),
  })
  app.addHook('onRequest', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff')
  })
  app.setErrorHandler((err, _, reply) => {
    if (err instanceof GameError) return reply.code(err.status).send(errorBody(err.code, err.message))
    const status = (err as { statusCode?: number }).statusCode
    if (status === 413)
      return reply.code(413).send(errorBody('TOO_LARGE', 'Corps de requête trop long.'))
    if (status && status < 500)
      return reply
        .code(400)
        .send(errorBody('INVALID_REQUEST', 'Requête invalide. Vérifie le format et les valeurs.'))
    console.error('Erreur serveur lors du traitement de la requête.')
    return reply.code(500).send(errorBody('INTERNAL', 'Erreur serveur.'))
  })
  app.setNotFoundHandler((_, reply) =>
    reply.code(404).send(errorBody('INVALID_REQUEST', 'Route inconnue.')),
  )
  // Plusieurs machines partagent l'IP de leur passerelle. Distinguer les compteurs
  // des sondes, des contrôles d'accès, de la présence et des commandes de jeu.
  const limited = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } })
  app.get('/api/v2/physics', async () => directory.physics)
  app.get('/health/live', { config: limited(120) }, async () => ({ ok: true }))
  app.get('/health/ready', { config: limited(120) }, async (_, reply) => {
    const ok = await health().catch(() => false)
    return reply.code(ok ? 200 : 503).send({ ok })
  })
  app.post(
    '/api/v2/adapters',
    { schema: { body: body('Empty') }, config: limited(60) },
    async (_, reply) => reply.code(201).send(directory.register()),
  )
  app.post<{ Body: Create }>(
    path,
    { schema: { body: body('Create') }, config: limited(60) },
    async (req, reply) => {
      const result = directory.create(req.body.name, directory.adapter(adapterToken(req)))
      return reply.code(201).send(result)
    },
  )
  app.post<Route<Join>>(
    scope + 'join',
    { ...schema('Join'), config: limited(60) },
    async (req, reply) => {
      const result = directory.inRoom(req.params.id, (r, now) =>
        r.join(req.body, directory.adapter(adapterToken(req)), now),
      )
      return reply.code('confirm' in result ? 202 : 200).send(result)
    },
  )
  app.post<Route<Spectate>>(
    scope + 'spectate',
    { ...schema('Spectate'), config: limited(120) },
    async (req) =>
      directory.inRoom(req.params.id, (r, now) =>
        r.spectate(req.body.password, directory.adapter(adapterToken(req)), now),
      ),
  )
  app.patch<Route<EditSettings>>(scope + 'settings', schema('EditSettings'), async (req) =>
    directory.inRoom(req.params.id, (r, now) => r.configure(session(req), req.body, now)),
  )
  app.patch<Route<EditPlayer>>(scope + 'me', schema('EditPlayer'), async (req) =>
    directory.inRoom(req.params.id, (r, now) => r.edit(session(req), req.body, now)),
  )
  app.get<Route>(scope + 'code', { schema: { params } }, async (req) =>
    directory.inRoom(req.params.id, (r) => r.code(session(req))),
  )
  app.post<Route>(scope + 'start', schema(), async (req) =>
    directory.inRoom(req.params.id, (r, now) => r.start(session(req), now)),
  )
  app.post<Route<Action>>(scope + 'actions', schema('Action'), async (req) =>
    directory.inRoom(req.params.id, (r, now) => r.act(session(req), req.body, now)),
  )
  app.post<Route<Social>>(scope + 'social', schema('Social'), async (req) =>
    directory.inRoom(req.params.id, (r, now) => r.social(session(req), req.body, now)),
  )
  app.post<Route>(scope + 'heartbeat', { ...schema(), config: limited(2400) }, async (req) =>
    directory.inRoom(req.params.id, (r, now) => r.heartbeat(session(req), now)),
  )
  app.post<Route<Resume>>(scope + 'resume', schema('Resume'), async (req) =>
    directory.inRoom(req.params.id, (r, now) =>
      r.resume(session(req), directory.adapter(adapterToken(req)), now, req.body.resumeId),
    ),
  )
  app.post<Route>(scope + 'leave', schema(), async (req) =>
    directory.inRoom(req.params.id, (r, now) => r.leave(session(req), now)),
  )
  app.get<Route>(scope + 'access', { schema: { params }, config: limited(12000) }, async (req) =>
    directory.inRoom(req.params.id, (r) => r.access(session(req), directory.adapter(adapterToken(req)))),
  )
  app.get<Route>(scope + 'state', { schema: { params } }, async (req) =>
    directory.inRoom(req.params.id, (r, now) => r.read(session(req), now, adapterToken(req))),
  )
  return app
}
