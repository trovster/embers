import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, InstancedMesh, Mesh, ShaderMaterial, CustomBlending, DoubleSide, SrcColorFactor, ZeroFactor } from 'three'
import { AGAIN, LAKE, LENGTH, ROW } from '../sim/Forest.ts'
import type { Forest } from '../sim/Forest.ts'
import { TAU, lerp, mulberry32, smooth, spot } from '../sim/Noise.ts'
import { paint, shared } from './Light.ts'
import { UNMIRRORED, instanced, place } from './Trees.ts'

const ACROSS = 64, ALONG = 96
/** Close together near the path, and further apart towards the edges. */
const spread = (i: number, n: number, step: number, far = 0.16) => { const u = i - n; return Math.sign(u) * (Math.abs(u) * step + Math.max(0, Math.abs(u) - 18) ** 2 * step * far) }

/** The forest floor, and the ferns that grow on it. */
export class Ground {
  readonly root = new Group()
  private floor: Mesh<BufferGeometry, ShaderMaterial>
  private ferns: InstancedMesh
  private shadows: InstancedMesh
  private rows = new Map<number, Float32Array>()
  private most: number

  constructor(most: number) {
    this.most = most
    const g = new BufferGeometry(), index: number[] = [], w = ACROSS + 1
    for (const [name, n] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(w * (ALONG + 1) * n), n).setUsage(DynamicDrawUsage))
    for (let j = 0; j < ALONG; j++) for (let i = 0; i < ACROSS; i++) { const a = j * w + i; index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w) }
    g.setIndex(index)
    // `uv` is the distance across the path and into the lake. `color` is half the width of the path, then how sandy and how snowy it is.
    this.floor = new Mesh(g, paint({
      colours: true,
      surface: /* glsl */`
        vec2 q = vP.xz; float far = distance(vP, cameraPosition), near = smoothstep(45.0, 12.0, far);
        float big = fbm(q * 0.32), small = noise(q * 3.1), tiny = noise(q * 13.0);
        float edge = abs(vUv.x) + (big - 0.5) * 2.4 + (small - 0.5) * 0.7, path = smoothstep(vC.x + 0.9, vC.x - 0.5, edge), sand = vC.y, snow = max(vC.z, 0.0);
        vec3 earth = mix(vec3(0.3, 0.165, 0.085), vec3(0.42, 0.25, 0.14), big) * (0.82 + 0.3 * small), litter = mix(vec3(0.115, 0.07, 0.035), vec3(0.2, 0.125, 0.055), small) * (0.6 + 0.7 * tiny) + vec3(0.0, 0.02, 0.0) * big;
        c = mix(litter, earth * (0.86 + 0.28 * tiny), path);
        c = mix(c, vec3(0.44, 0.3, 0.19) * (0.86 + 0.25 * tiny), sand * smoothstep(0.15, 0.55, sand + big * 0.4));
        c = mix(c, c * 0.35, smoothstep(-0.9, 0.3, vUv.y)); // wet at the water's edge
        float drift = clamp(snow * 1.5 - 0.5 * path * (0.4 + big), 0.0, 1.0); c = mix(c, vec3(0.42, 0.46, 0.54) * (0.85 + 0.2 * big), drift);
        // Bumps, which matter because the light is so low.
        float e = 0.09, s0 = noise(q * 3.1) + noise(q * 9.0) * 0.35, sx = noise((q + vec2(e, 0)) * 3.1) + noise((q + vec2(e, 0)) * 9.0) * 0.35, sz = noise((q + vec2(0, e)) * 3.1) + noise((q + vec2(0, e)) * 9.0) * 0.35;
        n = normalize(n - vec3(sx - s0, 0.0, sz - s0) * mix(1.5, 0.5, max(path, drift)) * near);
        // It would be almost edge on to a light this low, and nearly black. Loose earth scatters more than that.
        n = normalize(n + vec3(normalize(uFire - vP).x, 0.0, normalize(uFire - vP).z) * 0.32);`,
    }))
    this.floor.frustumCulled = false

    const blade = tuft()
    this.ferns = instanced(blade, paint({
      twoSided: true, vertex: 'vP.x += sin(uTime * 1.3 + m[3].x * 2.0 + m[3].z) * 0.05 * p.y; vC = vec3(m[3].x, m[3].z, p.y);',
      surface: /* glsl */`
        float own = hash(floor(vC.xy * 5.0)); n = normalize(cross(dFdx(vP), dFdy(vP))); if (dot(n, cameraPosition - vP) < 0.0) n = -n; n = normalize(n + vec3(0, 0.35, 0));
        c = mix(vec3(0.065, 0.085, 0.025), vec3(0.2, 0.16, 0.055), own) * (0.45 + 0.75 * vC.z); through = 0.6; c = mix(c, vec3(0.6, 0.64, 0.72), uSnow * 0.75 * smoothstep(0.1, 0.6, vC.z));`,
    }), most)
    // Each blade again, laid flat along the ground away from the fire.
    this.shadows = new InstancedMesh(blade, new ShaderMaterial({
      uniforms: { uFire: shared.uFire, uReach: shared.uReach }, side: DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
      blending: CustomBlending, blendSrc: ZeroFactor, blendDst: SrcColorFactor,
      vertexShader: /* glsl */`
        uniform vec3 uFire; uniform float uReach; varying float vDark;
        void main() {
          vec4 w = instanceMatrix * vec4(position, 1.0); vec3 foot = instanceMatrix[3].xyz; float d = distance(foot.xz, uFire.xz), up = w.y - foot.y, high = max(uFire.y - foot.y, up + 0.25);
          w.xz = uFire.xz + (w.xz - uFire.xz) * min(high / (high - up), 1.0 + 9.0 / max(d, 1.0)); w.y = foot.y + 0.05;
          vDark = smoothstep(min(24.0, uReach * 0.6), 6.0, d); if (d > 24.0) w = vec4(0.0);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: 'varying float vDark; void main() { gl_FragColor = vec4(vec3(1.0 - vDark * 0.8), 1.0); }',
    }), most)
    this.shadows.instanceMatrix = this.ferns.instanceMatrix; this.shadows.frustumCulled = false
    this.ferns.layers.set(UNMIRRORED); this.shadows.layers.set(UNMIRRORED)
    this.root.add(this.floor, this.ferns, this.shadows)
  }

  /** `scale` stretches the ground out for the look back over the forest. */
  build(forest: Forest, i: number, scale = 1) {
    const s0 = (i + 1.5) * ROW, x0 = Math.round(forest.path(s0) / 2) * 2, { position, normal, uv, color } = this.floor.geometry.attributes as Record<string, BufferAttribute>
    let v = 0
    for (let b = 0; b <= ALONG; b++) for (let a = 0, s = s0 + spread(b, ALONG / 2, 1.7) * scale, fires = forest.firesRound(s), half = forest.half(s), snow = snowAt(forest, s); a <= ACROSS; a++, v++) {
      const x = x0 + spread(a, ACROSS / 2, 1.7, scale > 1 ? 0.55 : 0.16) * scale, y = forest.ground(x, s), e = 0.8
      position!.setXYZ(v, x, y, -s)
      const dx = (forest.ground(x + e, s) - y) / e, ds = (forest.ground(x, s + e) - y) / e, l = Math.hypot(dx, 1, ds)
      normal!.setXYZ(v, -dx / l, 1 / l, ds / l)
      const lake = forest.lake(x, s)
      uv!.setXY(v, forest.across(x, s), lake)
      color!.setXYZ(v, half, smooth(-16, -3, lake) + (forest.inClearing(x, s, fires) ? 0.25 : 0), snow)
    }
    for (const attribute of [position!, normal!, uv!, color!]) attribute.needsUpdate = true

    this.ferns.count = 0
    if (scale === 1) for (const r of [i, i + 1, i - 1, i + 2]) this.grow(forest, r)
    this.shadows.count = this.ferns.count
    this.ferns.instanceMatrix.needsUpdate = true
  }
  private grow(forest: Forest, r: number) {
    let list = this.rows.get(r)
    if (!list) {
      const random = spot(r, 3, forest.seed), out: number[] = [], many = this.most / 4
      for (let n = 0; n < many * 1.6 && out.length < many * 6; n++) {
        // Thickest beside the path, where you see them best.
        const s = (r + random()) * ROW, side = random() < 0.5 ? -1 : 1, half = forest.half(s), inside = random() < 0.05
        const a = side * (inside ? random() * half : half + 0.3 + random() ** 2.1 * 24), p = forest.at(s, a), size = (inside ? 0.45 : lerp(0.7, 1.35, random())) * (1 - snowAt(forest, s) * 0.35)
        if (forest.lake(p.x, p.s) > -2.5 || (forest.local(s) > LAKE[0] - 30 && Math.abs(a) < forest.clear(s) - 4 && forest.local(s) < LAKE[1] + 30)) continue
        if (forest.firesRound(s).some(f => Math.hypot(f.x - p.x, f.s - p.s) < (f.n ? 3.6 : 4.2))) continue
        if (forest.row(Math.floor(p.s / ROW)).boxes.some(b => Math.hypot(b.x - p.x, b.s - p.s) < (b.kind === 'log' ? 0.8 : 4))) continue
        out.push(p.x, forest.ground(p.x, p.s) - 0.03, -p.s, random() * TAU, size, size * lerp(0.8, 1.2, random()))
      }
      this.rows.set(r, list = new Float32Array(out))
      for (const k of this.rows.keys()) if (Math.abs(k - r) > 8) this.rows.delete(k)
    }
    for (let k = 0; k < list.length; k += 6) place(this.ferns, list[k]!, list[k + 1]!, list[k + 2]!, list[k + 3]!, list[k + 4]!, list[k + 5]!)
  }
  /** A new seed is a new forest. */
  clear() { this.rows.clear() }
}
export const snowAt = (forest: Forest, s: number) => { const u = forest.local(s); return smooth(3960, 4240, u) * (forest.endless ? 1 - smooth(4940, 5000, u) : 1) + (forest.endless && s > LENGTH ? 1 - smooth(AGAIN, AGAIN + 60, u) : 0) }

/** Seven arching, pointed blades. */
function tuft() {
  const random = mulberry32(8), pos: number[] = []
  for (let i = 0; i < 7; i++) {
    const a = (i + random() * 0.7) / 7 * TAU, c = Math.cos(a), s = Math.sin(a), long = 0.42 + random() * 0.34, high = 0.42 + random() * 0.4, w = 0.05 + random() * 0.025
    const at = (u: number, side: number) => [c * long * u - s * side, high * (u * 1.9 - u * u * 1.05), s * long * u + c * side], tri = (...p: number[][]) => pos.push(...p.flat())
    tri(at(0, -w * 0.5), at(0, w * 0.5), at(0.5, w)); tri(at(0, -w * 0.5), at(0.5, w), at(0.5, -w)); tri(at(0.5, -w), at(0.5, w), at(1.08, 0))
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.computeVertexNormals()
  return g
}
