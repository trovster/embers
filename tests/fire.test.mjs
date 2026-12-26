import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FASTEST, Flame, Forest, HOVER, OVER, PULSE, RADIUS, Run, SEEDS, STEP, fly, nearest } from './sim.mjs'

test('goes out if it never burns anything', () => {
  for (const seed of SEEDS.slice(0, 20)) {
    const run = new Run(seed, 'night'), row = run.forest.row.bind(run.forest); run.forest.row = i => ({ ...row(i), fuel: [] })
    fly(run); assert.equal(run.phase, 'out'); assert.ok(run.flame.s < 600, 'before the first camp fire')
  }
  const flame = new Flame(new Forest(3)); flame.forest.row = () => ({ trunks: [], rocks: [], boxes: [], fuel: [], fires: [] })
  let t = 0; while (flame.heat > 0) { flame.step(0); t += STEP }
  assert.ok(t > 30 && t < 40, `${t}`)
})
test('cannot pass through a thin trunk or the corner of a cabin at full speed', () => {
  const forest = Object.assign(new Forest(1), { heading: () => 0, across: () => 0 }), empty = { trunks: [], rocks: [], boxes: [], fuel: [], fires: [] }
  for (let i = 0; i < 400; i++) {
    const flame = new Flame(forest), a = (i % 20 / 19 * 2 - 1) * (RADIUS + 0.12); flame.x = 0; flame.s = 0; flame.heading = 0; flame.speed = FASTEST; flame.heat = 100
    const box = i % 2 === 1, trunk = { x: a, s: 6 + i * 0.013, r: 0.15 }, cabin = { x: a, s: 9 + i * 0.013, w: 5, d: 5, turn: Math.PI / 4, kind: 'cabin' }
    forest.row = () => box ? { ...empty, boxes: [cabin] } : { ...empty, trunks: [trunk] }
    let hit
    for (let t = 0; t < 1 && !hit; t += STEP) { hit = flame.step(0).hit; const p = box ? nearest(cabin, flame.x, flame.s) : trunk; assert.ok(Math.hypot(p.x - flame.x, p.s - flame.s) - (p.r ?? 0) > 0.2, `${i}`) }
    assert.ok(hit, `${i} missed`)
  }
})
test('is turned aside by the trunks in Wander, and never goes out', () => {
  const run = new Run(11, 'wander'); fly(run, { limit: 9000, steer: r => Math.sin(r.time * 0.7) })
  assert.ok(!run.over && run.flame.heat > 60)
})
test('can catch again once, never twice', () => {
  const run = new Run(2, 'night'); run.phase = 'flying'
  const die = () => { run.flame.heat = 0.001; while (run.phase === 'flying') run.step(0) }
  die(); assert.equal(run.phase, 'ember')
  run.press(); assert.equal(run.phase, 'ember', 'too early')
  while (run.age < PULSE.first + PULSE.every) run.step(0)
  run.press(); assert.equal(run.phase, 'flying'); assert.ok(run.flame.heat > 30)
  die(); assert.equal(run.phase, 'out')
})
test('an ember left alone goes out', () => {
  const run = new Run(2, 'night'); run.phase = 'flying'; run.flame.heat = 0.001
  for (let t = 0; t < 6; t += STEP) run.step(0)
  assert.equal(run.phase, 'out')
})
test('rises again from the last camp fire it lit, with the fuel back', () => {
  const run = new Run(4, 'night'); fly(run, { limit: 1700 })
  assert.equal(run.lit, 2)
  run.flame.heat = 0; run.spent = true; run.step(0); assert.equal(run.phase, 'out')
  run.rekindle(); assert.equal(run.flame.s, 1200); assert.equal(run.phase, 'rising')
  fly(run); assert.equal(run.phase, 'dawn'); assert.equal(run.burning, 7)
})
test('a camp fire it flies past stays cold', () => {
  const run = new Run(4, 'night'); fly(run, { limit: 560 }); run.flame.nearFire = f => f.n !== 1 && Math.hypot(f.x - run.flame.x, f.s - run.flame.s) < 3
  fly(run, { limit: 1520 }); assert.equal(run.lit, 2); assert.equal(run.burning, 1)
})
test('floats up and down a little, and settles again when let go', () => {
  const forest = new Forest(1), flame = new Flame(forest); forest.row = () => ({ trunks: [], rocks: [], boxes: [], fuel: [], fires: [] })
  const hold = (rise, seconds) => { for (let t = 0; t < seconds; t += STEP) flame.step(0, rise); return flame.height }
  assert.ok(hold(1, 3) > OVER && flame.height < 3); assert.ok(Math.abs(hold(0, 3) - HOVER) < 0.01)
  assert.ok(hold(-1, 3) > RADIUS && flame.height < 1)
})
test('floats over a log, and over fuel, but not over a cabin', () => {
  const forest = Object.assign(new Forest(1), { heading: () => 0, across: () => 0 }), log = { x: 0, s: 20, w: 7, d: 0.9, h: 1.3, turn: 0, kind: 'log' }, fuel = { x: 0, s: 15, give: 9, id: 1, kind: 'brush' }
  const past = (box, rise) => { forest.row = i => i ? { trunks: [], rocks: [], boxes: [], fuel: [], fires: [] } : { trunks: [], rocks: [], boxes: [box], fuel: [fuel], fires: [] }; const flame = new Flame(forest); flame.x = flame.s = flame.heading = 0; let hit = false, ate = 0; for (let t = 0; t < 4 && !hit; t += STEP) { const touch = flame.step(0, rise); hit = !!touch.hit; ate += touch.fuel.length } return [hit, ate] }
  assert.deepEqual(past(log, 0), [true, 1]); assert.deepEqual(past(log, 1), [false, 0]); assert.deepEqual(past({ ...log, d: 5, kind: 'cabin' }, 1), [true, 0])
})
