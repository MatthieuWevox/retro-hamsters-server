import type {
  Action,
  ActionReport,
  Physics,
  Damage,
  Fall,
  GameEvent,
  Phase,
  Player,
  Result,
  Rules,
  Settings,
  Turn,
} from '../contract.js'
import { generate, type Ground } from './terrain.js'
import { hurt, living, Simulation } from './simulation.js'
import { requireThat, type Random } from './support.js'

export interface Change {
  type: GameEvent['type']
  action?: ActionReport
  attrition?: Damage[]
  falls?: Fall[]
}

// La manche n'a pas connaissance des sessions ou du réseau. Les transitions reçoivent leur instant.
export class Match {
  readonly ground: Ground
  private readonly last = new Map<number, number>()
  private playedMs = 0
  private countingSince: number | null
  private grenade?: { due: number; detonate: () => ActionReport }
  private resolutionUntil: number | null = null
  private result: Result | null = null
  phase: Exclude<Phase, 'lobby'> = 'playing'
  turn!: Turn

  constructor(
    private players: Player[],
    private rules: Rules,
    private physics: Physics,
    settings: Settings,
    private random: Random,
    now: number,
  ) {
    const profile = rules.maps.find((p) => p.size === settings.map)!
    this.ground = generate(profile, players, settings.hamsters, rules, random)
    this.countingSince = now
    this.next(now)
  }

  private elapsed(now: number) {
    return this.playedMs + (this.countingSince === null ? 0 : now - this.countingSince)
  }
  private stop(now: number) {
    this.playedMs = this.elapsed(now)
    this.countingSince = null
    if (this.turn?.deadline != null) {
      this.turn.remainingMs = Math.max(0, this.turn.deadline - now)
      this.turn.deadline = null
    }
  }

  get due() {
    return this.grenade?.due ?? this.turn.deadline ?? this.resolutionUntil ?? Infinity
  }

  state(now: number) {
    const remainingMs =
      this.turn.deadline === null ? this.turn.remainingMs : Math.max(0, this.turn.deadline - now)
    return {
      phase: this.phase,
      turn: { ...this.turn, remainingMs },
      elapsedMs: this.elapsed(now),
      pausedSeat: this.phase === 'paused' ? this.turn.seat : null,
      resolutionUntil: this.resolutionUntil,
      result: this.result,
      terrain: this.ground.terrain(),
    }
  }

  disconnect(seat: number, now: number) {
    if (this.phase !== 'playing' || this.turn.seat !== seat) return false
    this.stop(now)
    this.phase = 'paused'
    return true
  }
  resume(seat: number, now: number) {
    if (this.phase !== 'paused' || this.turn.seat !== seat) return false
    this.phase = 'playing'
    this.countingSince = now
    this.turn.deadline = now + this.turn.remainingMs
    return true
  }

  private complete(now: number) {
    const teams = this.players.filter((p) => p.hamsters.some((h) => h.hp > 0))
    if (teams.length > 1) return false
    this.stop(now)
    this.phase = 'finished'
    const winner = teams[0]
    this.result = winner ? { kind: 'winner', seat: winner.seat, name: winner.name } : { kind: 'draw' }
    return true
  }

  next(now: number): Change {
    if (this.grenade) {
      const { detonate } = this.grenade
      this.grenade = undefined
      return { type: 'actionResolved', action: detonate() }
    }
    this.resolutionUntil = null
    if (this.complete(now)) return { type: 'finished' }
    const losses: Pick<Change, 'attrition' | 'falls'> = {}
    if (this.elapsed(now) >= this.rules.suddenDeathMs) {
      const attrition: Damage[] = []
      const falls: Fall[] = []
      for (const piece of living(this.players))
        hurt(piece, this.rules.suddenDeathDamage, 'suddenDeath', attrition)
      // Un hamster éliminé peut avoir servi de support à un autre.
      new Simulation(this.ground, this.players, this.rules, this.physics).settleAll({
        damage: attrition,
        falls,
      })
      losses.attrition = attrition
      if (falls.length) losses.falls = falls
      if (this.complete(now)) return { type: 'finished', ...losses }
    }
    const start = this.players.findIndex((p) => p.seat === this.turn?.seat)
    let index = start
    do {
      index = (index + 1) % this.players.length
    } while (!this.players[index].hamsters.some((h) => h.hp > 0))
    const player = this.players[index]
    const alive = player.hamsters.filter((h) => h.hp > 0)
    const previous = this.last.get(player.seat) ?? 0
    const hamster = (alive.find((h) => h.number > previous) ?? alive[0]).number
    this.last.set(player.seat, hamster)
    this.turn = {
      id: (this.turn?.id ?? 0) + 1,
      seat: player.seat,
      hamster,
      wind: this.random.between(-this.rules.maxWind, this.rules.maxWind),
      remainingMs: this.rules.turnMs,
      deadline: now + this.rules.turnMs,
    }
    this.phase = 'playing'
    const waiting = !player.connected && this.disconnect(player.seat, now)
    return {
      type: waiting ? 'paused' : 'turnChanged',
      ...losses,
    }
  }

  act(player: Player, action: Action, now: number) {
    requireThat(this.phase === 'playing', 409, 'WRONG_PHASE', 'Le tour est fermé.')
    requireThat(this.turn.id === action.turnId, 409, 'STALE_TURN', 'Le tour a changé.')
    requireThat(player.seat === this.turn.seat, 403, 'NOT_YOUR_TURN', 'Ce n’est pas ton tour.')
    const outcome = new Simulation(this.ground, this.players, this.rules, this.physics).apply(
      action,
      player,
      this.turn,
    )
    if (outcome.detonate) {
      this.grenade = { due: now + this.physics.fuseMs, detonate: outcome.detonate }
    }
    if (outcome.endsTurn) {
      this.turn.remainingMs = Math.max(0, this.turn.deadline! - now)
      this.turn.deadline = null
      this.phase = 'resolving'
      this.resolutionUntil = now + (outcome.effects ? outcome.effects.durationMs + 580 : 250)
    }
    return outcome
  }
}
