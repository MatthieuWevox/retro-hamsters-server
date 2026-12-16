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
import { requireThat } from './support.js'

type Changes = Pick<ActionReport, 'falls' | 'damage'>
type Piece = { seat: number; unit: Hamster }
type Shot = Extract<Action, { angle: number }>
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

  // Tracé en coordonnées du plateau. Les échantillons successifs ne sautent aucune cellule.
  private trace(unit: Hamster, action: Shot, wind: number) {
    const angle = (action.angle * Math.PI) / 180
    const rocket = action.kind === 'rocket'
    const dir = action.direction === 'right' ? 1 : -1
    const start = { x: unit.x, y: unit.y - Math.floor(this.rules.height / 2) }
    const points: [Point, ...Point[]] = [start]
    const speed = rocket ? action.power / 100 : 1
    let x = start.x,
      y = start.y
    let dx = dir * Math.cos(angle) * speed,
      dy = -Math.sin(angle) * speed
    let leftSelf = false
    let target: Piece | undefined
    let impact: Point | null = null
    let previous = start
    for (let i = 1; i <= 3600; i++) {
      x += dx / 2
      y += dy / 2
      if (rocket) {
        dx += wind * 0.00009
        dy += 0.0015
      }
      const cell = { x: Math.round(x), y: Math.round(y) }
      if (cell.x < 0 || cell.x >= this.ground.width || cell.y < 0 || cell.y >= this.ground.height) break
      // Conserver un pas de temps régulier même si le centre reste dans la même cellule.
      if (i % 4 === 0) points.push(cell)
      if (cell.x === previous.x && cell.y === previous.y) continue
      previous = cell
      const inside = (h: Hamster) =>
        Math.abs(cell.x - h.x) <= this.half && cell.y <= h.y && cell.y > h.y - this.rules.height
      if (!inside(unit)) leftSelf = true
      target = this.pieces.find((p) => (p.unit !== unit || leftSelf) && inside(p.unit))
      if (target || this.ground.solid(cell.x, cell.y)) {
        impact = cell
        break
      }
    }
    if (points.length === 1 || points.at(-1) !== previous) points.push(previous)
    const durationMs = rocket ? Math.min(1400, 450 + points.length * 7) : 220
    return { impact, target, fx: { points, durationMs } }
  }

  private fire(piece: Piece, action: Shot, team: Player, wind: number, report: ActionReport): Effects {
    const { rocket, pistol, height } = this.rules
    if (action.kind === 'rocket') {
      requireThat(team.inventory.rocket > 0, 409, 'NO_AMMO', 'Stock épuisé pour cette équipe.')
      requireThat(
        action.power >= rocket.minPower && action.power <= rocket.maxPower,
        400,
        'INVALID_REQUEST',
        'Puissance hors limites.',
      )
      team.inventory.rocket--
    }
    const { impact, target, fx } = this.trace(piece.unit, action, wind)
    report.impact = impact
    if (!impact) return fx
    if (action.kind === 'pistol') {
      if (target) hurt(target, pistol.damage, 'hit', report.damage)
      return fx
    }
    report.changedRows = this.ground.dig(impact.x, impact.y, rocket.crater)
    for (const other of this.pieces) {
      const h = other.unit
      const distance = Math.hypot(h.x - impact.x, h.y - Math.floor(height / 2) - impact.y)
      if (target === other) hurt(other, rocket.damage, 'hit', report.damage)
      else if (distance < rocket.radius)
        hurt(other, Math.ceil(rocket.damage * (1 - distance / rocket.radius)), 'splash', report.damage)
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
    else if (action.kind !== 'pass') effects = this.fire(piece, action, team, turn.wind, report)
    this.settleAll(report)
    return { report, effects, endsTurn: action.kind !== 'move' || piece.unit.hp === 0 }
  }
}
