import { PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { FIRE_COUNT, LENGTH, ROW } from '../sim/Forest.ts'
import { FASTEST, HOVER, STEP } from '../sim/Flame.ts'
import { LIFT, Run } from '../sim/Run.ts'
import type { Mode, Moment } from '../sim/Run.ts'
import { pilot } from '../sim/Pilot.ts'
import { clamp, ease, lerp, smooth } from '../sim/Noise.ts'
import { Haptics } from '../Haptics.ts'
import { UI, clock, metres } from '../ui/UI.ts'
import { Camp } from './Camp.ts'
import { Fire, Flames, Wake } from './Fire.ts'
import { Ground, snowAt } from './Ground.ts'
import { Input } from './Input.ts'
import { Lake } from './Lake.ts'
import { shared, trace } from './Light.ts'
import { Post } from './Post.ts'
import { Sky } from './Sky.ts'
import { Sound, readMuted, saveMuted } from './Sound.ts'
import { Flakes, Sparks } from './Sparks.ts'
import { best, save } from './Storage.ts'
import { Trees, UNMIRRORED } from './Trees.ts'

export interface Options { seed?: number; from?: number; heat?: number; mode?: Mode; bot: boolean; stats: boolean; touch: boolean }
type State = 'title' | 'playing' | 'paused' | 'over'
const FEEL = { clip: [70, 40, 30], scatter: [200, 60, 110, 60, 60], fuel: [16], lit: [30, 60, 45], low: [18, 262] }
/** How much of its floating up and down the camera follows. */
const FOLLOW = 0.4
const TILT = -0.05
const TITLE = 0.9 // how high the title's camp fire throws its light from
/** Seconds the look back takes to arrive, and when the results come up: at dawn, and when you go out, after it has gone dark. */
const DAWN = { rise: 9, card: 11.5 }, OUT = { dark: 1.2, rise: 8, card: 2.8 }

export class Game {
  readonly renderer: WebGLRenderer
  state: State = 'title'
  run!: Run
  sound?: Sound
  private scene = new Scene()
  private camera = new PerspectiveCamera(56, 1, 0.15, 1400)
  private post: Post
  private sky = new Sky()
  private trees = new Trees()
  private ground: Ground
  private lake: Lake
  private camp = new Camp()
  private fire = new Fire()
  private flames = new Flames()
  private wake = new Wake()
  /** Every few metres of the whole run, for the look back. */
  private trail: Vector3[] = []
  private sparks: Sparks
  private flakes: Flakes
  private input: Input
  private ui: UI
  private haptics: Haptics
  private options: Options
  private muted = readMuted()
  private calm = matchMedia('(prefers-reduced-motion: reduce)')
  /** Where the fire has been, for the camera to follow. */
  private went: Vector3[] = []
  private at = new Vector3()
  private before = { x: 0, s: 0 }
  private view = { yaw: 0, pitch: 0, roll: 0, y: 0, jolt: 0, set: false }
  /** Strips of forest still to lay out. One job a frame, so there's no hitch. */
  private jobs: (() => void)[] = []
  private row = NaN
  private dark = 0
  private darken = 1
  private after?: () => void
  private high = false
  private finale?: { from: Vector3; yaw: number; pitch: number }
  private carded = false
  private accumulator = 0
  private last = 0
  private owed = 0
  private width = 1
  private height = 1
  private ratio: number
  private slow = { time: 0, frames: 0 }
  private stats?: HTMLElement
  private lock?: WakeLockSentinel
  private controller = new AbortController()

  constructor(root: HTMLElement, options: Options) {
    this.options = options; this.ui = new UI(root)
    const canvas = root.querySelector('canvas')!, coarse = options.touch || matchMedia('(pointer: coarse)').matches
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.autoClear = true; this.camera.layers.enable(UNMIRRORED)
    this.ratio = Math.min(devicePixelRatio, coarse ? 1.5 : 1.75)
    this.post = new Post(coarse ? 12 : 28, coarse ? 2 : 4)
    this.ground = new Ground(coarse ? 1500 : 3000); this.lake = new Lake(coarse ? 512 : 1024, this.camera)
    this.sparks = new Sparks(coarse ? 600 : 1500); this.flakes = new Flakes(coarse ? 300 : 700)
    this.scene.add(this.sky.mesh, this.ground.root, this.trees.root, this.lake.root, this.camp.root, this.fire.root, this.flames.mesh, this.wake.mesh, this.sparks.root, this.flakes.mesh)

    const { signal } = this.controller, pad = root.querySelector<HTMLElement>('#pad')!, button = (id: string, act: () => void) => { const b = document.getElementById(id)!; b.addEventListener('click', act, { signal }); return b }
    this.haptics = new Haptics(pad)
    for (const mode of ['night', 'endless', 'wander'] as const) button(mode, () => this.play(mode))
    button('first', () => this.first()); button('second', () => this.second()); button('leave', () => this.leave())
    button('mute', () => this.mute()); button('tilt', () => void this.input.toggleTilt()); button('pause', () => this.pause())
    this.input = new Input(pad, { press: () => this.press(), pause: () => this.pause(), mute: () => this.mute(), tilt: on => this.ui.pressed('tilt', on) })
    for (const type of ['gesturestart', 'gesturechange']) addEventListener(type, e => e.preventDefault(), { signal, passive: false })
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing' && !this.run.over) this.pause(); else this.sound?.setActive(!document.hidden && this.state !== 'paused') }, { signal })
    if (options.stats) { this.stats = document.createElement('output'); this.stats.className = 'stats'; root.append(this.stats) }
    this.ui.pressed('mute', this.muted)

    const sizer = new ResizeObserver(() => this.resize()); sizer.observe(canvas); signal.addEventListener('abort', () => sizer.disconnect())
    this.resize()
    this.title()
    if (options.mode) this.play(options.mode)
    this.last = performance.now()
    this.renderer.setAnimationLoop(now => this.frame(now))
  }

  // ---- Screens

  private title() {
    this.begin('night'); this.state = 'title'; this.ui.state('title')
    this.ui.bests(best('night'), best('endless'))
    this.sound?.hush(true)
  }
  /** A new run, waiting in its camp fire. */
  private begin(mode: Mode, seed = this.options.seed ?? Math.floor(Math.random() * 2 ** 31)) {
    const run = this.run = new Run(seed, mode), { from, heat } = this.options
    if (from) { run.lit = run.forest.firesBy(from); run.flame.rise({ x: run.forest.path(from), s: from }); run.phase = 'flying' }
    if (heat) run.flame.heat = heat
    this.ground.clear(); this.settle()
  }
  /** Puts everything where the fire is now, without any easing. */
  private settle() {
    const { flame, forest } = this.run
    this.before = { x: flame.x, s: flame.s }; this.went = []; this.fire.clear(); this.sparks.clear(); this.finale = undefined; this.wake.show(0); this.trail = this.trail.filter(p => -p.z < flame.s - 1 && flame.s > 1); this.carded = false; this.high = false
    // As if it had come along the path to get here, so the camera has something to follow.
    for (let d = 14; d >= 0; d -= 0.5) { const p = forest.at(flame.s - d, 0); this.went.unshift(new Vector3(p.x, forest.floor(p.x, p.s) + HOVER, -p.s)) }
    this.at.set(flame.x, forest.floor(flame.x, flame.s) + (this.run.phase === 'rising' ? TITLE : HOVER), -flame.s)
    this.view.set = false; this.row = NaN; this.jobs = []; this.accumulator = 0; this.owed = 0
  }
  private play(mode: Mode) {
    if (this.state !== 'title') return
    // The title already shows this forest. Only what's five kilometres away depends on the mode.
    if (mode !== this.run.mode) this.begin(mode, this.run.forest.seed)
    this.state = 'playing'; this.ui.state('playing')
    ;(document.activeElement as HTMLElement | null)?.blur()
    this.rouse(); this.sound?.hush(false)
    if (this.run.phase === 'rising') this.sound?.lift(LIFT.first)
  }
  private rouse() {
    this.input.level()
    try { this.sound ??= new Sound(this.muted); this.sound.setActive(true) } catch { /* Sound is optional. */ }
    if (this.lock && !this.lock.released) return
    navigator.wakeLock?.request('screen').then(lock => { this.lock = lock }, () => {})
  }
  private press() { if (this.state === 'playing') this.run.press() }
  private pause() {
    if (this.state === 'paused') return this.first()
    if (this.state !== 'playing' || this.run.over) return
    this.state = 'paused'; this.input.clear(); this.haptics.stop(); this.sound?.setActive(false); void this.lock?.release()
    const { run } = this
    this.ui.card({ heading: 'Banked for now', story: run.mode === 'wander' ? 'The forest will wait.' : `${metres(run.flame.s)} from where you started.`, first: 'Keep on burning', second: run.mode === 'wander' ? undefined : 'Start again' })
  }
  /** The main button on whichever card is showing. */
  private first() {
    if (this.state === 'paused') { this.state = 'playing'; this.ui.state('playing'); this.rouse(); return }
    if (this.state !== 'over') return
    if (this.run.phase === 'dawn' || this.run.mode === 'endless') return this.again()
    this.cut(() => {
      this.run.rekindle(); this.settle(); this.state = 'playing'; this.ui.state('playing'); this.rouse(); this.sound?.hush(false); this.sound?.lift(LIFT.again)
    })
  }
  private second() { if (this.state === 'paused' || this.state === 'over') this.again() }
  private again() {
    const { mode } = this.run
    this.cut(() => { this.begin(mode); this.state = 'playing'; this.ui.state('playing'); this.rouse(); this.sound?.hush(false); this.sound?.lift(LIFT.first) })
  }
  private leave() { if (this.state === 'paused' || this.state === 'over') this.cut(() => { this.sound?.setActive(true); this.title() }) }
  /** Fades to black, changes everything, and fades up again. */
  private cut(then: () => void) { if (this.after) return; this.after = then; this.darken = 0 }
  private mute() { this.muted = !this.muted; saveMuted(this.muted); this.sound?.setMuted(this.muted); this.ui.pressed('mute', this.muted) }

  private finish() {
    const { run } = this; this.carded = true; this.state = 'over'; void this.lock?.release()
    const fires: [string, string] = [run.burning === 1 ? 'camp fire lit' : 'camp fires lit', run.mode === 'night' ? `${run.burning} of ${FIRE_COUNT}` : String(run.burning)]
    if (run.phase === 'dawn') {
      const record = best('night'), clean = !run.again, better = clean && (!record || run.time < record)
      if (better) save('night', run.time)
      return this.ui.card({
        heading: 'You made it to dawn', numbers: [fires, ['in the air', clock(run.time)]], first: 'Fly again', aside: true,
        story: better ? (record ? 'Your quickest night yet, on a single flame.' : 'And on a single flame.') : clean ? 'All on a single flame.' : run.again === 1 ? 'You went out once, and came back.' : `You went out ${run.again} times, and came back.`,
      })
    }
    if (run.mode === 'endless') {
      const record = best('endless'), far = run.flame.s, better = far > record
      if (better) save('endless', far)
      return this.ui.card({ heading: 'You burned out', story: better ? (record ? `Further than ever. It was ${metres(record)}.` : 'The first mark to beat.') : `Your best is ${metres(record)}.`, numbers: [['flown', metres(far)], fires], first: 'Fly again', aside: true })
    }
    const last = run.lit ? run.forest.fire(run.lit) : undefined
    this.ui.card({
      heading: 'You burned out', story: last ? `Camp fire ${run.lit} is still burning, ${metres(run.flame.s - last.s)} back.` : 'The first camp fire is still burning.',
      numbers: [['flown', metres(run.flame.s)], fires], first: 'Rise again', second: 'Start again', aside: true,
    })
  }

  // ---- What happens in the run

  private hear(m: Moment) {
    const { run, sound, sparks, at } = this, floor = run.forest.floor(run.flame.x, run.flame.s)
    if (m.kind === 'pass') { if (!run.flame.overWater) sound?.pass(m.side, m.near, run.flame.speed / FASTEST) }
    else if (m.kind === 'clip') { sparks.burst(at, 70, 7, floor, 1.5); sound?.knock(); this.haptics.play(FEEL.clip); this.view.jolt = 1 }
    else if (m.kind === 'scatter') { sparks.burst(at, 420, 11, floor, 2.5); sound?.scatter(); this.haptics.play(FEEL.scatter); this.view.jolt = 1.6 }
    else if (m.kind === 'fuel') { this.camp.burn(m.fuel); sparks.burst(V.set(m.fuel.x, run.forest.floor(m.fuel.x, m.fuel.s) + 0.4, -m.fuel.s), 30 + m.fuel.give * 2, 5, floor, 3); sound?.fuel(m.fuel.give); this.haptics.play(FEEL.fuel) }
    else if (m.kind === 'lit') {
      this.camp.light(m.fire); sparks.burst(V.set(m.fire.x, run.forest.ground(m.fire.x, m.fire.s) + 0.5, -m.fire.s), m.last ? 500 : 160, 7, floor, 5)
      sound?.chord(run.lit - 1, m.last); this.haptics.play(FEEL.lit)
      if (!m.last) this.ui.toast(run.mode === 'night' ? `Camp fire ${run.lit} of ${FIRE_COUNT}` : `Camp fire ${run.burning}`, metres(run.flame.s))
      else this.ui.toast('Dawn')
    }
    else if (m.kind === 'stretch') { if (run.time > 1 || this.options.from) this.ui.toast(m.name) }
    else if (m.kind === 'away') { if (!run.again && !best('flown')) this.ui.hint(matchMedia('(pointer: coarse)').matches ? 'Drag to steer, or up and down to float. Burn dry wood to stay alight.' : 'Steer left and right, and float up and down. Burn dry wood to stay alight.'); save('flown', 1) }
    else if (m.kind === 'ember') { sound?.fizzle(); this.ui.hint('Press as it glows'); this.haptics.stop() }
    else if (m.kind === 'pulse') sound?.pulse()
    else if (m.kind === 'caught') { sparks.burst(at, 160, 6, floor, 3); sound?.caught(); this.ui.hint(''); this.haptics.play(FEEL.lit) }
    else { this.ui.hint(''); this.haptics.play(FEEL.scatter); sound?.hush(true) }
  }

  // ---- Each frame

  private resize() {
    const { clientWidth, clientHeight } = this.renderer.domElement
    if (!clientWidth || !clientHeight) return
    this.width = clientWidth; this.height = clientHeight
    const ratio = Math.min(this.ratio, 2300 / this.width)
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(this.width, this.height, false)
    this.post.size(this.width * ratio, this.height * ratio)
    this.camera.aspect = this.width / this.height; this.sparks.aspect = this.camera.aspect
    if (this.state === 'paused' || this.stopped) this.draw(0)
  }
  /** If the device can't keep up, draw fewer pixels. */
  private pace(ms: number) {
    const s = this.slow
    if (ms > 250) { s.time = s.frames = 0; return }
    s.time += ms; s.frames++
    if (s.time < 2500) return
    if (s.time / s.frames > 20 && this.ratio > 0.75) { this.ratio = Math.max(0.75, this.ratio - 0.25); this.resize() }
    s.time = s.frames = 0
  }
  private frame(now: number) {
    const ms = now - this.last, dt = Math.min(0.1, ms / 1000)
    this.last = now
    if (this.state !== 'paused' || this.after) { this.pace(ms); this.tick(dt) }
    if (this.stats) {
      const { triangles, calls } = this.renderer.info.render, f = this.run.flame
      this.stats.textContent = `${(1000 / ms).toFixed(0)} fps  ${this.renderer.domElement.width}×${this.renderer.domElement.height}\n${f.s.toFixed(0)} m  ${f.speed.toFixed(1)} m/s  heat ${f.heat.toFixed(0)}  ${this.run.phase}  ${(triangles / 1000).toFixed(0)}k ${calls}`
    }
  }
  /** Set while the artwork script is taking pictures: it calls tick() itself. */
  stopped = false
  tick(dt: number) {
    const { run } = this
    shared.uTime.value += dt
    this.dark = this.darken > this.dark ? Math.min(1, this.dark + dt * 1.6) : Math.max(0, this.dark - dt * 3)
    if (this.after && this.dark === 0) { const then = this.after; this.after = undefined; this.darken = 1; then(); return this.draw(dt) }
    if (this.state === 'playing' || this.state === 'over') {
      this.accumulator += dt
      while (this.accumulator >= STEP) {
        this.before = { x: run.flame.x, s: run.flame.s }
        const flying = run.phase === 'flying', { bot } = this.options
        run.step(!flying ? 0 : bot ? pilot(run.forest, run.flame) : this.input.steer, flying && !bot ? this.input.rise : 0)
        this.accumulator -= STEP
      }
      for (const m of run.take()) this.hear(m)
      if (run.phase === 'flying' && run.time > 9) this.ui.hint('')
      if (run.phase === 'out' && run.age > OUT.dark && !this.high) this.cut(() => this.survey(run.flame.s))
      if (!this.carded && ((run.phase === 'out' && run.age > OUT.card) || (run.phase === 'dawn' && run.age > DAWN.card))) this.finish()
    }
    this.draw(dt)
  }

  /** Lays out the forest again when the fire has moved on to the next strip. */
  private layout(all: boolean) {
    const { run } = this, { forest, flame } = run, i = Math.floor(flame.s / ROW)
    if (i !== this.row && !this.high) {
      this.row = i
      this.jobs = [() => this.trees.build(forest, i), () => this.ground.build(forest, i), () => this.lake.build(forest, i), () => this.camp.build(forest, i, f => flame.hasEaten(f), f => f.n <= run.lit && !run.missed.has(f.n) && f.n > 0)]
    }
    do this.jobs.shift()?.(); while (all && this.jobs.length)
  }

  private draw(dt: number) {
    const { run, view, camera, at } = this, { flame, forest } = run, first = !view.set, time = shared.uTime.value
    this.layout(first)
    const t = this.accumulator / STEP, x = lerp(this.before.x, flame.x, t), s = lerp(this.before.s, flame.s, t), heat = flame.heat / 100, title = this.state === 'title'
    const floor = forest.floor(x, s), hover = flame.height + Math.sin(time * 2.3) * 0.06
    const pulse = run.phase === 'ember' ? run.pulse.glow : 0

    // How big the fire is, how high, and how much of it is still in the hearth.
    let size = 1, y = floor + hover, hearth = 0.55, power = lerp(2.6, 6.2, heat), reach = flame.reach
    if (title) { size = 0; y = floor + TITLE; hearth = 1; power = 5.4; reach = 36 }
    else if (run.phase === 'rising') {
      const k = clamp(run.age / run.lift, 0, 1), calm = this.calm.matches
      size = calm ? smooth(0.5, 1, k) : lerp(0.3 * smooth(0.02, 0.16, k), 1, smooth(0.45, 0.9, k))
      y = calm ? floor + lerp(TITLE, HOVER, smooth(0.4, 1, k)) : lerp(floor + lerp(TITLE, 3.3, smooth(0.14, 0.66, k)), floor + hover, smooth(0.68, 1, k))
      hearth = lerp(1, 0.55, smooth(0, 0.4, k)); power = lerp(5.4, lerp(2.6, 6.2, heat), smooth(0.4, 1, k)); reach = lerp(36, flame.reach, k)
    } else if (run.phase === 'ember') {
      size = lerp(0.5, 0.13, smooth(0, 0.9, run.age)) + pulse * 0.17; y = lerp(floor + hover, floor + 0.12, smooth(0, 1, run.age) ** 2)
      power = lerp(1.2, 0.35, smooth(0, 1, run.age)) + pulse * 1.5; reach = 13 + pulse * 8
    } else if (run.phase === 'out') { const k = smooth(0.7, 0, run.age); size = 0; power = k * 2.5; reach = 20; y = floor + 0.6 }
    else if (run.phase === 'dawn') { const k = smooth(0, 1.1, run.age); size = 1 - k; y = lerp(floor + hover, floor + 1, k); hearth = lerp(0.3, 2.3, k); power = 7; reach = 55 }
    const moved = Math.hypot(at.x - x, at.z + s)
    // It rides over bumps in the ground instead of copying them.
    at.set(x, first || run.phase !== 'flying' ? y : at.y + (y - at.y) * ease(7, dt), -s)
    const flicker = 0.93 + 0.05 * Math.sin(time * 17) * Math.sin(time * 7.3) + 0.04 * Math.sin(time * 31)

    shared.uFire.value.copy(at); shared.uPower.value = power * flicker; shared.uReach.value = reach
    this.fire.update(at, moved, run.phase === 'flying' ? 0.25 + heat * 0.75 : 0.7, size)
    this.blaze(x, s, hearth)
    this.shed(dt, size, moved, floor, title)

    if (run.phase === 'flying') { const l = this.went[0]; V.copy(at).y = this.level(); if (!l || l.distanceTo(V) > 0.4) { this.went.unshift(V.clone()); this.went.length = Math.min(this.went.length, 60) } if (!this.trail[0] || this.trail[0].distanceTo(at) > 5) this.trail.unshift(at.clone()) }
    this.look(dt, first, x, s)
    this.mood(s)

    trace(forest, x, s, at.y, Math.min(reach, 60))
    this.ui.ring(run.phase === 'flying' && flame.heat < 30 && this.state === 'playing' && run.mode !== 'wander', ...this.project(at), flame.heat / 30 * 100)
    if (run.phase === 'flying' && flame.heat < 22 && this.state === 'playing') this.haptics.loop(FEEL.low); else this.haptics.loop()
    this.sound?.update({
      heat: size * (title ? 0 : 0.35 + heat * 0.65), speed: run.phase === 'flying' ? flame.speed / FASTEST : 0.15, water: flame.overWater && run.phase === 'flying',
      camp: title ? 0.9 : shared.uCamp.value.w / 3 * smooth(24, 4, Math.hypot(shared.uCamp.value.x - x, shared.uCamp.value.z + s)), busy: run.phase !== 'flying' || heat < 0.25,
    })
    this.renderer.info.reset(); this.renderer.info.autoReset = false
    this.post.render(this.renderer, this.scene, camera, this.dark ** 1.5)
    if (first) { view.set = true; this.ui.root.classList.add('ready') }
  }
  private project(p: Vector3): [number, number] { V.copy(p).project(this.camera); return [(V.x + 1) / 2 * this.width, (1 - V.y) / 2 * this.height] }

  /** The camp fires that are burning, and the light from the nearest. */
  private blaze(x: number, s: number, hearth: number) {
    const { run } = this, { forest } = run, list: { x: number; y: number; z: number; strength: number }[] = []
    let near = Infinity; const camp = shared.uCamp.value; camp.w = 0
    for (let n = this.high ? run.lit : forest.firesBy(s + 60); n >= 0 && list.length < 4; n--) {
      const f = forest.fire(n), here = run.phase === 'rising' || run.phase === 'dawn' ? n === run.lit : n === 0
      if (n > run.lit || run.missed.has(n) || (!this.high && f.s < s - 90)) continue
      // The first camp fire is only embers once you've left it. Any other burns on.
      const strength = here ? (n && run.phase === 'rising' ? Math.max(0.6, hearth) : hearth) : 1, y = forest.ground(f.x, f.s) + 0.12
      list.push({ x: f.x, y, z: -f.s, strength })
      const d = Math.hypot(f.x - x, f.s - s)
      if (d < near) { near = d; camp.set(f.x, y + 0.9, -f.s, (this.state === 'title' ? 0.7 : 2.8 * Math.min(strength, 1.6)) * (0.9 + 0.1 * Math.sin(shared.uTime.value * 13) * Math.sin(shared.uTime.value * 5.1))) }
    }
    this.flames.set(list)
  }
  /** Embers coming off the fire, and out of the hearth. */
  private shed(dt: number, size: number, moved: number, floor: number, title: boolean) {
    const { run, sparks, at } = this, { flame } = run, way = flame.heading
    if (run.phase === 'flying' || (run.phase === 'rising' && !title)) {
      const rising = run.phase === 'rising', rate = sparks.most * (rising ? 0.16 : 0.1 + 0.22 * flame.heat / 100)
      for (this.owed += rate * dt; this.owed >= 1; this.owed--) {
        const back = Math.random() * moved, a = Math.random() * 6.283, r = Math.random() ** 0.5
        if (rising) { // spiralling up under the spark
          const h = Math.random(), turn = h * 9 + shared.uTime.value * 5
          V.set(at.x + Math.cos(turn) * 0.45 * (1 - h * 0.6), floor + 0.3 + (at.y - floor) * h, at.z + Math.sin(turn) * 0.45 * (1 - h * 0.6)); sparks.spark(V, -Math.sin(turn) * 2.4, 1.6 + Math.random() * 2, Math.cos(turn) * 2.4, 0.5 + Math.random(), 0.4, floor); continue
        }
        const lands = Math.random() < 0.3
        V.set(at.x - Math.sin(way) * back + Math.cos(a) * r * 0.26, at.y + Math.sin(a) * r * 0.26, at.z + Math.cos(way) * back)
        sparks.spark(V, Math.sin(way) * flame.speed * 0.3 + (Math.random() - 0.5) * 3.4, (lands ? 0.4 : 1.9) + (Math.random() - 0.4) * 2.6, -Math.cos(way) * flame.speed * 0.3 + (Math.random() - 0.5) * 3.4, lands ? 2.5 + Math.random() * 2.2 : 0.7 + Math.random() * 1.9, lands ? -3.4 : 0.5, floor, 0.75 + Math.random() * 0.35)
      }
    }
    const camp = shared.uCamp.value
    if (camp.w > 0.3 && Math.random() < dt * (title ? 26 : 12)) { V.set(camp.x + (Math.random() - 0.5) * 0.7, camp.y - 0.3, camp.z + (Math.random() - 0.5) * 0.7); sparks.spark(V, (Math.random() - 0.5) * 1.1, 2 + Math.random() * 2.6, (Math.random() - 0.5) * 1.1, 1.4 + Math.random() * 2.2, 0.5, camp.y - 1) }
    if (size > 0 && run.phase === 'ember' && Math.random() < dt * 8) sparks.spark(at, (Math.random() - 0.5) * 0.6, 0.8 + Math.random(), (Math.random() - 0.5) * 0.6, 1, 0.3, floor, 0.6)
    sparks.flush()
  }

  /** The sky, the mist and the snow for this part of the night. */
  private mood(s: number) {
    const { run } = this, { forest } = run
    let mood = smooth(90, 900, s)
    if (run.mode === 'night') mood += 0.34 * smooth(4150, LENGTH, s) + (run.phase === 'dawn' ? 0.66 * smooth(1, DAWN.rise, run.age) : 0)
    // The look back when you've gone out is by moonlight, or you wouldn't see a thing. The sunrise is for getting to dawn.
    const back = this.high && run.phase === 'out', mist = back ? 0 : lerp(forest.stretch(s - 20).mist, forest.stretch(s + 30).mist, 0.5)
    if (back) mood = 3
    this.mist += (mist - this.mist) * (this.view.set && !back ? 0.01 : 1)
    this.post.uMist.value = (0.5 + this.mist * 0.9) * (mood > 1 ? lerp(1, 0.4, Math.min(1, mood - 1)) : 1)
    // It sets ahead of you, and comes up behind.
    this.sky.update(this.camera.position, mood, this.mist, mood > 1 ? forest.heading((back ? s : LENGTH) - 200) + Math.PI + 0.32 : forest.heading(0) + 0.2)
    shared.uSnow.value = snowAt(forest, s); this.flakes.mesh.visible = shared.uSnow.value > 0.02 && !this.high
  }
  private mist = 0.15
  /** The height the camera goes by. It only follows some of the floating, so that you can see it. */
  private level() { const { flame } = this.run; return this.at.y - (flame.height - flame.hover) * (1 - FOLLOW) }

  /** Rides where the fire was a moment ago, and looks past it. */
  private look(dt: number, first: boolean, x: number, s: number) {
    const { run, view, camera, at, went } = this, { flame, forest } = run, calm = this.calm.matches, narrow = smooth(1.15, 0.5, camera.aspect)
    if (run.phase === 'dawn' || this.high) return this.overlook(dt)
    const back = lerp(6.1, 7.2, clamp(flame.heat / 100, 0, 1)) + narrow * 1.5
    let left = back, from = at, eye = went[went.length - 1] ?? at
    for (const p of went) { const d = Math.hypot(p.x - from.x, p.z - from.z); if (d >= left) { eye = EYE.lerpVectors(from, p, left / d); break } left -= d; from = p }
    const fly = this.state === 'title' || run.phase === 'rising' ? forest.floor(x, s) + HOVER : run.phase === 'flying' ? this.level() : view.y
    if (first || run.phase === 'flying' || run.phase === 'rising') view.y += (fly - view.y) * (first ? 1 : ease(4, dt))
    camera.position.set(eye.x, Math.max(eye.y, view.y) * 0.5 + view.y * 0.5 + 1.25 + narrow * 0.35, eye.z)
    const ahead = 6 + narrow, tx = x + Math.sin(flame.heading) * ahead, tz = -s - Math.cos(flame.heading) * ahead
    const yaw = Math.atan2(tx - camera.position.x, camera.position.z - tz), far = Math.hypot(tx - camera.position.x, tz - camera.position.z)
    // The title looks down a little, to lift the camp fire clear of the buttons.
    const up = this.state === 'title' ? TILT : run.phase === 'rising' ? lerp(TILT, 0, smooth(0.4, 1, run.age / run.lift)) * (run.again ? 0 : 1) : run.phase === 'out' ? smooth(0.6, 4, run.age) * 0.42 : 0
    const pitch = Math.atan2(view.y + 0.25 - camera.position.y, far) + up
    view.yaw = first ? yaw : view.yaw + (yaw - view.yaw) * ease(5, dt); view.pitch += (pitch - view.pitch) * (first ? 1 : ease(5, dt))
    view.roll += ((calm ? 0 : -flame.turning * 0.085) - view.roll) * (first ? 1 : ease(4, dt)); view.jolt *= 1 - ease(6, dt)
    this.aim(view.yaw, view.pitch, view.roll, 54 + narrow * 17)
  }
  private aim(yaw: number, pitch: number, roll: number, fov: number) {
    const { camera, view } = this, shake = this.calm.matches ? 0 : view.jolt * 0.018, t = shared.uTime.value
    camera.rotation.set(pitch + Math.sin(t * 71) * shake, -yaw + Math.sin(t * 57) * shake, roll, 'YXZ')
    if (camera.fov !== fov || this.aspect !== camera.aspect) { camera.fov = fov; this.aspect = camera.aspect; camera.updateProjectionMatrix() }
    camera.updateMatrixWorld()
  }
  private aspect = 0
  /** Swaps the trees round the fire for all that you can see from above, and draws the way you came. */
  private survey(end: number) {
    const { forest } = this.run, from = end - 1250, to = end + 150
    this.high = true; this.jobs = []
    this.trees.overlook(forest, from, to); this.ground.build(forest, Math.floor((end - 420) / ROW), 3.4); this.lake.overlook(forest, from, end + 20)
    // Over the trees, but low over the water.
    this.wake.build(this.trail.slice(0, 240).map(p => new Vector3(p.x, forest.floor(p.x, -p.z) + lerp(2, 16, smooth(end, end - 60, -p.z) * smooth(0, -90, forest.lake(p.x, -p.z))), p.z)))
  }
  /** Climbs above the trees and looks back the way you came. At dawn it starts from where you are, and when you go out it's already up there. */
  private overlook(dt: number) {
    const { run, camera, view } = this, { forest } = run, narrow = smooth(1.15, 0.5, camera.aspect), dawn = run.phase === 'dawn', end = dawn ? LENGTH : run.flame.s, top = forest.path(end), base = forest.ground(top, end)
    // Stand past the end of the trail, so that it winds away in front.
    const way = Math.atan2(forest.path(end - 260) - top, -260), stand = 92 + narrow * 40, ex = top - Math.sin(way) * stand, es = end - Math.cos(way) * stand, ey = base + (dawn ? 36 : 74) + narrow * 22
    this.finale ??= dawn ? { from: camera.position.clone(), yaw: view.yaw, pitch: view.pitch } : { from: new Vector3(ex + Math.sin(way) * 30, ey - 20, -es - Math.cos(way) * 30), yaw: way, pitch: -0.34 - narrow * 0.2 }
    const k = dawn ? smooth(0.6, DAWN.rise, run.age) : this.calm.matches ? 1 : smooth(OUT.dark - 1, OUT.rise, run.age), { from, yaw, pitch } = this.finale
    // The far trees take the place of the near ones while they're out of sight, below and behind.
    if (!this.high && k > 0.16) this.survey(LENGTH)
    this.wake.show(!this.high ? 0 : dawn ? smooth(0.2, 0.75, k) : 1)
    const { points } = this.wake
    if (this.high && points.length > 9) for (let n = 0; n < 9; n++) { const p = points[Math.floor(3 + Math.random() ** 1.6 * (points.length - 4))]!; this.sparks.spark(V.set(p.x + (Math.random() - 0.5) * 7, p.y - 1 + Math.random() * 3, p.z + (Math.random() - 0.5) * 7), (Math.random() - 0.5) * 3, 1 + Math.random() * 4, (Math.random() - 0.5) * 3, 2 + Math.random() * 2.5, 0.3, 0) }
    camera.position.set(lerp(from.x, ex, k), lerp(from.y, ey, smooth(0, 0.7, k)), lerp(from.z, -es, k))
    let turn = way - yaw; while (turn < -Math.PI) turn += Math.PI * 2; while (turn > Math.PI) turn -= Math.PI * 2
    view.roll += (0 - view.roll) * ease(3, dt)
    // To one side, to keep the trail clear of the results.
    this.aim(yaw + turn * smooth(0.05, 0.9, k) + (dawn ? 0 : 0.2 * (1 - narrow)), lerp(pitch, (dawn ? -0.2 : -0.3) - narrow * 0.2, k), view.roll, 54 + narrow * 14)
  }

  dispose() {
    this.controller.abort(); this.renderer.setAnimationLoop(null); this.input.dispose(); this.sound?.dispose(); this.haptics.stop(); void this.lock?.release(); this.stats?.remove(); this.post.dispose(); this.lake.dispose(); this.renderer.dispose()
  }
}
const V = new Vector3(), EYE = new Vector3()
