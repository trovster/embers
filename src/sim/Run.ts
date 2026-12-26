import { FIRE_COUNT, Forest, LENGTH } from './Forest.ts'
import type { Fire, Fuel } from './Forest.ts'
import { Flame, STEP } from './Flame.ts'

export type Mode = 'night' | 'endless' | 'wander'
export type Phase = 'rising' | 'flying' | 'ember' | 'out' | 'dawn'
/** Seconds to lift off: the first time, and when starting again. */
export const LIFT = { first: 3, again: 1.2 }
/** A dying ember pulses three times. Press while it's bright to catch again. */
export const PULSE = { first: 1.1, every: 0.9, count: 3, bright: 0.24 }

export type Moment =
  | { kind: 'clip' | 'scatter'; x: number; s: number }
  | { kind: 'fuel'; fuel: Fuel }
  | { kind: 'lit'; fire: Fire; last: boolean }
  | { kind: 'pass'; side: number; near: number }
  | { kind: 'stretch'; name: string }
  | { kind: 'away' | 'ember' | 'pulse' | 'caught' | 'out' }

export class Run {
  readonly mode: Mode
  readonly forest: Forest
  readonly flame: Flame
  phase: Phase = 'rising'
  /** Seconds in this phase. */
  age = 0
  /** Seconds in the air. */
  time = 0
  /** The last camp fire lit, counting from the one you rose from. */
  lit = 0
  /** Times you've started again. */
  again = 0
  lift = LIFT.first
  private spent = false
  private place = ''
  private moments: Moment[] = []

  constructor(seed: number, mode: Mode) {
    this.mode = mode
    this.forest = new Forest(seed, mode !== 'night')
    this.flame = new Flame(this.forest, mode === 'wander')
  }
  get over() { return this.phase === 'out' || this.phase === 'dawn' }
  /** What has happened since the last time you asked. */
  take() { const m = this.moments; this.moments = []; return m }
  private go(phase: Phase) { this.phase = phase; this.age = 0 }

  /** Rises again from the last camp fire. */
  rekindle() {
    this.again++; this.lift = LIFT.again
    this.flame.rise(this.forest.fire(this.lit)); this.go('rising')
  }
  /** How bright the ember is, 0 to 1, and whether pressing now would catch. */
  get pulse() {
    const t = this.age - PULSE.first, n = Math.round(t / PULSE.every), off = Math.abs(t - n * PULSE.every)
    return n >= 0 && n < PULSE.count ? { glow: Math.max(0, 1 - off / (PULSE.bright * 1.5)), now: off <= PULSE.bright } : { glow: 0, now: false }
  }
  /** Only does anything to a dying ember. */
  press() {
    if (this.phase !== 'ember') return
    if (!this.pulse.now) return
    this.flame.heat = 40; this.spent = true
    this.moments.push({ kind: 'caught' }); this.go('flying')
  }

  step(steer: number, rise = 0) {
    this.age += STEP
    const { flame, forest } = this
    if (this.phase === 'rising') { if (this.age >= this.lift) { this.go('flying'); this.moments.push({ kind: 'away' }) } return }
    if (this.phase === 'ember') {
      flame.step(0, 0, true)
      const t = this.age - PULSE.first, n = Math.round(t / PULSE.every)
      if (n >= 0 && n < PULSE.count && t - STEP < n * PULSE.every && t >= n * PULSE.every) this.moments.push({ kind: 'pulse' })
      if (this.age > PULSE.first + PULSE.every * (PULSE.count - 1) + PULSE.bright + 0.25) this.end()
      return
    }
    if (this.phase !== 'flying') return
    this.time += STEP
    const touch = flame.step(steer, rise)
    for (const p of touch.passed) this.moments.push({ kind: 'pass', ...p })
    for (const fuel of touch.fuel) this.moments.push({ kind: 'fuel', fuel })
    const place = forest.stretch(flame.s).name
    if (place !== this.place) { this.place = place; this.moments.push({ kind: 'stretch', name: place }) }

    const next = this.mode !== 'night' || this.lit < FIRE_COUNT ? forest.fire(this.lit + 1) : undefined
    if (next && (flame.nearFire(next) || (next.s === LENGTH && this.mode === 'night' && flame.s > LENGTH - 2))) {
      this.lit++; flame.heat = Math.min(100, flame.heat + 40)
      const last = this.mode === 'night' && this.lit === FIRE_COUNT
      this.moments.push({ kind: 'lit', fire: next, last })
      if (last) return this.go('dawn')
    } else if (next && flame.s > next.s + 12) this.skip()

    if (touch.hit) {
      this.moments.push({ kind: touch.hit.how === 'square' ? 'scatter' : 'clip', x: touch.hit.x, s: touch.hit.s })
      if (touch.hit.how === 'square') return this.end()
    }
    if (flame.heat <= 0) {
      if (this.spent) return this.end()
      this.moments.push({ kind: 'ember' }); this.go('ember')
    }
  }
  /** Camp fires you flew past. They stay cold, and you can't start again from them. */
  readonly missed = new Set<number>()
  private skip() { this.missed.add(++this.lit) }
  /** How many camp fires are burning because of you. */
  get burning() { return this.lit - this.missed.size }
  private end() {
    while (this.missed.delete(this.lit)) this.lit--
    this.moments.push({ kind: 'out' }); this.go('out')
  }
}
