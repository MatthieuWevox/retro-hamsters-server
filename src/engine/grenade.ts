import type { Hamster, Point } from '../contract.js'
import type { Piece } from './simulation.js'
import type { Ground } from './terrain.js'

// 400 pas par seconde, un point toutes les 10 ms. La dernière cellule est
// répétée au repos pour conserver la même échelle de temps jusqu'à la détonation.
const stepMs = 2.5
const gravity = 0.0015
const friction = 0.00085

export function toss(
  start: Point,
  vx: number,
  vy: number,
  fuseMs: number,
  bounces: number,
  ground: Ground,
  shooter: Hamster,
  pieces: Piece[],
  inside: (p: Point, unit: Hamster) => boolean,
) {
  const points: [Point, ...Point[]] = [start]
  let { x, y } = start
  let position = start
  let clear = false
  let contact: Point | undefined
  const body = (p: Point) => pieces.find(({ unit }) => (clear || unit !== shooter) && inside(p, unit))
  const solid = (p: Point) => ground.solid(p.x, p.y) || !!body(p)
  const ticks = Math.ceil(fuseMs / stepMs)
  for (let i = 1; i <= ticks; i++) {
    const next = { x: Math.round(x + vx), y: Math.round(y + vy) }
    if (next.x < 0 || next.x >= ground.width || next.y < 0 || next.y >= ground.height) {
      // Un projectile hors carte disparaît sans explosion ni attente de la mèche.
      points.push(position)
      return { impact: null, target: undefined, fx: { points, durationMs: Math.ceil(i * stepMs) } }
    }
    const sideways = { x: next.x, y: position.y }
    const vertical = { x: position.x, y: next.y }
    const wall = next.x !== position.x && solid(sideways)
    const floor = next.y !== position.y && solid(vertical)
    const corner = !floor && !wall && solid(next)
    const stopX = wall || corner
    const stopY = floor || corner
    const rebound = bounces > 0 && ((stopX && Math.abs(vx) > 0.045) || (stopY && Math.abs(vy) > 0.045))
    if (rebound) {
      bounces--
      contact = wall ? sideways : floor ? vertical : next
    }
    if (stopX) vx = rebound ? -vx * 0.6 : 0
    else x += vx
    if (stopY) {
      vy = rebound ? -vy * 0.55 : 0
      if (rebound) vx *= 0.72
    } else y += vy
    position = { x: Math.round(x), y: Math.round(y) }
    if (!inside(position, shooter)) clear = true
    if (vy >= 0 && solid({ x: position.x, y: position.y + 1 })) {
      // Sur la grille, conserver l'inertie tangentielle, puis suivre la pente
      // au bord d'une marche. Aucun rebond artificiel une fois au repos.
      if (vy < 0.045) {
        vy = 0
        y = position.y
        vx = Math.sign(vx) * Math.max(0, Math.abs(vx) - friction)
      }
    }
    vy += gravity
    if (i % 4 === 0 || i === ticks) {
      points.push(i === ticks ? position : (contact ?? position))
      contact = undefined
    }
  }
  // Seul le contact au terme de la mèche peut infliger les dégâts directs.
  const target = pieces.find(({ unit }) => {
    if (!clear && unit === shooter) return false
    return ([-1, 1] as const).some(
      (d) =>
        inside({ x: position.x + d, y: position.y }, unit) ||
        inside({ x: position.x, y: position.y + d }, unit),
    )
  })
  return { impact: position, target, fx: { points, durationMs: fuseMs } }
}
