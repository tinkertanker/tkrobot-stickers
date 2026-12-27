// Writes tkrobot.glb, viewer.html with three.js and the model inlined, and print/*.stl.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { buildClips } from './src/clips.mjs'
import { buildRobot } from './src/model.mjs'
import { buildPrints } from './src/print.mjs'

// GLTFExporter reads its output Blob through the browser's FileReader.
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((result) => {
      this.result = result
      this.onloadend()
    })
  }
}

const here = (path) => new URL(path, import.meta.url)

const { scene, rig, face } = buildRobot()
const animations = buildClips(rig, face.name)
const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations })
await writeFile(here('tkrobot.glb'), Buffer.from(glb))

const { outputFiles } = await build({
  entryPoints: [here('src/viewer.js').pathname],
  bundle: true,
  minify: true,
  format: 'esm',
  write: false,
  loader: { '.glb': 'binary', '.webp': 'dataurl' },
})
const script = outputFiles[0].text.replaceAll('</script', '<\\/script')
const page = await readFile(here('src/viewer.html'), 'utf8')
await writeFile(here('viewer.html'), page.replace('/*BUNDLE*/', () => script))

await mkdir(here('print/'), { recursive: true })
for (const [name, stl] of Object.entries(await buildPrints()))
  await writeFile(here(`print/tkrobot-${name}.stl`), stl)
