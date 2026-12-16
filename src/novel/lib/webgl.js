import { ImageBitmapLoader, ImageLoader, Mesh, PlaneGeometry } from 'three'

// Decode before upload. ImageBitmap ignores Texture.flipY, so apply the
// requested orientation here. ImageLoader retains Three's usual flip on upload.
export function loadTextureImage(url, flip, manager) {
  const fallback = () => new ImageLoader(manager).loadAsync(url)
  if (typeof createImageBitmap !== 'function') return fallback()
  return new ImageBitmapLoader(manager).setOptions({
    imageOrientation: flip ? 'flipY' : 'from-image',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  }).loadAsync(url).catch(fallback)
}

// As with renderer.compileAsync, ask the driver to link in parallel. A scene
// can dispose materials while we wait, and a lost context may never report
// completion. In either case let the next draw take over instead of hanging.
export function compilePrograms(renderer, scene, camera) {
  const pending = renderer.compile(scene, camera)
  const until = performance.now() + 3000
  return new Promise(resolve => {
    function check() {
      for (const material of pending) {
        const program = renderer.properties.get(material).currentProgram
        if (!program || program.isReady()) pending.delete(material)
      }
      if (pending.size && performance.now() < until) setTimeout(check, 10)
      else resolve(scene)
    }
    check()
  })
}

// Postprocessing quads live outside the main scene. Link their materials too,
// using the same target as their real pass, without drawing a second image.
export function compilePasses(renderer, camera, materials) {
  // Both composers use only position and UV. Including normals here would
  // build a different shader variant that none of the real passes can reuse.
  const quad = new Mesh(new PlaneGeometry(2, 2).deleteAttribute('normal'), materials)
  return compilePrograms(renderer, quad, camera).finally(() => quad.geometry.dispose())
}
