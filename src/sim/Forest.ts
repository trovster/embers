import { TAU, clamp, lerp, mulberry32, smooth, spot } from './Noise.ts'

/**
 * The forest, worked out from a seed. Units are metres. `s` runs forwards from the first camp fire and `x` to the right.
 * "Across" is the distance from the middle of the path, so everything is placed along the path, however it winds.
 */
export const ROW = 32
/** How far from the path the forest gets too thick to fly through, on land and round the lake. */
const EDGE = 28, SHORE = 60
/** Metres between the young pines along that edge. */
const THICKET = 1
/** The Night Run ends here. In the other modes the forest comes round again from just before the lake. */
export const LENGTH = 5000
export const AGAIN = 500
export const CYCLE = LENGTH - AGAIN
/** Early on, so that everybody gets to see it. */
export const LAKE = [700, 1100] as const
export const CAMP = [2800, 3100] as const
/** The surface of the lake. The ground elsewhere is always higher. */
export const WATER = 0

export interface Stretch { name: string; from: number; /** Trunks per hectare. */ trunks: number; /** Extra haze, 0 to 1. */ mist: number }
export const STRETCHES: readonly Stretch[] = [
  { name: 'Edge of the Woods', from: 0, trunks: 130, mist: 0.15 },
  { name: 'The Lake', from: LAKE[0], trunks: 200, mist: 0.1 },
  { name: 'The Far Shore', from: LAKE[1], trunks: 180, mist: 1 },
  { name: 'Tall Pines', from: 1900, trunks: 220, mist: 0.25 },
  { name: 'The Campsite', from: CAMP[0], trunks: 90, mist: 0.2 },
  { name: 'Old Growth', from: CAMP[1], trunks: 150, mist: 0.5 },
  { name: 'Snowline', from: 4100, trunks: 200, mist: 0.3 },
]
/** Camp fires to light, after the one you rise from. */
const FIRES = [600, 1200, 2050, 2950, 3600, 4300, LENGTH]
export const FIRE_COUNT = FIRES.length

export interface Trunk { x: number; s: number; r: number; h: number; spin: number; kind: 'pine' | 'old' | 'young' | 'drowned' }
export interface Rock { x: number; s: number; r: number; spin: number }
/** Something with corners. `turn` is the heading its depth runs along. */
export interface Box { x: number; s: number; w: number; d: number; h: number; turn: number; kind: 'log' | 'cabin' | 'frame'; side: number }
export interface Fuel { x: number; s: number; give: number; kind: 'brush' | 'cones' | 'drift' | 'pile'; id: number; spin: number }
export interface Fire { x: number; s: number; n: number }
export interface Row { trunks: Trunk[]; rocks: Rock[]; boxes: Box[]; fuel: Fuel[]; fires: Fire[] }

/** Length and size of the waves that bend the path. The tightest bend they can make together has a radius of about 24 m. */
const BENDS = [[560, 60], [280, 26], [140, 10]] as const
const HILLS = [[260, 0.4, 1.3], [170, 2.1, 0.8], [90, 1.2, 0.3]] as const
const CELL = 5
const FUEL = 20
const LOG = 90

export class Forest {
  readonly seed: number
  readonly endless: boolean
  private bends: { k: number; a: number; p: number }[]
  private hills: { kx: number; ks: number; a: number; p: number }[]
  private rows = new Map<number, Row>()

  constructor(seed: number, endless = false) {
    this.seed = seed | 0; this.endless = endless
    const random = mulberry32(seed)
    this.bends = BENDS.map(([length, a]) => ({ k: TAU / length, a, p: random() * TAU }))
    this.hills = HILLS.map(([length, angle, a]) => ({ kx: Math.cos(angle) * TAU / length, ks: Math.sin(angle) * TAU / length, a, p: random() * TAU }))
  }

  /** Where in the five kilometres this is, going round again after the end. */
  local(s: number) { return s < LENGTH || !this.endless ? s : AGAIN + (s - AGAIN) % CYCLE }
  stretch(s: number) { const u = this.local(s); return STRETCHES.findLast(t => u >= t.from) ?? STRETCHES[0]! }

  /** The middle of the path, and which way it's going. */
  path(s: number) { let x = 0; for (const b of this.bends) x += b.a * Math.sin(b.k * s + b.p); return x }
  slope(s: number) { let d = 0; for (const b of this.bends) d += b.a * b.k * Math.cos(b.k * s + b.p); return d }
  heading(s: number) { return Math.atan(this.slope(s)) }
  across(x: number, s: number) { return (x - this.path(s)) / Math.hypot(1, this.slope(s)) }
  /** The spot that is `a` to the right of the path at `s`. */
  at(s: number, a: number) { const h = this.heading(s); return { x: this.path(s) + a * Math.cos(h), s: s - a * Math.sin(h) } }
  /** Half the width that is kept clear. */
  half(s: number) {
    const u = this.local(s), narrow = s > LENGTH ? 2.25 : lerp(3.5, 2.25, smooth(300, 3300, s))
    return u > CAMP[0] - 20 && u < CAMP[1] + 10 ? 2.8 : narrow
  }

  /** Half the width without trees: the path, opening out into a beach at each end of the lake. */
  clear(s: number) { const u = this.local(s); return this.half(s) + (u < LAKE[1] - 200 ? 15 * smooth(LAKE[0] - 45, LAKE[0] - 5, u) : 15 * (1 - smooth(LAKE[1] + 5, LAKE[1] + 45, u))) }

  /** How far from the path the thicket stands that you can't get through. */
  edge(s: number) { const u = this.local(s); return lerp(EDGE, SHORE, smooth(LAKE[0] - 70, LAKE[0], u) * (1 - smooth(LAKE[1], LAKE[1] + 70, u))) }
  /** Where the thicket on one side is, level with `s`. */
  brink(s: number, side: number) { return this.path(s) + side * this.edge(s) * Math.hypot(1, this.slope(s)) }

  /** How far inside the lake a spot is. Below 0 it's that far from the water. */
  lake(x: number, s: number) {
    const u = this.local(s)
    if (u < LAKE[0] - 120 || u > LAKE[1] + 120) return -120
    return Math.min(44 + 5 * Math.sin(s * 0.045) + 3 * Math.sin(s * 0.13 + 1) - Math.abs(this.across(x, s)), u - LAKE[0], LAKE[1] - u)
  }
  ground(x: number, s: number) {
    let y = 3.2
    for (const h of this.hills) y += h.a * Math.sin(h.kx * x + h.ks * s + h.p)
    const shore = this.lake(x, s)
    if (shore > -40) y = lerp(y, Math.max(WATER - 1.4, WATER - shore * 0.1), smooth(-40, -5, shore))
    // The last camp fire is on a hill above the trees.
    if (!this.endless && s > 4300) y += 26 * smooth(4350, 4930, s) * (1 - smooth(5030, 5130, s)) * (1 - 0.75 * smooth(22, 85, Math.abs(x - this.path(s))))
    return y
  }
  /** The ground, or the water where there is some. */
  floor(x: number, s: number) { return Math.max(WATER, this.ground(x, s)) }

  /** The nth camp fire to light, from 1. The one you start from is 0. */
  fire(n: number): Fire {
    let s = 0
    if (n > 0 && n <= FIRE_COUNT) s = FIRES[n - 1]!
    else if (n > FIRE_COUNT) { const loop = FIRE_COUNT - 1, k = n - FIRE_COUNT - 1; s = FIRES[1 + k % loop]! + CYCLE * (1 + Math.floor(k / loop)) }
    return { x: this.path(s), s, n }
  }
  /** How many camp fires there are up to here, not counting the first. */
  firesBy(s: number) { let n = 0; while ((this.endless || n < FIRE_COUNT) && this.fire(n + 1).s <= s) n++; return n }

  /** The camp fires before and after a spot. */
  firesRound(s: number) { const n = this.firesBy(s); return this.endless || n < FIRE_COUNT ? [this.fire(n), this.fire(n + 1)] : [this.fire(n)] }
  /** In the clearing round a camp fire. The one at dawn is the whole top of the hill. */
  inClearing(x: number, s: number, fires: Fire[], gap = 0) {
    return fires.some(f => Math.hypot(f.x - x, f.s - s) < (f.s === LENGTH && !this.endless ? 26 : f.n ? 7.5 : 9) + gap)
  }

  /** Everything in one strip of the forest. The same strip is always the same, whichever way you get to it. */
  row(i: number): Row {
    let row = this.rows.get(i)
    if (!row) {
      this.rows.set(i, row = this.make(i))
      // Only the strips round the player are needed again.
      if (this.rows.size > 80) for (const k of this.rows.keys()) if (Math.abs(k - i) > 50) this.rows.delete(k)
    }
    return row
  }

  private make(i: number): Row {
    const from = i * ROW, to = from + ROW, row: Row = { trunks: [], rocks: [], boxes: [], fuel: [], fires: [] }
    const inside = (s: number) => s >= from && s < to
    for (let n = Math.max(0, this.firesBy(from - 1)); ; n++) { // the last one before this strip, then on
      if (n > FIRE_COUNT && !this.endless) break
      const fire = this.fire(n)
      if (fire.s >= to) break
      if (inside(fire.s)) row.fires.push(fire)
    }
    this.logs(row, from, to); this.cabins(row, from, to); this.shallows(row, from, to); this.scatter(row, from, to); this.thicket(row, from, to)

    // Twice as many places to put fuel as there is fuel, except on the lake, where the driftwood is in all of them.
    for (let k = Math.max(2, Math.floor(from / FUEL) - 1); k * FUEL < to; k++) {
      const random = spot(k, 91, this.seed), s = k * FUEL + random() * 8
      if (!inside(s)) continue
      const u = this.local(s), wet = u > LAKE[0] + 8 && u < LAKE[1] - 12, camp = u > CAMP[0] && u < CAMP[1]
      if (!wet && k % 2) continue
      if (random() < clamp((s - LENGTH) / 24_000, 0, 0.5)) continue // it slowly runs short
      let a = (random() * 2 - 1) * (wet ? 12 : this.half(s) - 1)
      const log = this.logAt(Math.round((s - 30) / LOG))
      if (log && Math.abs(log.at - s) < 13) a = -log.side * Math.max(Math.abs(a), this.half(s) * 0.5) // never behind a log
      const kind = wet ? 'drift' : camp ? 'pile' : random() < 0.6 ? 'brush' : 'cones'
      row.fuel.push({ ...this.at(s, a), kind, id: k, spin: random() * TAU, give: Math.round(kind === 'pile' ? 15 : kind === 'cones' ? lerp(6, 9, random()) : lerp(9, 14, random())) })
    }
    return row
  }

  /** Fallen logs reach from one side to about the middle. */
  private logAt(k: number) {
    const random = spot(k, 17, this.seed), at = k * LOG + 30 + random() * 25, u = this.local(at), side = random() < 0.5 ? -1 : 1
    const here = (u > 1150 && u < 2760) || (u > 3160 && u < 4900)
    if (!here || random() < 0.2 || Math.abs(at - this.fire(this.firesBy(at + 14)).s) < 14) return
    return { at, side, tilt: (random() - 0.5) * 0.6, long: 6 + random() * 2.5 }
  }
  private logs(row: Row, from: number, to: number) {
    for (let k = Math.floor(from / LOG) - 1; k * LOG < to; k++) {
      const log = this.logAt(k)
      if (!log || log.at < from || log.at >= to) continue
      const middle = this.at(log.at, log.side * (log.long / 2 + 0.1))
      row.boxes.push({ ...middle, w: log.long, d: 0.9, h: 1.3, turn: this.heading(log.at) + log.tilt * log.side, kind: 'log', side: log.side })
    }
  }
  private cabins(row: Row, from: number, to: number) {
    if (this.local(to) < CAMP[0] || this.local(from) > CAMP[1]) return
    const start = from - this.local(from)
    for (let k = 0; k < 8; k++) {
      const random = spot(k, 53, this.seed), side = k % 2 ? 1 : -1, s = start + CAMP[0] + 22 + k * 34 + random() * 6
      if (s < from || s >= to) continue
      const kind = (k + (this.seed & 1)) % 3 === 0 ? 'frame' : 'cabin', w = kind === 'cabin' ? 6.6 : 5.2, d = kind === 'cabin' ? 5.2 : 5.8
      row.boxes.push({ ...this.at(s, side * (this.half(s) + 3.9 + random() * 1.2)), w, d, h: kind === 'cabin' ? 4.6 : 4.4, turn: this.heading(s) - side * (Math.PI / 2 + (random() - 0.5) * 0.7), kind, side })
    }
  }
  /** Rocks and drowned trees stand in the lake, well clear of the way across. */
  private shallows(row: Row, from: number, to: number) {
    for (let k = Math.floor(from / 14); k * 14 < to; k++) {
      const random = spot(k, 29, this.seed), s = k * 14 + random() * 8, u = this.local(s)
      if (s < from || s >= to || u < LAKE[0] + 25 || u > LAKE[1] - 30) continue
      const a = (random() < 0.5 ? -1 : 1) * lerp(15.5, 33, random() ** 1.3), p = this.at(s, a)
      if (random() < 0.5) row.rocks.push({ ...p, r: 0.6 + random() * 1.1, spin: random() * TAU })
      else row.trunks.push({ ...p, r: 0.16 + random() * 0.16, h: 3 + random() * 5, spin: random() * TAU, kind: 'drowned' })
    }
  }
  /** An unbroken line of young pines along both edges. */
  private thicket(row: Row, from: number, to: number) {
    for (const side of [-1, 1]) {
      const random = spot(from, side + 40, this.seed)
      for (let s = from; s < to;) {
        const x = this.brink(s, side), lean = (this.brink(s + 0.1, side) - x) / 0.1
        row.trunks.push({ x: x + (random() - 0.5) * 0.2, s, r: lerp(0.13, 0.2, random()), h: lerp(6, 12, random()), spin: random() * TAU, kind: 'young' })
        s += THICKET / Math.hypot(1, lean)
      }
    }
  }
  /** Trees everywhere else, closer and closer together towards the edges. */
  private scatter(row: Row, from: number, to: number) {
    const fires = this.firesRound(from), boxes = [...row.boxes], near: Row = { trunks: [], rocks: [], boxes, fuel: [], fires: [] }
    if (this.local(to + ROW) >= CAMP[0] - ROW && this.local(from) <= CAMP[1] + ROW) { this.cabins(near, from - ROW, from); this.cabins(near, to, to + ROW) }
    for (let j = Math.ceil(from / CELL); j * CELL < to; j++) {
      const middle = this.path(j * CELL), u = this.local(j * CELL), old = u > CAMP[1] && u < 4100
      const least = this.stretch(j * CELL).trunks * CELL * CELL / 10_000, edge = this.edge(j * CELL), clearing = this.clear(j * CELL), side = edge * Math.hypot(1, this.slope(j * CELL)) + CELL
      // Each spot has room for one tree, and towards the edge for another.
      for (let n = 0; n < 2; n++) for (let k = Math.floor((middle - side) / CELL); k * CELL < middle + side; k++) {
        const random = spot(k, j, this.seed + n * 101), out = Math.abs(this.across((k + 0.5) * CELL, (j + 0.5) * CELL))
        if (random() > (n ? smooth((clearing + edge) / 2, edge, out) : lerp(least, 0.95, smooth(clearing, edge, out)))) continue
        const x = (k + 0.15 + random() * 0.7) * CELL, s = (j + 0.15 + random() * 0.7) * CELL
        const r = old && random() < 0.55 ? lerp(0.55, 1.2, random()) : lerp(0.15, 0.45, random() ** 1.3), a = Math.abs(this.across(x, s))
        // The path bends away inside each cell, so measure to a few points along it.
        const clear = this.clear(s) + r + 0.1
        if (a > this.edge(s) - r - 0.5 || (a < clear + 0.6 && this.away(x, s) < clear)) continue
        if (this.lake(x, s) > -5) continue
        if (this.inClearing(x, s, fires, r)) continue
        if (boxes.some(b => Math.hypot(b.x - x, b.s - s) < (b.kind === 'log' ? b.w / 2 + 0.2 : 5) + r)) continue
        row.trunks.push({ x, s, r, h: lerp(14, 26, random()) + r * 5, spin: random() * TAU, kind: r > 0.5 ? 'old' : 'pine' })
      }
    }
  }
  /** The real distance from a spot to the middle of the path. */
  away(x: number, s: number) { let d = Infinity; for (let t = s - 8; t <= s + 8; t += 0.5) d = Math.min(d, (this.path(t) - x) ** 2 + (t - s) ** 2); return Math.sqrt(d) }
}
