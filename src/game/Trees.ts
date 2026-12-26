import { BufferAttribute, BufferGeometry, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4 } from 'three'
import type { ShaderMaterial } from 'three'
import { LAKE, ROW } from '../sim/Forest.ts'
import type { Forest } from '../sim/Forest.ts'
import { TAU, lerp, mulberry32, spot } from '../sim/Noise.ts'
import { paint } from './Light.ts'
import { Batch } from './Shapes.ts'

/** Things on this layer aren't in the lake's mirror, which would draw them all again. */
export const UNMIRRORED = 1
/** Strips of whole trees behind and ahead, and then of plain ones, which only ever show against the sky. */
const BEHIND = 1, NEAR = 4, FAR = 16
/** Trees further than this from the path are plain ones sooner, and always when they're as far off as the shore of the lake. */
const ASIDE = 18, ASHORE = 40
/** Strips ahead with a thicket. Beyond that the other trees hide it. */
const THICK = 6
const m = new Matrix4()

/** Fills an instanced mesh from a list of 16-number transforms. */
export const instanced = (geometry: BufferGeometry, material: ShaderMaterial, most: number) => {
  const mesh = new InstancedMesh(geometry, material, most)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage); mesh.frustumCulled = false; mesh.count = 0
  return mesh
}
export const place = (mesh: InstancedMesh, x: number, y: number, z: number, spin: number, sx: number, sy: number, sz = sx) => {
  if (mesh.count >= mesh.instanceMatrix.count) return
  m.makeRotationY(spin); const e = m.elements
  for (let i = 0; i < 3; i++) { e[i]! *= sx; e[i + 4]! *= sy; e[i + 8]! *= sz }
  e[12] = x; e[13] = y; e[14] = z
  mesh.setMatrixAt(mesh.count++, m)
}

/** 1 m tall and 1 m in radius at the bottom, with a flare where the roots are. */
function trunk() {
  const g = new CylinderGeometry(1, 1, 1, 9, 7, true).translate(0, 0.5, 0), p = g.attributes.position as BufferAttribute
  const heights = [0, 0.012, 0.035, 0.09, 0.22, 0.45, 0.75, 1], widths = [1.75, 1.3, 1.08, 1, 0.9, 0.74, 0.45, 0.06]
  for (let i = 0; i < p.count; i++) {
    const row = 7 - Math.floor(i / 10), w = widths[row]!, bump = row < 2 ? 1 + 0.22 * Math.sin((i % 10) / 9 * TAU * 3) : 1
    p.setXYZ(i, p.getX(i) * w * bump, heights[row]!, p.getZ(i) * w * bump)
  }
  g.computeVertexNormals()
  // Close the seam, or it shows as a line down every trunk.
  const n = g.attributes.normal as BufferAttribute
  for (let r = 0; r < 8; r++) { const a = r * 10, b = a + 9, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z); n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l) }
  return g
}
/** Drooping, jagged branches for a tree 1 m tall, and a few dead twigs lower down. */
function branches() {
  const random = mulberry32(12), pos: number[] = [], uv: number[] = []
  const tri = (a: number[], b: number[], c: number[], t: number) => { pos.push(...a, ...b, ...c); uv.push(t, 0, t, 0.5, t, 1) }
  const TIERS = 9
  for (let t = 0; t < TIERS; t++) {
    const k = t / (TIERS - 1), y = lerp(0.36, 0.97, k ** 0.92), r = lerp(0.2, 0.025, k ** 0.8), n = Math.round(lerp(8, 4, k))
    for (let i = 0; i < n; i++) {
      const a = (i + random() * 0.6 + t * 0.37) / n * TAU, c = Math.cos(a), s = Math.sin(a), long = r * (0.75 + random() * 0.45), droop = long * (0.35 + random() * 0.35), lift = (random() - 0.5) * 0.02
      const at = (u: number, side: number, drop: number) => [c * long * u - s * side * long, y + lift - droop * u ** 1.4 - drop * long, s * long * u + c * side * long]
      const w = 0.15 + random() * 0.08
      // A folded blade with four barbs on each side.
      for (const side of [-1, 1]) for (let j = 0; j < 4; j++) {
        const u = 0.08 + j * 0.22, v = u + 0.25
        tri(at(u, 0, 0), at(u + 0.24 + random() * 0.1, side * w * (1.4 - j * 0.27), 0.09 + random() * 0.06), at(v, 0, 0), k)
      }
      tri(at(0.8, -0.05, 0.02), at(1.12, 0, 0.06), at(0.8, 0.05, 0.02), k)
    }
  }
  for (let i = 0; i < 9; i++) {
    const a = random() * TAU, y = 0.1 + random() * 0.26, l = 0.03 + random() * 0.055, c = Math.cos(a), s = Math.sin(a), rise = (random() - 0.35) * 0.03
    tri([c * 0.006, y - 0.0016, s * 0.006], [c * 0.006, y + 0.0016, s * 0.006], [c * l, y + rise, s * l], -1); tri([-s * 0.0016, y, c * 0.0016], [s * 0.0016, y, -c * 0.0016], [c * l, y + rise, s * l], -1)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.computeVertexNormals()
  return g
}
/** A few ragged skirts, for a tree too far away to see properly. */
function distant() {
  const b = new Batch(), random = mulberry32(5)
  for (let t = 0; t < 5; t++) {
    const n = 5, y = 0.12 + t * 0.165, h = 0.3 - t * 0.022, r = 0.17 - t * 0.031, ring = Array.from({ length: n * 2 }, (_, i) => { const a = i / n / 2 * TAU, w = r * (i % 2 ? 0.62 : 1) * (0.88 + random() * 0.24); return [Math.cos(a) * w, y - (i % 2 ? 0 : 0.03), Math.sin(a) * w] })
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]!; b.faces(0xffffff, [q[0]!, q[1]!, q[2]!, p[0]!, p[1]!, p[2]!, 0, y + h, 0]) })
  }
  return b.cylinder(0xffffff, 0.014, 0.2, {}, 5).geometry()
}

export class Trees {
  readonly root = new Group()
  private trunks: InstancedMesh
  private tops: InstancedMesh
  private far: InstancedMesh
  private drowned: InstancedMesh

  constructor() {
    const bark = paint({
      vertex: 'vUv = vec2(p.y, m[3].x + m[3].z);',
      surface: /* glsl */`
        vec2 q = vec2(atan(vN.x, vN.z) * 2.6 + vUv.y, vP.y);
        float ridge = fbm(q * vec2(3.0, 0.5)), fine = noise(q * vec2(11.0, 1.3));
        c = mix(vec3(0.2, 0.105, 0.062), vec3(0.42, 0.24, 0.14), ridge) * (0.62 + 0.55 * fine) * (0.85 + 0.3 * hash(vec2(floor(vUv.y * 7.0), 1.0)));
        n = normalize(n + vec3(0.0, (ridge - 0.5) * 0.5, 0.0) + cross(n, vec3(0, 1, 0)) * (fine - 0.5) * 0.45);
        c = mix(c, vec3(0.75, 0.8, 0.9), uSnow * smoothstep(0.52, 0.68, ridge + n.x * 0.12) * 0.7);`,
    })
    const needles = paint({
      twoSided: true, vertex: 'vC = vec3(m[3].x, m[3].z, 0.0); if (uv.x >= 0.0) vP.y += sin(uTime * 0.9 + vP.x * 0.4 + vP.z * 0.3) * 0.05 * uv.y;',
      surface: /* glsl */`
        float own = hash(floor(vC.xy * 3.0)); bool dead = vUv.x < -0.5;
        n = normalize(cross(dFdx(vP), dFdy(vP))); if (dot(n, cameraPosition - vP) < 0.0) n = -n;
        c = dead ? vec3(0.3, 0.17, 0.1) : mix(vec3(0.075, 0.1, 0.03), vec3(0.16, 0.155, 0.05), own) * (0.75 + 0.5 * vUv.y);
        through = dead ? 0.0 : 0.55;
        if (!dead) c = mix(c, vec3(0.8, 0.85, 0.95), uSnow * smoothstep(0.75, 0.25, vUv.y) * 0.85);`,
    })
    const shape = paint({ surface: 'c = mix(vec3(0.05, 0.05, 0.02), vec3(0.6, 0.65, 0.75), uSnow * 0.45);', twoSided: true })
    const grey = paint({ surface: 'float f = noise(vec2(atan(vN.x, vN.z) * 6.0, vP.y * 1.2)); c = vec3(0.34, 0.27, 0.21) * (0.6 + 0.6 * f);' })
    const wood = trunk()
    this.trunks = instanced(wood, bark, 1600); this.tops = instanced(branches(), needles, 1600); this.far = instanced(distant(), shape, 10_000); this.drowned = instanced(wood, grey, 60)
    this.root.add(this.trunks, this.tops, this.far, this.drowned)
  }

  /** Lays out the trees round strip `i`. */
  build(forest: Forest, i: number) {
    const all = [this.trunks, this.tops, this.far, this.drowned]
    for (const mesh of all) mesh.count = 0
    // On the way to the lake, the whole trees are all this side of it.
    for (const mesh of [this.trunks, this.tops]) mesh.layers.set(forest.local(i * ROW) < LAKE[0] ? UNMIRRORED : 0)
    this.far.layers.set(0)
    for (let r = i - BEHIND; r <= i + FAR; r++) for (const t of forest.row(r).trunks) {
      const y = forest.ground(t.x, t.s) - 0.05
      if (t.kind === 'drowned') { place(this.drowned, t.x, y, -t.s, t.spin, t.r, t.h - y); continue }
      if (t.kind === 'young' && r > i + THICK) continue
      const out = Math.abs(forest.across(t.x, t.s))
      if (r > i + NEAR || out > ASHORE || (r > i + 1 && out > ASIDE)) { place(this.far, t.x, y, -t.s, t.spin, t.h, t.h); continue }
      place(this.trunks, t.x, y, -t.s, t.spin, t.r, t.h)
      // Young ones have branches nearly to the ground.
      if (t.kind === 'young') place(this.tops, t.x, y - t.h * 0.3, -t.s, t.spin, t.h, t.h * 1.3)
      else place(this.tops, t.x, y, -t.s, t.spin, t.h * lerp(0.85, 1.15, t.spin / TAU), t.h)
    }
    this.skyline(forest, (i - 1) * ROW, (i + FAR) * ROW, 0, 70, 7); this.skyline(forest, (i - 1) * ROW, (i + FAR) * ROW, 70, 150, 9)
    for (const mesh of all) mesh.instanceMatrix.needsUpdate = true
  }
  /** For the look back at the end: all of the forest that you can see from above, with a gap where the path was. */
  overlook(forest: Forest, from: number, to: number) {
    for (const mesh of [this.trunks, this.tops, this.far]) mesh.count = 0
    this.far.layers.set(UNMIRRORED)
    this.skyline(forest, to - 620, to, 9, 270, 8.5); this.skyline(forest, from, to - 620, 9, 560, 13)
    for (const mesh of [this.trunks, this.tops, this.far]) mesh.instanceMatrix.needsUpdate = true
  }
  /** Plain trees on both sides of the path, from `inner` metres out, or from the thicket if that's 0. */
  private skyline(forest: Forest, from: number, to: number, inner: number, outer: number, gap: number) {
    for (let j = Math.ceil(from / gap); j * gap < to; j++) for (let k = -Math.ceil(outer / gap), fires = forest.firesRound(j * gap), wide = inner ? 1 : Math.hypot(1, forest.slope(j * gap)); k <= outer / gap; k++) {
      const random = spot(k, j, forest.seed ^ 77), s = (j + random()) * gap, x = forest.path(s) + (k + random()) * gap * wide, a = Math.abs(forest.across(x, s))
      if (a < (inner || forest.edge(s) + 1.5) || forest.lake(x, s) > -8 || forest.inClearing(x, s, fires)) continue
      const h = lerp(13, 25, random())
      place(this.far, x, forest.ground(x, s) - 0.3, -s, random() * TAU, h * 1.25, h)
    }
  }
}
