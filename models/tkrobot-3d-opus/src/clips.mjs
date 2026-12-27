// Bakes each pose and its motion into a glTF animation clip.
import * as THREE from 'three'
import { SCALE } from './shapes.mjs'
import { POSES, faceWeights } from './poses.mjs'

const FPS = 20

/** One key is enough for a channel that never changes. */
function track(Type, name, times, values, size) {
  const steady = values.every((x, i) => Math.abs(x - values[i % size]) < 1e-5)
  return steady ? new Type(name, [0], values.slice(0, size)) : new Type(name, times, values)
}

export function buildClips(rig, faceName) {
  // Bones that change size in any pose are keyed in every clip, so switching clips resets them.
  const sized = new Set()
  for (const { at } of POSES)
    for (const [bone, { s }] of Object.entries(rig.solve(at(0)))) if (Math.abs(s.x - 1) + Math.abs(s.y - 1) > 1e-6) sized.add(bone)
  return POSES.map(({ name, duration, at }) => {
    const frames = Math.round(duration * FPS)
    const times = Array.from({ length: frames + 1 }, (_, i) => (i / frames) * duration)
    const poses = times.map((_, i) => at((i % frames) / frames))
    const solved = poses.map((p) => rig.solve(p))
    const tracks = []
    for (const bone of rig.bones.keys()) {
      const p = solved.flatMap((s) => s[bone].p.clone().multiplyScalar(SCALE).toArray())
      const q = solved.flatMap((s, i) => {
        // Keep neighbouring keys in the same hemisphere so they blend the short way round.
        if (i && s[bone].q.dot(solved[i - 1][bone].q) < 0) s[bone].q.set(...s[bone].q.toArray().map((x) => -x))
        return s[bone].q.toArray()
      })
      tracks.push(track(THREE.VectorKeyframeTrack, `${bone}.position`, times, p, 3))
      tracks.push(track(THREE.QuaternionKeyframeTrack, `${bone}.quaternion`, times, q, 4))
      if (bone === 'root' || bone.startsWith('lens') || sized.has(bone))
        tracks.push(track(THREE.VectorKeyframeTrack, `${bone}.scale`, times, solved.flatMap((s) => s[bone].s.toArray()), 3))
    }
    const face = poses.flatMap((p) => faceWeights(p.face))
    tracks.push(track(THREE.NumberKeyframeTrack, `${faceName}.morphTargetInfluences`, times, face, face.length / times.length))
    return new THREE.AnimationClip(name, duration, tracks)
  })
}
