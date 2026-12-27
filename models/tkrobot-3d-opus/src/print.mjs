// Fuses the neutral pose and an oval base into watertight solids for 3D printing: Z up, millimetres.
import Module from 'manifold-3d'
import { buildSolids } from './model.mjs'
import { GROUND } from './shapes.mjs'

const HEIGHT = 120 // of the whole piece, base included
const BASE = { height: 4, chamfer: 0.8, margin: 9, sink: 1.2 } // the feet sit `sink` deep in the base
const RISE = BASE.height - BASE.sink
const SOLE = 5 // sticker pixels shaved off the soles so they are flat
const MM = (HEIGHT - RISE) / (GROUND - 91 - SOLE)

function toStl(manifold) {
  const { vertProperties: p, triVerts, numProp } = manifold.getMesh()
  const triangles = triVerts.length / 3
  const out = Buffer.alloc(84 + triangles * 50)
  out.writeUInt32LE(triangles, 80)
  for (let t = 0; t < triangles; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const i = triVerts[t * 3 + k] * numProp
      return [p[i], p[i + 1], p[i + 2]]
    })
    const [u, w] = [b, c].map((q) => q.map((x, i) => x - a[i]))
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    const length = Math.hypot(...n) || 1
    ;[...n.map((x) => x / length), ...a, ...b, ...c].forEach((x, i) => out.writeFloatLE(x, 84 + t * 50 + i * 4))
  }
  return out
}

/** { 'on-base': the single piece, and the same piece split into black, grey, white, red and base }. */
export async function buildPrints() {
  const wasm = await Module()
  wasm.setup()
  const { Manifold, Mesh } = wasm
  const solid = ({ geometry }) => {
    const { position } = geometry.attributes
    const vertProperties = new Float32Array(position.count * 3)
    for (let i = 0; i < position.count; i++)
      vertProperties.set([position.getX(i) * MM, -position.getZ(i) * MM, (position.getY(i) - SOLE) * MM + RISE], i * 3)
    return new Manifold(new Mesh({ numProp: 3, vertProperties, triVerts: Uint32Array.from(geometry.index.array) }))
  }
  const byColour = Object.groupBy(buildSolids(), (s) => s.colour)
  const parts = Object.fromEntries(
    Object.entries(byColour).map(([colour, solids]) => [colour, Manifold.union(solids.map(solid)).trimByPlane([0, 0, 1], RISE)]),
  )
  // Each part gives way to the ones before it, so they fit together exactly. The thin details
  // come first to keep their full thickness.
  let figure = null
  const split = {}
  for (const colour of ['red', 'white', 'black', 'grey']) {
    split[colour] = figure ? parts[colour].subtract(figure) : parts[colour]
    figure = figure ? figure.add(parts[colour]) : parts[colour]
  }

  // An oval big enough to hold both feet, with its top edge chamfered.
  const { min, max } = figure.trimByPlane([0, 0, -1], -(BASE.height + 1)).boundingBox()
  const [rx, ry] = [0, 1].map((i) => ((max[i] - min[i]) / 2) * 1.12 + BASE.margin)
  const oval = (inset, height) => Manifold.cylinder(height, 1, 1, 160).scale([rx - inset, ry - inset, 1])
  const slab = Manifold.hull([oval(0, BASE.height - BASE.chamfer), oval(BASE.chamfer, BASE.height)])
    .translate([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, 0])
  split.base = slab.subtract(figure)

  const whole = figure.add(slab)
  const all = { 'on-base': whole, ...split }
  for (const [name, m] of Object.entries(all))
    if (m.status() !== 'NoError' || m.isEmpty()) throw new Error(`${name} is not a printable solid: ${m.status()}`)
  if (whole.decompose().length !== 1) throw new Error('The figure is in more than one piece')
  return Object.fromEntries(Object.entries(all).map(([name, m]) => [name, toStl(m)]))
}
