// The skeleton, and a solver that turns a readable pose into bone transforms.
//
// Limbs are rubber hoses in the stickers: no elbows or knees, just smooth curves. Each one is
// a chain of short bones, and the solver bends the whole chain into an arc that ends on a target.
import * as THREE from 'three'
import { v } from './shapes.mjs'

export const SIDES = [['L', 1], ['R', -1]] // the robot's own left is the viewer's right
const Z = new THREE.Vector3(0, 0, 1)
const Y = new THREE.Vector3(0, 1, 0)
const rad = THREE.MathUtils.degToRad
/** Rounding can leave a unit quaternion's parts a hair over 1, which glTF rejects. */
const exact = (q) => q.set(...q.normalize().toArray().map((x) => THREE.MathUtils.clamp(x, -1, 1)))
const curve = (points, s) => new THREE.CatmullRomCurve3(points.map(([x, y, z]) => v(s * x, y, z)))

export const PALM = [259.5, 741, 18]
export const LENS = [102, 251, 166]
const ARM = [
  [84, 428, -40], [120, 443, -44], [152, 464, -44], [187, 505, -40], [212, 548, -32],
  [228, 583, -24], [235, 604, -19], [244.5, 640, -10], [251, 676, -2], [257, 715, 6], [259.5, 741, 12],
]
const LEG = [[99, 770, -10], [103, 844, -10], [106, 930, -10], [107, 1000, -10], [107, 1050, -6]]
export const armCurve = (s) => curve(ARM, s)
export const legCurve = (s) => curve(LEG, s)
export const SPLAY = 36 // degrees the feet turn out when standing
export const CHAIN = { arm: 8, leg: 6 }

// [base, tip, width] of every digit, measured from the relaxed hands in stickers/happy.png.
export const DIGITS = {
  thumb: [[222, 757], [181, 802], 34],
  finger_1: [[245, 790], [245.5, 861], 38],
  finger_2: [[290, 790], [308.5, 847], 38],
  finger_3: [[306, 760], [355, 791], 37],
}
// Fingers carry on inside the palm, so a fist has enough finger to wrap round its front.
export const ROOT = 55
/** Joints of a digit along its visible length: fingers bend twice, the thumb once. */
export const digitJoints = (name, length) =>
  name === 'thumb'
    ? [['thumb', 0], ['thumb_tip', length * 0.5]]
    : [[name, -ROOT / 2], [`${name}_mid`, 0], [`${name}_tip`, length * 0.4]]
export const digitEnds = (name, s) => DIGITS[name].slice(0, 2).map(([x, y]) => v(s * x, y, PALM[2]))

// Hand shapes. Per digit: [along the hand, towards the thumb, towards the viewer] for its base,
// its angle from the hand's direction towards the thumb, and its length. A curled finger instead
// leaves the palm at `across`, then wraps round to lie on the side of the palm we see.
const CURLED = (across) => ({ across })
const FIST = { out: 73, back: -4, front: 50, lap: 56 }
export const HANDS = {
  open: {},
  thumb: {
    thumb: { base: [-10, 44, 0], angle: 90, length: 1.25 },
    finger_1: CURLED(37), finger_2: CURLED(-5), finger_3: CURLED(-46),
  },
  hip: {
    thumb: { base: [10, 30, -30], angle: 30 },
    finger_1: CURLED(42), finger_2: CURLED(0), finger_3: CURLED(-42),
  },
  point: {
    thumb: { base: [4, 44, 0], angle: 90, length: 1.25 },
    finger_1: { base: [26, 32, 0], angle: 5, length: 1.45 },
    finger_2: CURLED(-8), finger_3: CURLED(-50),
  },
}

export class Rig {
  constructor() {
    this.bones = new Map() // name -> { parent, p, q } at rest, in world space
    this.add('root', null, v(0, 1157))
    this.add('body', 'root', v(0, 800))
    this.add('chest', 'body', v(0, 620))
    this.add('head', 'chest', v(0, 405))
    for (const [side, s] of SIDES) {
      this.add(`lens_${side}`, 'head', v(s * LENS[0], LENS[1], LENS[2]))
      this.chain(`arm_${side}`, 'chest', armCurve(s), CHAIN.arm)
      this.add(`hand_${side}`, `arm_${side}_${CHAIN.arm}`, v(s * PALM[0], PALM[1], PALM[2]), v(0, 1158).sub(v(0, 1157)))
      for (const name of Object.keys(DIGITS)) {
        const [a, b] = digitEnds(name, s)
        const along = b.clone().sub(a)
        const unit = along.clone().normalize()
        let parent = `hand_${side}`
        for (const [joint, d] of digitJoints(name, along.length())) {
          this.add(`${joint}_${side}`, parent, a.clone().addScaledVector(unit, d), along)
          parent = `${joint}_${side}`
        }
      }
      this.chain(`leg_${side}`, 'body', legCurve(s), CHAIN.leg)
      this.add(`foot_${side}`, `leg_${side}_${CHAIN.leg}`, legCurve(s).getPointAt(1))
    }
  }

  /** Bones point their local +Y along `along`. */
  add(name, parent, p, along = Y) {
    const q = new THREE.Quaternion().setFromUnitVectors(Y, along.clone().normalize())
    this.bones.set(name, { parent, p: p.clone(), q })
  }

  chain(name, parent, c, n) {
    for (let i = 0; i < n; i++) {
      const [a, b] = [c.getPointAt(i / n), c.getPointAt((i + 1) / n)]
      this.add(`${name}_${i + 1}`, i ? `${name}_${i}` : parent, a, b.sub(a))
    }
  }

  /** Pose in, { bone: { p, q, s } } local transforms out. See poses.mjs for the pose format; { bind: true } is the rest pose. */
  solve(pose) {
    const world = new Map()
    const rest = (name) => this.bones.get(name)
    // `turn` is the rotation away from rest; `p` the new joint position.
    const set = (name, p, turn, s) => world.set(name, { p, turn, q: turn.clone().multiply(rest(name).q), s })
    const carry = (name, from, turn = new THREE.Quaternion()) => {
      const parent = world.get(from)
      const p = rest(name).p.clone().sub(rest(from).p).multiplyScalar(size(from)).applyQuaternion(parent.turn).add(parent.p)
      set(name, p, parent.turn.clone().multiply(turn))
    }
    const euler = ([pitch, yaw, roll] = [0, 0, 0]) =>
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(pitch), rad(yaw), rad(roll), 'YXZ'))
    const px = ([x, y, z]) => v(x, y, z)
    const up = ([x, y, z = 0]) => new THREE.Vector3(x, y, z)

    // How large a part is drawn, whatever its parent's size. The stickers vary this a little.
    const size = (name) => {
      const part = name.startsWith('lens') ? 'head' : /^(hand|thumb|finger)/.test(name) ? 'hand' : name === 'chest' ? 'body' : name
      return pose.size?.[part + name.slice(-2)] ?? pose.size?.[part] ?? 1
    }

    // The root moves the finished figure, so targets below are solved without it.
    set('root', rest('root').p.clone(), new THREE.Quaternion())
    carry('body', 'root', euler(pose.body?.turn))
    world.get('body').p.add(up(pose.body?.move ?? [0, 0, 0]))
    carry('chest', 'body', euler(pose.chest))
    carry('head', 'chest', euler(pose.head))

    for (const [side, s] of SIDES) {
      carry(`lens_${side}`, 'head')
      world.get(`lens_${side}`).s = new THREE.Vector3(...(pose.lens ?? [1, 1]), 1)

      const arm = pose[`arm${side}`]
      const reach = this.limb(`arm_${side}`, 'chest', CHAIN.arm, arm && { ...arm, end: px(arm.hand) }, world, set, carry, up)
      const hand = `hand_${side}`
      if (arm) {
        // Hand frame: direction the fingers point, thumb side, and the face turned to the viewer.
        const point = up(arm.point).normalize()
        const thumb = up(arm.thumb)
        thumb.addScaledVector(point, -thumb.dot(point)).normalize()
        const face = point.clone().cross(thumb).multiplyScalar(-s)
        const to = new THREE.Matrix4().makeBasis(thumb.multiplyScalar(-s), point.multiplyScalar(-1), face)
        set(hand, reach, new THREE.Quaternion().setFromRotationMatrix(to))
      } else carry(hand, `arm_${side}_${CHAIN.arm}`)
      this.digits(side, s, HANDS[arm?.shape ?? 'open'], size(hand), world, set)

      if (pose.bind) {
        this.limb(`leg_${side}`, 'body', CHAIN.leg, null, world, set, carry, up)
        carry(`foot_${side}`, `leg_${side}_${CHAIN.leg}`)
        continue
      }
      const leg = pose[`leg${side}`] ?? {}
      const ankle = leg.ankle ? px(leg.ankle) : rest(`foot_${side}`).p.clone()
      const end = this.limb(`leg_${side}`, 'body', CHAIN.leg, { pole: [0, 0, 1], length: 0, ...leg, end: ankle }, world, set, carry, up)
      const [heading, down, tilt] = leg.foot ?? [s * SPLAY, 0, 0]
      set(`foot_${side}`, end, euler([down, 0, 0]).multiply(euler([0, heading - s * SPLAY, 0])).premultiply(euler([0, 0, tilt])))
    }

    const root = world.get('root')
    root.p.add(up(pose.root?.move ?? [0, 0, 0]))
    root.s = new THREE.Vector3(...(pose.root?.scale ?? [1, 1, 1]))
    const rootTurn = euler(pose.root?.turn)

    const local = {}
    for (const [name, { parent }] of this.bones) {
      const w = world.get(name)
      const above = parent && world.get(parent)
      const inverse = above ? above.q.clone().invert() : new THREE.Quaternion()
      const origin = parent === 'root' ? rest('root').p : (above?.p ?? new THREE.Vector3())
      local[name] = {
        p: w.p.clone().sub(origin).applyQuaternion(inverse).divideScalar(parent ? size(parent) : 1),
        q: exact(name === 'root' ? rootTurn : inverse.multiply(w.q)),
        s: (w.s ?? new THREE.Vector3(1, 1, 1)).multiplyScalar(parent ? size(name) / size(parent) : 1),
      }
    }
    return local
  }

  /** Bend a chain into an arc from its (carried) start to `end`, bulging towards `pole`. */
  limb(name, from, n, spec, world, set, carry, up) {
    const names = Array.from({ length: n }, (_, i) => `${name}_${i + 1}`)
    const tip = name.replace('arm', 'hand').replace('leg', 'foot')
    if (!spec) {
      names.forEach((b, i) => carry(b, i ? names[i - 1] : from))
      return null
    }
    const joints = [...names, tip].map((b) => this.bones.get(b).p)
    const dirs = names.map((_, i) => joints[i + 1].clone().sub(joints[i]))
    let lengths = dirs.map((d) => d.length())
    dirs.forEach((d) => d.normalize())

    carry(names[0], from)
    const start = world.get(names[0]).p
    if (spec.shoulder) start.add(up(spec.shoulder))
    const chord = spec.end.clone().sub(start)
    const distance = chord.length()
    const u = chord.divideScalar(distance)
    const pole = up(spec.pole)
    pole.addScaledVector(u, -pole.dot(u)).normalize()

    // Hoses may squash or stretch: by request (0 pulls the hose straight), or when the target is out of reach.
    const total = lengths.reduce((a, b) => a + b)
    const stretch = Math.max(spec.length ?? 1, (distance / total) * 1.002)
    lengths = lengths.map((l) => l * stretch)

    // How the bend is shared between joints: even for a hose, gathered at `elbow` when sharp.
    const elbow = (spec.elbow ?? 0.5) * n - 1
    const share = Array.from({ length: n - 1 }, (_, i) =>
      Math.exp(-((i - elbow) ** 2) * (spec.sharp ?? 0)),
    )
    const sum = share.reduce((a, b) => a + b)
    const shape = (bend) => {
      let angle = 0
      let [x, y] = [0, 0]
      const angles = lengths.map((l, i) => {
        if (i) angle -= (share[i - 1] / sum) * bend
        x += Math.cos(angle) * l
        y += Math.sin(angle) * l
        return angle
      })
      return { angles, reach: Math.hypot(x, y), lean: Math.atan2(y, x) }
    }
    let [lo, hi] = [0, Math.PI * 1.75]
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2
      if (shape(mid).reach > distance) lo = mid
      else hi = mid
    }
    const { angles, lean } = shape(lo)

    const at = start.clone()
    let turn = world.get(from).turn.clone()
    names.forEach((b, i) => {
      const a = angles[i] - lean
      const dir = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(pole, Math.sin(a))
      const now = dirs[i].clone().applyQuaternion(turn)
      turn = new THREE.Quaternion().setFromUnitVectors(now, dir).multiply(turn)
      set(b, at.clone(), turn)
      at.addScaledVector(dir, lengths[i])
    })
    return at
  }

  digits(side, s, shape, size, world, set) {
    const hand = world.get(`hand_${side}`)
    const palm = this.bones.get(`hand_${side}`).p
    // Which way the hand's own front faces. The stickers always draw a fist's fingers on the near side.
    const seen = Z.clone().applyQuaternion(hand.turn).z < 0 ? -1 : 1
    const place = (p) => p.clone().multiplyScalar(size).applyQuaternion(hand.turn).add(hand.p)
    for (const name of Object.keys(DIGITS)) {
      const spec = shape[name] ?? {}
      const [a, b] = digitEnds(name, s)
      const along = b.clone().sub(a)
      const length = along.length()
      const joints = digitJoints(name, length)
      const restAngle = Math.atan2(-s * along.x, -along.y)
      const angle = 'across' in spec ? 0 : spec.angle === undefined ? restAngle : rad(spec.angle)
      const turn = new THREE.Quaternion().setFromAxisAngle(Z, -s * (angle - restAngle))
      const dir = along.normalize().applyQuaternion(turn)
      const put = (joint, p, fold = 0, stretch) => {
        const bend = new THREE.Quaternion().setFromAxisAngle(dir.clone().cross(Z), fold)
        set(`${joint}_${side}`, place(p), hand.turn.clone().multiply(bend).multiply(turn), stretch)
      }
      if ('across' in spec) {
        const at = (out, z) => new THREE.Vector3(-s * spec.across, -out, z * seen)
        const { out, back, front, lap } = FIST
        const [root, mid, tip] = joints
        put(root[0], at(out + root[1], back))
        put(mid[0], at(out, back), (seen * Math.PI) / 2)
        put(tip[0], at(out, front), Math.PI, new THREE.Vector3(1, lap / (length - tip[1]), 1))
        continue
      }
      const base = spec.base
        ? new THREE.Vector3(-s * spec.base[1], -spec.base[0], spec.base[2])
        : a.clone().sub(palm)
      for (const [joint, d] of joints) put(joint, base.clone().addScaledVector(dir, d > 0 ? d * (spec.length ?? 1) : d))
    }
  }
}
