import { Group, InstancedMesh, Mesh, PlaneGeometry, ShaderMaterial } from 'three'
import type { Camera } from 'three'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { CYCLE, LAKE, ROW, WATER } from '../sim/Forest.ts'
import type { Forest } from '../sim/Forest.ts'
import { mulberry32 } from '../sim/Noise.ts'
import { LIGHT, NOISE, paint, shared } from './Light.ts'
import { Batch, lit, shade } from './Shapes.ts'
import { UNMIRRORED, instanced, place } from './Trees.ts'

const PLANK = 0x6d4f38
/** Where the jetty stands, along the path. */
const JETTY = LAKE[1] - 9

/** The lake: a real mirror, broken up by ripples. */
export class Lake {
  readonly root = new Group()
  private water: Reflector
  private jetty: Mesh
  private rocks: InstancedMesh

  constructor(size: number, camera: Camera) {
    this.water = new Reflector(new PlaneGeometry(460, LAKE[1] - LAKE[0] + 60).rotateZ(0), {
      textureWidth: size, textureHeight: size, clipBias: 0.02, multisample: 0,
      shader: {
        name: 'Lake', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
        vertexShader: 'uniform mat4 textureMatrix; varying vec4 vMirror; varying vec3 vP; void main() { vMirror = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: /* glsl */`
          uniform sampler2D tDiffuse; varying vec4 vMirror; varying vec3 vP; ${NOISE} ${LIGHT}
          float swell(vec2 p) { return noise(p * 0.55 + uTime * vec2(0.22, 0.13)) * 0.6 + noise(p * vec2(1.3, 2.6) - uTime * vec2(0.1, 0.42)) * 0.3 + noise(p * vec2(3.1, 6.4) + uTime * vec2(0.5, 0.3)) * 0.13; }
          void main() {
            vec2 p = vP.xz; float far = distance(vP, cameraPosition), e = 0.12, s = swell(p); vec2 slope = (vec2(swell(p + vec2(e, 0.0)), swell(p + vec2(0.0, e))) - s) / e;
            // Embers fall in as they go by, and each leaves a ring.
            vec2 g = p * 0.8, cell = floor(g); float when = hash(cell) * 2.0 + uTime * 0.7, age = fract(when), r = distance(g, cell + 0.3 + 0.4 * vec2(hash(cell + floor(when)), hash(cell - floor(when)))), near = smoothstep(9.0, 2.0, distance(p, uFire.xz));
            slope += (g - cell - 0.5) * sin((r - age * 0.6) * 42.0) * smoothstep(0.07, 0.0, abs(r - age * 0.6)) * (1.0 - age) * near * 2.2;
            vec2 uv = vMirror.xy / vMirror.w + slope * vec2(0.022, 0.05) * mix(1.0, 0.45, smoothstep(5.0, 50.0, far));
            vec3 n = normalize(vec3(-slope.x * 0.22, 1.0, -slope.y * 0.22)), v = normalize(cameraPosition - vP);
            float shine = 0.1 + 0.9 * pow(1.0 - max(dot(n, v), 0.0), 3.2);
            // The haze round the fire isn't in the mirror, so put its glow back here.
            vec3 ray = reflect(-v, n), to = uFire - vP; float off = length(to - ray * max(dot(to, ray), 0.0));
            vec3 c = vec3(0.004, 0.006, 0.012) + texture2D(tDiffuse, uv).rgb * shine * 1.05 + mix(NEAR, FAR, smoothstep(0.0, 4.0, off)) * uPower * 0.02 / (0.25 + off * off) * shine;
            gl_FragColor = vec4(misted(c, vP), 1.0);
          }`,
      },
    })
    const u = (this.water.material as ShaderMaterial).uniforms
    for (const key of ['uFire', 'uPower', 'uReach', 'uBlocks', 'uCamp', 'uTime', 'uSnow', 'uTop', 'uLow', 'uHaze', 'uSunny', 'uSun', 'uThick'] as const) u[key] = shared[key]
    this.water.rotation.x = -Math.PI / 2
    this.water.getReflectionCamera(camera).layers.disable(UNMIRRORED)

    const solid = paint({ colours: true, shines: true, surface: 'c *= 0.75 + 0.5 * noise(vec2(vP.x * 3.0 + vP.y * 5.0, vP.z * 3.0));' }), b = new Batch(), random = mulberry32(3)
    for (let i = 0; i < 34; i++) b.box(shade(PLANK, 0.75 + random() * 0.55), 2.5 + random() * 0.18, 0.07, 0.44, { x: (random() - 0.5) * 0.1, y: 0.42 + random() * 0.02, z: 8 - i * 0.5, ry: (random() - 0.5) * 0.03 })
    for (let i = 0; i < 5; i++) for (const x of [-1.2, 1.2]) b.cylinder(shade(PLANK, 0.6), 0.1, 2.6, { x, y: -1.7, z: 7.8 - i * 3.9 }, 6)
    // The lantern shows the way back to the path from the far side of the lake.
    b.cylinder(shade(PLANK, 0.7), 0.07, 2.4, { x: -1.2, y: 0.4, z: 7.9 }, 6).box(shade(PLANK, 0.7), 0.7, 0.06, 0.06, { x: -0.95, y: 2.66, z: 7.9 })
      .box(0x1b1a1c, 0.26, 0.05, 0.26, { x: -0.68, y: 2.16, z: 7.9 }).box(lit(0xff9a3c, 5), 0.17, 0.26, 0.17, { x: -0.68, y: 2.21, z: 7.9 }).box(0x1b1a1c, 0.26, 0.05, 0.26, { x: -0.68, y: 2.47, z: 7.9 })
    this.jetty = new Mesh(b.geometry(), solid)
    const stone = new Batch(); stone.blob(0x6b625c, 1, { sy: 0.7 })
    this.rocks = instanced(stone.geometry(), paint({ surface: 'n = normalize(cross(dFdx(vP), dFdy(vP))); c = vec3(0.3, 0.26, 0.23) * (0.6 + 0.7 * noise(vP.xz * 3.0 + vP.y * 4.0)); c *= smoothstep(-0.05, 0.25, vP.y) * 0.6 + 0.4;' }), 50)
    this.root.add(this.water, this.jetty, this.rocks)
  }
  build(forest: Forest, i: number) {
    const s = i * ROW, first = LAKE[0] - 170, round = forest.endless && s > LAKE[1] + 60 ? Math.max(0, Math.ceil((s - LAKE[1] - 60) / CYCLE)) : 0, base = round * CYCLE
    // The mirror draws everything twice, so it's only there when you can see it.
    this.root.visible = s > base + first && s < base + LAKE[1] + 60
    if (!this.root.visible) return
    const middle = base + (LAKE[0] + LAKE[1]) / 2, end = forest.at(base + JETTY, 0)
    this.water.position.set(forest.path(middle), WATER, -middle)
    this.jetty.position.set(end.x, WATER, -end.s); this.jetty.rotation.y = -forest.heading(base + JETTY)
    this.rocks.count = 0
    for (let r = i - 2; r < i + 14; r++) for (const k of forest.row(r).rocks) place(this.rocks, k.x, WATER - 0.1, -k.s, k.spin, k.r, k.r * 0.85)
    this.rocks.instanceMatrix.needsUpdate = true
  }
  /** For the look back: all of it, if any of it is between `from` and `to`. */
  overlook(forest: Forest, from: number, to: number) {
    let s = from; while (s < to && !(forest.local(s) >= LAKE[0] && forest.local(s) < LAKE[1])) s += ROW
    this.build(forest, s < to ? Math.ceil((s - forest.local(s) + LAKE[0]) / ROW) : 0)
  }
  dispose() { this.water.dispose() }
}
