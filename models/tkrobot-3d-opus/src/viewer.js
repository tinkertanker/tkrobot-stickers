import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import glb from '../tkrobot.glb'
import { EXPRESSIONS, POSES, faceWeights } from './poses.mjs'

const VIEWS = { front: 0, 'three-quarter': 38, side: 90, back: 180 }
const $ = (selector) => document.querySelector(selector)
const stickerUrl = (name) => require(`./stickers/${name}.webp`) // esbuild inlines every match

// #pose=greetings&view=front&still opens a given pose and view, frozen where it matches the sticker.
const params = new URLSearchParams(location.hash.slice(1))
const state = {
  pose: POSES.some((p) => p.name === params.get('pose')) ? params.get('pose') : 'idle',
  view: params.get('view') in VIEWS ? params.get('view') : null,
  face: params.get('face') in EXPRESSIONS ? params.get('face') : '',
  moving: !params.has('still') && !matchMedia('(prefers-reduced-motion: reduce)').matches,
}

const stage = $('#stage')
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
stage.append(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color('#f4f3ef')
const camera = new THREE.PerspectiveCamera(16, 1, 0.1, 40)
const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, 0.53, 0.02)
controls.enableDamping = true
controls.enablePan = false
controls.minDistance = 1.6
controls.maxDistance = 14
controls.maxPolarAngle = Math.PI * 0.55

// The key light rides with the camera so every side reads like the sticker: flat fills, soft sheen.
scene.add(new THREE.HemisphereLight('#ffffff', '#d8d8de', 2.1))
const key = new THREE.DirectionalLight('#ffffff', 1.5)
key.position.set(-1.6, 2.2, 1.6)
camera.add(key)
scene.add(camera)

function groundShadow() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 128)
  g.addColorStop(0, 'rgba(20,18,24,.38)')
  g.addColorStop(0.55, 'rgba(20,18,24,.16)')
  g.addColorStop(1, 'rgba(20,18,24,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 0.75),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  )
  m.rotation.x = -Math.PI / 2
  m.position.set(0, -0.002, 0.05)
  return m
}
const shadow = groundShadow()
scene.add(shadow)

// ---- camera ----------------------------------------------------------------

let flight = null

function distance() {
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  return Math.max(0.66 / half, 0.56 / (half * camera.aspect)) + 0.1
}

function place({ azimuth, polar, radius, height }) {
  controls.target.y = height
  camera.position.setFromSphericalCoords(radius, polar, azimuth).add(controls.target)
  camera.lookAt(controls.target)
}

function fly(azimuth, elevation, height, animate) {
  const to = {
    azimuth: THREE.MathUtils.degToRad(azimuth),
    polar: THREE.MathUtils.degToRad(90 - elevation),
    radius: distance(),
    height,
  }
  if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    flight = null
    place(to)
    controls.update()
    return
  }
  const from = { azimuth: controls.getAzimuthalAngle(), polar: controls.getPolarAngle(), radius: controls.getDistance(), height: controls.target.y }
  const turn = to.azimuth - from.azimuth
  to.azimuth = from.azimuth + Math.atan2(Math.sin(turn), Math.cos(turn))
  flight = { from, to, start: performance.now() }
}

function markView() {
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === state.view))
}

/** Point the camera at a named view, or at the angle the current sticker was drawn from. */
function look(view, animate = true) {
  state.view = view
  markView()
  const { azimuth, elevation, height = 0.53 } = POSES.find((p) => p.name === state.pose).view
  if (view && view !== 'front') fly(VIEWS[view], Math.max(elevation, view === 'three-quarter' ? 8 : 2), height, animate)
  else fly(azimuth, elevation, height, animate)
}

controls.addEventListener('start', () => {
  flight = null
  state.view = null
  markView()
})
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => look(b.dataset.view)))

function resize() {
  renderer.setSize(stage.clientWidth, stage.clientHeight)
  camera.aspect = stage.clientWidth / stage.clientHeight
  camera.updateProjectionMatrix()
}

// ---- robot -----------------------------------------------------------------

new GLTFLoader().parse(glb.buffer, '', ({ scene: robot, animations }) => {
  scene.add(robot)
  const face = robot.getObjectByName('face')
  const lenses = ['L', 'R'].map((side) => robot.getObjectByName(`lens_${side}`))
  const root = robot.getObjectByName('root')
  robot.traverse((o) => (o.frustumCulled = false)) // poses reach outside the rest bounds

  // Bones as lines with a dot at each joint, drawn over the robot.
  const skeleton = new THREE.SkeletonHelper(robot)
  skeleton.setColors(new THREE.Color('#ff8a00'), new THREE.Color('#ff8a00'))
  skeleton.visible = false
  scene.add(skeleton)
  const joints = skeleton.bones.map((bone) => {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.0075, 12, 8),
      new THREE.MeshBasicMaterial({ color: '#00b7ff', depthTest: false, transparent: true }),
    )
    dot.renderOrder = 2
    dot.visible = false
    bone.add(dot)
    return dot
  })

  const mixer = new THREE.AnimationMixer(robot)
  const actions = Object.fromEntries(animations.map((clip) => [clip.name, mixer.clipAction(clip)]))
  let current = null

  function pose(name, animate = true) {
    const next = actions[name]
    state.pose = name
    document.querySelectorAll('[data-pose]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.pose === name))
    const reference = $('#reference')
    reference.hidden = name === 'idle'
    if (name !== 'idle') {
      reference.querySelector('img').src = stickerUrl(name)
      reference.querySelector('span').textContent = name
    }
    if (next !== current) {
      next.reset().play()
      if (current && animate) next.crossFadeFrom(current, 0.35)
      else current?.stop()
      current = next
    }
  }

  // Pose buttons, each showing its sticker.
  const tray = $('#poses')
  for (const { name } of POSES) {
    const b = document.createElement('button')
    b.dataset.pose = name
    b.title = name
    if (name === 'idle') b.textContent = 'Idle'
    else {
      const img = new Image()
      img.src = stickerUrl(name)
      img.alt = name
      b.append(img)
    }
    b.addEventListener('click', () => {
      pose(name)
      look('front')
    })
    tray.append(b)
  }

  const select = $('#face')
  for (const name of Object.keys(EXPRESSIONS)) select.add(new Option(name, name))
  select.value = state.face
  select.addEventListener('change', () => (state.face = select.value))

  $('#outline').addEventListener('change', (e) => (robot.getObjectByName('outline').visible = e.target.checked))
  $('#bones').addEventListener('change', (e) => {
    skeleton.visible = e.target.checked
    joints.forEach((dot) => (dot.visible = e.target.checked))
  })
  const motion = $('#motion')
  motion.checked = state.moving
  motion.addEventListener('change', () => (state.moving = motion.checked))

  resize()
  pose(state.pose, false)
  look(state.view ?? (state.pose === 'idle' ? 'three-quarter' : 'front'), false)
  addEventListener('resize', () => {
    resize()
    if (state.view) look(state.view, false)
  })

  let last = performance.now()
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    // With motion off, hold the first frame: the one that matches the sticker.
    if (!state.moving) current.time = 0
    mixer.update(state.moving ? dt : current.getEffectiveWeight() < 1 ? dt : 0)
    if (state.face) {
      const { face: marks, lens = [1, 1] } = EXPRESSIONS[state.face]
      faceWeights(marks).forEach((w, i) => (face.morphTargetInfluences[i] = w))
      lenses.forEach((l) => l.scale.set(...lens, 1))
    }
    shadow.material.opacity = 1 - Math.min(0.6, Math.max(0, root.position.y - 0.03) * 5)

    if (flight) {
      const t = Math.min(1, Math.max(0, (now - flight.start) / 650))
      const e = 1 - (1 - t) ** 3
      const at = (k) => THREE.MathUtils.lerp(flight.from[k], flight.to[k], e)
      place({ azimuth: at('azimuth'), polar: at('polar'), radius: at('radius'), height: at('height') })
      if (t === 1) flight = null
    } else controls.update()
    renderer.render(scene, camera)
  })
  document.documentElement.dataset.ready = 'true'
})
