// Finishes dist/3d: bundles the page's script and adds the model and its pose thumbnails.
// build_cloudflare_site.py runs this after it has copied site/ to dist/.
import { cp, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample } from "@gltf-transform/functions";
import { build } from "esbuild";
import { MeshoptEncoder } from "meshoptimizer";

const root = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const model = root("models/tkrobot-3d-opus/tkrobot.glb");

await build({
  entryPoints: [root("site/3d/app.js")],
  outfile: root("dist/3d/app.js"),
  allowOverwrite: true,
  bundle: true,
  minify: true,
  format: "esm",
  // The model's sources would otherwise bring their own copy of three.js.
  alias: {
    three: root("node_modules/three/build/three.module.js"),
    "three/addons": root("node_modules/three/examples/jsm"),
  },
});
await rm(root("dist/3d/plush.js")); // now part of app.js

// The download stays uncompressed, because not every 3D app reads the compressed kind.
await cp(model, root("dist/3d/tkrobot.glb"));
await cp(root("models/tkrobot-3d-opus/src/stickers"), root("dist/3d/poses"), { recursive: true });

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const document = await io.read(model);
// Keep every attribute: the page relights parts whose own materials ignore light and so need no normals.
await document.transform(
  dedup(),
  resample(),
  prune({ keepAttributes: true }),
  meshopt({ encoder: MeshoptEncoder, level: "high" }),
);
await writeFile(root("dist/3d/tkrobot-web.glb"), await io.writeBinary(document));
