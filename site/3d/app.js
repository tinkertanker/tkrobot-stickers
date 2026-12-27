// The 3D page. tools/scripts/build_3d_page.mjs bundles this with three.js into dist/3d/app.js.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { EXPRESSIONS, POSES, faceWeights } from "../../models/tkrobot-3d-opus/src/poses.mjs";
import { plush } from "./plush.js";

const $ = (selector) => document.querySelector(selector);
const { lerp, degToRad } = THREE.MathUtils;

const POSE_NAMES = {
  idle: "Idle",
  greetings: "Greetings",
  thumbsup: "Thumbs up",
  thumbsdown: "Thumbs down",
  intenseglare: "Intense glare",
  facepalm: "Face palm",
};
const poseName = (slug) =>
  POSE_NAMES[slug] ?? slug.replaceAll("-", " ").replace(/^\w/, (letter) => letter.toUpperCase());

// "flat" is the outlined sticker look. The slider sets a toy's shine or a plushie's fluff, 0 to 100.
const FINISHES = {
  Sticker: { look: "flat" },
  Matte: { look: "toy", amount: 0 },
  Vinyl: { look: "toy", amount: 50 },
  Glossy: { look: "toy", amount: 100 },
  Plushie: { look: "plush", amount: 50 },
};
const SLIDERS = { toy: "Shine", plush: "Fluff" };
const BACKGROUNDS = {
  Yellow: "#f2b632",
  Coral: "#f2836b",
  Pink: "#f3a9c4",
  Blue: "#6fb1e4",
  Green: "#79bf94",
  Lilac: "#a99be0",
  Cream: "#f5f3ed",
};
// The model's own greys are tuned for flat light; these are for the studio lights.
const TOY_COLOURS = {
  "Body black": "#0b0a0d",
  "Limb grey": "#cfcfd2",
  "Glasses white": "#ffffff",
  "Diamond red": "#f00000",
};
const PICTURE = 1254; // the same size as the stickers

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const state = {
  pose: "greetings",
  finish: FINISHES.Vinyl,
  background: "Yellow",
  face: "",
  moving: !reducedMotion,
};

const stage = $("#stage");
const status = $("#status");
const notice = $("#notice");

/** Fill a group with one button per name, and return a function that marks the chosen one. */
function choices(container, names, choose, decorate = (button, name) => (button.textContent = name)) {
  const buttons = names.map((name) => {
    const button = document.createElement("button");
    button.type = "button";
    decorate(button, name);
    button.addEventListener("click", () => choose(name));
    container.append(button);
    return [name, button];
  });
  return (chosen) => buttons.forEach(([name, button]) => button.setAttribute("aria-pressed", name === chosen));
}

let noticeTimer;
function showNotice(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => (notice.hidden = true), 3600);
}

/** A photo studio for the shiny finishes to reflect: dim walls, one big overhead light, two strips. */
function studio(renderer) {
  const room = new THREE.Scene();
  const box = new THREE.BoxGeometry();
  const add = (size, position, brightness, side = THREE.FrontSide) => {
    const colour = new THREE.Color().setScalar(brightness);
    const mesh = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: colour, side }));
    mesh.scale.set(...size);
    mesh.position.set(...position);
    room.add(mesh);
  };
  add([12, 9, 12], [0, 2, 0], 0.32, THREE.BackSide);
  add([5, 0.1, 4], [0, 6, 1], 7);
  add([0.1, 4, 1.6], [-5, 2.4, 2.5], 7);
  add([0.1, 4, 1.2], [5, 2.4, 1], 4);
  add([3, 2.5, 0.1], [1, 2.5, -5.5], 3);
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(room, 0.02);
  generator.dispose();
  return texture;
}

function contactShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(128, 128, 10, 128, 128, 128);
  gradient.addColorStop(0, "rgba(20,18,24,.42)");
  gradient.addColorStop(0.55, "rgba(20,18,24,.17)");
  gradient.addColorStop(1, "rgba(20,18,24,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 0.75),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, -0.002, 0.05);
  return mesh;
}

async function start() {
  // The canvas is see-through: the page paints the background, and saved pictures leave it out.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  let pixelRatio = Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  const canvas = renderer.domElement;

  const { scene: robot, animations } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync("/3d/tkrobot-web.glb");
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "T Krobot in 3D. Drag, or use the arrow keys, to turn it.");
  stage.prepend(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(16, 1, 0.1, 40);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 1.6;
  controls.maxDistance = 14;
  controls.maxPolarAngle = Math.PI * 0.55;
  scene.add(robot, camera);

  // ---- finishes --------------------------------------------------------------

  // Sticker light rides with the camera, so every side is evenly lit.
  const flatLights = new THREE.Group();
  const flatKey = new THREE.DirectionalLight("#ffffff", 1.5);
  flatKey.position.set(-1.6, 2.2, 1.6);
  flatLights.add(new THREE.HemisphereLight("#ffffff", "#d8d8de", 2.1), flatKey);
  camera.add(flatLights);

  const sun = new THREE.DirectionalLight("#ffffff", 1.1);
  sun.position.set(-1.3, 3.4, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -0.9, right: 0.9, top: 1.1, bottom: -0.9, near: 1, far: 7 });
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.012;
  scene.add(sun);

  const shadow = contactShadow();
  scene.add(shadow);
  const environment = studio(renderer);

  const toys = {};
  const skins = [];
  robot.traverse((mesh) => {
    mesh.frustumCulled = false; // poses reach outside the rest bounds
    const colour = TOY_COLOURS[mesh.material?.name];
    if (!colour) return;
    const { material: sticker } = mesh;
    const toy = (toys[sticker.name] ??= new THREE.MeshPhysicalMaterial({ color: colour }));
    skins.push({ mesh, sticker, toy });
  });
  const outline = robot.getObjectByName("outline");
  let neckline = null;
  robot.traverse((mesh) => mesh.material?.name === "Head shine" && (neckline = mesh));
  robot.updateMatrixWorld(true);
  const fabric = await plush(skins);

  const markFinish = choices($("#finishes"), Object.keys(FINISHES), (name) => finish(FINISHES[name]));
  const slider = $("#amount");
  slider.addEventListener("input", () => finish({ look: state.finish.look, amount: slider.valueAsNumber }));

  function finish({ look, amount = 0 }) {
    state.finish = { look, amount };
    markFinish(
      Object.keys(FINISHES).find((name) => {
        const preset = FINISHES[name];
        return preset.look === look && (look !== "toy" || preset.amount === amount);
      }),
    );
    slider.value = amount;
    slider.parentElement.classList.toggle("unused", look === "flat");
    slider.previousElementSibling.textContent = SLIDERS[look] ?? "Shine";

    const flat = look === "flat";
    outline.visible = flat;
    neckline.visible = look !== "plush"; // it would poke out between the strands
    flatLights.visible = flat;
    sun.visible = !flat;
    scene.environment = flat ? null : environment;
    const shine = amount / 100;
    for (const toy of Object.values(toys)) {
      toy.roughness = lerp(0.9, 0.18, shine);
      toy.clearcoat = shine;
      toy.clearcoatRoughness = lerp(0.5, 0.03, shine);
      toy.specularIntensity = lerp(0.35, 0.8, shine);
    }
    fabric.grow(look === "plush" ? lerp(0.4, 1.6, shine) : 0);
    for (const { mesh, sticker, toy } of skins) {
      mesh.material = { flat: sticker, toy, plush: fabric.base[sticker.name] }[look];
      mesh.castShadow = mesh.receiveShadow = !flat;
    }
  }

  const markBackground = choices(
    $("#backgrounds"),
    Object.keys(BACKGROUNDS),
    background,
    (button, name) => {
      button.style.setProperty("--swatch", BACKGROUNDS[name]);
      button.title = name;
      button.setAttribute("aria-label", name);
    },
  );
  function background(name) {
    state.background = name;
    markBackground(name);
    stage.style.setProperty("--stage", BACKGROUNDS[name]);
  }

  // ---- camera ----------------------------------------------------------------

  let flight = null;
  let framed = true; // until someone zooms or turns, keep the robot framed as the window changes

  const distance = () => {
    const half = Math.tan(degToRad(camera.fov / 2));
    return Math.max(0.66 / half, 0.56 / (half * camera.aspect)) + 0.1;
  };

  function place({ azimuth, polar, radius, height }) {
    controls.target.set(0, height, 0.02);
    camera.position.setFromSphericalCoords(radius, polar, azimuth).add(controls.target);
    camera.lookAt(controls.target);
  }

  const here = () => ({
    azimuth: controls.getAzimuthalAngle(),
    polar: controls.getPolarAngle(),
    radius: controls.getDistance(),
    height: controls.target.y,
  });

  function fly(to, animate = true) {
    if (!animate || reducedMotion) {
      flight = null;
      place(to);
      controls.update();
      return;
    }
    const from = here();
    const turn = to.azimuth - from.azimuth;
    to.azimuth = from.azimuth + Math.atan2(Math.sin(turn), Math.cos(turn));
    flight = { from, to, start: performance.now() };
  }

  /** Look from the angle the current pose's sticker was drawn from, turned by `azimuth` degrees. */
  function look(azimuth = 0, animate = true) {
    const { view } = POSES.find(({ name }) => name === state.pose);
    framed = true;
    fly(
      {
        azimuth: degToRad(view.azimuth + azimuth),
        polar: degToRad(90 - Math.max(view.elevation, 5)),
        radius: distance(),
        height: view.height ?? 0.53,
      },
      animate,
    );
  }

  controls.addEventListener("start", () => {
    flight = null;
    framed = false;
  });
  $("#front").addEventListener("click", () => look());

  const KEYS = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
  canvas.addEventListener("keydown", (event) => {
    const step = KEYS[event.key];
    if (!step) return;
    event.preventDefault();
    framed = false;
    const to = flight?.to ?? here();
    const polar = THREE.MathUtils.clamp(to.polar + degToRad(step[1]), 0.05, controls.maxPolarAngle);
    fly({ ...to, azimuth: to.azimuth + degToRad(step[0]), polar });
  });

  function resize() {
    const { clientWidth: width, clientHeight: height } = stage;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (framed) {
      if (flight) flight.to.radius = distance();
      else place({ ...here(), radius: distance() });
    }
  }

  // ---- poses, faces and motion -----------------------------------------------

  const mixer = new THREE.AnimationMixer(robot);
  const actions = Object.fromEntries(animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
  const root = robot.getObjectByName("root");
  const face = robot.getObjectByName("face");
  const lenses = ["L", "R"].map((side) => robot.getObjectByName(`lens_${side}`));
  const reference = $("#reference");
  const nerd = $("#nerd");
  let current = null;

  const thumbnail = (name) => `/3d/poses/${name}.webp`;
  const markPose = choices(
    $("#poses"),
    POSES.map(({ name }) => name),
    (name) => {
      pose(name);
      look();
    },
    (button, name) => {
      button.title = poseName(name);
      if (name === "idle") button.textContent = "Idle";
      else {
        const image = new Image(96, 96);
        image.src = thumbnail(name);
        image.alt = poseName(name);
        button.append(image);
      }
    },
  );

  function pose(name) {
    state.pose = name;
    markPose(name);
    showNerd();
    const next = actions[name];
    if (next === current) return;
    uncover();
    if (!state.moving) mixer.stopAllAction();
    next.reset().play();
    if (current && state.moving) next.crossFadeFrom(current, 0.35);
    current = next;
  }

  const FROM_POSE = "From pose";
  const markFace = choices($("#faces"), [FROM_POSE, ...Object.keys(EXPRESSIONS)], (name) => {
    state.face = name === FROM_POSE ? "" : name;
    markFace(name);
  });

  const motion = $("#motion");
  const markMotion = () => (motion.textContent = state.moving ? "Pause" : "Play");
  motion.addEventListener("click", () => {
    state.moving = !state.moving;
    markMotion();
  });

  // Nerd mode: bones as lines with a dot at each joint, and the sticker the pose copies.
  const skeleton = new THREE.SkeletonHelper(robot);
  skeleton.setColors(new THREE.Color("#ff8a00"), new THREE.Color("#ff8a00"));
  scene.add(skeleton);
  const dot = new THREE.SphereGeometry(0.0075, 12, 8);
  const blue = new THREE.MeshBasicMaterial({ color: "#00b7ff", depthTest: false, transparent: true });
  const joints = skeleton.bones.map((bone) => {
    const joint = new THREE.Mesh(dot, blue);
    joint.renderOrder = 2;
    bone.add(joint);
    return joint;
  });
  const showBones = (visible) => [skeleton, ...joints].forEach((part) => (part.visible = visible));
  function showNerd() {
    showBones(nerd.checked);
    reference.hidden = !nerd.checked || state.pose === "idle";
    if (!reference.hidden) reference.querySelector("img").src = thumbnail(state.pose);
  }
  nerd.addEventListener("change", showNerd);

  // The mixer only writes values that change, so a chosen face is laid over the clip's own after
  // each update, and lifted off again before the mixer next runs.
  let covered = null;
  function uncover() {
    covered?.marks.forEach((weight, i) => (face.morphTargetInfluences[i] = weight));
    covered?.scales.forEach((scale, i) => lenses[i].scale.copy(scale));
    covered = null;
  }
  function animate(seconds) {
    uncover();
    mixer.update(seconds);
    if (!state.face) return;
    covered = { marks: [...face.morphTargetInfluences], scales: lenses.map((lens) => lens.scale.clone()) };
    const { face: marks, lens = [1, 1] } = EXPRESSIONS[state.face];
    faceWeights(marks).forEach((weight, i) => (face.morphTargetInfluences[i] = weight));
    lenses.forEach((part) => part.scale.set(...lens, 1));
  }

  // ---- pictures --------------------------------------------------------------

  /** The square, in stage pixels, around the part of the robot that is in view. */
  function frame() {
    const { clientWidth: width, clientHeight: height } = stage;
    const bounds = new THREE.Box2();
    const point = new THREE.Vector3();
    robot.updateMatrixWorld(true);
    robot.traverse((mesh) => {
      if (!mesh.isSkinnedMesh || !mesh.visible || mesh.name === "fuzz") return;
      const { count } = mesh.geometry.attributes.position;
      for (let i = 0; i < count; i += 2) {
        mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).project(camera);
        bounds.expandByPoint(point);
      }
    });
    bounds.intersect(new THREE.Box2(new THREE.Vector2(-1, -1), new THREE.Vector2(1, 1)));
    const centre = bounds.getCenter(new THREE.Vector2());
    const size = bounds.getSize(new THREE.Vector2());
    const side = Math.max((size.x * width) / 2, (size.y * height) / 2) * 1.1;
    return [((centre.x + 1) * width) / 2 - side / 2, ((1 - centre.y) * height) / 2 - side / 2, side, side];
  }

  // Fuzz is far more work to draw than the other finishes, so ease off if frames come too slowly.
  let ease = 1;
  let slow = 0;
  function keepUp(seconds) {
    if (state.finish.look !== "plush" || ease <= 0.5) return;
    slow = seconds > 0.04 ? slow + 1 : Math.max(0, slow - 1);
    if (slow < 20) return;
    slow = 0;
    ease -= 0.25;
    fabric.quality(ease);
    pixelRatio = Math.max(1, pixelRatio * 0.75);
    renderer.setPixelRatio(pixelRatio);
  }

  /** Draw the robot alone at twice the final size, then shrink it for clean edges. */
  function picture() {
    camera.updateMatrixWorld();
    camera.setViewOffset(stage.clientWidth, stage.clientHeight, ...frame());
    showBones(false);
    fabric.quality(1);
    shadow.visible = false;
    renderer.setPixelRatio(1);
    renderer.setSize(PICTURE * 2, PICTURE * 2, false);
    renderer.render(scene, camera);
    const output = document.createElement("canvas");
    output.width = output.height = PICTURE;
    const context = output.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(canvas, 0, 0, PICTURE, PICTURE);

    camera.clearViewOffset();
    showNerd();
    fabric.quality(ease);
    shadow.visible = true;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(stage.clientWidth, stage.clientHeight);
    renderer.render(scene, camera);
    return new Promise((resolve) => output.toBlob(resolve, "image/png"));
  }

  const save = $("#save");
  save.addEventListener("click", async () => {
    const blob = await picture();
    if (!blob) return showNotice("Your browser couldn't make the picture. Please try again.");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `tkrobot-3d-${state.pose}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    showNotice("Your picture is downloading.");
  });

  // ---- go --------------------------------------------------------------------

  finish(state.finish);
  background(state.background);
  markFace(FROM_POSE);
  markMotion();
  pose(state.pose);
  resize();
  look(24, false);
  new ResizeObserver(() => {
    resize();
    renderer.render(scene, camera);
  }).observe(stage);

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const seconds = Math.min(0.1, Math.max(0, now - last) / 1000);
    last = now;
    keepUp(seconds);
    animate(state.moving ? seconds : 0);
    shadow.material.opacity = 1 - Math.min(0.6, Math.max(0, root.position.y - 0.03) * 5);
    if (flight) {
      const t = Math.min(1, Math.max(0, (now - flight.start) / 650));
      const eased = 1 - (1 - t) ** 3;
      place(Object.fromEntries(Object.keys(flight.to).map((k) => [k, lerp(flight.from[k], flight.to[k], eased)])));
      if (t === 1) flight = null;
    } else controls.update();
    renderer.render(scene, camera);
  });
  status.textContent = "";
  save.disabled = false;
}

start().catch((error) => {
  console.error("Unable to start the 3D page", error);
  status.textContent = "T Krobot couldn't load in 3D. Please refresh, or try another browser.";
  document.body.classList.add("failed");
});
