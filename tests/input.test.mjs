import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [{ attitude, tipped }] } = await modules(['game/Input'])
after(() => server.close())
const roll = (...a) => attitude(...a).roll, pitch = (...a) => attitude(...a).pitch, near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`)

test('tilt reads how far the right edge is down, whichever way up the screen is', () => {
  near(roll(0, 20), 20); near(roll(0, -20), -20)      // flat, in portrait
  near(roll(45, 0), 0)                                // leaning back is not steering
  near(roll(20, 0, 90), 20); near(roll(-20, 0, 90), -20) // on its left side
  near(roll(20, 0, 270), -20)                         // on its right side
})
test('tilt reads how far the top edge is up', () => {
  near(pitch(60, 0) - pitch(45, 0), 15); near(pitch(30, 0) - pitch(45, 0), -15)
  near(pitch(0, -60, 90) - pitch(0, -45, 90), 15) // on its left side
})
test('tilt ignores a wobble, and is full at 25 degrees', () => {
  assert.equal(Math.abs(tipped(3)), 0); assert.equal(tipped(25), 1); assert.equal(tipped(-60), -1)
  assert.ok(tipped(12) > 0.3 && tipped(12) < 0.5)
})
