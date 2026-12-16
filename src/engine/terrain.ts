import type { Hamster, MapProfile, Player, Rules, Segment, Terrain } from '../contract.js'
import type { Random } from './support.js'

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

  fill(profile: number[]) {
    this.cells.fill(0)
    for (let x = 0; x < this.width; x++) {
      for (let y = profile[x]; y < this.height; y++) this.cells[y * this.width + x] = 1
    }
    for (let y = 0; y < this.height; y++) this.encode(y)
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
  const anchors: [number, number][] = [[0, baseline + random.between(-5, 5)]]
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
    player.hamsters.push({ x, y: y - 1, number: player.hamsters.length + 1, hp: rules.hp })
    const start = x - half,
      end = x + half
    const [prev] = anchors.at(-1)!
    if (start - prev > 12) {
      const relief = Math.min(Math.floor(height * 0.2), Math.floor((start - prev) * 0.45))
      anchors.push([
        Math.round((start + prev) / 2),
        Math.max(y, anchors.at(-1)![1]) + random.between(4, relief),
      ])
    }
    anchors.push([start, y], [end, y])
  }
  anchors.push([width - 1, baseline + random.between(-4, 6)])
  const heights: number[] = []
  for (let i = 1; i < anchors.length; i++) {
    const [x0, y0] = anchors[i - 1],
      [x1, y1] = anchors[i]
    for (let x = x0; x <= x1; x++) {
      const t = (x - x0) / Math.max(x1 - x0, 1)
      heights[x] = Math.round(y0 + ((y1 - y0) * (1 - Math.cos(Math.PI * t))) / 2)
    }
  }
  ground.fill(heights)
  return ground
}

export const feet = ({ x, y }: Hamster) => ({ x, y })
