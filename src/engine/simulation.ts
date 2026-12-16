import type {
  Action,
  ActionReport,
  Damage,
  FxEvent,
  Hamster,
  Player,
  Point,
  Rules,
  Turn,
} from '../contract.js'
import { feet, type Ground } from './terrain.js'
import { trace, type Shot } from './projectile.js'
import { requireThat } from './support.js'

type Changes = Pick<ActionReport, 'falls' | 'damage'>
export type Piece = { seat: number; unit: Hamster }
export type Effects = Pick<FxEvent, 'points' | 'durationMs'>

export function hurt({ seat, unit }: Piece, amount: number, cause: Damage['cause'], log: Damage[]) {
  const loss = Math.min(unit.hp, amount)
  if (loss > 0) {
    unit.hp -= loss
    log.push({ seat, hamster: unit.number, amount: loss, cause })
  }
}

export function living(players: Player[]) {
  return players.flatMap((p) =>
    p.hamsters.filter((h) => h.hp > 0).map((unit) => ({ seat: p.seat, unit })),
  )
}

export class Simulation {
  private half: number
  private pieces: Piece[]
  constructor(
    private ground: Ground,
    players: Player[],
    private rules: Rules,
  ) {
    this.half = Math.floor(rules.width / 2)
    this.pieces = living(players)
  }

  private free(unit: Hamster, x: number, y: number) {
    const { width, height } = this.rules
    if (x < this.half || x >= this.ground.width - this.half || y < height - 1) return false
    for (let i = x - this.half; i <= x + this.half; i++) {
      for (let j = y - height + 1; j <= y; j++) if (this.ground.solid(i, j)) return false
    }
    return !this.pieces.some(
      (p) =>
        p.unit !== unit &&
        p.unit.hp > 0 &&
        Math.abs(p.unit.x - x) < width &&
        Math.abs(p.unit.y - y) < height,
    )
  }

  private settle(piece: Piece, report: Changes) {
    const { unit } = piece
    const from = feet(unit)
    while (unit.y < this.ground.height - 1 && this.free(unit, unit.x, unit.y + 1)) unit.y++
    const out = unit.y === this.ground.height - 1
    if (out || unit.y > from.y) {
      report.falls.push({ seat: piece.seat, hamster: unit.number, from, to: out ? null : feet(unit) })
      const extra = Math.max(0, unit.y - from.y - this.rules.height)
      const amount = Math.floor((extra * 2) / this.rules.height) * this.rules.fallDamage
      hurt(piece, out ? unit.hp : amount, out ? 'void' : 'fall', report.damage)
    }
  }

  private move(piece: Piece, action: Extract<Action, { kind: 'move' }>, report: ActionReport) {
    const { unit } = piece
    const sign = action.direction === 'right' ? 1 : -1
    requireThat(action.steps <= this.rules.maxSteps, 400, 'INVALID_REQUEST', 'Déplacement trop long.')
    for (let step = 0; step < action.steps && unit.hp; step++) {
      let rise = 0
      while (rise <= this.rules.climb && !this.free(unit, unit.x + sign, unit.y - rise)) {
        rise++
        if (!this.free(unit, unit.x, unit.y - rise)) break
      }
      if (
        rise > this.rules.climb ||
        !this.free(unit, unit.x, unit.y - rise) ||
        !this.free(unit, unit.x + sign, unit.y - rise)
      )
        break
      unit.x += sign
      unit.y -= rise
      this.settle(piece, report)
      if (report.falls.length) break
    }
    requireThat(unit.x !== report.from.x, 409, 'BLOCKED', 'Passage bloqué.')
  }

  private jump(unit: Hamster, action: Extract<Action, { kind: 'jump' }>, from: Point): Effects {
    const { jumpHeight, jumpDistance } = this.rules
    const sign = action.direction === 'right' ? 1 : -1
    const points: [Point, ...Point[]] = [from]
    // Un pas ne parcourt jamais plus d’une cellule par axe. Tester séparément la montée
    // et l’avancée empêche de couper en diagonale à travers le plafond ou un autre hamster.
    const steps = 4 * Math.max(jumpDistance, jumpHeight)
    let { x, y } = from
    let progress = 0
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const nextY = from.y - Math.round(4 * jumpHeight * t * (1 - t))
      if (nextY !== y && !this.free(unit, x, nextY)) break
      y = nextY
      const next = Math.round(t * jumpDistance)
      if (next > progress) {
        if (this.free(unit, x + sign, y)) x += sign
        progress = next
      }
      points.push({ x, y })
    }
    requireThat(x !== from.x, 409, 'BLOCKED', 'Saut bloqué.')
    // Une collision coupe l’arc. Seule la chute sous le niveau de départ peut blesser.
    while (y < from.y && this.free(unit, x, y + 1)) points.push({ x, y: ++y })
    unit.x = x
    unit.y = y
    return { points, durationMs: 500 }
  }

  private fire(piece: Piece, action: Shot, team: Player, wind: number, report: ActionReport): Effects {
    const { rocket, pistol, height } = this.rules
    if (action.kind === 'pistol') {
      requireThat(team.inventory.pistol > 0, 409, 'NO_AMMO', 'Plus de balles pour cette équipe.')
      team.inventory.pistol--
    } else {
      const { minPower, maxPower } = this.rules[action.kind]
      requireThat(
        action.power >= minPower && action.power <= maxPower,
        400,
        'INVALID_REQUEST',
        'Puissance hors limites.',
      )
    }
    const { impact, target, fx } = trace(piece.unit, action, wind, this.pieces, this.ground, this.rules)
    report.impact = impact
    if (!impact) return fx
    if (action.kind === 'pistol') {
      if (target) hurt(target, pistol.damage, 'hit', report.damage)
      return fx
    }
    const { damage, radius } = this.rules[action.kind]
    if (action.kind === 'rocket') report.changedRows = this.ground.dig(impact.x, impact.y, rocket.crater)
    for (const other of this.pieces) {
      const h = other.unit
      const distance = Math.hypot(h.x - impact.x, h.y - Math.floor(height / 2) - impact.y)
      if (target === other) hurt(other, damage, 'hit', report.damage)
      else if (distance < radius)
        hurt(other, Math.ceil(damage * (1 - distance / radius)), 'splash', report.damage)
    }
    return fx
  }

  settleAll(report: Changes) {
    // Si un support disparaît, résoudre du bas vers le haut, y compris les piles.
    for (const other of this.pieces.sort((a, b) => b.unit.y - a.unit.y)) {
      if (other.unit.hp > 0) this.settle(other, report)
    }
  }

  apply(action: Action, team: Player, turn: Turn) {
    const piece = this.pieces.find((p) => p.seat === team.seat && p.unit.number === turn.hamster)!
    const report: ActionReport = {
      seat: team.seat,
      hamster: turn.hamster,
      kind: action.kind,
      from: feet(piece.unit),
      impact: null,
      changedRows: [],
      falls: [],
      damage: [],
    }
    let effects: Effects | undefined
    if (action.kind === 'move') this.move(piece, action, report)
    else if (action.kind === 'jump') effects = this.jump(piece.unit, action, report.from)
    else if (action.kind !== 'pass') effects = this.fire(piece, action, team, turn.wind, report)
    this.settleAll(report)
    if (action.kind === 'jump' && effects) {
      // Inclure l’atterrissage réel, même si le sol est plus bas que le départ.
      const last = effects.points.at(-1)!
      for (let y = last.y + 1; y <= piece.unit.y; y++) effects.points.push({ x: last.x, y })
    }
    return {
      report,
      effects,
      endsTurn: (action.kind !== 'move' && action.kind !== 'jump') || piece.unit.hp === 0,
    }
  }
}
