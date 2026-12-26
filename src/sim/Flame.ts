import { clamp, ease, lerp, smooth } from './Noise.ts'
import { LAKE, ROW } from './Forest.ts'
import type { Box, Forest, Fuel } from './Forest.ts'

export const STEP = 1 / 120
export const RADIUS = 0.35
export const SLOWEST = 9, FASTEST = 16
/** How high it flies over land and over water, how much higher it can float, and how far down, as a share. */
export const HOVER = 1.45, SKIM = 0.95
const FLOAT = 1.3, DIP = 0.5
/** Any higher than this and it goes over logs and rocks, and misses the fuel on the ground. */
export const OVER = 2
/** Radians a second. */
export const TURN = 70 * Math.PI / 180
/** How near you have to pass to fuel, and to a camp fire. */
const REACH = 1.35, FIRESIDE = 4
const CLIP = 25
/** Heat lost a second, over land and over water. */
export const COOL = 2, WET = 3
/** It never turns back on itself. */
const FURTHEST = 80 * Math.PI / 180

export type Hit = 'clip' | 'square'
export interface Touch { hit?: { how: Hit; x: number; s: number }; fuel: Fuel[]; /** Trunks going past: which side, and how near, 0 to 1. */ passed: { side: number; near: number }[] }

/** The fireball: a small circle that is always moving, and that you can only turn. */
export class Flame {
  x: number
  s: number
  heading: number
  /** Metres above the ground or the water. */
  height = HOVER
  speed = 0
  heat = 70
  /** Radians a second, which the view leans into. */
  turning = 0
  readonly forest: Forest
  /** Wander: trunks nudge you aside, and heat never runs out. */
  readonly soft: boolean
  private eaten = new Set<number>()
  private safe = 0
  /** Wander: where it was a second ago, and how long it's still allowed through things after getting wedged. Never through the thicket. */
  private mark = { s: 0, wait: 1 }
  private ghost = 0

  constructor(forest: Forest, soft = false) {
    this.forest = forest; this.soft = soft
    const start = forest.fire(0)
    this.x = start.x; this.s = start.s; this.heading = forest.heading(start.s)
  }
  /** Starts again from a camp fire. Whatever has burned is back. */
  rise(from: { x: number; s: number }) {
    this.x = from.x; this.s = from.s; this.heading = this.forest.heading(from.s)
    this.speed = 0; this.turning = 0; this.height = HOVER; this.heat = 70; this.safe = 1; this.eaten.clear()
  }
  get cruising() { return lerp(SLOWEST, FASTEST, this.heat / 100) }
  /** How far the light reaches, in metres. */
  get reach() { return lerp(12, 55, Math.sqrt(clamp(this.heat, 0, 100) / 100)) }
  get overWater() { return this.forest.lake(this.x, this.s) > 0 }
  /** How high it flies when it's left alone. */
  get hover() { return lerp(HOVER, SKIM, smooth(-6, 6, this.forest.lake(this.x, this.s))) }
  hasEaten(fuel: Fuel) { return this.eaten.has(fuel.id) }
  nearFire(fire: { x: number; s: number }) { return Math.hypot(fire.x - this.x, fire.s - this.s) < FIRESIDE }

  /** `steer` is -1 for left to 1 for right, and `rise` is -1 for down to 1 for up. It settles again when you let go.
   * `dying` is an ember coasting to a stop: it still can't go through anything, but nothing else matters to it. */
  step(steer: number, rise = 0, dying = false): Touch {
    const { forest } = this, before = this.s, touch: Touch = { fuel: [], passed: [] }
    const lane = forest.heading(this.s + 4), a = forest.across(this.x, this.s), u = forest.local(this.s)
    const edge = u > LAKE[0] && u < LAKE[1] ? lerp(31, 14, smooth(LAKE[1] - 130, LAKE[1] - 20, u)) : 14
    // Left alone, it's drawn along the path like smoke up a chimney. A long way out, the wind brings it back.
    let turn = steer ? steer * TURN : clamp((lane - this.heading) * 0.7, -0.3, 0.3)
    turn = lerp(turn, clamp((lane - Math.sign(a) * 1.35 - this.heading) * 4, -2.2, 2.2), smooth(edge, edge + 7, Math.abs(a)))
    this.turning += (turn - this.turning) * ease(9, STEP)
    this.heading = clamp(this.heading + this.turning * STEP, -FURTHEST, FURTHEST)
    const { hover } = this
    this.height += (hover + rise * (rise > 0 ? FLOAT : hover * DIP) - this.height) * ease(3, STEP)
    const over = this.height > OVER, aim = dying ? 0 : this.cruising
    this.speed += (aim - this.speed) * ease(this.speed < aim ? 1.5 : 2.5, STEP)
    if (dying) this.safe = 1
    this.x += Math.sin(this.heading) * this.speed * STEP
    this.s += Math.cos(this.heading) * this.speed * STEP
    if (!dying) this.heat = this.soft ? this.heat + (80 - this.heat) * ease(0.2, STEP) : this.heat - (this.overWater ? WET : COOL) * STEP
    this.safe -= STEP; this.ghost -= STEP; this.mark.wait -= STEP
    if (this.mark.wait <= 0) { if (this.soft && this.s - this.mark.s < 0.8 && this.speed > 4) this.ghost = 0.8; this.mark = { s: this.s, wait: 1 } }

    const first = Math.floor((this.s - 6) / ROW), last = Math.floor((this.s + 6) / ROW)
    for (let i = first; i <= last; i++) {
      const row = forest.row(i)
      for (const t of row.trunks) {
        if (Math.abs(t.s - this.s) > 3 || t.kind === 'young') continue // the fence stands in for those
        if (t.s > before && t.s <= this.s) { const gap = Math.abs(t.x - this.x) - t.r; if (gap < 5) touch.passed.push({ side: Math.sign(t.x - this.x), near: 1 - gap / 5 }) }
        if (this.ghost <= 0) this.meet(t.x, t.s, t.r, touch)
      }
      if (!over && this.ghost <= 0) for (const r of row.rocks) this.meet(r.x, r.s, r.r * 0.9, touch)
      if (this.ghost <= 0) for (const b of row.boxes) if (!over || b.kind !== 'log') { const p = nearest(b, this.x, this.s); this.meet(p.x, p.s, 0, touch, b) }
      for (const f of row.fuel) {
        if (dying || over || this.eaten.has(f.id) || Math.hypot(f.x - this.x, f.s - this.s) > REACH) continue
        this.eaten.add(f.id); this.heat = Math.min(100, this.heat + f.give); touch.fuel.push(f)
      }
    }
    if (Math.abs(a) > forest.edge(this.s) - 8) this.fence(Math.sign(a), touch)
    this.heat = clamp(this.heat, 0, 100)
    return touch
  }
  /** The thicket along the edge of the forest, with no way through. It comes last, so that nothing can push it out. */
  private fence(side: number, touch: Touch) {
    const { forest, s } = this, x = forest.brink(s, side), lean = (forest.brink(s + 0.1, side) - x) / 0.1, long = Math.hypot(1, lean), least = (RADIUS + 0.25) * long
    if ((x - this.x) * side >= least) return
    this.x = x - side * least
    this.bump(-side / long, side * lean / long, x, s, touch)
  }

  /** Bounces off a circle, or off the nearest point of a box. */
  private meet(x: number, s: number, r: number, touch: Touch, box?: Box) {
    let nx = this.x - x, ns = this.s - s, gap = Math.hypot(nx, ns)
    if (gap >= r + RADIUS) return
    if (gap < 1e-4) { nx = this.x - (box?.x ?? x - 1); ns = this.s - (box?.s ?? s); gap = Math.hypot(nx, ns) || 1 }
    nx /= gap; ns /= gap
    this.x = x + nx * (r + RADIUS + 0.01); this.s = s + ns * (r + RADIUS + 0.01)
    this.bump(nx, ns, x, s, touch)
  }
  /** Turns along whatever it has flown into at (x, s), which faces (nx, ns). */
  private bump(nx: number, ns: number, x: number, s: number, touch: Touch) {
    const vx = Math.sin(this.heading), vs = Math.cos(this.heading), into = -(vx * nx + vs * ns)
    if (into <= 0) return
    const square = into > 0.9
    if (square && !this.soft && this.safe <= 0) { touch.hit = { how: 'square', x, s }; return }
    // Slide past on whichever side it was already going.
    let tx = vx + nx * into, ts = vs + ns * into
    if (Math.hypot(tx, ts) < 0.2) { const way = Math.sign(-ns * vx + nx * vs) || 1; tx = -ns * way; ts = nx * way }
    this.heading = clamp(Math.atan2(tx + nx * 0.25, Math.max(0.15, ts + ns * 0.25)), -FURTHEST, FURTHEST)
    this.turning = 0
    if (this.safe > 0) return
    this.safe = 0.6; this.speed *= 0.65
    if (!this.soft) this.heat -= CLIP
    touch.hit = { how: 'clip', x, s }
  }
}

/** The point of a box that is nearest to a spot. */
export function nearest(b: Box, x: number, s: number) {
  const c = Math.cos(b.turn), n = Math.sin(b.turn), dx = x - b.x, ds = s - b.s
  const u = clamp(dx * c - ds * n, -b.w / 2, b.w / 2), v = clamp(dx * n + ds * c, -b.d / 2, b.d / 2)
  return { x: b.x + u * c + v * n, s: b.s - u * n + v * c }
}
