import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, IcosahedronGeometry, Matrix4, Quaternion, Vector3 } from 'three'

export type Colour = number | Color
export interface Place { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number }
/** Lighter (above 1) or darker (below 1). */
export const shade = (colour: Colour, by: number) => new Color(colour).multiplyScalar(by)
/** Anything brighter than 1 gives off its own light. */
export const lit = (colour: Colour, by = 2.5) => new Color(colour).multiplyScalar(by).addScalar(1)

const at = new Vector3(), turn = new Quaternion(), angles = new Euler(), size = new Vector3(), one = new Matrix4(), tint = new Color()
const BOX = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), BLOB = new IcosahedronGeometry(1, 1)

/** Collects flat-shaded, coloured shapes into one geometry. Sizes are in metres and `y` is the bottom of a shape. From Tiny Tarmac 2. */
export class Batch {
  private pos: number[] = []
  private col: number[] = []
  add(source: BufferGeometry, colour: Colour, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 }: Place = {}) {
    const p = (source.index ? source.toNonIndexed() : source).attributes.position!.array, { r, g, b } = tint.set(colour)
    one.compose(at.set(x, y, z), turn.setFromEuler(angles.set(rx, ry, rz, 'YXZ')), size.set(sx, sy, sz))
    for (let i = 0; i < p.length; i += 3) { at.set(p[i]!, p[i + 1]!, p[i + 2]!).applyMatrix4(one); this.pos.push(at.x, at.y, at.z); this.col.push(r, g, b) }
    return this
  }
  box(colour: Colour, w: number, h: number, d: number, place: Place = {}) { return this.add(BOX, colour, { ...place, sx: w, sy: h, sz: d }) }
  cylinder(colour: Colour, r: number, h: number, place: Place = {}, sides = 8, top = r) { return this.add(new CylinderGeometry(top, r, h, sides).translate(0, h / 2, 0), colour, place) }
  /** A log lying along x, centred, with pale ends. */
  log(colour: Colour, r: number, long: number, place: Place = {}, sides = 8, end: Colour = 0xb98a57) {
    return this.add(new CylinderGeometry(r, r, long, sides, 1, true).rotateZ(Math.PI / 2), colour, place).add(new CylinderGeometry(r * 0.99, r * 0.99, long * 1.002, sides).rotateZ(Math.PI / 2), end, { ...place, sy: (place.sy ?? 1) * 0.985, sz: (place.sz ?? 1) * 0.985 })
  }
  blob(colour: Colour, r: number, place: Place = {}) { return this.add(BLOB, colour, { ...place, sx: r * (place.sx ?? 1), sy: r * (place.sy ?? 1), sz: r * (place.sz ?? 1) }) }
  /** Loose triangles, as [x, y, z] corners. */
  faces(colour: Colour, corners: number[], place: Place = {}) {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(corners), 3))
    return this.add(g, colour, place)
  }
  /** A pitched roof with its ridge along x: `w` long, `d` deep, `h` high. */
  gable(colour: Colour, end: Colour, w: number, h: number, d: number, place: Place = {}) {
    const x = w / 2, z = d / 2
    return this.faces(colour, [-x, 0, z, x, 0, z, x, h, 0, -x, 0, z, x, h, 0, -x, h, 0, x, 0, -z, -x, 0, -z, -x, h, 0, x, 0, -z, -x, h, 0, x, h, 0], place)
      .faces(end, [x, 0, z, x, 0, -z, x, h, 0, -x, 0, -z, -x, 0, z, -x, h, 0], place)
  }
  geometry() {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.pos.length / 3 * 2), 2))
    g.computeVertexNormals() // nothing is shared between faces, so these are flat
    return g
  }
}
