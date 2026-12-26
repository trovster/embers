import { clamp, lerp } from '../sim/Noise.ts'
import { load, save } from './Storage.ts'

const LOUD = 1.1
export const readMuted = () => load('muted') === '1'
export const saveMuted = (muted: boolean) => save('muted', muted ? 1 : 0)
const between = (a: number, b: number) => a + Math.random() * (b - a)

export interface Air {
  /** 0 to 1, how fierce the fire is, and 0 to 1, how fast it's going. */
  heat: number
  speed: number
  water: boolean
  /** How near a burning camp fire is, 0 to 1. */
  camp: number
  /** Whether anything else is making a noise: owls only call when it's quiet. */
  busy: boolean
}

/** The fire, the wind and the forest, all synthesised. There are no recordings to download. The noise and the layers are from Soar. */
export class Sound {
  readonly ctx: BaseAudioContext
  private master: GainNode
  private world: GainNode
  private far: GainNode
  private pink: AudioBuffer
  private roar: { filter: BiquadFilterNode; gain: GainNode }
  private rush: { filter: BiquadFilterNode; gain: GainNode }
  private hiss: { filter: BiquadFilterNode; gain: GainNode }
  private nextCrackle = 0
  private nextOwl = 0

  /** Create this inside the first press: iOS only lets sound start from a touch. */
  constructor(muted = false, ctx: BaseAudioContext = new AudioContext()) {
    this.ctx = ctx
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : LOUD
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -12; limit.ratio.value = 6
    this.master.connect(limit).connect(ctx.destination)
    this.world = ctx.createGain(); this.world.gain.value = 0; this.world.connect(this.master); this.world.gain.setTargetAtTime(1, ctx.currentTime, 0.4)
    this.far = ctx.createGain(); this.far.connect(this.world); this.echo(this.far, this.world)
    this.pink = this.pinkNoise()
    this.roar = this.layer('lowpass', 160, 0.7, 0.6); this.rush = this.layer('bandpass', 700, 0.5, 0.9); this.hiss = this.layer('highpass', 4200, 0.4, 1.2)
    this.nextCrackle = ctx.currentTime; this.nextOwl = ctx.currentTime + 9
  }
  private layer(type: BiquadFilterType, frequency: number, q: number, rate = 1) {
    const { ctx } = this, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = this.pink; source.loop = true; source.playbackRate.value = rate
    filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0
    source.connect(filter).connect(gain).connect(this.world); source.start(0, Math.random() * 4)
    return { filter, gain }
  }
  /** Puts owls and chords out among the trees. */
  private echo(from: AudioNode, to: AudioNode) {
    const { ctx } = this, wet = ctx.createGain(), delay = ctx.createDelay(1), back = ctx.createGain(), dull = ctx.createBiquadFilter()
    wet.gain.value = 0.35; delay.delayTime.value = 0.31; back.gain.value = 0.46; dull.type = 'lowpass'; dull.frequency.value = 1800
    from.connect(wet).connect(delay).connect(dull).connect(to); dull.connect(back).connect(delay)
  }
  /** Paul Kellet's pink noise filter. */
  private pinkNoise() {
    const { ctx } = this, buffer = ctx.createBuffer(1, ctx.sampleRate * 7, ctx.sampleRate), data = buffer.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11
      b6 = w * 0.115926
    }
    // Blend the end into the start, so the loop has no click.
    const fade = Math.floor(ctx.sampleRate / 4)
    for (let i = 0; i < fade; i++) data[data.length - fade + i] = lerp(data[data.length - fade + i]!, data[i]!, i / fade)
    return buffer
  }

  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : LOUD, this.ctx.currentTime, 0.05) }
  /** Stops the clock too, so nothing piles up while the game is paused. */
  setActive(active: boolean) {
    if (!(this.ctx instanceof AudioContext)) return
    void (active ? this.ctx.resume() : this.ctx.suspend()).catch(() => {})
  }

  update(air: Air) {
    const t = this.ctx.currentTime, set = (l: { filter: BiquadFilterNode; gain: GainNode }, gain: number, frequency: number, ease = 0.18) => { l.gain.gain.setTargetAtTime(gain, t, ease); l.filter.frequency.setTargetAtTime(frequency, t, ease) }
    set(this.roar, 0.55 * air.heat * (0.45 + 0.55 * air.speed) + 0.3 * air.camp, 110 + 190 * air.heat * air.speed + 40 * air.camp)
    set(this.rush, 0.16 * air.speed * (0.4 + 0.6 * air.heat), 420 + 620 * air.speed)
    set(this.hiss, air.water ? 0.1 : 0.008, air.water ? 4600 : 6000, 0.4)
    // More embers, more crackle.
    const live = Math.max(air.heat * 0.8, air.camp)
    while (this.nextCrackle < t + 0.05) { if (live > 0.02) this.crackle(Math.max(t, this.nextCrackle), live); this.nextCrackle = Math.max(t, this.nextCrackle) + between(0.012, 0.19) / (0.25 + live) }
    if (t > this.nextOwl) { if (!air.busy) this.owl(t + 0.05); this.nextOwl = t + between(11, 26) }
  }

  /** A burst of filtered noise that swells and dies away. */
  private puff(to: AudioNode, at: number, length: number, level: number, type: BiquadFilterType, from: number, end: number, q = 0.8, attack = 0.25) {
    const { ctx } = this, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = this.pink; filter.type = type; filter.Q.value = q
    filter.frequency.setValueAtTime(from, at); filter.frequency.exponentialRampToValueAtTime(end, at + length)
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(level, at + length * attack); gain.gain.exponentialRampToValueAtTime(0.0008, at + length)
    source.connect(filter).connect(gain).connect(to)
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
    source.start(at, Math.random() * 5); source.stop(at + length + 0.02)
  }
  private tone(to: AudioNode, at: number, from: number, end: number, length: number, level: number, attack = 0.02, type: OscillatorType = 'sine') {
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain()
    osc.type = type; osc.frequency.setValueAtTime(from, at); osc.frequency.exponentialRampToValueAtTime(end, at + length)
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(level, at + attack); gain.gain.exponentialRampToValueAtTime(0.0006, at + length)
    osc.connect(gain).connect(to); osc.onended = () => { osc.disconnect(); gain.disconnect() }
    osc.start(at); osc.stop(at + length + 0.02)
  }
  private pan(value: number, seconds: number) {
    const p = this.ctx.createStereoPanner(); p.pan.value = clamp(value, -1, 1); p.connect(this.world)
    setTimeout(() => p.disconnect(), seconds * 1000 + 600)
    return p
  }
  private crackle(at: number, live: number) {
    const big = Math.random() < 0.07
    this.puff(this.world, at, big ? between(0.03, 0.06) : between(0.006, 0.02), (big ? 1.3 : between(0.15, 0.6)) * live, 'bandpass', between(1400, 5200), between(900, 2600), 1.6, 0.08)
  }

  /** A trunk going by, on its own side. */
  pass(side: number, near: number, speed: number) { this.puff(this.pan(side * 0.85, 0.3), this.ctx.currentTime, 0.2, 0.9 * near ** 1.5 * speed, 'bandpass', 260 + 240 * near, 150, 0.9, 0.4) }
  /** The flames gather and it lifts off. */
  lift(seconds: number) { const t = this.ctx.currentTime; this.puff(this.world, t, seconds, 0.8, 'bandpass', 160, 1500, 0.7, 0.8); this.puff(this.world, t + seconds * 0.86, 1, 0.9, 'lowpass', 900, 120, 0.7, 0.1) }
  fuel(give: number) { const t = this.ctx.currentTime, k = give / 15; this.puff(this.world, t, 0.34 + k * 0.2, 0.55 + 0.4 * k, 'lowpass', 1900, 220, 0.9, 0.12); for (let i = 0; i < 5; i++) this.crackle(t + between(0, 0.25), 1) }
  knock() { const t = this.ctx.currentTime; this.tone(this.world, t, 170, 52, 0.26, 0.75, 0.004, 'triangle'); this.puff(this.world, t, 0.16, 1.1, 'bandpass', 900, 260, 0.8, 0.03) }
  scatter() { const t = this.ctx.currentTime; this.knock(); this.puff(this.world, t, 1.5, 1.2, 'lowpass', 3200, 90, 0.6, 0.02); for (let i = 0; i < 26; i++) this.crackle(t + Math.random() ** 2 * 1.4, 1) }
  fizzle() { this.puff(this.world, this.ctx.currentTime, 1.6, 0.55, 'highpass', 1500, 5200, 0.5, 0.06) }
  pulse() { this.tone(this.far, this.ctx.currentTime, 196, 185, 0.7, 0.28, 0.12) }
  caught() { const t = this.ctx.currentTime; this.puff(this.world, t, 0.9, 1.1, 'lowpass', 300, 2600, 0.8, 0.3); this.tone(this.far, t, 220, 330, 0.8, 0.2, 0.05) }
  /** One long warm chord. Each camp fire is a step higher, so the night builds a tune. */
  chord(step: number, last = false) {
    const t = this.ctx.currentTime + 0.05, root = 110 * 2 ** (STEPS[step % STEPS.length]! / 12) * (last ? 2 : 1)
    this.puff(this.world, t, 1.1, 0.9, 'lowpass', 420, 2100, 0.7, 0.2)
    for (const [i, k] of (last ? [0.5, 1, 1.5, 2, 2.5, 3, 4] : [1, 1.5, 2, 2.5, 3]).entries()) for (const bend of [-0.0016, 0.0016]) this.tone(this.far, t + i * (last ? 0.16 : 0.07), root * k * (1 + bend), root * k * (1 + bend), last ? 7 : 3.6, 0.085 / (1 + i * 0.25), 0.35, i ? 'sine' : 'triangle')
  }
  private owl(at: number) {
    const p = this.ctx.createStereoPanner(), g = this.ctx.createGain(), f = between(330, 390); p.pan.value = between(-0.8, 0.8); g.gain.value = between(0.05, 0.12); g.connect(p).connect(this.far)
    for (const [wait, long] of [[0, 0.34], [0.72, 0.13], [0.9, 0.13], [1.1, 0.62]] as const) this.tone(g, at + wait, f, f * 0.94, long, 1, 0.05)
    setTimeout(() => { p.disconnect(); g.disconnect() }, 4000)
  }
  /** Lets go of everything at the end of a run. */
  hush(on: boolean) { this.world.gain.setTargetAtTime(on ? 0.35 : 1, this.ctx.currentTime, 0.4) }
  dispose() { if (this.ctx instanceof AudioContext) void this.ctx.close() }
}
/** Semitones above the first: a slow climb up a major scale. */
const STEPS = [0, 2, 4, 5, 7, 9, 12]
