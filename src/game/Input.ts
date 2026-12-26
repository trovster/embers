import { clamp } from '../sim/Noise.ts'

/** Which way each key goes: right and up are 1. */
const KEYS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1] }
/** Drag this many pixels to turn as hard as it can. Further than that, and the middle comes with you, so turning back is quick. */
const FULL = 70
/** Pixels up or down that don't count, so steering with a thumb stays level. */
const SLACK = 14
/** Degrees of tilt ignored around level, and degrees for full tilt. */
const LEVEL = 4
const TIPPED = 25

/** How far a device is tipped, in degrees, as seen on a screen rotated by `angle`. Roll is right edge down, pitch is top edge up. */
export function attitude(beta: number, gamma: number, angle = 0) {
  const r = Math.PI / 180, a = angle * r
  // Gravity in the device's axes, then turned to match the screen.
  const x = Math.cos(beta * r) * Math.sin(gamma * r), y = -Math.sin(beta * r), z = -Math.cos(beta * r) * Math.cos(gamma * r)
  const right = x * Math.cos(a) - y * Math.sin(a), up = x * Math.sin(a) + y * Math.cos(a)
  return { roll: Math.asin(clamp(right, -1, 1)) / r, pitch: Math.atan2(-up, -z) / r }
}
/** Degrees away from level to -1 to 1. */
export function tipped(degrees: number) {
  const d = ((degrees + 540) % 360) - 180
  return Math.sign(d) * clamp((Math.abs(d) - LEVEL) / (TIPPED - LEVEL), 0, 1)
}

interface Actions { press(): void; pause(): void; mute(): void; /** Tilt went on or off. */ tilt(on: boolean): void }

/** Drag anywhere, like a joystick centred on wherever you press, use the keys, or tilt the device. */
export class Input {
  private keys = new Set<string>()
  private drag?: { id: number; x: number; y: number; dx: number; dy: number }
  private tilt?: { steer: number; rise: number }
  /** The pitch that counts as level: however the device is being held. */
  private rest?: number
  private act: Actions
  private controller = new AbortController()

  constructor(surface: HTMLElement, act: Actions) {
    this.act = act
    const options = { signal: this.controller.signal }
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (KEYS[e.code]) { e.preventDefault(); this.keys.add(e.code); if (!e.repeat) act.press() }
      else if (e.repeat) return
      else if (e.code === 'KeyP' || e.code === 'Escape') act.pause()
      else if (e.code === 'KeyM') act.mute()
      // Space and Enter already press whichever button has the focus.
      else if ((e.code === 'Space' || e.code === 'Enter') && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); act.press() }
    }, options)
    addEventListener('keyup', e => this.keys.delete(e.code), options)
    addEventListener('blur', () => this.clear(), options)
    document.addEventListener('visibilitychange', () => document.hidden && this.clear(), options)

    surface.addEventListener('pointerdown', e => {
      if (e.button) return
      act.press() // with any finger, even while another is steering
      if (this.drag) return
      surface.setPointerCapture(e.pointerId)
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }
    }, options)
    surface.addEventListener('pointermove', e => {
      if (this.drag?.id !== e.pointerId) return
      this.drag.x = clamp(this.drag.x, e.clientX - FULL, e.clientX + FULL)
      this.drag.y = clamp(this.drag.y, e.clientY - FULL, e.clientY + FULL)
      this.drag.dx = e.clientX - this.drag.x; this.drag.dy = e.clientY - this.drag.y
    }, options)
    const end = (e: PointerEvent) => { if (this.drag?.id === e.pointerId) this.drag = undefined }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) surface.addEventListener(type, end, options)
    surface.addEventListener('contextmenu', e => e.preventDefault(), options)
  }

  private read = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return
    const first = !this.tilt, { roll, pitch } = attitude(e.beta, e.gamma, screen.orientation?.angle ?? Number((window as { orientation?: number }).orientation ?? 0))
    this.rest ??= pitch
    this.tilt = { steer: tipped(roll), rise: tipped(pitch - this.rest) }
    if (first) this.act.tilt(true)
  }
  /** Call this from a tap, because iOS asks for permission then. The first reading turns tilt on, so it stays off without a sensor. */
  async toggleTilt() {
    if (this.tilt) {
      removeEventListener('deviceorientation', this.read)
      this.tilt = undefined
      return this.act.tilt(false)
    }
    const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined
    if (D?.requestPermission && await D.requestPermission().catch(() => 'denied') !== 'granted') return
    this.level()
    addEventListener('deviceorientation', this.read, { signal: this.controller.signal })
  }

  /** Take however the device is held next as level. */
  level() { this.rest = undefined }

  private axis(i: 0 | 1) { let v = 0; for (const k of this.keys) v += KEYS[k]![i]; return clamp(v, -1, 1) }
  /** -1 is hard left and 1 is hard right. */
  get steer() { return this.drag ? clamp(this.drag.dx / FULL, -1, 1) : this.axis(0) || (this.tilt?.steer ?? 0) }
  /** -1 is down and 1 is up. */
  get rise() {
    if (!this.drag) return this.axis(1) || (this.tilt?.rise ?? 0)
    const { dy } = this.drag
    return -Math.sign(dy) * clamp((Math.abs(dy) - SLACK) / (FULL - SLACK), 0, 1)
  }
  clear() { this.keys.clear(); this.drag = undefined }
  dispose() { this.controller.abort(); this.clear() }
}
