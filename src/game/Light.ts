import { Color, DataTexture, DoubleSide, FloatType, FrontSide, NearestFilter, RGBAFormat, ShaderMaterial, Vector3, Vector4 } from 'three'
import type { IUniform } from 'three'
import type { Forest } from '../sim/Forest.ts'
import { ROW } from '../sim/Forest.ts'
import { TAU } from '../sim/Noise.ts'

/** Shadows are traced, but only once for each direction round the fire: trunks are taller than it flies, so what's behind one is dark all the way up. */
const BINS = 4096
const blocks = new Float32Array(BINS * 4)
const map = new DataTexture(blocks, BINS, 1, RGBAFormat, FloatType)
map.minFilter = map.magFilter = NearestFilter

/** Read by every shader. The world is drawn with x to the right, y up and -z forwards. */
export const shared = {
  uFire: { value: new Vector3() }, uPower: { value: 0 }, uReach: { value: 40 }, uBlocks: { value: map },
  uCamp: { value: new Vector4() }, // the nearest lit camp fire, and how bright it is
  uTime: { value: 0 }, uSnow: { value: 0 },
  uTop: { value: new Color() }, uLow: { value: new Color() }, // light from the sky and the ground
  uHaze: { value: new Color() }, uSunny: { value: new Color() }, uSun: { value: new Vector3(0, 0.1, 1) }, uThick: { value: 0.01 },
} satisfies Record<string, IUniform>

export const NOISE = /* glsl */`
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.13 + 7.7) * 0.3 + noise(p * 4.31 + 3.1) * 0.15; }
`
export const LIGHT = /* glsl */`
uniform vec3 uFire, uTop, uLow, uHaze, uSunny, uSun; uniform vec4 uCamp; uniform float uPower, uReach, uTime, uSnow, uThick; uniform sampler2D uBlocks;
const vec3 NEAR = vec3(1.0, 0.47, 0.15), FAR = vec3(1.0, 0.145, 0.022);
/** A stand-in for the angle that needs no trigonometry: 0 to 1 all the way round. */
float bearing(vec2 d) { float a = (d.x / (abs(d.x) + abs(d.y) + 1e-6) + 1.0) * 0.25; return d.y >= 0.0 ? a : 1.0 - a; }
float open(float bin, float r, float rise) {
  vec4 b = texelFetch(uBlocks, ivec2(int(mod(bin, ${BINS}.0)), 0), 0);
  return r < b.x && (r < b.y || rise > b.z) ? 1.0 : 0.0;
}
/** How much of the fire can be seen from a spot, 0 to 1. */
float seen(vec3 p) {
  vec2 d = p.xz - uFire.xz; float r = length(d), u = bearing(d) * ${BINS}.0, f = fract(u), b = floor(u), rise = (p.y - uFire.y) / max(r, 0.01);
  return (open(b - 2.0, r, rise) * (1.0 - f) + open(b - 1.0, r, rise) + open(b, r, rise) + open(b + 1.0, r, rise) + open(b + 2.0, r, rise) * f) * 0.25;
}
float glimpse(vec3 p) { vec2 d = p.xz - uFire.xz; float r = length(d); return open(floor(bearing(d) * ${BINS}.0), r, (p.y - uFire.y) / max(r, 0.01)); }
float fade(float d) { float w = clamp(1.0 - pow(d / uReach, 3.0), 0.0, 1.0); return w * w / (1.0 + d * d * 0.026); }
/** Everything that lands on a surface. Leaves let some through from behind. */
vec3 lighting(vec3 p, vec3 n, float through) {
  vec3 to = uFire - p; float d = length(to), k = dot(n, to / d); k = max(k, 0.0) + through * max(-k, 0.0);
  vec3 sum = mix(uLow, uTop, n.y * 0.5 + 0.5);
  if (k > 0.0 && d < uReach) sum += mix(NEAR, FAR, smoothstep(1.0, 26.0, d)) * uPower * k * fade(d) * seen(p);
  vec3 c = uCamp.xyz - p; float e = length(c), j = dot(n, c / e); j = max(j, 0.0) + through * max(-j, 0.0);
  sum += mix(NEAR, FAR, smoothstep(0.0, 14.0, e)) * uCamp.w * j * max(0.0, 1.0 - e / 26.0) / (1.0 + e * e * 0.05);
  return sum;
}
vec3 misted(vec3 c, vec3 p) {
  vec3 v = p - cameraPosition; float d = length(v), sun = pow(max(dot(v / d, uSun), 0.0), 5.0);
  return mix(c, mix(uHaze, uSunny, sun), 1.0 - exp(-pow(d * uThick, 1.35)));
}
`

export interface Surface { /** Changes `p` before it is placed. */ shape?: string; vertex?: string; /** Sets `c` (colour), `n`, `through` and `glow`. */ surface?: string; head?: string; uniforms?: Record<string, IUniform>; colours?: boolean; twoSided?: boolean; /** Colours above 1 give off light. */ shines?: boolean; defines?: Record<string, string | number> }
/** A matt material lit by the fire. */
export function paint({ shape = '', vertex = '', surface = '', head = '', uniforms = {}, colours = false, twoSided = false, shines = false, defines = {} }: Surface) {
  return new ShaderMaterial({
    uniforms: { ...shared, ...uniforms }, side: twoSided ? DoubleSide : FrontSide, vertexColors: colours, defines,
    vertexShader: /* glsl */`
      uniform float uTime; varying vec3 vP, vN, vC; varying vec2 vUv; ${NOISE} ${head.split('/*fragment*/')[0]}
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = m * instanceMatrix;
        #endif
        vC = vec3(1.0); vUv = uv;
        #ifdef USE_COLOR
          vC = color;
        #endif
        vec3 p = position; ${shape}
        vec4 w = m * vec4(p, 1.0); vP = w.xyz;
        vN = normalize(mat3(m) * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]))));
        ${vertex}
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vP, vN, vC; varying vec2 vUv; ${NOISE} ${LIGHT} ${head.split('/*fragment*/')[1] ?? ''}
      void main() {
        vec3 c = ${shines ? 'min(vC, vec3(1.0))' : 'vC'}, n = normalize(vN), glow = ${shines ? 'max(vC - 1.0, vec3(0.0))' : 'vec3(0.0)'}; float through = 0.0;
        ${twoSided ? 'if (!gl_FrontFacing) n = -n;' : ''}
        ${surface}
        gl_FragColor = vec4(misted(c * lighting(vP, n, through) + glow, vP), 1.0);
      }`,
  })
}

const bearing = (x: number, z: number) => { const a = (x / (Math.abs(x) + Math.abs(z) + 1e-6) + 1) * 0.25; return z >= 0 ? a : 1 - a }
/** Fills in what's nearest at each angle between two directions. */
function arc(from: number, to: number, put: (at: number, x: number, z: number) => void) {
  let a = from, b = to
  if (b < a) b += 1
  for (let i = Math.floor(a * BINS); i <= Math.floor(b * BINS); i++) {
    const n = i % BINS, u = (n + 0.5) / BINS, x = 4 * (u < 0.5 ? u : 1 - u) - 1, z = (1 - Math.abs(x)) * (u < 0.5 ? 1 : -1), l = Math.hypot(x, z)
    put(n * 4, x / l, z / l)
  }
}
const low = (at: number, d: number, top: number) => { if (d < blocks[at + 1]!) { blocks[at + 1] = d; blocks[at + 2] = top / d } }

/** Works out the shadows for this frame, with the fire at (x, s) and `y` up. */
export function trace(forest: Forest, x: number, s: number, y: number, reach: number) {
  for (let i = 0; i < blocks.length; i += 4) { blocks[i] = 1e6; blocks[i + 1] = 1e6; blocks[i + 2] = -1e6 }
  for (let i = Math.floor((s - reach) / ROW); i <= Math.floor((s + reach) / ROW); i++) {
    const { trunks, boxes, rocks } = forest.row(i)
    const round = (tx: number, ts: number, r: number, put: (at: number, d: number) => void) => {
      const dx = tx - x, dz = s - ts, d = Math.hypot(dx, dz)
      if (d > reach + 2 || d < r + 0.05) return
      const angle = Math.atan2(dz, dx), half = Math.asin(r / d)
      arc(bearing(Math.cos(angle + half), Math.sin(angle + half)), bearing(Math.cos(angle - half), Math.sin(angle - half)), at => put(at, d))
    }
    // Measured to the middle, so the side facing the fire is never in its own shadow.
    for (const t of trunks) round(t.x, t.s, t.r * 0.9, t.kind === 'drowned' ? (at, d) => low(at, d, t.h - y) : (at, d) => { if (d < blocks[at]!) blocks[at] = d })
    for (const r of rocks) round(r.x, r.s, r.r, (at, d) => low(at, d, r.r * 0.6 - y))
    for (const b of boxes) {
      const dx = b.x - x, dz = s - b.s
      if (Math.hypot(dx, dz) > reach + 6) continue
      // Width runs along (cos, sin) and depth along (sin, -cos) in the drawn world.
      const c = Math.cos(b.turn), n = Math.sin(b.turn), top = forest.ground(b.x, b.s) + b.h * (b.kind === 'log' ? 0.8 : 0.82) - y
      const middle = Math.atan2(dz, dx); let least = 0, most = 0
      for (const u of [-1, 1]) for (const v of [-1, 1]) {
        const px = dx + u * b.w / 2 * c + v * b.d / 2 * n, pz = dz + u * b.w / 2 * n - v * b.d / 2 * c
        let off = Math.atan2(pz, px) - middle; if (off > Math.PI) off -= TAU; if (off < -Math.PI) off += TAU
        least = Math.min(least, off); most = Math.max(most, off)
      }
      arc(bearing(Math.cos(middle + most), Math.sin(middle + most)), bearing(Math.cos(middle + least), Math.sin(middle + least)), (at, ux, uz) => {
        // Where this ray goes into the box and comes out.
        const ou = dx * c + dz * n, ov = dx * n - dz * c, du = ux * c + uz * n, dv = ux * n - uz * c
        const a1 = (ou - b.w / 2) / du, a2 = (ou + b.w / 2) / du, b1 = (ov - b.d / 2) / dv, b2 = (ov + b.d / 2) / dv
        const into = Math.max(Math.min(a1, a2), Math.min(b1, b2)), out = Math.min(Math.max(a1, a2), Math.max(b1, b2))
        if (into <= out && into > 0) low(at, (into + out) / 2, top)
      })
    }
  }
  map.needsUpdate = true
}
