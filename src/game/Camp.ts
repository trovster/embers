import { Group, InstancedBufferAttribute, InstancedMesh, Mesh } from 'three'
import type { BufferGeometry, ShaderMaterial } from 'three'
import { CAMP, CYCLE, ROW } from '../sim/Forest.ts'
import type { Fire, Forest, Fuel } from '../sim/Forest.ts'
import { TAU, mulberry32 } from '../sim/Noise.ts'
import { paint, shared } from './Light.ts'
import { Batch, lit, shade } from './Shapes.ts'
import { instanced, place } from './Trees.ts'

const LOG = 0x8a5a36, DARK = 0x4a3122, ROOF = 0x3f3a38, GLASS = 0x1a2026, WARM = 0xffa040, STONE = 0x7a726a
/** Built things: matt, a little uneven, snowy on top, and anything brighter than 1 shines. */
const solid = () => paint({
  colours: true, shines: true,
  surface: 'float grain = noise(vec2(vP.x + vP.z, vP.y * 5.0) * 2.2); c *= 0.72 + 0.5 * grain; c = mix(c, vec3(0.62, 0.66, 0.74), uSnow * smoothstep(0.35, 0.8, n.y) * 0.85);',
})

/** Round logs that cross at the corners, a shallow roof and a porch, as in cabin-1.png. The front faces +z. */
function cabin(glows: boolean) {
  const b = new Batch(), random = mulberry32(glows ? 4 : 9), w = 6, d = 4.4, courses = 8, r = 0.17, pane = glows ? lit(WARM, 1.6) : GLASS
  for (let i = 0; i < courses; i++) {
    const y = 0.35 + i * r * 1.86, tone = () => shade(LOG, 0.78 + random() * 0.45)
    for (const s of [-1, 1]) b.log(tone(), r, w + 0.7, { y, z: s * d / 2 }, 7).log(tone(), r, d + 0.7, { y: y + r * 0.93, x: s * w / 2, ry: Math.PI / 2 }, 7)
  }
  const h = 0.35 + courses * r * 1.86
  b.box(STONE, w + 0.2, 0.3, d + 0.2)
  for (const s of [-1, 1]) b.faces(shade(LOG, 0.8), s > 0 ? [w / 2, h, d / 2, w / 2, h, -d / 2, w / 2, h + 1.35, 0] : [-w / 2, h, -d / 2, -w / 2, h, d / 2, -w / 2, h + 1.35, 0])
  // Two slopes of boards, with the front one running on over the porch.
  for (const [s, long] of [[-1, 3], [1, 4.4]] as const) for (let i = 0; i < 12; i++) b.box(shade(ROOF, 0.75 + random() * 0.55), 0.6, 0.09, long, { x: -3.6 + i * 0.655, y: h + 1.42 - long * 0.5 * 0.5, z: s * long * 0.5 * 0.87, rx: s * 0.53 })
  b.box(DARK, 7.6, 0.14, 0.3, { y: h + 1.4 })
  b.box(shade(LOG, 0.7), w, 0.14, 1.7, { y: 0.16, z: d / 2 + 0.9 })
  for (const x of [-2.8, -0.9, 0.9, 2.8]) b.cylinder(DARK, 0.1, h - 0.5, { x, y: 0.2, z: d / 2 + 1.6 }, 7)
  b.box(DARK, 1.06, 2.06, 0.12, { x: 0.6, y: 0.3, z: d / 2 + 0.13 }).box(0xa8622c, 0.88, 1.92, 0.14, { x: 0.6, y: 0.32, z: d / 2 + 0.14 }).box(0x20160f, 0.08, 0.08, 0.2, { x: 0.28, y: 1.2, z: d / 2 + 0.16 })
  for (const x of [-1.5, 2.2]) b.box(0x51604c, 1.2, 1.05, 0.12, { x, y: 1.05, z: d / 2 + 0.13 }).box(pane, 0.98, 0.83, 0.14, { x, y: 1.16, z: d / 2 + 0.14 }).box(0x51604c, 0.07, 0.83, 0.16, { x, y: 1.16, z: d / 2 + 0.14 }).box(0x51604c, 0.98, 0.07, 0.16, { x, y: 1.54, z: d / 2 + 0.14 })
  for (const s of [-1, 1]) b.box(0x51604c, 0.12, 0.95, 1.1, { x: s * (w / 2 + 0.13), y: 1.05 }).box(pane, 0.14, 0.74, 0.88, { x: s * (w / 2 + 0.14), y: 1.16 })
  b.box(STONE, 0.75, h + 1.9, 0.75, { x: -w / 2 - 0.35, z: -0.9 }).box(shade(STONE, 0.7), 0.9, 0.16, 0.9, { x: -w / 2 - 0.35, y: h + 1.9, z: -0.9 })
  return b.geometry()
}
/** A steep shingle roof down to the ground with a boarded front, as in cabin-2.png. */
function frame(glows: boolean) {
  const b = new Batch(), random = mulberry32(glows ? 14 : 19), w = 4.8, h = 4.6, d = 5.2, pane = glows ? lit(WARM, 1.6) : GLASS, slope = Math.atan2(w / 2, h), long = Math.hypot(w / 2, h)
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
    const t = (i + 0.5) / 9, x = s * w / 2 * (1 - t), y = 0.3 + h * t
    for (let k = 0; k < 6; k++) b.box(shade(ROOF, 0.7 + random() * 0.65), 0.08, long / 9 * 1.12, d / 6 * 1.0, { x: x + s * 0.02, y: y - long / 18, z: (k - 2.5) * d / 6, rz: s * slope })
  }
  for (const s of [-1, 1]) {
    const z = s * (d / 2 - 0.45)
    for (let i = 0; i < 10; i++) { const y = 0.3 + i * 0.44, top = y + 0.42, half = (up: number) => s * w / 2 * (1 - (up - 0.3) / h), a = half(y), c = half(top); b.faces(shade(LOG, 0.9 + random() * 0.45), [-a, y, z, a, y, z, c, top, z, -a, y, z, c, top, z, -c, top, z]) }
    for (const k of [-1, 1]) b.box(0xa8733f, 0.16, long + 0.2, 0.2, { x: k * w / 2, y: 0.2, z: s * (d / 2 + 0.02), rz: k * slope })
  }
  const z = d / 2 - 0.36
  b.box(DARK, 2.1, 0.86, 0.06, { y: 1.42, z }).box(pane, 0.6, 0.68, 0.09, { x: -0.66, y: 1.51, z }).box(pane, 0.6, 0.68, 0.09, { x: 0.01, y: 1.51, z }).box(pane, 0.6, 0.68, 0.09, { x: 0.68, y: 1.51, z })
    .faces(pane, [-0.62, 3.0, z + 0.05, 0.62, 3.0, z + 0.05, 0, 4.15, z + 0.05]).box(STONE, w * 0.9, 0.3, d - 0.4)
  return b.geometry()
}
/** A ring of stones, and logs leaning together. */
function hearth(burning: boolean) {
  const b = new Batch(), random = mulberry32(7), wood = burning ? 0x1c120d : 0x6e5138
  for (let i = 0; i < 11; i++) { const a = i / 11 * TAU, r = 0.2 + random() * 0.08; b.blob(shade(STONE, 0.6 + random() * 0.5), r, { x: Math.cos(a) * 0.98, y: 0.08, z: Math.sin(a) * 0.98, sy: 0.8, ry: random() * 6 }) }
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + 0.3; b.cylinder(shade(wood, 0.7 + random() * 0.7), 0.085, 1.15, { x: Math.cos(a) * 0.6, z: Math.sin(a) * 0.6, ry: -a, rz: 0.62 }, 7, 0.06) }
  b.log(shade(wood, 0.8), 0.1, 1.2, { y: 0.1, ry: 0.5 }, 7, wood).log(shade(wood, 0.9), 0.1, 1.15, { y: 0.12, ry: 2.0 }, 7, wood)
  if (burning) for (let i = 0; i < 16; i++) { const a = random() * TAU, r = random() * 0.55; b.blob(lit(i % 3 ? 0xff4a10 : 0xff8a24, 1.2 + random() * 1.6), 0.06 + random() * 0.07, { x: Math.cos(a) * r, y: 0.05, z: Math.sin(a) * r }) }
  // Logs to sit on.
  for (const [a, l] of [[5.35, 1.7], [4.0, 1.9]] as const) b.log(0x6a4a33, 0.23, l, { x: Math.cos(a) * 2.7, y: 0.2, z: Math.sin(a) * 2.7, ry: Math.PI / 2 - a }, 8)
  return b.geometry()
}
function bench() {
  const b = new Batch()
  for (let i = 0; i < 4; i++) b.box(shade(LOG, 0.8 + i * 0.09), 2, 0.06, 0.18, { y: 0.74, z: -0.3 + i * 0.2 })
  for (const s of [-1, 1]) { b.box(LOG, 2, 0.06, 0.26, { y: 0.44, z: s * 0.78 }).box(DARK, 0.08, 0.08, 1.8, { x: s * 0.72, y: 0.36 }); for (const k of [-1, 1]) b.box(DARK, 0.08, 0.86, 0.1, { x: s * 0.72, y: 0, z: k * 0.5, rx: -k * 0.5 }) }
  return b.geometry()
}
function washing() {
  const b = new Batch()
  for (const x of [-2.6, 2.6]) b.cylinder(DARK, 0.06, 2.1, { x }, 6)
  b.box(0xcfc5b0, 5.2, 0.02, 0.02, { y: 2 })
  const cloths = [[-1.9, 0.9, 1.2, 0xd8cdb8], [-0.75, 0.7, 0.8, 0xa8493a], [0.35, 1.1, 1.35, 0xe2d9c6], [1.6, 0.65, 0.75, 0x5b7080]] as const
  for (const [x, w, h, colour] of cloths) b.box(colour, w, h, 0.02, { x, y: 2 - h, rx: 0.06 }).box(colour, w * 0.98, h * 0.98, 0.02, { x, y: 2 - h, rx: -0.04 })
  return b.geometry()
}
function canoe() {
  const b = new Batch(), n = 10
  for (const x of [-1.1, 1.1]) for (const k of [-1, 1]) b.box(DARK, 0.08, 0.85, 0.08, { x, z: k * 0.3, rx: -k * 0.35 })
  for (let i = 0; i < n; i++) {
    const at = (j: number) => { const u = j / n * 2 - 1, w = 0.42 * (1 - u * u) ** 0.6; return { x: u * 2.2, w, lift: 0.18 * u * u } }, p = at(i), q = at(i + 1)
    for (const s of [-1, 1]) { const c = shade(0x9c3f2a, 0.9 + (i % 2) * 0.08), a = [p.x, 1.2 - p.lift * -1, s * p.w], e = [q.x, 1.2 + q.lift, s * q.w], f = [p.x, 0.78 + p.lift, 0], g = [q.x, 0.78 + q.lift, 0]; b.faces(c, s > 0 ? [...a, ...f, ...e, ...e, ...f, ...g] : [...a, ...e, ...f, ...e, ...g, ...f]).faces(shade(c, 0.6), s > 0 ? [...a, ...e, ...f, ...e, ...g, ...f] : [...a, ...f, ...e, ...e, ...f, ...g]) }
  }
  return b.geometry()
}
/** A fallen trunk 1 m long across x, with broken branches and its roots in the air at the -x end. */
function fallen() {
  const b = new Batch(), random = mulberry32(21)
  b.log(0x5a3f2c, 0.46, 1, { y: 0.42, sx: 1 }, 10, 0x9c7449)
  return { log: b.geometry(), snags: (() => {
    const c = new Batch()
    for (let i = 0; i < 12; i++) { const a = -1.3 + random() * 2.6; c.cylinder(shade(0x5a3f2c, 0.7 + random() * 0.5), 0.05 + random() * 0.03, 0.7 + random() * 1.1, { x: (i / 11 - 0.42) * 6, y: 0.5 + Math.cos(a) * 0.3, z: Math.sin(a) * 0.36, rx: a, rz: (random() - 0.5) * 0.9 }, 5, 0.012) }
    for (let i = 0; i < 15; i++) { const a = i / 15 * TAU; c.cylinder(shade(0x4a3322, 0.7 + random() * 0.6), 0.12, 0.8 + random() * 0.7, { x: -3.6, y: 0.5, rx: a, rz: 0.35 + random() * 0.3 }, 5, 0.02) }
    return c.geometry()
  })() }
}
function fuels(): Record<Fuel['kind'], BufferGeometry> {
  const random = mulberry32(31), brush = new Batch(), cones = new Batch(), drift = new Batch(), pile = new Batch()
  for (let i = 0; i < 30; i++) { const a = random() * TAU, t = 0.35 + random() * 0.8; brush.cylinder(shade(0xd8a860, 0.6 + random() * 0.6), 0.028, 0.8 + random() * 0.75, { x: Math.cos(a) * 0.3, y: 0.02, z: Math.sin(a) * 0.3, ry: -a, rz: -t }, 4, 0.008) }
  brush.blob(0x8a6230, 0.42, { y: 0.1, sy: 0.45 })
  for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 0.62 * Math.sqrt(i / 16), lean = random() * 2.2 - 1.1; for (const [y, w] of [[0, 0.075], [0.08, 0.115], [0.17, 0.09], [0.25, 0.045]] as const) cones.cylinder(shade(0xb8743a, 0.7 + random() * 0.7), w, 0.085, { x: Math.cos(a) * r - Math.sin(lean) * y, y: 0.12 + (0.6 - r) * 0.22 + Math.cos(lean) * y, z: Math.sin(a) * r, rz: lean }, 6, w * 0.6) }
  for (let i = 0; i < 26; i++) { const a = random() * TAU, r = random() * 0.75; cones.box(shade(0xc08a44, 0.6 + random() * 0.6), 0.5, 0.012, 0.02, { x: Math.cos(a) * r, y: 0.05 + (0.75 - r) * 0.16, z: Math.sin(a) * r, ry: random() * 6, rz: (random() - 0.5) * 0.6 }) }
  drift.log(0xc9a77a, 0.17, 2.3, { y: 0.06, ry: 0.3 }, 7, 0xe0c090).log(0xb8946a, 0.12, 1.5, { y: 0.16, ry: -0.9, rz: 0.12 }, 6, 0xe0c090)
  for (let i = 0; i < 6; i++) drift.cylinder(0xc9a77a, 0.045, 0.6 + random() * 0.5, { x: (random() - 0.5) * 1.8, y: 0.1, rz: (random() - 0.5) * 1.6, rx: (random() - 0.5) }, 5, 0.012)
  for (let i = 0; i < 12; i++) { const row = i < 5 ? 0 : i < 9 ? 1 : 2, k = i - [0, 5, 9][row]!; pile.log(shade(0x9a6a40, 0.75 + random() * 0.5), 0.15, 1.3, { y: 0.15 + row * 0.26, z: (k - (4 - row) / 2) * 0.31, ry: (random() - 0.5) * 0.05 }, 7, 0xd8ac70) }
  return { brush: brush.geometry(), cones: cones.geometry(), drift: drift.geometry(), pile: pile.geometry() }
}

export class Camp {
  readonly root = new Group()
  private material = solid()
  private models = { cabin: [cabin(false), cabin(true)], frame: [frame(false), frame(true)], cold: hearth(false), warm: hearth(true), bench: bench(), washing: washing(), canoe: canoe() }
  private logs: InstancedMesh
  private snags: InstancedMesh
  private fuel: Record<Fuel['kind'], InstancedMesh>
  private placed = new Map<number, { mesh: InstancedMesh; i: number }>()
  private things = new Group()
  private hearths = new Map<number, Mesh>()

  constructor() {
    const wood = fallen()
    this.logs = instanced(wood.log, this.material, 16); this.snags = instanced(wood.snags, this.material, 16)
    const g = fuels(), burnt = (geometry: BufferGeometry) => {
      // `aBurnt` is when it caught fire, or 0.
      geometry.setAttribute('aBurnt', new InstancedBufferAttribute(new Float32Array(24), 1))
      return instanced(geometry, paint({
        colours: true, head: 'attribute float aBurnt; varying float vBurnt; /*fragment*/ varying float vBurnt;',
        shape: 'vBurnt = aBurnt > 0.0 ? uTime - aBurnt : -1.0; if (aBurnt > 0.0) p *= mix(1.0, 0.45, smoothstep(0.0, 1.2, vBurnt));',
        // A glint, so that you can tell fuel from the rest of the floor.
        surface: 'if (vBurnt < 0.0) { c *= 1.7; glow = vC * (0.016 + 0.05 * pow(0.5 + 0.5 * sin(uTime * 2.6 + vP.x + vP.z), 6.0)); } else { float hot = exp(-vBurnt * 1.1); glow = vec3(1.0, 0.24, 0.03) * hot * (2.0 + 3.0 * noise(vP.xz * 9.0 + uTime)); c *= 0.12; }',
      }) as ShaderMaterial, 24)
    }
    this.fuel = { brush: burnt(g.brush), cones: burnt(g.cones), drift: burnt(g.drift), pile: burnt(g.pile) }
    this.root.add(this.logs, this.snags, ...Object.values(this.fuel), this.things)
  }

  build(forest: Forest, i: number, eaten: (f: Fuel) => boolean, lit: (f: Fire) => boolean) {
    this.logs.count = this.snags.count = 0; this.things.clear(); this.hearths.clear(); this.placed.clear()
    for (const mesh of Object.values(this.fuel)) mesh.count = 0
    const put = (g: BufferGeometry, x: number, s: number, turn: number) => { const mesh = new Mesh(g, this.material); mesh.position.set(x, forest.ground(x, s), -s); mesh.rotation.y = turn; this.things.add(mesh); return mesh }
    let n = 0
    for (let r = i - 2; r <= i + 5; r++) {
      const { boxes, fuel, fires } = forest.row(r)
      for (const b of boxes) {
        const y = forest.ground(b.x, b.s), turn = Math.PI - b.turn
        if (b.kind === 'log') { const flip = turn + (b.side < 0 ? Math.PI : 0); place(this.logs, b.x, y, -b.s, flip, b.w, 1, 1); place(this.snags, b.x, y, -b.s, flip, b.w / 7.2, 1, 1) }
        else put(this.models[b.kind][(Math.round(b.s) + n++) % 3 === 0 ? 1 : 0]!, b.x, b.s, turn).position.y = Math.min(y, forest.ground(b.x + 2, b.s), forest.ground(b.x - 2, b.s))
      }
      for (const f of fuel) {
        const mesh = this.fuel[f.kind], at = mesh.count, wet = f.kind === 'drift'
        place(mesh, f.x, wet ? 0 : forest.ground(f.x, f.s), -f.s, f.spin, f.kind === 'pile' ? 1.1 : 1.15, 1.15)
        const burnt = mesh.geometry.attributes.aBurnt as InstancedBufferAttribute
        burnt.setX(at, eaten(f) ? Math.max(0.001, shared.uTime.value - 30) : 0)
        burnt.needsUpdate = true; this.placed.set(f.id, { mesh, i: at })
      }
      for (const f of fires) this.hearths.set(f.n, put(lit(f) ? this.models.warm : this.models.cold, f.x, f.s, -forest.heading(f.s)))
    }
    for (const mesh of [this.logs, this.snags, ...Object.values(this.fuel)]) mesh.instanceMatrix.needsUpdate = true
    this.furnish(forest, i, put)
  }
  /** Things that people have left lying about. None of them is in the way. */
  private furnish(forest: Forest, i: number, put: (g: BufferGeometry, x: number, s: number, turn: number) => void) {
    const s = i * ROW, base = forest.endless && s > CAMP[1] + 80 ? Math.ceil((s - CAMP[1] - 80) / CYCLE) * CYCLE : 0
    if (s < base + CAMP[0] - 200 || s > base + CAMP[1] + 80) return
    for (const [at, a, turn, what] of [[24, 5.4, 0.4, 'bench'], [66, -5.2, 1.9, 'canoe'], [88, 6.2, 1.2, 'washing'], [138, -5.6, 0.2, 'bench'], [168, 5.2, 2.6, 'bench'], [196, -6.6, 1.5, 'washing'], [232, 5.4, 1.2, 'canoe'], [268, -5.4, 0.9, 'bench']] as const) {
      const p = forest.at(base + CAMP[0] + at, a)
      if (![-1, 0, 1].some(r => forest.row(Math.floor(p.s / ROW) + r).boxes.some(b => Math.hypot(b.x - p.x, b.s - p.s) < 5.4) || forest.row(Math.floor(p.s / ROW) + r).trunks.some(t => Math.hypot(t.x - p.x, t.s - p.s) < 1.6))) put(this.models[what], p.x, p.s, turn - forest.heading(p.s))
    }
  }
  burn(f: Fuel) { const p = this.placed.get(f.id); if (p) { const a = p.mesh.geometry.attributes.aBurnt as InstancedBufferAttribute; a.setX(p.i, shared.uTime.value); a.needsUpdate = true } }
  light(f: Fire) { const mesh = this.hearths.get(f.n); if (mesh) mesh.geometry = this.models.warm }
}
