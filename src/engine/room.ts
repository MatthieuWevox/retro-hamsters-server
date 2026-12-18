import { createHash, randomUUID } from 'node:crypto'
import type {
  Ack,
  Access,
  Action,
  ActionAck,
  Admission,
  EditPlayer,
  EditSettings,
  FxEvent,
  GameEvent,
  Join,
  Offer,
  Physics,
  Player,
  Rules,
  Settings,
  Social,
  SocialEvent,
  State,
} from '../contract.js'
import { Match, type Change } from './match.js'
import { digits, GameError, nickname, type Random, requireThat, token } from './support.js'
import type { Rights } from './directory.js'
import type { Effects } from './simulation.js'

interface Session {
  seat: number | null
  adapter: string
  lastSeen: number
  present: boolean
  commands: Map<string, { signature: string; result: ActionAck | GameError }>
  lastSocial?: number
  renewal?: { proof: string; admission: Admission }
}
export type Broadcast = GameEvent | FxEvent | SocialEvent
export type Observer = (room: Room, event?: Broadcast) => void

// Les appels métier sont synchrones et indivisibles, y compris l'attribution et la révocation d'une place.
// Les promesses de publication sont traitées après la mutation.
export class Room {
  readonly instanceId = randomUUID()
  private password = digits(4)
  private settings: Settings = { map: 'medium', hamsters: 3, spectators: 'public' }
  private players: Player[] = []
  private sessions = new Map<string, Session>()
  private emptySince: number | null = null
  private revision = 0
  private match?: Match
  private get host() {
    return this.players[0].seat
  }

  constructor(
    readonly gameId: string,
    private rules: Rules,
    private physics: Physics,
    private random: Random,
    private notify: Observer,
  ) {}

  private envelope() {
    return { version: 2 as const, instanceId: this.instanceId, revision: this.revision }
  }
  private ack(now: number): Ack {
    return { ...this.envelope(), serverTime: now }
  }
  private snapshot(now: number): State {
    return {
      ...this.ack(now),
      gameId: this.gameId,
      rules: this.rules,
      settings: { ...this.settings },
      host: this.host,
      players: structuredClone(this.players) as State['players'],
      spectators: [...this.sessions.values()].filter((s) => s.seat === null).length,
      order: this.players.map((p) => p.seat) as State['order'],
      ...(this.match?.state(now) ?? {
        phase: 'lobby',
        terrain: null,
        elapsedMs: 0,
        turn: null,
        pausedSeat: null,
        resolutionUntil: null,
        result: null,
      }),
    }
  }
  private change(now: number, change: Change, fx?: Effects) {
    this.revision++
    if (fx) this.notify(this, { ...this.envelope(), type: 'trajectory', ...fx })
    this.notify(this, {
      ...this.envelope(),
      type: change.type,
      data: {
        state: this.snapshot(now),
        action: change.action,
        attrition: change.attrition,
        falls: change.falls,
      },
    })
    return this.ack(now)
  }

  get adapters() {
    const rights: Rights = new Map()
    for (const s of this.sessions.values()) {
      if (s.present && rights.get(s.adapter) !== 'player')
        rights.set(s.adapter, s.seat === null ? 'spectator' : 'player')
    }
    return rights
  }
  get deleted() {
    return this.players.length === 0
  }

  private getSession(key: string, allowAway = false) {
    const session = this.sessions.get(key)
    requireThat(session, 401, 'SESSION_INVALID', 'Session expirée ou place déjà reprise.')
    requireThat(allowAway || session.present, 409, 'SESSION_AWAY', 'Reprends ta session pour continuer.')
    return session
  }
  private player(session: Session) {
    const p = this.players.find((v) => v.seat === session.seat)
    requireThat(p, 403, 'FORBIDDEN', 'Les spectateurs ont un accès en lecture seule.')
    return p
  }
  private creator(key: string) {
    const p = this.player(this.getSession(key))
    requireThat(p.seat === this.host, 403, 'FORBIDDEN', 'Réservé au créateur de la partie.')
    requireThat(!this.match, 409, 'WRONG_PHASE', 'Le lobby est fermé.')
  }

  private admit(
    seat: number | null,
    adapter: string,
    now: number,
    type: Change['type'],
    previous?: Session,
  ): Admission {
    const key = token()
    const session: Session = {
      seat,
      adapter,
      lastSeen: now,
      present: true,
      commands: previous?.commands ?? new Map(),
      lastSocial: previous?.lastSocial,
    }
    this.sessions.set(key, session)
    const player = seat === null ? null : this.player(session)
    if (player) {
      this.emptySince = null
      player.connected = true
      if (this.match?.resume(player.seat, now)) type = 'resumed'
    }
    this.change(now, { type })
    const base = { ...this.envelope(), gameId: this.gameId, token: key }
    if (!player) return { ...base, role: 'spectator', seat: null, name: null }
    return {
      ...base,
      role: 'player',
      seat: player.seat,
      name: player.name,
      ...(!this.match && this.host === seat ? { password: this.password } : {}),
    }
  }

  private addPlayer(input: string, adapter: string, now: number) {
    const name = nickname(input)
    requireThat(this.players.length < 4, 409, 'GAME_FULL', 'Les quatre places sont occupées.')
    requireThat(
      !this.players.some((p) => p.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr')),
      409,
      'NAME_TAKEN',
      'Ce pseudo est déjà utilisé.',
    )
    const seat = [1, 2, 3, 4].find((n) => !this.players.some((p) => p.seat === n))!
    const color = this.rules.palette.find((c) => !this.players.some((p) => p.color === c))!
    this.players.push({
      seat,
      name,
      color,
      ready: false,
      connected: true,
      hamsters: [],
      inventory: {
        rocket: this.rules.rocket.stock,
        grenade: this.rules.grenade.stock,
        pistol: this.rules.pistol.stock,
      },
    })
    return this.admit(seat, adapter, now, this.players.length === 1 ? 'created' : 'joined')
  }
  create(name: string, adapter: string, now: number) {
    return this.addPlayer(name, adapter, now)
  }
  private checkPassword(password?: string) {
    requireThat(password === this.password, 403, 'BAD_PASSWORD', 'Code à quatre chiffres incorrect.')
  }
  join(input: Join, adapter: string, now: number): Offer | Admission {
    this.checkPassword(input.password)
    nickname(input.name)
    if (!this.match) {
      requireThat(!('confirmSeat' in input), 409, 'SEAT_TAKEN', 'Cette place n’est plus disponible.')
      return this.addPlayer(input.name, adapter, now)
    }
    requireThat(this.match.phase !== 'finished', 409, 'WRONG_PHASE', 'La partie est terminée.')
    const vacant = this.players.filter((p) => !p.connected && p.hamsters.some((h) => h.hp))
    if (!('confirmSeat' in input)) {
      const offer = vacant.find((p) => p.seat === this.match!.turn.seat) ?? vacant[0]
      requireThat(offer, 409, 'NO_VACANCY', 'Partie en cours, aucune place à reprendre.')
      return {
        ...this.envelope(),
        gameId: this.gameId,
        confirm: true,
        seat: offer.seat,
        name: offer.name,
      }
    }
    const player = vacant.find((p) => p.seat === input.confirmSeat)
    requireThat(
      input.instanceId === this.instanceId && player,
      409,
      'SEAT_TAKEN',
      'Cette place est déjà occupée.',
    )
    for (const [key, session] of this.sessions)
      if (session.seat === player.seat) this.sessions.delete(key)
    return this.admit(player.seat, adapter, now, 'presenceChanged')
  }
  spectate(password: string | undefined, adapter: string, now: number) {
    if (this.settings.spectators === 'private') this.checkPassword(password)
    requireThat(
      [...this.sessions.values()].filter((s) => s.seat === null).length < 128,
      429,
      'BUSY',
      'Trop de spectateurs.',
    )
    return this.admit(null, adapter, now, 'presenceChanged')
  }
  code(key: string) {
    this.creator(key)
    return { password: this.password }
  }
  configure(key: string, input: EditSettings, now: number) {
    this.creator(key)
    const { password, ...options } = input
    const edited = { ...this.settings, ...options }
    // Les lecteurs n'ayant pas fourni le nouveau code doivent se représenter.
    if (
      edited.spectators === 'private' &&
      (this.settings.spectators === 'public' || (password !== undefined && password !== this.password))
    ) {
      for (const [key, session] of this.sessions) if (session.seat === null) this.sessions.delete(key)
    }
    if (password !== undefined) this.password = password
    if (edited.map !== this.settings.map || edited.hamsters !== this.settings.hamsters) {
      for (const p of this.players) p.ready = false
    }
    this.settings = edited
    return this.change(now, { type: 'settingsChanged' })
  }
  edit(key: string, input: EditPlayer, now: number) {
    const player = this.player(this.getSession(key))
    requireThat(!this.match, 409, 'WRONG_PHASE', 'La partie a déjà commencé.')
    if (input.color)
      requireThat(
        !this.players.some((p) => p !== player && p.color === input.color),
        409,
        'COLOR_TAKEN',
        'Cette couleur est déjà prise.',
      )
    Object.assign(player, input)
    return this.change(now, { type: 'playerChanged' })
  }
  start(key: string, now: number) {
    this.creator(key)
    requireThat(
      this.players.length >= 2 && this.players.every((p) => p.ready && p.connected),
      409,
      'NOT_READY',
      'Il faut au moins deux joueurs et tout le monde doit être prêt.',
    )
    this.match = new Match(this.players, this.rules, this.physics, this.settings, this.random, now)
    return this.change(now, { type: 'started' })
  }
  act(key: string, action: Action, now: number): ActionAck {
    const session = this.getSession(key)
    const player = this.player(session)
    const signature = JSON.stringify(action, Object.keys(action).sort())
    const cached = session.commands.get(action.commandId)
    if (cached) {
      requireThat(
        cached.signature === signature,
        409,
        'COMMAND_CONFLICT',
        'Identifiant de commande déjà utilisé.',
      )
      if (cached.result instanceof GameError) throw cached.result
      return cached.result
    }
    try {
      requireThat(this.match, 409, 'WRONG_PHASE', 'La partie n’a pas commencé.')
      const { report, effects } = this.match.act(player, action, now)
      const result = this.change(now, { type: 'actionResolved', action: report }, effects)
      const ack = { ...result, commandId: action.commandId, turnId: action.turnId }
      session.commands.set(action.commandId, { signature, result: ack })
      return ack
    } catch (error) {
      if (error instanceof GameError)
        session.commands.set(action.commandId, { signature, result: error })
      throw error
    }
  }
  social(key: string, content: Social, now: number) {
    const session = this.getSession(key)
    const { seat } = this.player(session)
    requireThat(this.match?.phase !== 'finished', 409, 'WRONG_PHASE', 'La partie est terminée.')
    requireThat(
      session.lastSocial === undefined || now - session.lastSocial >= 1000,
      429,
      'RATE_LIMITED',
      'Attends une seconde.',
    )
    if (content.kind === 'chat')
      requireThat(
        content.message.trim() && !/[\p{Cf}\p{Cc}]/u.test(content.message),
        400,
        'INVALID_REQUEST',
        'Message invalide.',
      )
    session.lastSocial = now
    this.notify(this, { ...this.envelope(), type: 'social', seat, content })
    return this.ack(now)
  }
  access(key: string, adapter: string): Access {
    const session = this.getSession(key)
    requireThat(session.adapter === adapter, 403, 'FORBIDDEN', 'Adaptateur différent.')
    const base = { ...this.envelope(), gameId: this.gameId }
    if (session.seat === null) return { ...base, role: 'spectator', name: null, seat: null }
    return { ...base, role: 'player', seat: session.seat, name: this.player(session).name }
  }
  read(key: string, now: number, adapter?: string) {
    const session = this.getSession(key)
    if (adapter !== undefined)
      requireThat(session.adapter === adapter, 403, 'FORBIDDEN', 'Adaptateur différent.')
    return this.snapshot(now)
  }
  heartbeat(key: string, now: number) {
    const session = this.getSession(key)
    session.lastSeen = now
    session.renewal = undefined
    return this.ack(now)
  }
  resume(key: string, adapter: string, now: number, resumeId?: string) {
    // Réponse HTTP perdue après rotation. Seul le même échange peut la récupérer, sans
    // prolonger la présence ni réactiver l'ancien jeton. Garder une seule preuve par session.
    const proof = resumeId && createHash('sha256').update(key).update(resumeId).digest('hex')
    if (proof && !this.sessions.has(key)) {
      for (const other of this.sessions.values())
        if (other.present && other.adapter === adapter && other.renewal?.proof === proof)
          return other.renewal.admission
    }
    const session = this.getSession(key, true)
    this.sessions.delete(key)
    const admission = this.admit(session.seat, adapter, now, 'presenceChanged', session)
    if (proof) this.sessions.get(admission.token)!.renewal = { proof, admission }
    return admission
  }

  private depart(key: string, session: Session, now: number, explicit: boolean) {
    session.present = false
    session.renewal = undefined
    if (explicit || !this.match || session.seat === null) this.sessions.delete(key)
    if (session.seat !== null) {
      if (!this.match) {
        this.players = this.players.filter((p) => p.seat !== session.seat)
        if (this.deleted) {
          this.sessions.clear()
          this.notify(this)
          return this.ack(now)
        }
      } else {
        this.player(session).connected = false
        if (!this.players.some((p) => p.connected)) this.emptySince ??= now
        if (this.match.disconnect(session.seat, now)) return this.change(now, { type: 'paused' })
      }
    }
    return this.change(now, { type: 'presenceChanged' })
  }
  leave(key: string, now: number) {
    return this.depart(key, this.getSession(key, true), now, true)
  }

  // Rejouer les échéances dans l'ordre réel, même si la boucle Node a été retardée.
  advance(now: number) {
    while (!this.deleted) {
      const expiration = (this.emptySince ?? Infinity) + this.rules.emptyMs
      const turn = this.match?.due ?? Infinity
      let due = Math.min(expiration, turn)
      let missing: [string, Session] | undefined
      for (const pair of this.sessions) {
        const deadline = pair[1].lastSeen + this.rules.absenceMs
        // À égalité, un tour entièrement écoulé doit passer au suivant, jamais rester figé à 0.
        if (pair[1].present && deadline < due) {
          due = deadline
          missing = pair
        }
      }
      if (due > now) return
      if (missing) this.depart(...missing, due, false)
      else if (due === expiration) {
        this.players = []
        this.sessions.clear()
        this.notify(this)
      } else this.change(due, this.match!.next(due))
    }
  }
}
