// T Krobot, built from measurements of stickers/happy.png (a symmetrical front view) and
// skinned to the skeleton in rig.mjs. Coordinates are sticker pixels; see shapes.mjs.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GROUND, SCALE, Loft, diamond, disc, ellipsoid, hose, hull, smooth, tab, v } from './shapes.mjs'
import { CHAIN, DIGITS, LENS, PALM, ROOT, Rig, SIDES, SPLAY, armCurve, digitEnds, digitJoints, legCurve } from './rig.mjs'
import { FACES, faceGeometry } from './face.mjs'

const LINE = 6.5 // the sticker's black line weight
const THIN = 2.5 // on black parts the fill already reads as the line, so it only separates them

// A low specular level keeps the black as black as the sticker instead of greying under light.
const lit = (name, color, roughness, specularIntensity) =>
  new THREE.MeshPhysicalMaterial({ name, color, roughness, specularIntensity, metalness: 0 })
const flat = (name, color, extra) => new THREE.MeshBasicMaterial({ name, color, ...extra })
const MATERIALS = {
  black: lit('Body black', '#17151a', 0.55, 0.18),
  grey: lit('Limb grey', '#e1e1e1', 0.85, 0.3),
  white: flat('Glasses white', '#fdfdfd'),
  red: flat('Diamond red', '#ff0000'),
  shine: flat('Head shine', '#8f8d92'),
  ink: flat('Ink', '#000000'),
}

/** Collects coloured solids and their bone weights. */
class Parts {
  constructor(rig) {
    this.boneIndex = new Map([...rig.bones.keys()].map((name, i) => [name, i]))
    this.fills = Object.fromEntries(Object.keys(MATERIALS).map((k) => [k, []]))
    this.lines = []
    this.solids = [] // what a 3D print is made of
  }

  /** `bind` is a bone name, or (position, t) => [[bone, weight], ...]. */
  add(geometry, colour, bind, { line = 0, print = true } = {}) {
    const g = geometry.clone()
    const count = g.attributes.position.count
    const [indices, weights] = [new Uint16Array(count * 4), new Float32Array(count * 4)]
    const p = new THREE.Vector3()
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(g.attributes.position, i)
      const list = typeof bind === 'string' ? [[bind, 1]] : bind(p, geometry.userData.t?.[i])
      // glTF wants each bone listed once, no zero weights, and a total of one.
      const total = new Map()
      for (const [bone, w] of list) if (w > 1e-4) total.set(bone, (total.get(bone) ?? 0) + w)
      const sum = [...total.values()].reduce((a, b) => a + b)
      ;[...total].forEach(([bone, w], k) => {
        indices[i * 4 + k] = this.boneIndex.get(bone)
        weights[i * 4 + k] = w / sum
      })
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4))
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4))
    this.fills[colour].push(g)
    if (line) this.lines.push(hull(g, line))
    if (print) this.solids.push({ geometry, colour })
  }
}

/** Quadratic B-spline weights over three neighbouring bones, so a chain bends as one smooth hose. */
const alongChain = (name, n) => (_, t) => {
  const i = Math.min(Math.floor(t * n), n - 1)
  const f = t * n - i
  const bone = (k) => `${name}_${THREE.MathUtils.clamp(k, 0, n - 1) + 1}`
  return [[bone(i - 1), (1 - f) ** 2 / 2], [bone(i), 0.5 + f * (1 - f)], [bone(i + 1), f ** 2 / 2]]
}

const torso = (p) => {
  const w = THREE.MathUtils.smoothstep(p.y, GROUND - 720, GROUND - 500)
  return [['chest', w], ['body', 1 - w]]
}

function addTorso(parts) {
  const loft = new Loft(
    [
      [0, 386], [70, 389], [106, 399], [126, 412], [137, 424], [150, 448], [162, 472], [171, 496],
      [178, 520], [184, 544], [190, 568], [195, 592], [198, 620], [199.5, 650], [199, 680],
      [196.5, 704], [192, 726], [185, 748], [173, 772], [152, 796], [126, 812], [90, 826],
      [45, 834], [0, 836],
    ],
    0.8,
    2.5,
    THIN,
  )
  parts.add(loft.geometry(), 'black', torso, { line: THIN })
  parts.add(diamond(loft, 56, 102, 4, 1.09), 'ink', torso, { print: false })
  parts.add(diamond(loft, 49.5, 94, 7), 'red', torso)

  // The sticker's thin shine separating head and torso: front and back arcs that dip in the
  // middle and taper to nothing at the shoulders.
  for (const facing of [1, -1]) {
    const points = Array.from({ length: 25 }, (_, i) => {
      const a = Math.PI * (0.14 + (0.72 * i) / 24)
      const y = GROUND - 415 - 9 * Math.sin(a)
      const [c, d] = [Math.cos(a), Math.sin(a)]
      const r = (loft.halfWidth(y) + 1) / (Math.abs(c) ** loft.n + d ** loft.n) ** (1 / loft.n)
      return new THREE.Vector3(facing * r * c, y, facing * r * d * loft.depth)
    })
    const taper = (t) => 3 * Math.max(0.05, Math.sin(Math.PI * t)) ** 0.6
    parts.add(hose(new THREE.CatmullRomCurve3(points), taper, 60, 8), 'shine', torso, { print: false })
  }
}

/** Lens space (+Z out of the glass) to world: lenses lean with the face and wrap slightly. */
export const lensMatrix = (s) =>
  new THREE.Matrix4()
    .makeRotationFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(-6), s * THREE.MathUtils.degToRad(5), 0))
    .setPosition(v(s * LENS[0], LENS[1], LENS[2]))

function addHead(parts) {
  const loft = new Loft(
    [
      [0, 91], [60, 92], [112, 98], [139, 111], [152, 124], [160, 136], [169, 160], [176, 184],
      [184, 220], [189, 250], [193, 285], [195.5, 316], [195.5, 340], [192, 364], [185.5, 376],
      [175.5, 388], [157, 400], [128, 407], [70, 412], [0, 414],
    ],
    0.86,
    3.2,
    THIN,
  )
  parts.add(loft.geometry(), 'black', 'head', { line: THIN })

  for (const [side, s] of SIDES) {
    // The glasses keep their locked round shape and overhang the head.
    const add = (profile, colour, options) =>
      parts.add(disc(profile).applyMatrix4(lensMatrix(s)), colour, `lens_${side}`, options)
    add(
      [[0, -12], [79, -12], [82, -11], [84, -8], [84, 5], [83, 8], [81, 9], [79, 8.4], [78.6, 6], [78.6, 0], [0, 0]],
      'white',
      { line: LINE },
    )
    add([[0, -2], [79, -2], [79, 4], [0, 4]], 'ink', { print: false })
    add([[0, -2], [73, -2], [73, 6], [71, 7.5], [50, 9], [25, 10], [0, 10.3]], 'white')

    // Light grey nubs seen beside the glasses when the head is drawn square-on.
    const nub = new THREE.CapsuleGeometry(20, 50, 12, 32).rotateX(Math.PI / 2).scale(0.65, 1, 1)
    parts.add(smooth(nub.translate(s * 185, GROUND - 253, 100)), 'grey', 'head', { line: LINE })
  }
  const bridge = new THREE.QuadraticBezierCurve3(v(-26, 250, 169), v(0, 240, 175), v(26, 250, 169))
  parts.add(hose(bridge, 7.5, 14, 16), 'white', 'head', { line: LINE })
}

function addArm(parts, side, s) {
  parts.add(hose(armCurve(s), 30.5), 'grey', alongChain(`arm_${side}`, CHAIN.arm), { line: LINE })
  const axes = [[61 - THIN, 0, 0], [0, 61 - THIN, 0], [0, 0, 49]].map((a) => new THREE.Vector3(...a))
  parts.add(ellipsoid(v(s * PALM[0], PALM[1], PALM[2]), axes), 'black', `hand_${side}`, { line: THIN })
  for (const [name, [, , width]] of Object.entries(DIGITS)) {
    const [a, b] = digitEnds(name, s)
    const length = a.distanceTo(b)
    const root = name === 'thumb' ? 0 : ROOT
    const joints = digitJoints(name, length)
    // Each vertex follows the joint behind it, handing over smoothly as it passes the next one.
    const bend = (_, t) => {
      const d = t * (length + root) - root
      const passed = joints.map(([, at], i) => (i ? THREE.MathUtils.smoothstep(d, at - 9, at + 9) : 1))
      return joints.map(([joint], i) => [`${joint}_${side}`, passed[i] - (passed[i + 1] ?? 0)])
    }
    const start = a.clone().addScaledVector(b.clone().sub(a).normalize(), -root)
    parts.add(tab(start, b, width), 'grey', bend, { line: LINE })
  }
}

function addLeg(parts, side, s) {
  // Most stickers draw the legs slimmer than happy.png does, so this follows the majority.
  parts.add(hose(legCurve(s), 31.5, 30), 'grey', alongChain(`leg_${side}`, CHAIN.leg), { line: LINE })

  // An ellipsoid splayed outwards and pitched 15.5 degrees toe-down projects to the
  // tilted oval drawn in the front view.
  const yaw = THREE.MathUtils.degToRad(SPLAY)
  const pitch = THREE.MathUtils.degToRad(15.5)
  const forward = new THREE.Vector3(s * Math.sin(yaw), 0, Math.cos(yaw))
  const along = forward.clone().multiplyScalar(Math.cos(pitch)).setY(-Math.sin(pitch))
  const across = new THREE.Vector3(Math.cos(yaw), 0, -s * Math.sin(yaw))
  const up = along.clone().cross(across)
  const centre = v(s * 148, 1078, 46)
  const g = ellipsoid(centre, [
    across.multiplyScalar(87 - THIN),
    up.multiplyScalar(80 - THIN),
    along.multiplyScalar(165 - THIN),
  ])
  // Fill the underside of the heel, then settle the lowest part into a flat sole so it stands.
  const { position } = g.attributes
  const p = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).sub(centre)
    const d = p.dot(forward)
    const heel = (Math.sqrt(d * d + 900) - d) / 2
    const under = THREE.MathUtils.smoothstep(-(p.y + d * Math.tan(pitch)), 0, 60)
    const y = position.getY(i) - heel * 0.2 * under - THIN
    position.setY(i, THIN + (y + Math.sqrt(y * y + 30)) / 2)
  }
  g.computeVertexNormals()
  parts.add(g, 'black', `foot_${side}`, { line: THIN })
}

function collect() {
  const rig = new Rig()
  const parts = new Parts(rig)
  addTorso(parts)
  addHead(parts)
  for (const [side, s] of SIDES) {
    addArm(parts, side, s)
    addLeg(parts, side, s)
  }
  return { rig, parts }
}

/** Closed solids in the neutral pose, for printing. */
export const buildSolids = () => collect().parts.solids

/** The skinned character: { scene, rig, bones, face }. */
export function buildRobot() {
  const { rig, parts } = collect()
  const scene = new THREE.Group()
  scene.name = 'TKrobot'

  const bones = {}
  const rest = rig.solve({ bind: true })
  for (const [name, { parent }] of rig.bones) {
    const bone = new THREE.Bone()
    bone.name = name
    bone.position.copy(rest[name].p).multiplyScalar(SCALE)
    bone.quaternion.copy(rest[name].q)
    ;(parent ? bones[parent] : scene).add(bone)
    bones[name] = bone
  }
  scene.updateMatrixWorld(true)
  const skeleton = new THREE.Skeleton(Object.values(bones))

  const skin = (name, geometry, material) => {
    geometry.scale(SCALE, SCALE, SCALE)
    const mesh = new THREE.SkinnedMesh(geometry, material)
    mesh.name = name
    scene.add(mesh)
    mesh.bind(skeleton, new THREE.Matrix4())
    return mesh
  }
  const colours = Object.keys(MATERIALS)
  skin(
    'robot',
    mergeGeometries(colours.map((c) => mergeGeometries(parts.fills[c])), true),
    colours.map((c) => MATERIALS[c]),
  )
  skin('outline', mergeGeometries(parts.lines), flat('Outline', '#000000'))
  const face = skin(
    'face',
    faceGeometry(lensMatrix, (name) => parts.boneIndex.get(name), SCALE),
    flat('Face marks', '#ffffff', { vertexColors: true, side: THREE.DoubleSide }),
  )
  face.morphTargetDictionary = Object.fromEntries(FACES.map((name, i) => [name, i]))
  face.morphTargetInfluences = FACES.map(() => 0)
  return { scene, rig, bones, face }
}
