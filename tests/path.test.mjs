import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CAMP, CYCLE, FASTEST, FIRE_COUNT, Forest, LAKE, LENGTH, ROW, SEEDS, TURN, nearest, rows } from './sim.mjs'

test('is clear at the planned width from start to finish, between the cabins too', () => {
  for (const seed of SEEDS) {
    const forest = new Forest(seed)
    for (let i = 0; i <= LENGTH / ROW; i++) {
      const { trunks, boxes, rocks } = forest.row(i)
      for (const t of [...trunks, ...rocks]) assert.ok(forest.away(t.x, t.s) - t.r >= forest.half(t.s) - 0.05, `seed ${seed}: a trunk at ${t.s.toFixed(0)}`)
      for (const b of boxes) {
        // Measured from the middle of the path: cabins leave all of it, and logs leave the other half.
        let gap = Infinity
        for (let s = b.s - 9; s <= b.s + 9; s += 0.25) for (const a of b.kind === 'log' ? [-forest.half(s) * 0.62] : [0]) {
          const p = forest.at(s, a * b.side), q = nearest(b, p.x, p.s); gap = Math.min(gap, Math.hypot(q.x - p.x, q.s - p.s))
        }
        assert.ok(gap > (b.kind === 'log' ? 1 : 2.5), `seed ${seed}: ${gap.toFixed(2)} m past the ${b.kind} at ${b.s.toFixed(0)}`)
      }
    }
  }
})
test('never needs more than 40 degrees of turning a second', () => {
  let most = 0
  for (const seed of SEEDS) {
    const forest = new Forest(seed)
    for (let s = 0; s < LENGTH; s += 2) most = Math.max(most, Math.abs(forest.heading(s + 1) - forest.heading(s - 1)) / 2 * Math.cos(forest.heading(s)) * FASTEST)
  }
  assert.ok(most < 40 * Math.PI / 180 && most < TURN * 0.6, `${(most * 180 / Math.PI).toFixed(1)}`)
})
test('has seven camp fires, with no trunk within 6 m of any', () => {
  assert.equal(FIRE_COUNT, 7)
  for (const seed of SEEDS) {
    const forest = new Forest(seed), all = rows(forest, 0, LENGTH), fires = all.flatMap(r => r.fires)
    assert.equal(fires.length, 8)
    for (const f of fires) for (const t of rows(forest, f.s - 20, f.s + 20).flatMap(r => [...r.trunks, ...r.boxes])) assert.ok(Math.hypot(t.x - f.x, t.s - f.s) - (t.r ?? 0) > 6, `seed ${seed}: fire ${f.n}`)
  }
})
test('gets thicker towards the edges, and ends in an unbroken line of young pines', () => {
  const near = [0, 0]; let gap = 0
  for (const seed of SEEDS.slice(0, 40)) {
    const forest = new Forest(seed), young = [[], []]
    for (const t of rows(forest, 0, 1500).flatMap(r => r.trunks)) {
      const a = forest.across(t.x, t.s)
      if (t.kind === 'young') young[a > 0 ? 1 : 0].push(t); else if (Math.abs(a) > 4 && Math.abs(a) < 28) near[Math.abs(a) < 16 ? 0 : 1]++
      assert.ok(Math.abs(a) < forest.edge(t.s) + 0.2)
    }
    for (const line of young) for (let i = 1; i < line.length; i++) gap = Math.max(gap, Math.hypot(line[i].x - line[i - 1].x, line[i].s - line[i - 1].s))
  }
  assert.ok(near[1] > near[0] * 1.5, `${near}`); assert.ok(gap < 1.4, `${gap.toFixed(2)} m`)
})
test('crosses a lake and goes through a campsite of eight cabins', () => {
  for (const seed of SEEDS.slice(0, 40)) {
    const forest = new Forest(seed)
    for (let s = LAKE[0] + 50; s < LAKE[1] - 50; s += 10) for (const a of [-22, 0, 22]) assert.ok(forest.lake(...Object.values(forest.at(s, a))) > 0)
    assert.equal(rows(forest, ...CAMP).flatMap(r => r.boxes).filter(b => b.kind !== 'log').length, 8)
    for (const t of rows(forest, LAKE[0] - 60, LAKE[1] + 60).flatMap(r => r.trunks)) if (t.kind !== 'drowned') assert.ok(forest.ground(t.x, t.s) > 0, 'only drowned trees stand in the water')
  }
})
test('is the same whether you fly there or start there', () => {
  const there = new Forest(5, true), here = new Forest(5, true), i = Math.floor(100_000 / ROW)
  for (let k = 0; k < i; k += 1) there.row(k)
  assert.deepEqual(there.row(i), here.row(i))
  assert.ok(here.row(i).trunks.length > 5)
})
test('comes round to the lake and the campsite again, with camp fires all the way', () => {
  const forest = new Forest(9, true)
  assert.ok(forest.lake(forest.path(LAKE[0] + 200 + CYCLE * 3), LAKE[0] + 200 + CYCLE * 3) > 0)
  let last = 0
  for (let n = 1; n < 60; n++) { const { s } = forest.fire(n); assert.ok(s - last >= 500 && s - last <= 900, `${n}: ${s - last}`); last = s }
  assert.equal(rows(forest, 0, 20_000).flatMap(r => r.fires).length, 1 + forest.firesBy(20_000 + ROW))
})
