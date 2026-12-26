import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { clamp, lerp } from '../sim/Noise.ts'
import { NOISE, shared } from './Light.ts'

/** Colours as they look on the horizon and above it, and the light they throw on the trees. */
const look = (top: string, mid: string, low: string, sun: string, haze: string, sky: string, ground: string, stars: number, clouds: number, thick: number, high: number) =>
  ({ top: new Color(top), mid: new Color(mid), low: new Color(low), sun: new Color(sun), haze: new Color(haze), sky: new Color(sky), ground: new Color(ground), stars, clouds, thick, high })
const LOOKS = [
  look('#2a1a3c', '#7a3247', '#c9603a', '#ff9a50', '#43202b', '#33203a', '#120a10', 0.25, 0.75, 0.0075, 0.02), // the end of sunset
  look('#05070f', '#0b0f1e', '#1d1c2e', '#2a1a20', '#0d0a10', '#0d1020', '#060405', 1, 0.15, 0.0085, -0.1), // night
  look('#8a3f63', '#cf5f50', '#ee9450', '#ffb868', '#a8452f', '#6f3848', '#24100f', 0, 1, 0.0029, 0.05), // sunrise
  look('#0a1026', '#17244a', '#33466f', '#b9c8ee', '#1c2a4c', '#34487c', '#0b1020', 1, 0.5, 0.0032, 0.2), // moonlight, for the look back when you've gone out
] as const
type Look = (typeof LOOKS)[number]
const mixed = { ...LOOKS[0], top: new Color(), mid: new Color(), low: new Color(), sun: new Color(), haze: new Color(), sky: new Color(), ground: new Color() }

export class Sky {
  readonly mesh: Mesh<SphereGeometry, ShaderMaterial>
  /** The way the sun is, on the flat. It sets ahead of you and comes up behind. */
  constructor() {
    this.mesh = new Mesh(new SphereGeometry(900, 24, 16), new ShaderMaterial({
      side: BackSide, depthWrite: false,
      uniforms: { uSkyTop: { value: mixed.top }, uSkyMid: { value: mixed.mid }, uSkyLow: { value: mixed.low }, uGlow: { value: mixed.sun }, uSun: shared.uSun, uStars: { value: 0 }, uClouds: { value: 0 }, uTime: shared.uTime },
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        varying vec3 vD; uniform vec3 uSkyTop, uSkyMid, uSkyLow, uGlow, uSun; uniform float uStars, uClouds, uTime; ${NOISE}
        void main() {
          vec3 d = normalize(vD); float h = d.y, sun = max(dot(d, uSun), 0.0);
          vec3 c = mix(uSkyLow, uSkyMid, smoothstep(-0.02, 0.2, h)); c = mix(c, uSkyTop, smoothstep(0.12, 0.6, h));
          c += uGlow * (pow(sun, 6.0) * 0.35 + pow(sun, 60.0) * 0.4 + smoothstep(0.99965, 0.9999, sun) * 5.0) * uClouds;
          vec2 q = d.xz / (abs(h) + 0.12); float bank = fbm(q * vec2(0.5, 1.7) + uTime * 0.004);
          c = mix(c, c * 1.15 + uGlow * 0.3, smoothstep(0.5, 0.78, bank) * smoothstep(0.02, 0.16, h) * uClouds);
          vec2 g = vec2(atan(d.x, d.z) * 55.0, h * 70.0), cell = floor(g); float r = hash(cell);
          if (r > 0.9) { vec2 o = g - cell - 0.25 - 0.5 * vec2(hash(cell + 9.0), hash(cell + 4.0)); c += vec3(0.8, 0.85, 1.0) * smoothstep(0.09, 0.0, length(o * vec2(sqrt(1.0 - h * h), 1.0))) * (r - 0.9) * 8.0 * uStars * smoothstep(0.03, 0.3, h) * (0.8 + 0.2 * sin(uTime * 2.0 + r * 900.0)); }
          gl_FragColor = vec4(c, 1.0);
        }`,
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -1
  }
  /** `mood` runs from 0, sunset, through 1, night, to 2, sunrise. 3 is moonlight. `mist` thickens the haze. */
  update(eye: Vector3, mood: number, mist: number, sun: number) {
    const i = clamp(Math.floor(mood), 0, LOOKS.length - 2), t = clamp(mood - i, 0, 1), a = LOOKS[i]! as Look, b = LOOKS[i + 1]! as Look
    for (const k of ['top', 'mid', 'low', 'sun', 'haze', 'sky', 'ground'] as const) mixed[k].lerpColors(a[k], b[k], t)
    const u = this.mesh.material.uniforms, high = lerp(a.high, b.high, t)
    u.uStars!.value = lerp(a.stars, b.stars, t); u.uClouds!.value = lerp(a.clouds, b.clouds, t)
    shared.uSun.value.set(Math.sin(sun), high, -Math.cos(sun)).normalize()
    shared.uHaze.value.copy(mixed.haze); shared.uSunny.value.copy(mixed.haze).lerp(mixed.sun, 0.45)
    shared.uTop.value.copy(mixed.sky).multiplyScalar(0.55); shared.uLow.value.copy(mixed.ground).multiplyScalar(0.55)
    shared.uThick.value = lerp(a.thick, b.thick, t) * (1 + mist * 0.6)
    this.mesh.position.copy(eye)
  }
}
