import { toss } from './grenade.js'
import type { Action, Hamster, Point, Rules } from '../contract.js'
import type { Ground } from './terrain.js'
import type { Piece } from './simulation.js'

export type Shot = Extract<Action, { angle: number }>

type Projectile =
  Exclude<Shot, { kind: 'grenade' }> | (Extract<Shot, { kind: 'grenade' }> & { fuseMs: number })

// Au plus 900 échantillons et les extrémités pour les tirs à impact.
export function trace(
  unit: Hamster,
  action: Projectile,
  wind: number,
  pieces: Piece[],
  ground: Ground,
  rules: Rules,
) {
  const angle = (action.angle * Math.PI) / 180
  const dir = action.direction === 'right' ? 1 : -1
  const start = { x: unit.x, y: unit.y - Math.floor(rules.height / 2) }
  const points: [Point, ...Point[]] = [start]
  const speed = action.kind === 'pistol' ? 1 : action.power / 100
  let x = start.x,
    y = start.y
  let dx = dir * Math.cos(angle) * speed,
    dy = -Math.sin(angle) * speed
  let leftSelf = false
  let target: Piece | undefined
  let impact: Point | null = null
  let previous = start
  const half = Math.floor(rules.width / 2)
  const inside = (p: Point, h: Hamster) =>
    Math.abs(p.x - h.x) <= half && p.y <= h.y && p.y > h.y - rules.height

  if (action.kind === 'grenade')
    return toss(
      start,
      dx / 2,
      dy / 2,
      action.fuseMs,
      rules.grenade.bounces,
      ground,
      unit,
      pieces,
      inside,
    )

  for (let i = 1; i <= 3600; i++) {
    const nextX = x + dx / 2,
      nextY = y + dy / 2
    const cell = { x: Math.round(nextX), y: Math.round(nextY) }
    if (cell.x < 0 || cell.x >= ground.width || cell.y < 0 || cell.y >= ground.height) break
    if (action.kind === 'rocket') {
      dx += wind * 0.00009
      dy += 0.0015
    }

    if (cell.x !== previous.x || cell.y !== previous.y) {
      if (!inside(cell, unit)) leftSelf = true
      target = pieces.find((p) => (p.unit !== unit || leftSelf) && inside(cell, p.unit))
      if (target || ground.solid(cell.x, cell.y)) {
        impact = cell
        previous = cell
        break
      }
      previous = cell
    }
    x = nextX
    y = nextY
    if (i % 4 === 0) points.push(previous)
  }
  if (points.length === 1 || points.at(-1) !== previous) points.push(previous)
  const durationMs = action.kind === 'pistol' ? 220 : Math.min(1400, 450 + points.length * 7)
  return { impact, target, fx: { points, durationMs } }
}
