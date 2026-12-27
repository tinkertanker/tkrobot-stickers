// Closed, smooth-shaded solids. Everything here works in sticker pixels with y up.
import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

export const SCALE = 0.001 // sticker pixels to glTF units
export const GROUND = 1157 // the sticker row the feet stand on

/** Sticker offset from the centre line, sticker row (down) and depth, as a y-up vector. */
export const v = (x, y, z = 0) => new THREE.Vector3(x, GROUND - y, z)

/** Weld a geometry and give it smooth normals. */
export function smooth(geometry) {
  geometry.deleteAttribute('uv')
  geometry.deleteAttribute('normal')
  const welded = mergeVertices(geometry, 1e-3)
  const [index, kept] = [welded.index.array, []]
  for (let i = 0; i < index.length; i += 3) {
    const [x, y, z] = index.slice(i, i + 3)
    if (x !== y && y !== z && z !== x) kept.push(x, y, z)
  }
  welded.setIndex(kept)
  welded.computeVertexNormals()
  return welded
}

/** Inverted hull: the surface pushed out along its normals and turned inside out. */
export function hull(geometry, width) {
  const g = mergeVertices(geometry, 1e-3)
  const { position, normal } = g.attributes
  for (let i = 0; i < position.count; i++) {
    position.setXYZ(
      i,
      position.getX(i) + normal.getX(i) * width,
      position.getY(i) + normal.getY(i) * width,
      position.getZ(i) + normal.getZ(i) * width,
    )
    normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i))
  }
  const index = g.index.array
  for (let i = 0; i < index.length; i += 3) {
    const swap = index[i]
    index[i] = index[i + 1]
    index[i + 1] = swap
  }
  return g
}

/**
 * A softened box: a traced half-contour swept round a superellipse footprint, so the
 * front view is the traced contour and the side view is the same contour times `depth`.
 */
export class Loft {
  constructor(contour, depth, squareness, line) {
    this.depth = depth
    this.n = squareness
    const curve = new THREE.CatmullRomCurve3(
      contour.map(([x, y]) => v(x, y)),
      false,
      'centripetal',
    )
    const outer = curve.getSpacedPoints(72)
    // The traced contour includes the black line, so step inside it.
    this.rows = outer.map((p, i) => {
      const a = outer[Math.max(0, i - 1)]
      const b = outer[Math.min(outer.length - 1, i + 1)]
      const t = b.clone().sub(a).normalize()
      return { w: Math.max(0, p.x + t.y * line), y: p.y - t.x * line }
    })
    this.rows[0].w = 0
    this.rows.at(-1).w = 0
  }

  halfWidth(y) {
    for (let i = 1; i < this.rows.length; i++) {
      const [a, b] = [this.rows[i - 1], this.rows[i]]
      if (a.y >= y && b.y <= y) return a.w + ((b.w - a.w) * (a.y - y)) / (a.y - b.y || 1)
    }
    return 0
  }

  /** Depth of the front surface at x and world height y. */
  front(x, y) {
    const w = this.halfWidth(y)
    return w * this.depth * Math.max(0, 1 - Math.abs(x / w) ** this.n) ** (1 / this.n)
  }

  ring(w, y, segments = 96) {
    return Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2
      const [c, s] = [Math.cos(a), Math.sin(a)]
      const r = w / (Math.abs(c) ** this.n + Math.abs(s) ** this.n) ** (1 / this.n)
      return new THREE.Vector3(r * c, y, r * s * this.depth)
    })
  }

  geometry() {
    const seg = 96
    const last = this.rows.length - 1
    const points = [new THREE.Vector3(0, this.rows[0].y, 0)]
    for (let r = 1; r < last; r++) points.push(...this.ring(this.rows[r].w, this.rows[r].y, seg))
    points.push(new THREE.Vector3(0, this.rows[last].y, 0))
    const index = []
    const at = (r, i) => 1 + (r - 1) * seg + (i % seg)
    for (let i = 0; i < seg; i++) {
      index.push(0, at(1, i + 1), at(1, i))
      for (let r = 1; r < last - 1; r++) {
        index.push(at(r, i), at(r, i + 1), at(r + 1, i))
        index.push(at(r, i + 1), at(r + 1, i + 1), at(r + 1, i))
      }
      index.push(at(last - 1, i), at(last - 1, i + 1), points.length - 1)
    }
    const g = new THREE.BufferGeometry().setFromPoints(points)
    g.setIndex(index)
    g.computeVertexNormals()
    return g
  }
}

/** A closed diamond plate that follows the chest. */
export function diamond(body, halfW, halfH, lift, rounding = 1) {
  const N = 20
  const points = []
  const index = []
  const cy = GROUND - 570
  const at = (i, j) => i * (N + 1) + j
  for (let i = 0; i <= N; i++)
    for (let j = 0; j <= N; j++) {
      const [a, b] = [(i / N) * 2 - 1, (j / N) * 2 - 1]
      const [p, q] = [(a + b) / 2, (b - a) / 2]
      // A p-norm a little above 1 rounds the tips, like the sticker's stroke joins.
      const norm = (Math.abs(p) ** rounding + Math.abs(q) ** rounding) ** (1 / rounding)
      const round = norm ? (Math.abs(p) + Math.abs(q)) / norm : 1
      const x = p * round * halfW
      const y = cy + q * round * halfH
      points.push(new THREE.Vector3(x, y, body.front(x, y) + lift))
      if (i < N && j < N)
        index.push(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1))
    }
  // The same grid again as the back face, then walls between the two rims.
  const back = points.length
  // It is set deep into the chest so the red part is a solid inlay when printed.
  for (let i = 0; i < back; i++) points.push(points[i].clone().setZ(points[i].z - lift - 18))
  for (let i = 0, n = index.length; i < n; i += 3) index.push(back + index[i], back + index[i + 2], back + index[i + 1])
  const rim = []
  for (let k = 0; k < N; k++) rim.push(at(k, 0))
  for (let k = 0; k < N; k++) rim.push(at(N, k))
  for (let k = N; k > 0; k--) rim.push(at(k, N))
  for (let k = N; k > 0; k--) rim.push(at(0, k))
  rim.forEach((r, k) => {
    const n = rim[(k + 1) % rim.length]
    index.push(r, back + r, n, n, back + r, back + n)
  })
  const g = new THREE.BufferGeometry().setFromPoints(points)
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

export function ellipsoid(centre, basis) {
  const g = smooth(new THREE.SphereGeometry(1, 56, 40))
  g.applyMatrix4(new THREE.Matrix4().makeBasis(...basis).setPosition(centre))
  g.computeVertexNormals()
  return g
}

/** Solid of revolution facing +Z from [radius, z] pairs that start and end on the axis. */
export function disc(profile) {
  const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 64)
  return smooth(g.rotateX(Math.PI / 2))
}

/** Stitch equal-sized rings into a closed solid. `rows[i].t` is kept per vertex for skinning. */
function stitch(rows, start, end) {
  const seg = rows[0].ring.length
  const points = [start.p, ...rows.flatMap((r) => r.ring), end.p]
  const at = (r, i) => 1 + r * seg + (i % seg)
  const index = []
  for (let i = 0; i < seg; i++) {
    index.push(0, at(0, i + 1), at(0, i))
    for (let r = 0; r < rows.length - 1; r++) {
      index.push(at(r, i), at(r, i + 1), at(r + 1, i))
      index.push(at(r, i + 1), at(r + 1, i + 1), at(r + 1, i))
    }
    index.push(at(rows.length - 1, i), at(rows.length - 1, i + 1), points.length - 1)
  }
  const g = new THREE.BufferGeometry().setFromPoints(points)
  g.setIndex(index)
  g.computeVertexNormals()
  g.userData.t = [start.t, ...rows.flatMap((r) => r.ring.map(() => r.t)), end.t]
  return g
}

/** A capped hose. `radius` may vary with t, the 0..1 arc length along the curve. */
export function hose(curve, radius, rows = 40, segments = 24) {
  const { normals, binormals } = curve.computeFrenetFrames(rows)
  const radiusAt = typeof radius === 'function' ? radius : () => radius
  const rings = Array.from({ length: rows + 1 }, (_, r) => {
    const t = r / rows
    const centre = curve.getPointAt(t)
    const ring = Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2
      return centre
        .clone()
        .addScaledVector(normals[r], Math.cos(a) * radiusAt(t))
        .addScaledVector(binormals[r], Math.sin(a) * radiusAt(t))
    })
    return { ring, t }
  })
  return stitch(rings, { p: curve.getPointAt(0), t: 0 }, { p: curve.getPointAt(1), t: 1 })
}

/** A flat rectangular finger tab from a to b with slightly rounded edges, bendable along its length. */
export function tab(a, b, width, thickness = 25, r = 5.5) {
  const length = a.distanceTo(b)
  const along = b.clone().sub(a).normalize()
  const depth = new THREE.Vector3(0, 0, 1)
  const side = depth.clone().cross(along)
  const row = (d, inset) => {
    const [w, h, c] = [width / 2 - inset, thickness / 2 - inset, r - inset * 0.9]
    const ring = []
    for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]])
      for (let k = 0; k <= 4; k++) {
        const q = ((from + k / 4) * Math.PI) / 2
        ring.push(
          a.clone()
            .addScaledVector(along, d)
            .addScaledVector(side, sx * (w - c) + Math.cos(q) * c)
            .addScaledVector(depth, sy * (h - c) + Math.sin(q) * c),
        )
      }
    return { ring, t: d / length }
  }
  // Quarter-round end caps: distance from the end, and how far the section has shrunk there.
  const cap = [90, 60, 30, 0].map((deg) => {
    const q = (deg * Math.PI) / 180
    return [r * (1 - Math.sin(q)), r * (1 - Math.cos(q))]
  })
  const rows = cap.map(([d, inset]) => row(d, inset))
  for (let i = 1; i < 36; i++) rows.push(row(r + ((length - 2 * r) * i) / 36, 0))
  rows.push(...cap.reverse().map(([d, inset]) => row(length - d, inset)))
  return stitch(rows, { p: a.clone(), t: 0 }, { p: b.clone(), t: 1 })
}
