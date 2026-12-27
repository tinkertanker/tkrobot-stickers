// Poses measured from the stickers of the same name.
//
//   root / body   { move: [right, up, forward], turn }   root carries the whole figure; feet and
//                                                        hands stay on their targets when body moves
//   chest / head  turn = [nod down, turn to viewer's right, tilt anticlockwise], degrees
//   armL / armR   hand: palm centre; pole: where the arm bulges; point: finger direction;
//                 thumb: thumb side; shape: a hand from rig.mjs; length: hose squash or stretch
//                 shoulder: offset of the arm's hidden start; sharp: how tight the elbow is, and
//                 elbow: how far along the arm it sits, 0.5 being halfway
//   legL / legR   ankle: ankle position; pole: where the knee bulges; foot: [heading, toes down,
//                 tilt anticlockwise], applied in that order, with heading 0 facing the viewer
//   size          { body, head, hand, or one hand as hand_L }: how large those parts are drawn, 1 being the neutral pose
//   face          expression weights; lens: [width, height] of the glasses
//
// L and R are the robot's own sides, so R is on the viewer's left. Positions are sticker
// pixels: x from the centre line, y down from the top of the sheet with the ground at 1157, z towards
// the viewer. The numbers were fitted to each sticker's silhouette. An arm that isn't mentioned hangs
// relaxed, as in the neutral pose.
import { FACES } from './face.mjs'

const TAU = Math.PI * 2
const wave = (t, turns = 1, phase = 0) => Math.sin(TAU * (t * turns + phase))
const clone = (pose) => structuredClone(pose)

/** Blend two poses with the same shape. Non-numeric values come from the first. */
function mix(a, b, w) {
  if (typeof a === 'number') return a + ((b ?? a) - a) * w
  if (Array.isArray(a)) return a.map((x, i) => mix(x, b?.[i], w))
  if (a && typeof a === 'object') return Object.fromEntries(Object.keys(a).map((k) => [k, mix(a[k], b?.[k], w)]))
  return a
}

const nudge = (list, i, by) => {
  list[i] += by
}

/** Weight settling and rising: every pose keeps this going so it never freezes. */
function breathe(pose, t, amount = 1) {
  pose.body = { move: [0, 0, 0], turn: [0, 0, 0], ...pose.body }
  pose.head ??= [0, 0, 0]
  nudge(pose.body.move, 1, -3.5 * amount * (1 - Math.cos(TAU * t)))
  nudge(pose.head, 0, 1.6 * amount * wave(t, 1, 0))
  return pose
}

/** A quick squash of the glasses: the character's blink. */
function blink(pose, t, at) {
  const d = Math.abs(t - at) / 0.035
  if (d < 1) pose.lens = [1.04, 0.12 + 0.88 * d]
  return pose
}

function define(name, duration, view, pose, motion = (p) => p) {
  return { name, duration, view, at: (t) => motion(breathe(clone(pose), t), t) }
}
const FRONT = { azimuth: 0, elevation: 2 }

const idle = define('idle', 4, FRONT, {}, (p, t) => {
  p.head[1] += 5 * wave(t)
  return blink(p, t, 0.6)
})

const happy = define('happy', 2, FRONT, { face: { happy: 1 } }, (p, t) => {
  p.head[2] += 5 * wave(t)
  p.body.turn[2] += 1.5 * wave(t)
  return p
})

const greetings = define(
  'greetings', 1.6, FRONT,
  {
    size: { body: 1.06, hand_R: 1.15, head: 0.96 },
    body: { move: [18, -30, 0] },
    head: [0, 2, -4],
    armR: { hand: [-356, 390, 40], pole: [-0.35, -1, 0], point: [-0.08, 0.48, 0], thumb: [1, 0, 0], shoulder: [-14, 12, 0], length: 0.95 },
    armL: { hand: [268, 768, 30], pole: [1, -0.1, -0.2], point: [0.1, -0.75, 0], thumb: [-1, 0, 0], length: 1.05 },
  },
  (p, t) => {
    const swing = wave(t, 2)
    p.armR.point[0] += 0.16 * swing
    p.armR.hand[0] += 20 * swing
    p.head[2] += 2 * wave(t)
    return p
  },
)

const thumbsup = define(
  'thumbsup', 2, FRONT,
  {
    size: { body: 1.03, hand_R: 1.15, head: 0.96 },
    body: { move: [6, -24, 0] },
    head: [0, 3, -3],
    armR: { hand: [-291, 324, 50], pole: [-0.58, -1, 0], point: [-1, 0, 0], thumb: [0, 1, 0], shape: 'thumb', shoulder: [-6, 10, 0], length: 0.88 },
    armL: { hand: [276, 760, 30], pole: [1.11, 0.1, -0.2], point: [-0.08, -0.92, 0], thumb: [-1, 0, 0], length: 1.01 },
  },
  (p, t) => {
    const pump = Math.max(0, wave(t, 2)) * (t < 0.5 ? 1 : 0)
    p.armR.hand[1] -= 22 * pump
    p.head[0] += 7 * pump
    return p
  },
)

const thumbsdown = define(
  'thumbsdown', 2.4, FRONT,
  {
    lens: [0.93, 0.55],
    size: { body: 1.03, hand_R: 1.15, head: 0.96 },
    body: { move: [12, -12, 0] },
    head: [12, -4, 2],
    armR: { hand: [-313, 546, 30], pole: [-0.2, 1, -0.2], point: [-1, 0.03, 0], thumb: [0, -1, 0], shape: 'thumb', shoulder: [-6, -8, 0], length: 0.8 },
    armL: { hand: [268, 755, 30], pole: [1, 0.1, -0.2], point: [0.15, -1, 0], thumb: [-1, 0, 0], length: 1.03 },
  },
  (p, t) => {
    p.armR.hand[1] += 16 * Math.max(0, wave(t, 2)) * (t < 0.5 ? 1 : 0)
    p.head[2] += 3 * wave(t)
    return p
  },
)

const handsOnHips = define(
  'hands-on-hips', 2.8, FRONT,
  {
    size: { body: 1.04, hand: 1.15, head: 0.96 },
    body: { move: [0, 12, 0] },
    head: [-2, 2, -2],
    armR: { hand: [-222, 619, 92], pole: [-1, 0.07, -0.35], point: [0.9, -0.12, 0.05], thumb: [0, 1, 0], shape: 'hip', length: 1.06, sharp: 0.45 },
    armL: { hand: [218, 608, 92], pole: [0.66, 0.15, -0.35], point: [-1.1, -0.32, 0.05], thumb: [0, 1, 0], shape: 'hip', length: 1.06, sharp: 0.45 },
    legR: { ankle: [-150, 1050, -6], pole: [-1, 0, 0.3] },
    legL: { ankle: [150, 1050, -6], pole: [1, 0, 0.3] },
  },
  (p, t) => {
    p.head[1] += 8 * wave(t)
    return p
  },
)

const shrug = define(
  'shrug', 2.2, FRONT,
  {
    size: { body: 1.03, hand: 1.15, head: 0.96 },
    body: { move: [2, -12, 0] },
    head: [3, 2, -7],
    armR: { hand: [-399, 492, 20], pole: [0.1, -1, 0], point: [-0.35, 0.94, 0], thumb: [1, 0.3, 0], shoulder: [-28, 10, 0], length: 1.05, sharp: 0.8, elbow: 0.56 },
    armL: { hand: [399, 492, 20], pole: [-0.1, -1, 0], point: [0.35, 0.99, 0], thumb: [-1, 0.3, 0], shoulder: [28, 10, 0], length: 1.05, sharp: 0.8, elbow: 0.56 },
  },
  (p, t) => {
    const lift = (1 - Math.cos(TAU * t)) / 2
    for (const side of ['armR', 'armL']) p[side].hand[1] += 34 * lift
    p.head[2] += 12 * lift
    return p
  },
)

const gasp = define(
  'gasp', 1.4, FRONT,
  {
    lens: [1.15, 1.15],
    size: { body: 1.06 },
    body: { move: [0, -24, 0] },
    head: [-5, 0, 0],
    armR: { hand: [-177, 418, 222], pole: [-0.85, -1, 0], point: [0.5, 0.85, 0], thumb: [1, 0, 0], length: 1.5, sharp: 0.35 },
    armL: { hand: [175, 416, 222], pole: [0.85, -1, 0], point: [-0.47, 0.85, 0], thumb: [-1, 0, 0], length: 1.5, sharp: 0.35 },
  },
  (p, t) => {
    const shake = 3 * wave(t, 6)
    p.head[2] += 0.5 * shake
    p.armR.hand[0] += shake
    p.armL.hand[0] += shake
    p.lens = p.lens.map((x) => x + 0.03 * wave(t, 2))
    return p
  },
)

const yay = define(
  'yay', 1.2, FRONT,
  {
    face: { happy: 1 },
    size: { body: 0.96, hand: 1.15, head: 0.96 },
    body: { move: [0, -30, 0] },
    head: [-4, 0, 0],
    armR: { hand: [-325, 280, 20], pole: [-0.7, -1, 0], point: [0.2, 1.03, 0], thumb: [1, 0, 0], shoulder: [-23, -65, 10], length: 0.92 },
    armL: { hand: [331, 288, 20], pole: [0.7, -1, 0], point: [-0.2, 0.98, 0], thumb: [-1, 0, 0], shoulder: [20, -65, 10], length: 0.93 },
  },
  (p, t) => {
    const swing = wave(t)
    p.body.turn[2] += 4 * swing
    p.head[2] -= 6 * swing
    for (const [side, s] of [['armR', -1], ['armL', 1]]) {
      p[side].hand[0] += 22 * swing
      p[side].hand[1] += 18 * swing * s
    }
    return p
  },
)

const leap = {
  face: { happy: 1 },
  size: { body: 0.99, hand: 1.15 },
  root: { move: [0, 0, 0], scale: [1, 1, 1] },
  body: { move: [12, -24, 0], turn: [0, 0, 3] },
  head: [0, -3, 1],
  armR: { hand: [-425, 317, 30], pole: [-0.5, -1, 0], point: [-0.13, 1, 0], thumb: [1, 0, 0], shoulder: [-30, -43, 10], length: 0.95 },
  armL: { hand: [346, 232, 30], pole: [0.6, -1, 0], point: [-0.1, 0.75, 0], thumb: [-1, 0, 0], shoulder: [26, -43, 10], length: 0.95 },
  legR: { ankle: [-198, 995, 60], pole: [-1, 1, 0.2], foot: [-47, 0, -38], length: 1.32 },
  legL: { ankle: [171, 936, 60], pole: [1, 0.8, 0.2], foot: [60, 4, -42], length: 1.3 },
}
const crouch = {
  ...clone(leap),
  root: { move: [0, 0, 0], scale: [1.05, 0.94, 1.05] },
  body: { move: [0, -55, 0], turn: [8, 0, 0] },
  head: [-6, 0, 0],
  armR: { ...clone(leap.armR), hand: [-345, 610, 40], pole: [-0.5, 1, 0], point: [-0.8, -0.5, 0], thumb: [-0.5, 0.85, 0], shoulder: [-14, -72, 0], length: 0.72 },
  armL: { ...clone(leap.armL), hand: [345, 610, 40], pole: [0.5, 1, 0], point: [0.8, -0.5, 0], thumb: [0.5, 0.85, 0], shoulder: [14, -72, 0], length: 0.72 },
  legR: { ankle: [-130, 1050, -6], pole: [-1, 0.2, 0.6], foot: [-36, 0, 0], length: 1 },
  legL: { ankle: [130, 1050, -6], pole: [1, 0.2, 0.6], foot: [36, 0, 0], length: 1 },
}
const jumping = {
  name: 'jumping-for-joy',
  duration: 1,
  view: FRONT,
  at(t) {
    // The sticker is the top of the jump; the landing is half a loop later.
    const height = Math.cos(TAU * t)
    const w = ease(0.6, -0.95, height)
    const p = mix(leap, crouch, w)
    // Elbows hang below raised arms and lift above lowered ones. Between the two the arms
    // straighten and the bend passes behind, so it never snaps across.
    const passing = 4 * w * (1 - w)
    for (const arm of [p.armL, p.armR]) {
      arm.pole[2] -= passing
      arm.length -= 0.14 * passing
    }
    p.root.move = [0, 62 * Math.max(0, height) ** 0.7, 0]
    return p
  },
}
function ease(from, to, x) {
  const w = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return w * w * (3 - 2 * w)
}

const strideA = {
  size: { body: 1.03 },
  body: { move: [-12, -24, 0], turn: [6, -32, 3] },
  chest: [0, 0, 0],
  head: [-1, 16, -2],
  armR: { hand: [-319, 598, 130], pole: [-0.15, -1, -0.4], point: [-0.91, 0.68, 0.1], thumb: [0.6, 0.7, 0], length: 1.05 },
  armL: { hand: [313, 670, 40], pole: [0.7, 1, 0], point: [-0.6, -1.15, 0], thumb: [-1, 0, 0], shoulder: [20, -11, 20], length: 0.94 },
  legR: { ankle: [-194, 1012, 70], pole: [-1, 0.8, 0.2], foot: [-58, 0, -34], length: 1.17 },
  legL: { ankle: [261, 948, -70], pole: [0.2, -1, 0.3], foot: [-75, 16, 96], length: 1.12 },
}
const strideB = {
  ...clone(strideA),
  body: { move: [0, 0, 0], turn: [6, -52, 0] },
  head: [-4, 26, 0],
  armR: { ...clone(strideA.armR), hand: [-120, 760, -120], point: [0.5, -0.85, 0], thumb: [-0.6, -0.4, 0.6] },
  armL: { ...clone(strideA.armL), hand: [-95, 640, 285], pole: [1, -0.8, 1], point: [-0.7, 0.7, 0], thumb: [0.6, 0.7, 0] },
  legR: { ankle: [235, 950, -60], pole: [0.2, -1, 0.3], foot: [-80, 0, 88], length: 1.12 },
  legL: { ankle: [-150, 985, 110], pole: [-1, 0.8, 0.2], foot: [-80, 0, -34], length: 1.2 },
}
const running = {
  name: 'running-left',
  duration: 0.8,
  view: FRONT,
  at(t) {
    const w = (1 - Math.cos(TAU * t)) / 2
    const p = mix(strideA, strideB, w)
    // Mid-stride, the leg swinging forwards lifts clear and the body drops onto the other.
    const pass = Math.sin(TAU * t)
    p.legL.ankle[1] -= 85 * Math.max(0, pass)
    p.legR.ankle[1] -= 85 * Math.max(0, -pass)
    // Hands swing round the outside of the turned body instead of through it.
    const out = 135 * Math.abs(pass)
    p.armR.hand = p.armR.hand.map((x, i) => x + [-0.73, 0, -0.68][i] * out)
    p.armL.hand = p.armL.hand.map((x, i) => x + [0.73, 0, 0.68][i] * out)
    p.root = { move: [0, 56 - 30 * Math.abs(pass), 0] }
    return p
  },
}

const SEATED = -321 // how far the body drops to sit on the ground
const depressed = define(
  'depressed', 4, { azimuth: 0, elevation: 24, height: 0.4 },
  {
    face: { sad: 1 },
    root: { move: [0, 9, 0] },
    size: { body: 1.03, head: 0.96 },
    body: { move: [6, -321, -60], turn: [-4, -20, 3] },
    chest: [8, 0, 0],
    head: [2, 3, 3],
    armR: { hand: [-215, 958, 95], pole: [-1.07, 0.3, 0.2], point: [0.3, -0.9, 0.4], thumb: [1, 0, 0], shoulder: [0, 12, 0], length: 0.95 },
    armL: { hand: [165, 914, 150], pole: [1, 0.2, 0], point: [0.25, -0.9, 0.4], thumb: [-1, 0, 0], shoulder: [3, 36, 0], length: 0.85 },
    legR: { ankle: [-279, 1050, 200], pole: [0, 1, 0], foot: [4, -64, 16], length: 1.05 },
    legL: { ankle: [-46, 1050, 288], pole: [0, 1, 0], foot: [0, -82, 0], length: 1.05 },
  },
  (p, t) => {
    const sigh = (1 - Math.cos(TAU * t)) / 2
    p.chest[0] += 5 * sigh
    p.head[0] += 6 * sigh
    return p
  },
)

const ded = define(
  'ded', 3, { azimuth: 0, elevation: 30, height: 0.4 },
  {
    face: { ded: 1 },
    root: { move: [0, 66, 0] },
    size: { body: 1.03, hand: 1.15, head: 0.96 },
    body: { move: [-6, -321, -60], turn: [-51, 0, 0] },
    chest: [3, 0, 0],
    head: [25, 0, 0],
    armR: { hand: [-398, 820, -1], pole: [0.46, 1, 0], point: [-0.72, -0.13, 0], thumb: [0, 1, 0], shoulder: [9, -24, 0], length: 0.85 },
    armL: { hand: [394, 822, -6], pole: [-0.6, 1, 0], point: [0.97, -0.13, 0], thumb: [0, 1, 0], shoulder: [-24, -18, 0], length: 0.85 },
    legR: { ankle: [-252, 1050, 330], pole: [0, 1, 0], foot: [12, -90, 26], length: 1.05 },
    legL: { ankle: [240, 1050, 330], pole: [0, 1, 0], foot: [-6, -91, -24], length: 1.05 },
  },
  (p, t) => {
    p.head[2] += 5 * wave(t)
    p.head[0] += 3 * wave(t, 1, 0.25) - 3
    return p
  },
)

const intenseglare = define(
  'intenseglare', 3, FRONT,
  {
    face: { glare: 1 },
    size: { body: 1.04, head: 0.96 },
    body: { move: [0, -12, 0] },
    head: [4, 4, 0],
    armR: { hand: [-266, 748, 75], pole: [-0.62, 0.1, -0.2], point: [0.08, -1, 0], thumb: [1, 0, 0], length: 1.01 },
    armL: { hand: [264, 758, 75], pole: [1, -0.05, -0.2], point: [-0.1, -1.35, 0], thumb: [-1, 0, 0], length: 1.04 },
  },
  (p, t) => {
    p.head[0] += 5 * (1 - Math.cos(TAU * t)) / 2
    p.chest = [3 * (1 - Math.cos(TAU * t)) / 2, 0, 0]
    return p
  },
)

const pointRight = define(
  'point-right', 1.8, FRONT,
  {
    size: { body: 1.03 },
    body: { move: [-9, -24, 0] },
    head: [0, 4, 5],
    armR: { hand: [-223, 720, 75], pole: [-0.4, -0.05, -0.1], point: [0.4, -1.3, 0], thumb: [1, 0, 0], length: 1.05, sharp: 0.2 },
    armL: { hand: [410, 439, 60], pole: [0, 1, 0], point: [0.93, 0.06, 0], thumb: [0, 1, 0], shape: 'point', shoulder: [9, -27, 20], length: 0.7 },
  },
  (p, t) => {
    const jab = Math.max(0, wave(t, 2)) * (t < 0.5 ? 1 : 0)
    p.armL.hand[0] += 26 * jab
    p.body.turn[1] += 5 * jab
    return p
  },
)

const facepalm = define(
  'facepalm', 3, FRONT,
  {
    size: { body: 1.04, head: 0.96 },
    body: { move: [2, -12, 0] },
    head: [7, -2, 0],
    armR: { hand: [-146, 335, 232], pole: [-1, -1, 0], point: [0.55, 0.85, 0], thumb: [1, 0, 0], length: 1.28, sharp: 0.35 },
    armL: { hand: [264, 767, 75], pole: [1.6, 0.4, -0.2], point: [-0.1, -1, 0], thumb: [-1, 0, 0], length: 1.07 },
  },
  (p, t) => {
    const shake = 7 * wave(t, 2) * Math.sin(Math.PI * t)
    p.head[1] += shake
    p.armR.hand[0] += 2.6 * shake
    return p
  },
)

const snooze = define(
  'snooze', 3.6, { azimuth: 0, elevation: 24, height: 0.4 },
  {
    face: { snooze: 1 },
    root: { move: [0, 14, 0] },
    size: { body: 1.02, head: 0.96 },
    body: { move: [45, -321, -60], turn: [-14, 19, 0] },
    head: [3, -11, 7],
    armR: { hand: [-258, 1050, 60], pole: [-1, 0.2, 0], point: [0.65, -0.35, 0.8], thumb: [1, 0, 0], shoulder: [-36, 6, 0], length: 0.9 },
    armL: { hand: [243, 955, 10], pole: [1, 0.2, 0.5], point: [0.32, -0.9, 0.2], thumb: [-1, 0, 0], shoulder: [0, -6, 0], length: 0.9 },
    legR: { ankle: [64, 1050, 316], pole: [0, 1, 0], foot: [0, -66, -28], length: 1.05 },
    legL: { ankle: [316, 1050, 228], pole: [0, 1, 0], foot: [-8, -74, -26], length: 1.05 },
  },
  (p, t) => {
    p.head[0] += 7 * (1 - Math.cos(TAU * t)) / 2
    // The battery symbol pulses as it charges.
    p.face.snooze = 1 - 0.14 * (1 - Math.cos(TAU * 2 * t)) / 2
    return p
  },
)

export const POSES = [
  idle, happy, greetings, thumbsup, thumbsdown, handsOnHips, shrug, gasp, yay, jumping, running,
  depressed, ded, intenseglare, pointRight, facepalm, snooze,
]

/** Expressions the viewer can put on any pose. */
export const EXPRESSIONS = {
  Plain: {},
  Happy: { face: { happy: 1 } },
  Sad: { face: { sad: 1 } },
  Glaring: { face: { glare: 1 } },
  Suspicious: { face: { sus: 1 } },
  'Knocked out': { face: { ded: 1 } },
  Charging: { face: { snooze: 1 } },
  Shocked: { lens: [1.12, 1.12] },
  Unimpressed: { lens: [0.96, 0.55] },
}

export const faceWeights = (face = {}) => FACES.map((name) => face[name] ?? 0)
