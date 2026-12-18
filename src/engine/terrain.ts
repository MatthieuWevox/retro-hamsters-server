import type { Hamster, MapProfile, Player, Rules, Segment, Terrain } from '../contract.js'
import { trace } from './projectile.js'
import type { Random } from './support.js'

// Mesures depuis les pieds du hamster. Le rebord reste à portée de saut,
// la voûte dépasse le plateau pour éloigner l'impact du centre du personnage.
const chamber = { height: 23, depth: 14, roof: 2, radius: 4, ledge: 16, spacing: 22 }

export function roofDistance({ height }: Rules) {
  return chamber.height - Math.floor(height / 2)
}

export function supportsBurrows(rules: Rules) {
  const { rocket, width, height, jumpHeight, jumpDistance } = rules
  if (
    width !== 7 ||
    height !== 8 ||
    rocket.crater !== 11 ||
    jumpHeight !== chamber.ledge ||
    jumpDistance !== chamber.ledge ||
    roofDistance(rules) < rocket.radius
  )
    return false

  // Vérifier une seule fois au chargement du catalogue que même le vent maximal
  // laisse le tir vertical atteindre le centre du toit. Réutiliser la physique du jeu.
  const unit = { number: 1, x: chamber.ledge, y: chamber.height + chamber.roof, hp: rules.hp }
  const ground = new Ground(2 * chamber.ledge + 1, unit.y + 2)
  ground.fill(Array(ground.width).fill(unit.y - chamber.depth + 1), unit)
  const { impact } = trace(
    unit,
    {
      kind: 'rocket',
      direction: 'right',
      angle: 90,
      power: rocket.maxPower,
      turnId: 1,
      commandId: 'test',
    },
    rules.maxWind,
    [{ unit, seat: 1 }],
    ground,
    rules,
  )
  return impact?.x === unit.x && impact.y === unit.y - chamber.height
}

export class Ground {
  private readonly cells: Uint8Array
  private readonly rows: Terrain['rows']
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.cells = new Uint8Array(width * height)
    this.rows = Array.from({ length: height }, () => [] as Segment[]) as Terrain['rows']
  }

  solid(x: number, y: number) {
    return x >= 0 && x < this.width && y >= 0 && y < this.height && this.cells[y * this.width + x] === 1
  }

  // Les lignes sont immuables une fois partagées. Seules les lignes creusées sont réencodées.
  private encode(y: number) {
    const row: Segment[] = []
    let x = 0
    while (x < this.width) {
      if (!this.solid(x, y)) {
        x++
        continue
      }
      const start = x
      while (this.solid(x, y)) x++
      row.push([start, x - start])
    }
    this.rows[y] = row
  }

  terrain(): Terrain {
    return { width: this.width, height: this.height, rows: [...this.rows] }
  }

  fill(profile: number[], burrow?: Hamster) {
    this.cells.fill(0)
    for (let x = 0; x < this.width; x++) {
      for (let y = profile[x]; y < this.height; y++) this.cells[y * this.width + x] = 1
    }
    if (burrow) this.carveBurrow(burrow)
    for (let y = 0; y < this.height; y++) this.encode(y)
  }

  private carveBurrow({ x, y }: Hamster) {
    const { height, depth, roof, radius } = chamber
    const ceiling = y - height
    // Surélever uniquement le toit. La marge de placement réserve le flanc
    // de chaque côté, même sur la petite carte à seize hamsters.
    for (let row = ceiling - roof + 1; row <= y - depth; row++) {
      const middle = row * this.width + x
      const half = radius + Math.min(row - ceiling, 1)
      this.cells.fill(1, middle - half, middle + half + 1)
    }
    for (let row = ceiling + 1; row <= y; row++) {
      const middle = row * this.width + x
      const half = row <= ceiling + roof ? radius - 1 : radius
      this.cells.fill(0, middle - half, middle + half + 1)
    }
  }

  dig(cx: number, cy: number, radius: number) {
    const changes: number[] = []
    for (let y = Math.max(0, cy - radius); y <= Math.min(this.height - 1, cy + radius); y++) {
      let changed = false
      for (let x = Math.max(0, cx - radius); x <= Math.min(this.width - 1, cx + radius); x++) {
        if (this.solid(x, y) && (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) {
          this.cells[y * this.width + x] = 0
          changed = true
        }
      }
      if (changed) {
        changes.push(y)
        this.encode(y)
      }
    }
    return changes
  }
}

// Réserver un rebord dégagé de chaque côté du terrier. Sur la plus petite carte
// à seize, les autres emplacements restent espacés d’au moins huit cellules.
function spaceForBurrow(slots: Hamster[], width: number, index: number) {
  const { spacing } = chamber
  if (width / slots.length >= spacing) return
  const last = slots.length - 1
  const gaps = Number(index > 0) + Number(index < last)
  const margin = chamber.radius + 1
  const step = (width - 1 - 2 * margin - spacing * gaps) / (last - gaps)
  let x = margin
  for (let i = 0; i <= last; i++) {
    slots[i].x = Math.round(x)
    x += i === index - 1 || i === index ? spacing : step
  }
}

// Les plateaux sont répartis avant la génération du relief. Même à 16, les silhouettes tiennent toutes.
export function generate(
  profile: MapProfile,
  players: Player[],
  count: number,
  rules: Rules,
  random: Random,
) {
  const { width, height } = profile
  const ground = new Ground(width, height)
  const total = players.length * count
  const stride = width / total
  const baseline = Math.floor(height * 0.52) + random.between(-3, 3)
  const half = Math.floor(rules.width / 2)
  const left = baseline + random.between(-5, 5)
  const slots: Hamster[] = []
  const valleys: number[] = []
  players.forEach((p) => {
    p.hamsters = []
  })
  for (let i = 0; i < total; i++) {
    const player = players[i % players.length]
    const x = Math.floor(stride * (i + 0.5))
    const y =
      total === 2
        ? baseline
        : baseline +
          random.between(-Math.min(10, Math.floor(stride / 4)), Math.min(10, Math.floor(stride / 4)))
    const previous = slots.at(-1)
    const gap = x - half - (previous ? previous.x + half : 0)
    if (gap > 12) {
      const relief = Math.min(Math.floor(height * 0.2), Math.floor(gap * 0.45))
      valleys[i] = Math.max(y, previous ? previous.y + 1 : left) + random.between(4, relief)
    }
    const unit = { x, y: y - 1, number: player.hamsters.length + 1, hp: rules.hp }
    player.hamsters.push(unit)
    slots.push(unit)
  }

  // Subdiviser le tirage du bord droit conserve la carte et la séquence de vent
  // des anciennes graines lorsque la manche n’a pas de terrier.
  const choices = 100 * total
  const draw = random.between(0, 11 * choices - 1)
  const right = baseline - 4 + Math.floor(draw / choices)
  const index = draw % total
  const burrow = Math.floor(draw / total) % 100 >= 100 - rules.burrowChance ? slots[index] : undefined
  if (burrow) spaceForBurrow(slots, width, index)

  const anchors: [number, number][] = [[0, left]]
  for (const [i, unit] of slots.entries()) {
    const radius = unit === burrow ? chamber.ledge : half
    const start = Math.max(0, unit.x - radius)
    const end = Math.min(width - 1, unit.x + radius)
    const [prev] = anchors.at(-1)!
    if (start - prev > 12 && valleys[i] !== undefined)
      anchors.push([Math.round((start + prev) / 2), valleys[i]])
    anchors.push([start, unit.y + 1], [end, unit.y + 1])
  }
  if (anchors.at(-1)![0] < width - 1) anchors.push([width - 1, right])
  const heights: number[] = []
  for (let i = 1; i < anchors.length; i++) {
    const [x0, y0] = anchors[i - 1],
      [x1, y1] = anchors[i]
    for (let x = x0; x <= x1; x++) {
      const t = (x - x0) / Math.max(x1 - x0, 1)
      heights[x] = Math.round(y0 + ((y1 - y0) * (1 - Math.cos(Math.PI * t))) / 2)
    }
  }
  if (burrow) burrow.y += chamber.depth
  ground.fill(heights, burrow)
  return ground
}

export const feet = ({ x, y }: Hamster) => ({ x, y })
