import { AdditiveBlending, BufferAttribute, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector3 } from 'three'
import { LIGHT, NOISE, shared } from './Light.ts'
import { HEAT } from './Fire.ts'

const between = (a: number, b: number) => a + Math.random() * (b - a)
/** A strip from 0 to 1, in as many pieces as it takes to bend. */
const strip = (pieces: number) => {
  const g = new InstancedBufferGeometry(), at: number[] = [], index: number[] = []
  for (let i = 0; i <= pieces; i++) { at.push(-1, i / pieces, 0, 1, i / pieces, 0); if (i < pieces) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) }
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3)); g.setIndex(index)
  return g
}

/** Embers: short strokes along their own path. The shader works out where each one is from where and when it was born, so they're free once they've left. */
export class Sparks {
  readonly root = new Group()
  private born: InstancedBufferAttribute
  private way: InstancedBufferAttribute
  private kind: InstancedBufferAttribute
  private next = 0
  private changed = 0
  readonly most: number
  private mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>

  constructor(most: number) {
    this.most = most
    const g = strip(4), make = () => new InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute
    g.instanceCount = most
    g.setAttribute('aBorn', this.born = make()); g.setAttribute('aWay', this.way = make()); g.setAttribute('aKind', this.kind = make())
    this.kind.array.fill(0)
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: { uTime: shared.uTime, uAspect: { value: 1 }, uWind: { value: 0.5 } }, side: DoubleSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec4 aBorn, aWay, aKind; uniform float uTime, uAspect, uWind; varying float vAge, vHot, vNear; varying vec2 vAt; ${NOISE}
        vec3 at(float t) {
          // It slows in the air, rises a little on its own heat, and drifts with the wind.
          float drag = (1.0 - exp(-1.9 * t)) / 1.9, r = aKind.w; vec3 p = aBorn.xyz + aWay.xyz * drag;
          p.x += uWind * t * (0.5 + r) * 0.7; p.y += aKind.z * t * t * 0.5;
          p += vec3(sin(t * 3.1 + r * 40.0), sin(t * 4.3 + r * 70.0) * 0.6, cos(t * 2.7 + r * 90.0)) * 0.16 * min(t, 1.5);
          p.y = max(p.y, aKind.y); return p;
        }
        void main() {
          float t = uTime - aBorn.w, life = aWay.w; vAge = t / max(life, 0.001); vAt = position.xy; vHot = aKind.x;
          if (t < 0.0 || vAge >= 1.0 || life <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          // As long an exposure as a camera would need in this light.
          float shutter = 0.075 + 0.075 * aKind.w, u = t - shutter * (1.0 - position.y); vec3 foot = at(max(0.0, u - 0.012)), head = at(max(0.0, u) + 0.012);
          if (distance(at(t), at(max(0.0, t - shutter))) < 0.05) { foot = at(t) + vec3(-0.012, 0.0, 0.0); head = foot + vec3(0.024, 0.0, 0.0); foot.y += position.y * 0.02; head.y += position.y * 0.02; }
          vec4 a = projectionMatrix * viewMatrix * vec4(foot, 1.0), b = projectionMatrix * viewMatrix * vec4(head, 1.0), p = (a + b) * 0.5;
          vNear = smoothstep(0.9, 3.4, p.w); if (a.w < 0.3 || b.w < 0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec2 along = (b.xy / b.w - a.xy / a.w) * vec2(uAspect, 1.0); along = length(along) > 1e-6 ? normalize(along) : vec2(0.0, 1.0);
          float wide = max(0.0068 * projectionMatrix[1][1] * (0.6 + aKind.w * 0.8), 0.0017 * p.w) * (0.35 + 0.65 * sin(3.14159 * min(1.0, 0.12 + position.y * 0.8)));
          p.xy += vec2(-along.y / uAspect, along.x) * position.x * wide; gl_Position = p;
        }`,
      fragmentShader: `varying float vAge, vHot, vNear; varying vec2 vAt; ${HEAT}
        void main() { float h = clamp(vHot * (1.05 - vAge * 1.05), 0.0, 1.0), a = max(0.0, 1.0 - vAt.x * vAt.x) * smoothstep(0.0, 0.35, vAt.y) * smoothstep(1.0, 0.85, vAt.y) * smoothstep(1.0, 0.75, vAge) * vNear; gl_FragColor = vec4(hot(h * 0.92) * a * mix(0.9, 4.2, h), 1.0); }`,
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4
    this.root.add(this.mesh)
  }
  set aspect(v: number) { this.mesh.material.uniforms.uAspect!.value = v }

  /** One ember. `rise` is how much it lifts, and `floor` is where it lands. */
  spark(at: Vector3, vx: number, vy: number, vz: number, life: number, rise: number, floor: number, hot = 1) {
    const i = this.next; this.next = (i + 1) % this.most; this.changed++
    this.born.setXYZW(i, at.x, at.y, at.z, shared.uTime.value); this.way.setXYZW(i, vx, vy, vz, life); this.kind.setXYZW(i, hot, floor + 0.03, rise, Math.random())
  }
  /** A burst in every direction. */
  burst(at: Vector3, count: number, speed: number, floor: number, up = 0) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * 6.283, z = between(-0.6, 1), r = Math.sqrt(1 - z * z), v = speed * between(0.3, 1)
      this.spark(at, Math.cos(a) * r * v, z * v + up, Math.sin(a) * r * v, between(0.8, 2.6), between(-2.4, 0.5), floor, between(0.7, 1.1))
    }
  }
  /** Sends the new ones to the graphics card. Call it once a frame. */
  flush() {
    if (!this.changed) return
    const n = Math.min(this.changed, this.most), from = (this.next - n + this.most) % this.most
    for (const a of [this.born, this.way, this.kind]) {
      a.clearUpdateRanges()
      if (from + n <= this.most) a.addUpdateRange(from * 4, n * 4); else { a.addUpdateRange(from * 4, (this.most - from) * 4); a.addUpdateRange(0, (from + n - this.most) * 4) }
      a.needsUpdate = true
    }
    this.changed = 0
  }
  clear() { this.way.array.fill(0); this.changed = this.most }
}

/** Falling snow, in a box that moves with the camera. */
export class Flakes {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  constructor(most: number) {
    const g = strip(1), seed = new Float32Array(most * 4)
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random()
    g.instanceCount = most; g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 4))
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: { ...shared }, transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        attribute vec4 aSeed; uniform float uTime; varying vec3 vP; varying vec2 vAt;
        void main() { vec3 size = vec3(26.0, 13.0, 34.0), p = aSeed.xyz * size; p.y -= uTime * (0.7 + aSeed.w * 0.7); p.x += sin(uTime * (0.6 + aSeed.w) + aSeed.z * 50.0) * 0.6;
          vec3 corner = cameraPosition - vec3(13.0, 5.0, 26.0); p = mod(p - corner, size) + corner; vP = p; vAt = position.xy * vec2(1.0, 2.0) - vec2(0.0, 1.0);
          vec4 v = viewMatrix * vec4(p, 1.0); v.xy += vAt * (0.014 + 0.02 * aSeed.w) * smoothstep(1.5, 6.0, -v.z); /* up close they'd look like moons */ gl_Position = projectionMatrix * v; }`,
      fragmentShader: /* glsl */`varying vec3 vP; varying vec2 vAt; ${NOISE} ${LIGHT}
        void main() { float a = smoothstep(1.0, 0.3, length(vAt)) * uSnow; if (a < 0.02) discard; gl_FragColor = vec4(lighting(vP, normalize(uFire - vP), 0.0) * 0.8 + 0.01, a); }`,
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1
  }
}
