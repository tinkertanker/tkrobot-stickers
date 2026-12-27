// Plush fabric for a skinned model: a stack of copies pushed out along the normals, each keeping
// only the strands long enough to reach it. Strands are placed on the model at rest, so they stay
// put while it moves.
import * as THREE from "three";
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js";

const LAYERS = 18; // at full quality
const STRANDS = 155; // per unit; T Krobot is about 1.07 units tall
const FABRIC = {
  // pile: how long the fuzz is
  // rigid: parts that never bend, so their fuzz can grow from a much simpler shape
  "Body black": { color: "#29272e", pile: 0.02, rigid: true },
  "Limb grey": { color: "#d9d7d6", pile: 0.0095 },
  "Diamond red": { color: "#e3171c", pile: 0.007 },
};

const vertexHead = /* glsl */ `
uniform float pile;
uniform float layers;
uniform mat4 rest;
varying vec3 vRest;
varying vec3 vRestNormal;
varying float vHeight;
void main() {`;

const vertexGrow = /* glsl */ `
#include <begin_vertex>
vRest = (rest * vec4(position, 1.0)).xyz;
vRestNormal = normal;
// Outermost layer first, so it hides most of the work below it.
vHeight = 1.0 - float(gl_InstanceID) / layers;
// Not objectNormal: that is already turned to match the pose, and skinning comes next.
transformed += normalize(normal) * vHeight * pile / length(rest[0].xyz);`;

const fragmentHead = /* glsl */ `
uniform float bald;
varying vec3 vRest;
varying vec3 vRestNormal;
varying float vHeight;
float random(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(random(i), random(i + vec2(1, 0)), f.x), mix(random(i + vec2(0, 1)), random(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  // Lay the fabric flat along whichever axis the surface faces most.
  vec3 facing = abs(vRestNormal);
  vec2 cloth = facing.z >= max(facing.x, facing.y) ? vRest.xy : facing.x >= facing.y ? vRest.zy + 7.0 : vRest.xz + 13.0;
  float tuft = cloud(cloth * 34.0);
  vec2 lean = vec2(cloud(cloth * 22.0 + 5.0), cloud(cloth * 22.0 + 41.0)) - 0.5;
  // Uneven, staggered rows, so the strands never line up into a grid.
  vec2 strand = cloth * ${STRANDS.toFixed(1)} + lean * (5.0 + 3.4 * vHeight * vHeight);
  strand.x += random(vec2(floor(strand.y), 3.0));
  vec2 cell = floor(strand);
  float chance = random(cell);
  vec2 root = vec2(0.5) + (vec2(random(cell + 17.0), random(cell + 59.0)) - 0.5) * 0.4;
  float reach = mix(0.5, 1.0, tuft) * mix(0.65, 1.0, chance);
  // Keep the fuzz clear of the glasses and the diamond.
  float lens = length(vec2(abs(vRest.x) - 0.102, vRest.y - 0.906));
  float badge = abs(vRest.x) / 0.062 + abs(vRest.y - 0.587) / 0.11;
  if (bald > 0.5 && vRest.z > 0.0) reach *= smoothstep(0.95, 1.2, badge) * max(smoothstep(0.075, 0.1, lens), smoothstep(0.13, 0.1, vRest.z));
  if (vHeight > reach || length(fract(strand) - root) > 0.56 * (1.0 - 0.75 * vHeight / reach)) discard;
`;

const fragmentShade = /* glsl */ `
#include <color_fragment>
// Dark at the roots, light at the tips, with a little variation between strands and tufts.
diffuseColor.rgb *= mix(0.42, 1.12, vHeight) * mix(0.82, 1.18, chance) * mix(0.85, 1.12, tuft);`;

/** The geometry's triangles, merged where the shape changes by less than the fuzz would show. */
function simpler({ index, attributes: { position } }) {
  const points = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) points.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
  const target = Math.floor(index.count / 18) * 3;
  const [kept] = MeshoptSimplifier.simplify(new Uint32Array(index.array), points, 3, target, 0.004);
  return new THREE.BufferAttribute(kept, 1);
}

/** Adds hidden plush layers to `skins` and returns the fabric for the meshes underneath. */
export async function plush(skins) {
  await MeshoptSimplifier.ready;
  const coats = [];
  const layers = { value: LAYERS };
  const base = {};
  for (const { mesh, sticker } of skins) {
    const { color, pile: length, rigid } = FABRIC[sticker.name] ?? { color: "#ffffff" };
    base[sticker.name] ??= new THREE.MeshPhysicalMaterial({
      color: length ? new THREE.Color(color).multiplyScalar(0.45) : color,
      roughness: 1,
      specularIntensity: 0,
    });
    if (!length) continue;

    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = rigid ? simpler(mesh.geometry) : mesh.geometry.index;
    geometry.attributes = mesh.geometry.attributes;
    geometry.instanceCount = LAYERS;
    // From the geometry's stored units to the model at rest. Bones have not moved yet.
    const rest = mesh.skeleton.bones[0].matrixWorld.clone().multiply(mesh.skeleton.boneInverses[0]);
    const own = { value: length };
    const material = new THREE.MeshStandardMaterial({ color, roughness: 1 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { pile: own, layers, rest: { value: rest }, bald: { value: +(sticker.name === "Body black") } });
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", vertexHead)
        .replace("#include <begin_vertex>", vertexGrow);
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", fragmentHead)
        .replace("#include <color_fragment>", fragmentShade);
    };
    const fuzz = new THREE.SkinnedMesh(geometry, material);
    fuzz.name = "fuzz";
    fuzz.frustumCulled = false;
    fuzz.receiveShadow = true;
    fuzz.visible = false;
    mesh.parent.add(fuzz);
    fuzz.bind(mesh.skeleton, mesh.bindMatrix);
    coats.push({ fuzz, set: (fluff) => (own.value = length * fluff) });
  }
  return {
    base,
    /** Show fuzz of the given length, 1 being normal, or none at all. */
    grow(fluff) {
      for (const { fuzz, set } of coats) {
        fuzz.visible = fluff > 0;
        set(fluff);
      }
    },
    /** Draw fewer layers on devices that cannot keep up: 1 is full quality. */
    quality(share) {
      layers.value = Math.round(LAYERS * share);
      for (const { fuzz } of coats) fuzz.geometry.instanceCount = layers.value;
    },
  };
}
