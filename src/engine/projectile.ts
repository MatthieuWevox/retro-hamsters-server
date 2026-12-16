import type { Action, Hamster, Point, Rules } from '../contract.js'
import type { Ground } from './terrain.js'
import type { Piece } from './simulation.js'

export type Shot = Extract<Action, { angle: number }>

// Une trajectoire est échantillonnée toutes les quatre itérations, plus chaque contact.
// 900 échantillons, 10 rebonds au plus et les extrémités tiennent dans les 1024 points du contrat.
export function trace(
  unit: Hamster,
  action: Shot,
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
  let bounces = action.kind === 'grenade' ? rules.grenade.bounces : 0
  let leftSelf = false
  let target: Piece | undefined
  let impact: Point | null = null
  let previous = start
  const half = Math.floor(rules.width / 2)
  const inside = (p: Point, h: Hamster) =>
    Math.abs(p.x - h.x) <= half && p.y <= h.y && p.y > h.y - rules.height

  for (let i = 1; i <= 3600; i++) {
    const nextX = x + dx / 2,
      nextY = y + dy / 2
    const cell = { x: Math.round(nextX), y: Math.round(nextY) }
    if (cell.x < 0 || cell.x >= ground.width || cell.y < 0 || cell.y >= ground.height) break
    if (action.kind === 'rocket') {
      dx += wind * 0.00009
      dy += 0.0015
    } else if (action.kind === 'grenade') dy += 0.003

    if (cell.x !== previous.x || cell.y !== previous.y) {
      if (!inside(cell, unit)) leftSelf = true
      target = pieces.find((p) => (p.unit !== unit || leftSelf) && inside(cell, p.unit))
      if (target || ground.solid(cell.x, cell.y)) {
        points.push(cell)
        if (target || bounces === 0) {
          impact = cell
          previous = cell
          break
        }
        // Repartir du côté libre de la paroi. Sur un coin isolé, inverser les deux axes.
        const wall = ground.solid(cell.x, previous.y)
        const floor = ground.solid(previous.x, cell.y)
        dx *= wall || !floor ? -0.6 : 0.75
        dy *= floor || !wall ? -0.6 : 0.75
        bounces--
        continue
      }
      previous = cell
    }
    x = nextX
    y = nextY
    if (i % 4 === 0) points.push(previous)
  }
  if (points.length === 1 || points.at(-1) !== previous) points.push(previous)
  const durationMs =
    action.kind === 'pistol'
      ? 220
      : action.kind === 'grenade'
        ? Math.min(2000, 620 + points.length * 9)
        : Math.min(1400, 450 + points.length * 7)
  return { impact, target, fx: { points, durationMs } }
}
