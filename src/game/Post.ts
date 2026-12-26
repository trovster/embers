import { BufferAttribute, BufferGeometry, DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh, NoToneMapping, OrthographicCamera, ShaderMaterial, UnsignedIntType, Vector2, WebGLRenderTarget } from 'three'
import type { IUniform, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { LIGHT, NOISE, shared } from './Light.ts'

const LEVELS = 5
const vertexShader = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const pass = (fragmentShader: string, uniforms: Record<string, IUniform>, defines = {}) => new ShaderMaterial({ vertexShader, fragmentShader: 'varying vec2 vUv;\n' + fragmentShader, uniforms, defines, depthTest: false, depthWrite: false })

/** The last steps of a frame: beams of light in the haze, the glow round anything bright, and the final colour. */
export class Post {
  private scene: WebGLRenderTarget
  private beams = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  private down = Array.from({ length: LEVELS }, () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }))
  private up = Array.from({ length: LEVELS - 1 }, () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }))
  private triangle: Mesh
  private flat = new OrthographicCamera()
  private march: ShaderMaterial
  private shrink = pass(/* glsl */`
    uniform sampler2D uFrom; uniform vec2 uTexel; uniform float uFirst;
    vec3 at(vec2 o) { vec3 c = min(texture2D(uFrom, vUv + o * uTexel).rgb, 40.0); return uFirst > 0.5 ? c * smoothstep(0.7, 2.2, max(c.r, max(c.g, c.b))) : c; }
    void main() { gl_FragColor = vec4(at(vec2(0)) * 0.25 + (at(vec2(-1, -1)) + at(vec2(1, -1)) + at(vec2(-1, 1)) + at(vec2(1, 1))) * 0.1875, 1.0); }`,
    { uFrom: { value: null }, uTexel: { value: new Vector2() }, uFirst: { value: 0 } })
  private grow = pass(/* glsl */`
    uniform sampler2D uFrom, uAdd; uniform vec2 uTexel;
    vec3 at(float x, float y) { return texture2D(uFrom, vUv + vec2(x, y) * uTexel).rgb; }
    void main() { gl_FragColor = vec4(texture2D(uAdd, vUv).rgb + (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 0.16667 + (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.08333, 1.0); }`,
    { uFrom: { value: null }, uAdd: { value: null }, uTexel: { value: new Vector2() } })
  private finish = pass(/* glsl */`
    uniform sampler2D uScene, uBeams, uGlow; uniform vec2 uTexel; uniform float uTime, uDark, uAspect; ${NOISE}
    void main() {
      vec3 c = texture2D(uScene, vUv).rgb, b = vec3(0.0);
      for (int i = 0; i < 9; i++) b += texture2D(uBeams, vUv + (vec2(i % 3, i / 3) - 1.0) * uTexel).rgb;
      c += b / 9.0 + texture2D(uGlow, vUv).rgb * 0.16;
      vec2 e = (vUv - 0.5) * vec2(min(1.0, uAspect), min(1.0, 1.0 / uAspect)); c *= 1.0 - dot(e, e) * 1.1;
      c *= uDark;
      c = 1.0 - exp(-c * 1.15);
      c = pow(c, vec3(1.0 / 2.2)); c = mix(c, c * c * (3.0 - 2.0 * c), 0.55);
      c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.012; // hides banding in the dark
      gl_FragColor = vec4(c, 1.0);
    }`, { uScene: { value: null }, uBeams: { value: null }, uGlow: { value: null }, uTexel: { value: new Vector2() }, uTime: shared.uTime, uDark: { value: 1 }, uAspect: { value: 1 } })
  readonly uMist = { value: 0.3 }
  private unproject = new Matrix4()

  constructor(steps: number, samples: number) {
    this.scene = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples, minFilter: LinearFilter, magFilter: LinearFilter, depthTexture: new DepthTexture(1, 1, UnsignedIntType) })
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
    this.triangle = new Mesh(g); this.triangle.frustumCulled = false
    this.march = pass(/* glsl */`
      uniform sampler2D uDepth; uniform mat4 uUnproject; uniform vec3 uEye; uniform float uMist; ${NOISE} ${LIGHT}
      void main() {
        vec4 q = uUnproject * vec4(vUv * 2.0 - 1.0, texture2D(uDepth, vUv).r * 2.0 - 1.0, 1.0); vec3 ray = q.xyz / q.w - uEye;
        float far = min(length(ray), 95.0); ray = normalize(ray);
        // Steps are closest together near the fire, because that is where the light is.
        float mid = dot(uFire - uEye, ray), off = max(length(uFire - uEye - ray * mid), 0.12), a = atan(-mid, off), b = atan(far - mid, off);
        float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 sum = vec3(0.0);
        for (int i = 0; i < STEPS; i++) {
          vec3 p = uEye + ray * (mid + off * tan(mix(a, b, (float(i) + dither) / float(STEPS)))); float d = distance(p, uFire);
          float wisp = 0.6 + 0.8 * noise(p.xz * 0.16 + vec2(uTime * 0.12, p.y * 0.4)), w = clamp(1.0 - d / (uReach * 1.1), 0.0, 1.0);
          sum += mix(vec3(1.0, 0.36, 0.085), vec3(1.0, 0.09, 0.012), smoothstep(0.0, 11.0, d)) * glimpse(p) * mix(1.0, wisp, 0.75) * w * w;
        }
        gl_FragColor = vec4(sum / float(STEPS) * (b - a) / off * uPower * uMist * 0.045, 1.0);
      }`, { ...shared, uDepth: { value: this.scene.depthTexture }, uUnproject: { value: this.unproject }, uEye: { value: null }, uMist: this.uMist }, { STEPS: steps })
  }

  size(width: number, height: number) {
    const w = Math.max(1, Math.floor(width)), h = Math.max(1, Math.floor(height)), half = (n: number, by: number) => Math.max(1, Math.round(n / by))
    this.scene.setSize(w, h); this.beams.setSize(half(w, 2), half(h, 2))
    this.down.forEach((t, i) => t.setSize(half(w, 2 ** (i + 1)), half(h, 2 ** (i + 1)))); this.up.forEach((t, i) => t.setSize(half(w, 2 ** (i + 1)), half(h, 2 ** (i + 1))))
    this.finish.uniforms.uTexel!.value.set(1 / this.beams.width, 1 / this.beams.height); this.finish.uniforms.uAspect!.value = w / h
  }
  private run(renderer: WebGLRenderer, material: ShaderMaterial, to: WebGLRenderTarget | null) { this.triangle.material = material; renderer.setRenderTarget(to); renderer.render(this.triangle, this.flat) }

  /** `dark` fades the whole picture: 1 is normal and 0 is black. */
  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, dark = 1) {
    renderer.toneMapping = NoToneMapping
    renderer.setRenderTarget(this.scene); renderer.clear(); renderer.render(scene, camera)
    this.unproject.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    this.march.uniforms.uEye!.value = camera.position
    this.run(renderer, this.march, this.beams)
    let from = this.scene
    this.down.forEach((to, i) => {
      const u = this.shrink.uniforms; u.uFrom!.value = from.texture; u.uTexel!.value.set(1 / from.width, 1 / from.height); u.uFirst!.value = i ? 0 : 1
      this.run(renderer, this.shrink, to); from = to
    })
    for (let i = LEVELS - 2; i >= 0; i--) {
      const u = this.grow.uniforms, to = this.up[i]!; u.uFrom!.value = from.texture; u.uAdd!.value = this.down[i]!.texture; u.uTexel!.value.set(1 / from.width, 1 / from.height)
      this.run(renderer, this.grow, to); from = to
    }
    const u = this.finish.uniforms; u.uScene!.value = this.scene.texture; u.uBeams!.value = this.beams.texture; u.uGlow!.value = from.texture; u.uDark!.value = dark
    this.run(renderer, this.finish, null)
  }
  dispose() { for (const t of [this.scene, this.beams, ...this.down, ...this.up]) t.dispose(); for (const m of [this.march, this.shrink, this.grow, this.finish]) m.dispose() }
}
