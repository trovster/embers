import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Run, SEEDS, fly } from './sim.mjs'

test('gets to dawn on half the fuel, lake included, without touching anything', () => {
  for (const seed of SEEDS.slice(0, 40)) {
    const run = new Run(seed, 'night'), hits = fly(run, { hungry: id => id % 4 < 2 })
    assert.equal(run.phase, 'dawn', `seed ${seed} ended at ${run.flame.s.toFixed(0)} with ${hits} hits`)
    assert.equal(hits, 0, `seed ${seed} hit something`); assert.equal(run.burning, 7)
    assert.ok(run.time > 300 && run.time < 560, `${run.time.toFixed(0)} s`)
  }
})
