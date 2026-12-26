import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import { NOISE, shared } from './Light.ts'

/** From white-hot to nearly out. */
export const HEAT = /* glsl */`
vec3 hot(float h) { return mix(mix(vec3(0.5, 0.03, 0.004), vec3(1.0, 0.18, 0.02), smoothstep(0.0, 0.35, h)), mix(vec3(1.0, 0.5, 0.08), vec3(1.0, 0.86, 0.5), smoothstep(0.55, 1.0, h)), smoothstep(0.25, 0.65, h)); }
`
const POINTS = 150, GAP = 0.13
const along = new Vector3()

/** The fireball: a churning head, a torn tail, and a long thin thread of light that shows where it has been. */
export class Fire {
  readonly root = new Group()
  private head: Mesh<IcosahedronGeometry, ShaderMaterial>
  private tail: BufferGeometry
  private points: Vector3[] = []
  private uniforms = { uTime: shared.uTime, uFlow: { value: 0 }, uSize: { value: 1 }, uHot: { value: 1 }, uTail: { value: 1 } }

  constructor() {
    this.head = new Mesh(new IcosahedronGeometry(1, 4), new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        uniform float uTime, uSize; varying float vN; varying vec3 vP; ${NOISE}
        void main() { float w = noise(position.xy * 2.6 + vec2(0.0, uTime * 5.0)) + noise(position.zy * 3.1 - vec2(uTime * 4.0, 0.0)) - 1.0; vN = w; vP = position;
          vec4 v = modelViewMatrix * vec4(position * (0.27 + 0.05 * w) * uSize, 1.0); gl_Position = projectionMatrix * v; }`,
      fragmentShader: `uniform float uHot; varying float vN; varying vec3 vP; ${HEAT} void main() { gl_FragColor = vec4(hot(uHot * (0.95 + vN * 0.18)) * mix(1.2, 9.0, uHot), 1.0); }`,
    }))
    const g = this.tail = new BufferGeometry(), index: number[] = []
    for (const [name, n] of [['position', 3], ['aAlong', 3], ['aAt', 2]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(POINTS * 2 * n), n).setUsage(DynamicDrawUsage))
    for (let i = 0; i + 1 < POINTS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    g.setIndex(index)
    this.root.add(this.head)
    // Three torn layers and the thread. `reach` is how long each is, in metres.
    for (const [reach, wide, seed, torn] of [[3.4, 0.62, 0, 0.9], [4.6, 0.46, 17, 1.25], [2.4, 0.8, 41, 1.5], [17, 0.034, 5, 0]] as const) {
      const mesh = new Mesh(g, new ShaderMaterial({
        uniforms: { ...this.uniforms, uReach: { value: reach }, uWide: { value: wide }, uSeed: { value: seed }, uTorn: { value: torn } },
        transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
        vertexShader: /* glsl */`
          attribute vec3 aAlong; attribute vec2 aAt; uniform float uReach, uWide, uSeed, uSize, uTorn, uTime; varying vec2 vAt; varying float vNear; ${NOISE}
          void main() {
            vAt = aAt; float u = aAt.x / uReach; vec3 p = position; vNear = smoothstep(1.4, 4.5, distance(p, cameraPosition));
            if (uTorn > 0.0 && u > 0.0) { p.y += (noise(vec2(aAt.x * 1.1 - uTime * 7.0, uSeed)) - 0.5) * 0.35 * u; p.xz += (noise(vec2(aAt.x * 1.3 - uTime * 6.0, uSeed + 9.0)) - 0.5) * 0.3 * u; }
            vec3 side = normalize(cross(aAlong, cameraPosition - p));
            float w = uWide * (uTorn > 0.0 ? uSize : 1.0 - u);
            vec4 v = viewMatrix * vec4(p + side * aAt.y * w, 1.0); gl_Position = projectionMatrix * v; if (u > 1.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: /* glsl */`
          uniform float uReach, uWide, uSeed, uSize, uHot, uTorn, uFlow, uTail; varying vec2 vAt; varying float vNear; ${NOISE} ${HEAT}
          void main() {
            float u = vAt.x / uReach; if (u > 1.0) discard;
            if (uTorn == 0.0) { if (u < 0.0) discard; float a = max(0.0, 1.0 - vAt.y * vAt.y) * vNear * pow(1.0 - u, 1.6) * smoothstep(0.45, 0.2, u) * uTail; gl_FragColor = vec4(hot(0.7 - u * 0.9) * a * 1.3 * uHot, 1.0); return; }
            float l = max(vAt.x, 0.0), shape = vAt.x < 0.0 ? sqrt(max(0.0, 1.0 - pow(vAt.x / (0.42 * uSize), 2.0))) : pow(max(0.0, 1.0 - l / uReach), 0.75);
            float q = abs(vAt.y) / max(shape * 0.62, 0.02);
            // Long strands, streaming back.
            float strand = fbm(vec2(l * 0.8 - uFlow * 0.55, vAt.y * 5.5 + uSeed)), fine = noise(vec2(l * 2.2 - uFlow * 1.6, vAt.y * 15.0 + uSeed * 3.0));
            float tear = uTorn * smoothstep(0.0, 0.75, u), a = 1.0 - q - ((1.0 - strand) * 1.15 - 0.3 + (fine - 0.5) * 0.5) * tear * 1.5;
            a = smoothstep(0.0, 0.32, a) * smoothstep(1.0, 0.72, u);
            float h = clamp((1.0 - q * 0.55) * (1.0 - u * 0.85) + (strand - 0.5) * 0.25, 0.0, 1.0) * uHot;
            gl_FragColor = vec4(hot(h) * a * mix(0.7, 3.4, h * h) * uTail, 1.0);
          }`,
      }))
      mesh.frustumCulled = false; mesh.renderOrder = 3; this.root.add(mesh)
    }
  }
  /** Forgets where it has been. */
  clear() { this.points.length = 0 }
  /** `heat` is 0 to 1, and `size` shrinks it to a spark. */
  update(at: Vector3, moved: number, heat: number, size: number) {
    const u = this.uniforms; u.uFlow.value += moved; u.uSize.value = size * (0.72 + heat * 0.34); u.uHot.value = 0.3 + 0.7 * Math.min(1, heat * 1.6); u.uTail.value = Math.min(1, size)
    this.head.position.copy(at); this.head.visible = size > 0.01
    const last = this.points[0]
    if (!last || last.distanceTo(at) >= GAP) { this.points.unshift(at.clone()); this.points.length = Math.min(this.points.length, POINTS - 2) }
    const { points } = this, position = this.tail.attributes.position as BufferAttribute, way = this.tail.attributes.aAlong as BufferAttribute, where = this.tail.attributes.aAt as BufferAttribute
    along.copy(at).sub(points[Math.min(3, points.length - 1)]!); if (along.lengthSq() < 1e-6) along.set(0, 1, 0); along.normalize()
    let length = -0.45, before = at
    for (let i = 0; i < POINTS; i++) {
      // The first point is just ahead of the head, to round off the front.
      const p = i === 0 ? FRONT.copy(at).addScaledVector(along, 0.45) : i === 1 ? at : points[Math.min(i - 2, points.length - 1)]!
      if (i === 1) length = 0; else if (i > 1) length += p.distanceTo(before)
      const q = i < 2 ? points[0]! : points[Math.min(i - 1, points.length - 1)]!; WAY.copy(before).sub(q); if (WAY.lengthSq() < 1e-7) WAY.copy(along); WAY.normalize()
      before = p
      const reach = i - 2 >= points.length ? 99 : length
      for (const k of [0, 1]) { position.setXYZ(i * 2 + k, p.x, p.y, p.z); way.setXYZ(i * 2 + k, WAY.x, WAY.y, WAY.z); where.setXY(i * 2 + k, reach, k * 2 - 1) }
    }
    position.needsUpdate = way.needsUpdate = where.needsUpdate = true
  }
}
const FRONT = new Vector3(), WAY = new Vector3()

/** The whole way you came, as a line of light over the trees. Only for the look back at the end. */
export class Wake {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>
  readonly points: Vector3[] = []
  constructor() {
    this.mesh = new Mesh(new BufferGeometry(), new ShaderMaterial({
      uniforms: { uTime: shared.uTime, uShow: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      vertexShader: 'attribute vec3 aAlong; attribute vec2 aAt; varying vec2 vAt; void main() { vAt = aAt; vec3 side = normalize(cross(aAlong, cameraPosition - position)); gl_Position = projectionMatrix * viewMatrix * vec4(position + side * aAt.y * (0.45 + distance(position, cameraPosition) * 0.0022), 1.0); }',
      fragmentShader: `varying vec2 vAt; uniform float uTime, uShow; ${NOISE} ${HEAT} void main() { float a = max(0.0, 1.0 - vAt.y * vAt.y), n = noise(vec2(vAt.x * 0.12 + uTime * 0.6, 2.0)); gl_FragColor = vec4(hot(0.5 + n * 0.45) * a * (0.5 + n) * 2.6 * uShow * smoothstep(1150.0, 600.0, vAt.x) * smoothstep(0.0, 14.0, vAt.x), 1.0); }`,
    }))
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 2
  }
  /** `way` is from the newest to the oldest. */
  build(way: Vector3[]) {
    const n = way.length, position = new Float32Array(n * 6), along = new Float32Array(n * 6), at = new Float32Array(n * 4), index: number[] = []
    this.points.splice(0, Infinity, ...way)
    let far = 0
    way.forEach((p, i) => {
      const a = way[Math.max(0, i - 1)]!, b = way[Math.min(n - 1, i + 1)]!; far += p.distanceTo(a); WAY.copy(a).sub(b).normalize()
      for (const k of [0, 1]) { position.set([p.x, p.y, p.z], i * 6 + k * 3); along.set([WAY.x, WAY.y, WAY.z], i * 6 + k * 3); at.set([far, k * 2 - 1], i * 4 + k * 2) }
      if (i + 1 < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    })
    const g = this.mesh.geometry
    g.setAttribute('position', new BufferAttribute(position, 3)); g.setAttribute('aAlong', new BufferAttribute(along, 3)); g.setAttribute('aAt', new BufferAttribute(at, 2)); g.setIndex(index)
  }
  show(amount: number) { this.mesh.visible = amount > 0; this.mesh.material.uniforms.uShow!.value = amount }
}

/** The flames of up to four camp fires. */
export class Flames {
  readonly mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>
  private at: InstancedBufferAttribute
  constructor() {
    const g = new PlaneGeometry(1, 1, 1, 6).translate(0, 0.5, 0), seeds = new Float32Array(16)
    this.at = new InstancedBufferAttribute(new Float32Array(16 * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute
    for (let i = 0; i < 16; i++) seeds[i] = i * 3.7
    g.setAttribute('aFire', this.at); g.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 1))
    this.mesh = new InstancedMesh(g, new ShaderMaterial({
      uniforms: { uTime: shared.uTime }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      vertexShader: /* glsl */`
        attribute vec4 aFire; attribute float aSeed; varying vec2 vUv; varying float vSeed, vStrong; uniform float uTime; ${NOISE}
        void main() { vUv = uv; vSeed = aSeed; vStrong = min(aFire.w, 1.0); float k = fract(aSeed * 0.37), tall = mix(1.1, 1.9, k) * mix(0.35, 1.0, vStrong) * (aFire.w > 0.0 ? max(1.0, aFire.w) : 0.0), wide = mix(1.25, 0.8, k) * mix(0.6, 1.0, vStrong) * max(1.0, aFire.w * 0.8);
          vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
          vec3 p = aFire.xyz + right * (position.x * wide + (k - 0.5) * 0.35 + (noise(vec2(uTime * 2.2 - uv.y * 1.4, aSeed)) - 0.5) * 0.7 * uv.y) + vec3(0.0, uv.y * tall, 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying float vSeed, vStrong; uniform float uTime; ${NOISE} ${HEAT}
        void main() { float y = vUv.y, x = abs(vUv.x - 0.5) * 2.0, n = fbm(vec2(vUv.x * 3.2 + vSeed, y * 1.7 - uTime * 1.9)), f = noise(vec2(vUv.x * 7.0 + vSeed, y * 3.0 - uTime * 3.4));
          float a = (1.0 - x / max(0.05, 0.85 * pow(1.0 - y, 0.7) * smoothstep(-0.25, 0.22, y))) + (n - 0.62) * 2.0 * (0.25 + y) + (f - 0.5) * 0.5; a = smoothstep(0.0, 0.45, a) * smoothstep(0.0, 0.08, y);
          float h = clamp(a * (1.05 - y * 0.85) + n * 0.15, 0.0, 1.0); gl_FragColor = vec4(hot(h) * a * mix(0.6, 2.6, h) * vStrong * 0.8, 1.0); }`,
    }), 16)
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2
  }
  /** Each fire is a place and a strength: 1 is a good blaze, and more is a bonfire. */
  set(fires: { x: number; y: number; z: number; strength: number }[]) {
    this.mesh.count = 0
    for (const f of fires.slice(0, 4)) for (let k = 0; k < 4; k++) if (f.strength > 0) this.at.setXYZW(this.mesh.count++, f.x, f.y, f.z, f.strength)
    this.at.needsUpdate = true
  }
}
