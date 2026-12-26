// What the simulation tests share. Each file runs on its own, so they run side by side.
import { after } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [forest, flame, run, { pilot }] } = await modules(['sim/Forest', 'sim/Flame', 'sim/Run', 'sim/Pilot'])
after(() => server.close())
export const { Forest, LENGTH, ROW, LAKE, CAMP, CYCLE, FIRE_COUNT } = forest, { Flame, STEP, TURN, FASTEST, RADIUS, HOVER, OVER, nearest } = flame, { Run, PULSE } = run
export { pilot }
export const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1)
export const rows = (forest, from, to) => Array.from({ length: Math.ceil(to / ROW) - Math.floor(from / ROW) + 1 }, (_, i) => forest.row(Math.floor(from / ROW) + i))
/** Flies until something ends it, or for `limit` metres. */
export function fly(run, { hungry, limit = Infinity, steer } = {}) {
  let hits = 0
  while (!run.over && run.flame.s < limit && run.time < 3000) {
    run.step(run.phase === 'flying' ? (steer ? steer(run) : pilot(run.forest, run.flame, hungry)) : 0)
    for (const m of run.take()) if (m.kind === 'clip' || m.kind === 'scatter') hits++
  }
  return hits
}
