import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Run, SEEDS, fly } from './sim.mjs'

const leave = (name, steer) => test(`cannot leave the forest, or get stuck in it: ${name}`, () => {
  for (const seed of SEEDS.slice(0, 12)) {
    const run = new Run(seed, 'wander'); let past = -Infinity
    fly(run, { limit: 5200, steer: r => { const { x, s } = r.flame; past = Math.max(past, Math.abs(r.forest.across(x, s)) - r.forest.edge(s)); return steer(r) } })
    assert.ok(past < 0, `seed ${seed}: ${past.toFixed(1)} m past the edge`); assert.ok(run.flame.s >= 5200, `seed ${seed} got stuck at ${run.flame.s.toFixed(0)}`)
  }
})
leave('hard left', () => -1)
leave('hard right', () => 1)
leave('always outwards', r => r.forest.across(r.flame.x, r.flame.s) < 0 ? -1 : 1)
