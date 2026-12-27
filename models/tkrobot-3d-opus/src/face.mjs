// T Krobot has no mouth and, by default, no pupils. Expression comes from marks inside the
// glasses. At rest every mark is collapsed to a point; each expression is a morph target.
import * as THREE from 'three'
import { SIDES } from './rig.mjs'

// Strokes in lens space: x grows towards the outer edge, y grows down, as in the stickers.
const quad = (a, b, c) => (t) =>
  [0, 1].map((k) => a[k] * (1 - t) ** 2 + 2 * b[k] * t * (1 - t) + c[k] * t ** 2)
const line = (a, b) => quad(a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b)
const arch = (t) => [-40 * Math.cos(Math.PI * t), 8 - 34 * Math.sin(Math.PI * t) ** 0.8]

const STROKES = {
  happy: [{ path: arch, width: 10 }], // happy, yay, jumping-for-joy
  sad: [{ path: quad([-32, 14], [2, 40], [42, 38]), width: 9 }], // depressed
  glare: [{ path: line([-33, 24], [33, -4]), width: 12 }], // intenseglare
  sus: [{ path: line([-52, 10], [56, -5]), width: 11 }], // sus
  ded: [{ path: line([-25, -25], [25, 25]), width: 11 }, { path: line([25, -25], [-25, 25]), width: 11 }], // ded
}
const BOLT = [[14, -56], [-32, 10], [-3, 7], [-14, 56], [34, -14], [5, -12]] // snooze
const BOLT_FACES = [0, 1, 2, 0, 2, 5, 5, 2, 3, 5, 3, 4]
export const FACES = [...Object.keys(STROKES), 'snooze']

const BODY = 16
const CAP = 4
const RIBBON = (BODY + 1 + 2 * CAP) * 2

/** A round-ended stroke as a fixed-size strip of vertex pairs. */
function ribbon(stroke) {
  if (!stroke) return Array(RIBBON).fill([0, 0])
  const { path, width } = stroke
  const out = []
  const cross = (t, beyond, half) => {
    const [a, b, p] = [path(Math.max(0, t - 0.01)), path(Math.min(1, t + 0.01)), path(t)]
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    const [dx, dy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
    for (const side of [1, -1])
      out.push([p[0] + dx * beyond - dy * half * side, p[1] + dy * beyond + dx * half * side])
  }
  const r = width / 2
  for (let i = CAP; i > 0; i--) cross(0, -r * Math.sin((i / CAP) * (Math.PI / 2)), r * Math.cos((i / CAP) * (Math.PI / 2)))
  for (let i = 0; i <= BODY; i++) cross(i / BODY, 0, r)
  for (let i = 1; i <= CAP; i++) cross(1, r * Math.sin((i / CAP) * (Math.PI / 2)), r * Math.cos((i / CAP) * (Math.PI / 2)))
  return out
}

export function faceGeometry(lensMatrix, boneIndex, scale) {
  const base = []
  const colours = []
  const bones = []
  const index = []
  const targets = FACES.map(() => [])
  const orange = new THREE.Color('#ffa400')

  for (const [side, s] of SIDES) {
    const matrix = lensMatrix(s)
    const place = ([x, y]) => new THREE.Vector3(s * x, -y, 12.5).applyMatrix4(matrix)
    const centre = place([0, 0])
    const push = (shapes, colour, faces) => {
      const start = base.length
      shapes[0].forEach((_, i) => {
        base.push(centre)
        colours.push(...colour)
        bones.push(boneIndex(`lens_${side}`), 0, 0, 0)
        FACES.forEach((_, f) => {
          const p = shapes[f][i]
          // Collapsed marks stay collapsed: no offset from the centre.
          targets[f].push(...(p[0] || p[1] ? place(p).sub(centre) : new THREE.Vector3()).toArray())
        })
      })
      index.push(...faces.map((i) => start + i))
    }
    const strip = []
    for (let i = 0; i < RIBBON - 2; i += 2) strip.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
    for (const k of [0, 1]) push(FACES.map((f) => ribbon(STROKES[f]?.[k])), [0, 0, 0], strip)
    // Lightning keeps its direction on both lenses, so undo the mirroring.
    push(
      FACES.map((f) => BOLT.map(([x, y]) => (f === 'snooze' ? [s * x, y] : [0, 0]))),
      orange.toArray(),
      BOLT_FACES,
    )
  }

  const g = new THREE.BufferGeometry().setFromPoints(base)
  g.setIndex(index)
  g.setAttribute('normal', new THREE.Float32BufferAttribute(base.flatMap(() => [0, 0, 1]), 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4))
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(base.flatMap(() => [1, 0, 0, 0]), 4))
  g.morphTargetsRelative = true
  g.morphAttributes.position = targets.map((t, i) => {
    const a = new THREE.Float32BufferAttribute(t.map((n) => n * scale), 3)
    a.name = FACES[i]
    return a
  })
  return g
}
