import { clamp } from './Noise.ts'
import { ROW } from './Forest.ts'
import type { Forest } from './Forest.ts'
import type { Flame } from './Flame.ts'

/** Flies along the path on its own, for the tests, the artwork and ?bot. It goes round logs, and picks up fuel if it's `hungry`. */
export function pilot(forest: Forest, flame: Flame, hungry: (id: number) => boolean = () => true) {
  const { s } = flame, half = forest.half(s)
  let across = 0, nearest = 26, ahead = 6 + flame.speed * 0.35
  const aim = (d: number, a: number) => { if (d < nearest) { nearest = d; across = a; ahead = clamp(d, 4, ahead) } }
  for (let i = Math.floor((s - 3) / ROW); i <= Math.floor((s + 26) / ROW); i++) {
    const { fuel, boxes } = forest.row(i)
    for (const f of fuel) if (f.s - s > 0.5 && !flame.hasEaten(f) && hungry(f.id)) aim(f.s - s, forest.across(f.x, f.s))
    // Stay in the gap until the whole log is behind.
    for (const b of boxes) if (b.kind === 'log' && b.s - s > -2.5) aim(Math.max(0, b.s - s - 3), -b.side * half * 0.62)
  }
  const wide = forest.lake(flame.x, s) > 0 ? 20 : half - 0.8
  const p = forest.at(s + ahead, clamp(across, -wide, wide))
  return clamp((Math.atan2(p.x - flame.x, p.s - s) - flame.heading) * 3.2, -1, 1)
}
