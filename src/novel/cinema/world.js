import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ChromaticAberrationEffect, NoiseEffect,
  VignetteEffect, ToneMappingEffect, ToneMappingMode, BlendFunction, ScanlineEffect,
} from 'postprocessing'
import { noiseVolume, beamFrame, VolumetricPass, makeDust, glowTexture } from './core'
import { createFilm, FILM_ASPECT } from './film'
import { createJourney } from './journey'
import { createArcade } from './arcade'
import { createVillage } from './village'
import { createOps } from './ops'
import { createDive } from './dive'
import { createLanding } from './landing'
import { createFinal } from './final'
import { createSwing } from './swing'
import { createChase } from './chase'
import { createDance } from './dance'
import { createVault } from './vault'
import { createBond } from './bond'
import { createKong } from './kong'
import { createTrex } from './trex'
import { GRADE as FOUR_GRADE, LAST, LEVELS, SEAMS } from './levels'
import * as five from './movies'
import { LevelFxPass } from './levelfx'
import { SketchPass } from './sketch'

/*
 * The one 3D world of the site: a cinema. A projection booth (with the Meshy projector) behind a window
 * in the back wall, a stadium hall baked in Blender (two lighting states: show and house lights),
 * Meshy recliners, the projector beam through haze, and the films that play on the screen (film.js).
 * The projector is a real three.js SpotLight with a texture map, so the film frame lands on the screen
 * and anything standing in the beam casts its shadow there.
 */
export const LENS = new THREE.Vector3(0.9, 7.58, -12.15)
export const WINDOW = new THREE.Vector3(0.9, 7.6, -11.5)
export const SCREEN = new THREE.Vector3(0, 4.15, 15.44)
// Cards the projector shows at seams that are crossed mid-scroll: painted into textures of their own and
// uploaded while the reader pauses before them (prepare), so the seam only swaps the spot's map.
export const CARDS = {
  leader: { key: 'five-leader', field: ['#aab4c4', '#ffffff'], size: 256 }, // Five's new reel: a blank white leader
  end: { key: 'end', kicker: 'Thank you for watching', title: 'The End', glow: true, field: ['#04060b', '#19233a'], size: 1024 },
}
const SCREEN_W = 18, SCREEN_H = 7.5
/** Where the camera stands, on the screen's axis, when the screen exactly fills (covers) the frame. */
export function insideDistance(fovDeg, aspect) {
  const t = Math.tan(THREE.MathUtils.degToRad(fovDeg / 2))
  return aspect <= SCREEN_W / SCREEN_H ? SCREEN_H / 2 / t : SCREEN_W / 2 / (t * aspect)
}

// Recliner layout: identical to the Blender bake's seat proxies (hall_build.py).
const ROWS = 15, COLS = 22, ROW_D = 1.02, ROW_H = 0.346, Z0 = 4.4
const seatAt = (r, c) => {
  const x = (c - 10.5) * 0.78 + (c >= 11 ? 0.45 : -0.45)
  return [x, r * ROW_H, Z0 - r * ROW_D + x * x * 0.004]
}

// Meshopt for the hall's own models; Draco for the films' and the journey's (scripts/cinema/compress.py).
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setDRACOLoader(new DRACOLoader().setDecoderPath('/draco/'))

function hallMaterial(show, house, gains, detail) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHouse: { value: 0 }, uExposure: { value: 1 }, uDetailK: { value: 0.9 }, uLog: { value: new THREE.Vector2(gains.show.a, Math.log1p(gains.show.rmax * gains.show.a)) } }]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec2 uv1; attribute vec2 uv2; // the bake's detail UVs and material id (scripts/cinema/bake.py)
      varying vec2 vUv; varying vec2 vDet; varying float vMid;
      void main() {
        vUv = uv;
        vDet = uv1;
        vMid = uv2.x;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D tShow; uniform sampler2D tHouse; uniform sampler2D tDetail;
      uniform float uHouse; uniform float uExposure; uniform vec2 uLog; uniform float uDetailK;
      varying vec2 vUv; varying vec2 vDet; varying float vMid;
      // The bakes are log-encoded radiance (see the Blender bake script): r = (exp(c * L) - 1) / A.
      vec3 radiance(vec3 c) { return (exp(c * uLog.y) - 1.0) / uLog.x; }
      void main() {
        vec3 a = radiance(texture2D(tShow, vUv).rgb);
        vec3 b = radiance(texture2D(tHouse, vUv).rgb);
        // Real surface under the baked light: carpet pattern, wall fabric, board-marked concrete, velvet.
        vec4 dt = texture2D(tDetail, vDet);
        float id = floor(vMid);
        float c = id < 1.5 ? dt.r : id < 2.5 ? dt.g : id < 3.5 ? dt.b : dt.a;
        float detail = id < 0.5 ? 1.0 : 1.0 + (c - 0.5) * 2.0 * uDetailK;
        gl_FragColor = vec4(mix(a, b, uHouse) * uExposure * detail, 1.0);
        #include <fog_fragment>
      }`,
    fog: true,
  })
  m.uniforms.tShow = { value: show }
  m.uniforms.tHouse = { value: house }
  m.uniforms.tDetail = { value: detail }
  return m
}

/**
 * Compressed GLBs store positions/normals as normalized integers in [-1, 1] (mesh quantization).
 * Transforming those in place would clamp every vertex outside that range, so expand to floats first.
 */
function toFloat(geo) {
  for (const [name, a] of Object.entries(geo.attributes)) {
    if (a.array instanceof Float32Array && !a.normalized && !a.isInterleavedBufferAttribute) continue
    const f = new Float32Array(a.count * a.itemSize)
    const get = ['getX', 'getY', 'getZ', 'getW']
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a[get[c]](i)
    geo.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize))
  }
  return geo
}

/** Bake a model's meshes into one normalized group: centred, scaled to `size`, yawed. */
function normalize(root, size, yaw = 0) {
  root.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(root)
  const s = size / Math.max(...box.getSize(new THREE.Vector3()).toArray())
  const c = box.getCenter(new THREE.Vector3())
  const m = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z))
  const out = new THREE.Group()
  root.traverse(o => {
    if (!o.isMesh) return
    const g = toFloat(o.geometry.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(m, o.matrixWorld))
    out.add(new THREE.Mesh(g, o.material))
  })
  return out
}

export async function createCinema(canvas, { mobile = false, onProgress } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, powerPreference: 'high-performance' })
  const dpr = Math.min(devicePixelRatio, mobile ? 1.5 : 1.75)
  renderer.setPixelRatio(dpr)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.debug.checkShaderErrors = import.meta.env.DEV // the check reads each program's log synchronously on its first use
  RectAreaLightUniformsLib.init()
  // renderer.compileAsync, but a material disposed while its program links (a shared traveller material a
  // world swaps out as it builds) is dropped from the wait: three's own poll throws on it and its promise
  // never settles, which left prepare() compiling forever and every later world held under its cover.
  // And it gives up waiting after 3 s: on a page reloaded part-way down, a program's parallel-compile status
  // was seen never to report done (the hall's own compile, so the cinema never started); the draw then links it.
  const compileAsync = (root, cam) => {
    const mats = renderer.compile(root, cam), t0 = performance.now()
    return new Promise(res => {
      const check = () => {
        for (const m of mats) { const prog = renderer.properties.get(m).currentProgram; if (!prog || prog.isReady()) mats.delete(m) }
        if (mats.size && performance.now() - t0 < 3000) setTimeout(check, 10)
        else res(root)
      }
      check()
    })
  }

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#010205')
  scene.fog = new THREE.FogExp2('#03050b', 0.022)
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 120)
  const noise = noiseVolume(64)
  const tex = new THREE.TextureLoader()
  // The bakes decode off the main thread into bitmaps (an <img> decodes inside its upload: ~200 ms for each
  // bake, in the landing's first frame).
  const bitmaps = new THREE.ImageBitmapLoader().setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) // unflipped, as glTF UVs want
  const loadTex = url => bitmaps.loadAsync(url).then(bmp => {
    const t = new THREE.Texture(bmp)
    t.colorSpace = THREE.NoColorSpace
    t.flipY = false
    t.anisotropy = 4
    t.needsUpdate = true
    return t
  })
  // Both get the 2048 px set: side by side with the 4096 px one (booth, hall, Two's seam, epilogue) no
  // difference shows in the dark hall, and it saves ~134 MB of GPU memory and ~200 ms of upload frames.
  const bake = '_2k'

  // ------------------------------------------------------------ the baked hall
  const detailTex = tex.loadAsync('/cinema/hall_detail.webp').then(t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = THREE.NoColorSpace
    t.anisotropy = 8
    return t
  })
  const [hallGltf, show, house, gains, seatGltf, projGltf, detail] = await Promise.all([
    loader.loadAsync('/cinema/hall.glb'),
    loadTex(`/cinema/hall_show${bake}.webp`),
    loadTex(`/cinema/hall_house${bake}.webp`),
    fetch('/cinema/hall_gains.json').then(r => r.json()),
    loader.loadAsync('/cinema/seat.glb'),
    loader.loadAsync('/cinema/projector.glb'),
    detailTex,
    // The screen's cards, the films' sprites and the signs are drawn on canvases: have their faces in first.
    Promise.all(['16px "Archivo Variable"', '16px "Geist Mono Variable"'].map(f => document.fonts.load(f))).catch(() => {}),
  ])
  onProgress?.(0.6)
  const hallMat = hallMaterial(show, house, gains, detail)
  hallMat.uniforms.uExposure.value = 1
  hallGltf.scene.traverse(o => {
    if (o.isMesh) o.material = hallMat
  })
  scene.add(hallGltf.scene)

  // ------------------------------------------------------------ recliners
  let seatMesh
  seatGltf.scene.updateMatrixWorld(true)
  seatGltf.scene.traverse(o => {
    if (o.isMesh && !seatMesh) seatMesh = o
  })
  const seatGeo = toFloat(seatMesh.geometry.clone()).applyMatrix4(seatMesh.matrixWorld)
  seatGeo.computeBoundingBox()
  const sb = seatGeo.boundingBox
  const ss = 1.05 / (sb.max.y - sb.min.y)
  seatGeo.translate(-(sb.min.x + sb.max.x) / 2, -sb.min.y, -(sb.min.z + sb.max.z) / 2).scale(ss, ss, ss)
  const seats = new THREE.InstancedMesh(seatGeo, seatMesh.material, ROWS * COLS)
  const m4 = new THREE.Matrix4()
  let n = 0
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const [x, y, z] = seatAt(r, c)
      m4.makeRotationY(-x * 0.008).setPosition(x, y + 0.01, z)
      seats.setMatrixAt(n++, m4)
    }
  seats.frustumCulled = false
  scene.add(seats)

  // ------------------------------------------------------------ the star ceiling
  // Fibre-optic stars between the ceiling baffles, each twinkling at its own pace; they fade when the
  // house lights come up.
  const starN = mobile ? 900 : 2200
  const starPos = new Float32Array(starN * 3), starSeed = new Float32Array(starN)
  for (let i = 0; i < starN; i++) {
    starPos.set([(Math.random() * 2 - 1) * 10.8, 12.47, -11.2 + Math.random() * 26.4], i * 3)
    starSeed[i] = Math.random()
  }
  const starGeo = new THREE.BufferGeometry()
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
  starGeo.setAttribute('aSeed', new THREE.BufferAttribute(starSeed, 1))
  const starU = { uTime: { value: 0 }, uOn: { value: 1 }, uDpr: { value: dpr } }
  const stars = new THREE.Points(starGeo, new THREE.ShaderMaterial({
    uniforms: starU,
    vertexShader: /* glsl */ `
      attribute float aSeed; uniform float uTime; uniform float uDpr; varying float vA; varying vec3 vC;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aSeed * 1.8) + aSeed * 40.0);
        vA = tw * (0.4 + aSeed * 0.6);
        vC = mix(vec3(1.0, 0.86, 0.66), vec3(0.8, 0.88, 1.0), step(0.7, aSeed));
        gl_PointSize = clamp((1.2 + aSeed * 1.6) * uDpr * 14.0 / -mv.z, 1.0, 4.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOn; varying float vA; varying vec3 vC;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vC * vA * uOn * 2.4 * smoothstep(0.5, 0.0, r), 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }))
  stars.frustumCulled = false
  scene.add(stars)

  // ------------------------------------------------------------ the projector, in its booth
  // Its lens points along the model's +x; turned a quarter so it looks out of the window at the screen.
  const projector = normalize(projGltf.scene, 1.85, -Math.PI / 2)
  projector.position.set(0.9, 7.45, -12.65)
  scene.add(projector)

  // ------------------------------------------------------------ light
  // Screen bounce onto seats and objects, a dim fill, the booth bulb.
  const screenLight = new THREE.RectAreaLight('#a9c6ff', 0.9, SCREEN_W, SCREEN_H)
  screenLight.position.copy(SCREEN)
  screenLight.lookAt(0, 3, 0)
  scene.add(screenLight)
  const hemi = new THREE.HemisphereLight('#1b2540', '#060405', 0.08)
  scene.add(hemi)
  const bulb = new THREE.PointLight('#ffb36b', 16, 9, 2)
  bulb.position.set(-1.0, 9.6, -14.2)
  scene.add(bulb)
  const houseLight = new THREE.HemisphereLight('#ffd7a8', '#3a2418', 0)
  scene.add(houseLight)
  // The projector itself: a spotlight that projects the film frame (a canvas) and casts shadows.
  const frame = document.createElement('canvas')
  frame.width = frame.height = mobile ? 1024 : 2048
  const frameTex = new THREE.CanvasTexture(frame)
  frameTex.colorSpace = THREE.SRGBColorSpace
  const lamp = new THREE.SpotLight('#dfe9ff', 0, 0, Math.atan((SCREEN_W / 2 + 0.3) / (SCREEN.z - LENS.z)), 0.02, 2)
  lamp.position.copy(LENS)
  lamp.target.position.copy(SCREEN)
  lamp.map = frameTex
  lamp.castShadow = true
  lamp.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048)
  lamp.shadow.bias = -0.0004
  lamp.shadow.camera.near = 0.6
  lamp.shadow.camera.far = 32
  scene.add(lamp, lamp.target)
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), new THREE.MeshLambertMaterial({ color: '#d8dce4' }))
  screen.position.copy(SCREEN)
  screen.rotation.y = Math.PI
  screen.receiveShadow = true
  scene.add(screen)
  // Chapter Two's film plays on this, a hair in front of the lit screen.
  // Built on first use: its render target and 150k-point cloud cost nothing until Chapter Two needs them.
  let film = null
  const getFilm = () => {
    if (!film) {
      film = createFilm(renderer, { mobile, loader })
      filmScreen.material.map = film.rt.texture
      filmScreen.material.needsUpdate = true
      // Compile and first-draw the screen now (compile skips hidden meshes; the driver finishes a shader
      // on its first draw), not on Two's first frame (~75 ms).
      const withScreen = fn => { filmScreen.visible = true; const out = offscreen(fn, composer.inputBuffer); filmScreen.visible = false; return out }
      withScreen(() => compileAsync(scene, camera)).then(() => withScreen(() => renderer.render(scene, camera))).catch(() => {})
    }
    return film
  }
  // Chapter Three's journey and Chapter Four's levels (levels.js), each built on first use.
  const built = {}
  const worlds = {
    journey: () => (built.journey ??= createJourney(renderer, { loader, normalize })),
    arcade: () => (built.arcade ??= createArcade(renderer, { loader, normalize, mobile })),
    village: () => (built.village ??= createVillage(renderer, { loader, normalize, mobile })),
    ops: () => (built.ops ??= createOps(renderer, { loader, normalize, mobile })),
    // Chapter Five's worlds (movies.js), on the same terms.
    swing: () => (built.swing ??= createSwing(renderer, { loader, normalize, mobile })),
    dive: () => (built.dive ??= createDive(renderer, { loader, normalize, mobile })),
    landing: () => (built.landing ??= createLanding(renderer, { loader, normalize, mobile })),
    chase: () => (built.chase ??= createChase(renderer, { loader, normalize, mobile })),
    vault: () => (built.vault ??= createVault(renderer, { loader, normalize, mobile })),
    bond: () => (built.bond ??= createBond(renderer, { loader, normalize, mobile })),
    kong: () => (built.kong ??= createKong(renderer, { loader, normalize, mobile })),
    trex: () => (built.trex ??= createTrex(renderer, { loader, normalize, mobile })),
    final: () => (built.final ??= createFinal(renderer, { loader, normalize, mobile })),
    dance: () => (built.dance ??= createDance(renderer, { loader, normalize, mobile })),
  }
  console.assert(five.LEVELS.every(l => worlds[l.name]), 'world: every world of Five is registered')
  // Build a chapter's world ahead of its seam, then compile its shaders and upload its textures, so
  // crossing into it doesn't stall. Called on every idle frame: it compiles again whenever the world
  // has grown (its models load after it is built), and otherwise costs one traversal.
  const seen = {}, warm = {}, born = {} // warm: compiled, uploaded and drawn once, whole; born: when each began to build
  let compiling = null, compilingName = null // the world prepare() is compiling (null for a film)
  // A world reached cold (render() holds its cover) is urgent: another world's compile stops at its next
  // slice and starts over later (what it compiled stays cached), so the reader isn't kept waiting on it.
  let urgent = null, urgentAt = 0 // (only while render() keeps asking: a reader who left for a paper chapter no longer waits on it)
  const ABORT = Symbol('urgent')
  // Compile against a render target: the composer draws worlds into one, which takes a different
  // shader variant (no tone mapping, linear output) from drawing to the screen.
  const offscreen = (fn, target = scratch) => {
    const prev = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    const out = fn()
    renderer.setRenderTarget(prev)
    return out
  }
  // A prepare step waits for a calm frame: after one that ran long (gap, set by Stage's loop each frame)
  // it lets the next go by, so a step never lands on a frame that is already late (at most 8 in a row).
  // Late against the device's own pace: a phone that draws Four at 30-40 fps found every frame "late"
  // at a fixed 24 ms, so each step waited 8 frames and the arcade took 10 s to prepare, the village later still.
  let gap = 0, pace = 16.7, still = true
  const calm = () => gap <= Math.max(24, pace * 1.4)
  const nextFrame = () => new Promise(res => {
    let late = 0
    const go = () => (!calm() && ++late < 8 ? requestAnimationFrame(go) : res())
    requestAnimationFrame(go)
  })
  // The heaviest single steps (a whole draw, a draw into the screen's target) wait for a still reader:
  // paused, or a still overlay (Stage sets still), for at most about 1.5 s.
  const whenStill = async () => { for (let k = 0; !still && k < 90; k++) await nextFrame() }
  // Upload a scene's textures a few at a time: about 8 ms a frame, and at most about one 1024 px
  // texture's worth of texels, since the upload itself runs in the GPU process where the clock here
  // cannot see it (five arcade textures queued in one frame held the next ones ~100 ms each).
  const uploadTextures = async root => {
    const textures = new Set()
    root.traverse(o => {
      for (const m of [o.material].flat()) for (const v of Object.values(m ?? {})) if (v?.isTexture) textures.add(v)
    })
    let t0 = performance.now(), texels = 0
    for (const tex of textures) {
      if (renderer.properties.get(tex).__version === tex.version) continue // already on the GPU as it is
      const px = (tex.image?.width ?? 0) * (tex.image?.height ?? 0)
      // Checked before the upload: a 2048 px map (4M texels) goes in a frame of its own.
      if (texels && (performance.now() - t0 > 8 || texels + px > 1 << 20)) await nextFrame(), (t0 = performance.now()), (texels = 0)
      renderer.initTexture(tex)
      texels += px
    }
  }
  // three's shadow pass draws every caster with one shared depth (or distance) material, so a scene that
  // mixes plain, instanced, skinned or morphed casters switches that material's program on every such draw,
  // every frame (getProgram's parameters and cache key each time: ~5-8 MB/s of garbage while paused).
  // Each of those variants gets its own pair instead; plain casters keep three's. Not for a caster whose
  // material three already copies per material (an alpha cutout, a displacement map).
  const shadowMats = new Map()
  const ownShadow = o => {
    if (!o.castShadow || o.customDepthMaterial || o.customDistanceMaterial || !(o.isInstancedMesh || o.isSkinnedMesh || o.morphTargetInfluences)) return
    if ([o.material].flat().some(m => !m || m.alphaToCoverage || (m.alphaTest > 0 && (m.map || m.alphaMap)) || (m.displacementMap && m.displacementScale !== 0))) return
    const morphs = o.geometry?.morphAttributes, key = `${o.isInstancedMesh ? 'i' : ''}${o.instanceColor ? 'c' : ''}${o.isSkinnedMesh ? 's' : ''}${o.morphTexture ? 't' : ''}|${morphs?.position?.length ?? 0},${morphs?.normal?.length ?? 0},${morphs?.color?.length ?? 0}`
    let pair = shadowMats.get(key)
    if (!pair) shadowMats.set(key, (pair = [new THREE.MeshDepthMaterial(), new THREE.MeshDistanceMaterial()]))
    ;[o.customDepthMaterial, o.customDistanceMaterial] = pair
  }
  // A stand-in for three's program cache key, for counting new programs: what tells programs apart (the
  // type, a patch's source, which is three's own default customProgramCacheKey, defines, which maps are
  // set, a few flags), not a material's colours or uniform values. '!' marks a custom or patched shader.
  // A custom ShaderMaterial counts as its own program.
  const progKey = (m, variant) => m.isShaderMaterial ? `!${m.uuid}${variant}`
    : `${m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile ? '!' : ''}${m.type}|${variant}|${m.customProgramCacheKey()}|${JSON.stringify(m.defines ?? null)}|${m.side}${+!!m.vertexColors}${+!!m.flatShading}${+!!m.fog}${+(m.alphaTest > 0)}${+!!m.alphaHash}${+!!m.alphaToCoverage}${+!!m.dithering}${+!!m.wireframe}|${Object.keys(m).filter(k => m[k]?.isTexture).join()}`
  const prepare = name => {
    const fresh = !built[name]
    // One world builds at a time: two building at once (Five's three, queued together) share each frame.
    // A world still not whole after 15 s (a model that failed to load) stops holding the others back.
    if (fresh && Object.entries(built).some(([k, o]) => o.built === false && performance.now() - (born[k] ??= performance.now()) < 15000)) return
    if (fresh) born[name] = performance.now()
    const w = worlds[name]()
    if (fresh) return void w.update({ p: 0, portrait: camera.aspect < 0.85, mobile }, 0, camera.aspect) // compile on a later frame: two short pauses, not one long one
    if (w.built === false) return // a world that builds in steps (village, ops) is compiled once it is whole
    let n = 0
    w.scene.traverse(() => n++)
    if (compiling || seen[name] === n) return
    seen[name] = n
    // A few new materials a frame, everything else hidden only for the call: compiling a whole world at
    // once (~35 ms of program set-up) or drawing it once (the driver finishes each program on its first
    // draw, ~70 ms) held a frame. Split on the drawables, not the scene's children: one child can be a
    // group holding dozens of materials (ops). Lights stay on: their number is part of every program.
    // Every drawable, hidden ones too: compile() gathers materials with traverse (not traverseVisible),
    // and what appears later (a shockwave, a bolt) must compile and draw here, not on its first frame.
    const leaves = []
    w.scene.traverse(o => { if (o.material && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) leaves.push(o), ownShadow(o) })
    const batches = [], progs = new Set(), geos = new Set()
    let cur = null, added = 0, bytes = 0
    for (const o of leaves) {
      // And at most ~1.5 MB of new geometry: 24 of the arcade's meshes drawn at once uploaded for ~120 ms.
      const geo = o.geometry && !geos.has(o.geometry) ? geoBytes(o.geometry) + (o.instanceMatrix?.array.byteLength ?? 0) : 0
      if (o.geometry) geos.add(o.geometry)
      // Count programs, not materials: one material on a skinned, instanced or instance-coloured mesh is another program.
      const variant = `${o.isSkinnedMesh ? 's' : ''}${o.isInstancedMesh ? 'i' : ''}${o.instanceColor ? 'c' : ''}${o.morphTargetInfluences ? 'm' : ''}${o.geometry?.attributes.tangent ? 't' : ''}`
      // And materials that differ only in their colours or uniforms share one program (the arcade's 287
      // patched materials make about 15): counted once, not each as a frame of its own (which took ~13 s).
      const own = [...new Set([o.material].flat().map(m => progKey(m, variant)))].filter(k => !progs.has(k))
      // A custom shader (or a patched built-in) is a whole frame's worth: one new program of its own (an idle-time compile mid-scroll then stays ~10 ms).
      const cost = own.reduce((c, k) => c + (k[0] === '!' ? 4 : 1), 0)
      if (!cur || cur.size >= 24 || (cost && added + cost > 4) || (bytes && bytes + geo > 1.5e6)) batches.push((cur = new Set())), (added = 0), (bytes = 0) // and a few dozen meshes at most: their geometry uploads on the draw
      own.forEach(k => progs.add(k))
      added += cost
      bytes += geo
      cur.add(o)
    }
    // One batch a frame. Compiling, every other drawable has its material taken away for the call
    // (compile ignores visibility); drawing, every other one is hidden, and the batch's own hidden
    // members are shown. Models that arrived since the batches were made count as others.
    const inTurn = async (fn, list = batches, compile = false) => {
      for (const b of list) {
        await nextFrame()
        if (urgent && urgent !== name && performance.now() - urgentAt < 250) throw ABORT
        const off = [], mats = [], shown = []
        w.scene.traverse(o => {
          if (!o.material) return
          if (b.has(o)) { if (!compile && !o.visible) { o.visible = true; shown.push(o) } }
          else if (compile) { off.push(o); mats.push(o.material); o.material = null }
          else if (o.visible) { o.visible = false; off.push(o) }
        })
        try { fn() } finally {
          if (compile) off.forEach((o, k) => { o.material = mats[k] })
          else for (const o of off) o.visible = true
          for (const o of shown) o.visible = false
        }
      }
    }
    compilingName = name
    compiling = (async () => {
      const compiled = []
      await inTurn(() => compiled.push(offscreen(() => compileAsync(w.scene, w.camera))), batches, true)
      await Promise.all(compiled)
      await uploadTextures(w.scene)
      // Real draws: geometry and shadow map. The first draws nothing but allocates the shadow map (a 2048 px depth texture).
      // Each batch draws twice, a frame apart: without the shadow pass (its geometry uploads), then with it
      // (its shadow programs link; a skinned suit's upload and shadow link together held a frame ~44 ms).
      let k = 0
      await inTurn(() => {
        renderer.shadowMap.autoUpdate = k++ % 2 === 0 // the empty first pass, and every second one
        try { offscreen(() => renderer.render(w.scene, w.camera)) } finally { renderer.shadowMap.autoUpdate = true }
      }, [new Set(), ...batches.flatMap(b => [b, b])])
      await nextFrame()
      await whenStill()
      // And one whole draw, unless models arrived meanwhile: drawn whole now, they would upload and finish
      // their programs in this one frame (~50 ms); the next prepare() takes them in slices first.
      let now = 0
      w.scene.traverse(() => now++)
      if (now === n) offscreen(() => renderer.render(w.scene, w.camera))
      // That draw only sees the first stop; frame each of the others in turn, one a frame, so none
      // uploads its geometry or first shadow pass mid-walk.
      if (name === 'journey') for (let k = 0; k < w.count; k++) {
        await nextFrame()
        w.aim(k, camera.aspect)
        offscreen(() => renderer.render(w.scene, w.camera))
      }
      // The covering transitions between the levels: their pass compiles and draws once here, with the
      // coast, so it is ready even for a level reached by a jump (render() holds its cover then).
      if (!fxWarm && name !== 'journey') {
        fxWarm = true
        await offscreen(() => compileAsync(levelFx.scene, levelFx.camera))
        await nextFrame()
        const prev = renderer.getRenderTarget()
        levelFx.render(renderer, composer.inputBuffer, scratch)
        renderer.setRenderTarget(prev)
      }
      // Five's last world is drawn on the screen only at its own end: for a reader scrolling into it, it is
      // warm for its scenes now, so its first scene isn't held under the cover while the screen draw below
      // waits for a still moment (a still reader, or the booth, gets that draw at once and the ticket after it).
      if (name === five.LAST && !still && w.built !== false) warm[name] = true
      if (SCREENED.has(name)) {
        // The game also leaves through the cinema's screen (and Five enters and leaves through it): make
        // its screen target now and draw this world into it once, not mid-seam.
        await nextFrame()
        await whenStill()
        const prev = renderer.getRenderTarget()
        renderer.setRenderTarget(gameTarget())
        renderer.render(w.scene, w.camera)
        renderer.setRenderTarget(prev)
      }
      // Start fetching the dive's armour and fall a chapter ahead: they are its biggest files.
      if (name === 'village') for (const href of DIVE_FILES) if (!document.querySelector(`link[href="${href}"]`)) document.head.append(Object.assign(document.createElement('link'), { rel: 'prefetch', href, as: 'fetch', crossOrigin: 'anonymous' }))
      // The cards at the seams into Five (the leader) and out of it (the end), their own textures uploaded
      // now: both with the dive, in the pause at Four's end, each painted in one frame and uploaded in the next.
      if (name === five.FIRST || name === five.LAST) for (const spec of [CARDS.leader, CARDS.end]) await holdCard(spec)
      if (w.built !== false) warm[name] = true
    })().catch(e => { if (e !== ABORT) throw e; delete seen[name] }).finally(() => { compiling = compilingName = null })
  }
  const scratch = new THREE.WebGLRenderTarget(64, 64)

  // ------------------------------------------------------------ GPU memory
  // What a scene holds on the GPU, found by traversal: geometries (and instance buffers), materials, the
  // textures they and their uniforms use, and its lights' shadow maps.
  const holdings = root => {
    const geos = new Set(), mats = new Set(), texs = new Set(), lights = new Set(), inst = new Set()
    const tex = v => v?.isTexture && texs.add(v)
    root.traverse(o => {
      if (o.geometry) geos.add(o.geometry)
      if (o.isInstancedMesh) inst.add(o)
      if (o.isLight && o.castShadow) lights.add(o)
      for (const m of [o.material].flat()) {
        if (!m) continue
        mats.add(m)
        for (const v of Object.values(m)) tex(v)
        if (m.uniforms) for (const u of Object.values(m.uniforms)) tex(u?.value)
      }
    })
    return { geos, mats, texs, lights, inst }
  }
  const texBytes = t => {
    const im = t.image ?? {}
    if (im.data?.byteLength) return im.data.byteLength
    return (im.width ?? 0) * (im.height ?? 0) * (im.depth ?? 1) * 4 * (t.generateMipmaps && t.minFilter !== THREE.NearestFilter && t.minFilter !== THREE.LinearFilter ? 4 / 3 : 1)
  }
  const geoBytes = g => Object.values(g.attributes).reduce((b, a) => b + (a.array?.byteLength ?? a.data?.array?.byteLength ?? 0), g.index?.array.byteLength ?? 0)
  /** An estimate of what a scene (or a built world, by name) holds on the GPU, in MB. Dev measurements. */
  const gpuOf = root => {
    const h = holdings(root)
    let tx = 0, gx = 0, sh = 0
    for (const t of h.texs) tx += texBytes(t)
    for (const g of h.geos) gx += geoBytes(g)
    for (const i of h.inst) gx += i.instanceMatrix.array.byteLength + (i.instanceColor?.array.byteLength ?? 0)
    for (const l of h.lights) sh += l.shadow.mapSize.x * l.shadow.mapSize.y * 4 * (l.isPointLight ? 6 : 1)
    const mb = x => Math.round(x / 1e5) / 10
    return { textures: mb(tx), geometry: mb(gx), shadows: mb(sh), total: mb(tx + gx + sh), count: { textures: h.texs.size, geometries: h.geos.size, materials: h.mats.size } }
  }
  const gpu = () => ({
    info: { ...renderer.info.memory, programs: renderer.info.programs?.length ?? 0 },
    hall: gpuOf(scene),
    worlds: Object.fromEntries(Object.entries(built).map(([k, w]) => [k, { ...gpuOf(w.scene), warm: !!warm[k] }])),
  })
  /**
   * Free a built world's GPU memory and keep its objects: its geometries, instance buffers, textures
   * and shadow maps are disposed (its materials and programs are kept), except whatever the hall, another
   * built world or a film also uses (the traveller is shared). three.js re-creates each on its next use, so
   * prepare() warms the world again (re-uploading, not re-linking); until then render() holds its cover.
   * Returns false (and does nothing) while that world is compiling, or for a world not built or not whole.
   * Another world compiling is fine: nothing it holds is disposed (the shared check), so a reader who never
   * pauses still has worlds released behind him.
   */
  const release = name => {
    const w = built[name]
    if (!w || w.built === false || compilingName === name || !warm[name]) return false
    const mine = holdings(w.scene)
    const others = [scene, ...filmScenes, ...Object.entries(built).filter(([k]) => k !== name).map(([, o]) => o.scene)].map(holdings)
    const shared = kind => x => others.some(o => o[kind].has(x))
    const keep = new Set([noise, frameTex])
    for (const g of mine.geos) if (!shared('geos')(g)) g.dispose()
    for (const t of mine.texs) if (!keep.has(t) && !t.isRenderTargetTexture && !shared('texs')(t)) t.dispose()
    // Materials stay: disposing one deletes its program, and a return re-linked them all (~77 ms). Programs
    // are kilobytes; the memory is in the textures, geometry and shadow maps.
    for (const i of mine.inst) i.dispose()
    for (const l of mine.lights) if (l.shadow.map) l.shadow.dispose(), (l.shadow.map = l.shadow.mapPass = null)
    warm[name] = false
    delete seen[name]
    return true
  }
  const DIVE_FILES = ['/cinema/dive/suit.glb', '/cinema/dive/fall.glb']
  let fxWarm = false
  // The levels a covering transition leads into, and its kind; and what is drawn under a held cover.
  const INTO = Object.fromEntries([[SEAMS, LEVELS], [five.SEAMS, five.LEVELS]].flatMap(([S, L]) => S.map((s, k) => [L[k + 1].name, s.kind])))
  // Every world's grade, Four's and Five's; and the worlds that are ever drawn on the cinema's screen.
  const GRADE = { ...FOUR_GRADE, ...five.GRADE }
  const SCREENED = new Set([LAST, five.FIRST, five.LAST])
  const nothing = new THREE.Scene()
  // Warm each film once it loads, in idle time and never alongside prepare(): its shaders for the screen's
  // target and for the composer's (used once the camera is inside), its textures, and one draw. Without
  // this the first frame of each film compiled and uploaded mid-scroll in Chapter Two.
  const warmed = new Set()
  const warmFilm = (id, s) => {
    if (!s || warmed.has(id)) return
    warmed.add(id)
    const run = async () => {
      while (compiling) await compiling.catch(() => {})
      compiling = (async () => {
        s.scene.traverse(ownShadow)
        await offscreen(() => compileAsync(s.scene, s.camera), claim(film.rt))
        await offscreen(() => compileAsync(s.scene, s.camera))
        await uploadTextures(s.scene)
        await nextFrame()
        s.update(0)
        offscreen(() => renderer.render(s.scene, s.camera))
      })().catch(() => {}).finally(() => { compiling = null })
    }
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 2000 })
    else setTimeout(run, 500)
  }
  const filmScenes = new Set() // the films' scenes: they share the traveller's geometry and textures with the worlds (release)
  const loadFilm = id => getFilm().load(id).then(s => (s && filmScenes.add(s.scene), warmFilm(id, s), s))
  let gameRT = null
  // The screen's two big targets (Two's films, and the game or Five's worlds on the screen) never draw in
  // the same frame: only the one last drawn into holds GPU memory (~70 MB each with MSAA on a desktop);
  // the other is freed and three.js allocates it again on its next use.
  let screenRT = null
  const claim = rt => { if (screenRT && screenRT !== rt) screenRT.dispose(); return (screenRT = rt) }
  const gameTarget = () => claim(gameRT ??= new THREE.WebGLRenderTarget(mobile ? 1152 : 2048, Math.round((mobile ? 1152 : 2048) / FILM_ASPECT), { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 }))
  const showOnScreen = tex => {
    if (filmScreen.material.map === tex) return
    filmScreen.material.map = tex
    filmScreen.material.needsUpdate = true
  }
  const filmScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(SCREEN_W, SCREEN_H),
    new THREE.MeshBasicMaterial({ fog: false }), // opaque: the film's additive light piles alpha past 1
  )
  filmScreen.position.copy(SCREEN).add(new THREE.Vector3(0, 0, -0.02))
  filmScreen.rotation.y = Math.PI
  filmScreen.visible = false
  scene.add(filmScreen)

  // ------------------------------------------------------------ beam, dust, lens glow
  const beam = beamFrame(LENS, SCREEN, (SCREEN_W / 2) / (SCREEN.z - LENS.z), (SCREEN_H / 2) / (SCREEN.z - LENS.z), 0.09)
  const dust = makeDust(mobile ? 6000 : 11000, beam, new THREE.Box3(new THREE.Vector3(-10, 0, -11), new THREE.Vector3(10, 12, 15)), { reach: 27 })
  dust.material.uniforms.uDpr.value = dpr
  dust.material.uniforms.uSize.value = 7
  dust.material.uniforms.uAperture.value = 0.18
  dust.material.uniforms.uColor.value.setRGB(0.85, 0.92, 1).multiplyScalar(0.6)
  scene.add(dust)
  const glowMat = (kind, color, k) => new THREE.SpriteMaterial({ map: glowTexture(kind), color: new THREE.Color(color).multiplyScalar(k), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false })
  const flare = new THREE.Sprite(glowMat('radial', '#b3d1ff', 2.2))
  flare.scale.setScalar(1.7)
  flare.position.copy(LENS).add(new THREE.Vector3(0, 0, 0.12))
  const streak = new THREE.Sprite(glowMat('streak', '#5c9aff', 3))
  streak.scale.set(14, 0.2, 1)
  streak.position.copy(flare.position)
  scene.add(flare, streak)

  // ------------------------------------------------------------ post
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType })
  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)
  const vol = new VolumetricPass(camera, beam, noise, { scale: 0.5, steps: mobile ? 26 : 46 })
  vol.uniforms.uDensity.value = 0.6
  vol.uniforms.uMaxDist.value = 46
  composer.addPass(vol)
  const bloom = new BloomEffect({ mipmapBlur: true, intensity: 1.0, luminanceThreshold: 0.32, luminanceSmoothing: 0.3, radius: 0.74 })
  const toneMap = new ToneMappingEffect({ mode: ToneMappingMode.AGX })
  const vignette = new VignetteEffect({ offset: 0.28, darkness: 0.72 })
  const grain = new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT })
  const grainBase = mobile ? 0.1 : 0.16
  grain.blendMode.opacity.value = grainBase
  // Scanlines for a level's grade (levels.js GRADE.scan): at no opacity everywhere else.
  const scan = new ScanlineEffect({ blendFunction: BlendFunction.OVERLAY, density: 1.1 })
  scan.blendMode.opacity.value = 0
  composer.addPass(new EffectPass(camera, new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0008, 0.0005), radialModulation: true, modulationOffset: 0.25 }), bloom, toneMap, scan, vignette, grain))
  // The covering transitions between Chapter Four's levels: off (and free) unless one is on screen.
  const levelFx = new LevelFxPass(noise)
  composer.addPass(levelFx)
  const sketch = new SketchPass(camera, noise)
  composer.addPass(sketch)
  sketch.uniforms.uDpr.value = dpr

  // ------------------------------------------------------------ film frames on the screen
  // The spot's projective map is square; the screen fills its full width and a centred band of its height.
  const band = SCREEN_H / SCREEN_W
  let lastCard = ''
  const held = new Map() // key -> its own uploaded texture (CARDS)
  const holdCard = async spec => {
    if (held.has(spec.key)) return
    held.set(spec.key, null) // (claimed: card() shows the shared frame until it is uploaded)
    await nextFrame()
    const c = document.createElement('canvas')
    c.width = c.height = spec.size ?? frame.width
    paint(c, spec)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    await nextFrame()
    renderer.initTexture(tex)
    held.set(spec.key, tex)
  }
  function card(key, spec) {
    if (key === lastCard) return
    lastCard = key
    lamp.map = held.get(key) ?? frameTex
    if (held.get(key)) return
    paint(frame, spec)
    frameTex.needsUpdate = true
  }
  function paint(canvas, { kicker = '', title = '', field = ['#03060c', '#1a2a46'], ink = '#ffffff', glow = false } = {}) {
    // A CPU-backed canvas: uploading a GPU canvas after a redraw read it back and stalled a frame ~50 ms.
    const g = canvas.getContext('2d', { willReadFrequently: true })
    const S = canvas.width
    const h = S * band, y0 = (S - h) / 2
    g.fillStyle = '#000'
    g.fillRect(0, 0, S, S)
    const grad = g.createRadialGradient(S / 2, S / 2, h * 0.1, S / 2, S / 2, S * 0.62)
    grad.addColorStop(0, field[1])
    grad.addColorStop(1, field[0])
    g.fillStyle = grad
    g.fillRect(0, y0, S, h)
    g.fillStyle = ink
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    // An email of any length stays inside the screen; a portrait phone frames only its middle half.
    const fitFont = (text, px, font) => {
      g.font = font(px)
      const fit = Math.min(1, ((mobile ? 0.46 : 0.86) * S) / g.measureText(text).width)
      if (fit < 1) g.font = font(px * fit)
      return fit
    }
    if (kicker) {
      const mono = px => `500 ${Math.round(px)}px "Geist Mono Variable", monospace`
      let spaced = kicker.toUpperCase().split('').join(' ')
      // Too wide for the phone's crop: tighter (thin-space) tracking first, then a smaller size.
      if (mobile && fitFont(spaced, h * 0.05, mono) < 1) spaced = kicker.toUpperCase().split('').join('\u2009')
      fitFont(spaced, h * 0.05, mono)
      g.globalAlpha = 0.8
      g.fillText(spaced, S / 2, y0 + h * 0.28)
      g.globalAlpha = 1
    }
    if (title) {
      fitFont(title, h * 0.3, px => `620 semi-expanded ${Math.round(px)}px "Archivo Variable", sans-serif`)
      if (glow) {
        // Warm projector white with a halo, so the last card reads as lit while the house comes up.
        g.fillStyle = '#fff4e0'
        g.shadowColor = 'rgb(255 214 150 / 0.7)'
        g.shadowBlur = h * 0.08
        g.fillText(title, S / 2, y0 + h * 0.56)
        g.shadowBlur = 0
      }
      g.fillText(title, S / 2, y0 + h * 0.56)
    }
    // A film frame is never clean: faint grain and a soft gate edge.
    g.globalCompositeOperation = 'multiply'
    const edge = g.createLinearGradient(0, 0, S, 0)
    edge.addColorStop(0, '#555'); edge.addColorStop(0.08, '#fff'); edge.addColorStop(0.92, '#fff'); edge.addColorStop(1, '#555')
    g.fillStyle = edge
    g.fillRect(0, y0, S, h)
    g.globalCompositeOperation = 'source-over'
  }

  // ------------------------------------------------------------ per-frame state
  const look = new THREE.Vector3()
  const drawSize = new THREE.Vector2()
  const gradeNow = {}
  const timer = new THREE.Timer()
  let active = true, coldHold = false
  function resize(w, h) {
    renderer.setSize(w, h, false)
    composer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  /** Render resolution, lowered by the stage when a GPU can't keep up. Point sprites scale with it. */
  function setDpr(d) {
    renderer.setPixelRatio(d)
    dust.material.uniforms.uDpr.value = d
    starU.uDpr.value = d
    sketch.uniforms.uDpr.value = d
    const s = renderer.getSize(new THREE.Vector2())
    resize(s.x, s.y)
  }

  /**
   * state: { pos, target, fov, lamp (0..∞), pull, swirl, bloom, house (0..1), card: {key, ...},
   *          sketch: { r, origin, band, colourBehind } (the ink-drawing wave; omit for the plain world),
   *          project: { id, morph, fade, dissolve, spin } | null, flare }
   */
  function render(state) {
    if (!active) return
    const t = timer.update().getElapsed()
    camera.position.copy(state.pos)
    look.copy(state.target)
    camera.lookAt(look)
    if (state.fov && camera.fov !== state.fov) {
      camera.fov = state.fov
      camera.updateProjectionMatrix()
    }
    if (state.card) card(state.card.key, state.card)

    const lampK = state.lamp ?? 1
    // A shutter at 24 fps never gives perfectly even light.
    const flicker = 1 + 0.015 * Math.sin(Math.floor(t * 24) * 12.9898)
    // Like the end credits: the house lights come up while the film is still running.
    lamp.intensity = 1600 * lampK * (1 - 0.6 * (state.house ?? 0)) * flicker
    vol.uniforms.uTime.value = t
    vol.uniforms.uLamp.value = lampK * (1 - (state.house ?? 0) * 0.9)
    // Inside the beam you look along all of it at once: thin the haze there so it reads as light, not fog.
    const v = camera.position.clone().sub(beam.apexV)
    const bz = v.dot(beam.axis)
    const inside = bz > beam.z0 ? Math.max(Math.abs(v.dot(beam.right) / (bz * beam.tan.x)), Math.abs(v.dot(beam.up) / (bz * beam.tan.y))) : 9
    const inBeam = 1 - THREE.MathUtils.smoothstep(inside, 0.8, 1.25)
    vol.uniforms.uDensity.value = (state.density ?? 0.6) * (1 - 0.75 * inBeam)
    if (state.beamColor) vol.uniforms.uBeamColor.value.lerp(state.beamColor, 0.06)
    const du = dust.material.uniforms
    du.uTime.value = t
    du.uLamp.value = vol.uniforms.uLamp.value * (1 - 0.6 * inBeam) * (state.dust ?? 1)
    du.uPull.value = state.pull ?? 0
    du.uSwirl.value = state.swirl ?? 1
    du.uFocus.value = state.focus ?? 8
    bloom.intensity = state.bloom ?? 1
    // The lens only flares for someone looking into it, not from behind the projector.
    const facing = THREE.MathUtils.smoothstep(camera.position.clone().sub(LENS).normalize().dot(beam.axis), 0.1, 0.7)
    const fl = (state.flare ?? 1) * facing
    flare.material.color.setRGB(0.7, 0.82, 1).multiplyScalar(2.2 * fl)
    streak.material.color.setRGB(0.36, 0.6, 1).multiplyScalar(3 * Math.min(fl, 4))
    streak.scale.set(14 + 6 * fl, 0.2 + 0.06 * fl, 1)

    const hs = state.house ?? 0
    hallMat.uniforms.uHouse.value = hs
    hallMat.uniforms.uExposure.value = state.exposure ?? 1
    houseLight.intensity = hs * 1.4
    starU.uTime.value = t
    starU.uOn.value = 1 - hs * 0.85
    screenLight.intensity = 0.9 * (1 - hs)
    scene.fog.density = THREE.MathUtils.lerp(0.022, 0.012, hs)

    // Chapter Three's journey is its own world, drawn instead of the hall.
    // ...and so is each of Chapter Four's levels, one at a time: they swap under a covering transition.
    const game = state.game
    const jy = state.journey ? worlds.journey() : game ? worlds[game.level]() : null
    // Chapter Four ends on the cinema's screen: the game plays there, framed for it, while the hall is drawn.
    const onScreen = !!game?.onScreen
    if (game) {
      game.portrait = camera.aspect < 0.85 // on the screen too, so its centre crop matches the full-frame view
      game.mobile = mobile
    }
    // A level reached before it was prepared (a jump from the contents, or a scroll that never paused):
    // hold its transition's full cover, with nothing drawn behind it, until prepare() has it ready. On
    // the cinema's screen it is simply left off until then.
    const cold = !!game && (((!!INTO[game.level] || game.level === five.FIRST) && !warm[game.level]) || worlds[game.level]().built === false) // the coast, reached by a jump before its steps are done, is simply black for those frames
    urgent = cold ? game.level : null
    if (cold) urgentAt = performance.now()
    if (cold) prepare(game.level)
    const res = jy && !cold ? jy.update(state.journey ?? game, t, onScreen ? FILM_ASPECT : camera.aspect) : null
    // (Five's first world, reached cold by a jump or a slow network while its models still load, holds its own seam's cover.)
    const coldKind = INTO[game?.level] ?? (game?.level === five.FIRST ? five.SEAMS[0].kind : null)
    const fx = !!game && !onScreen && ((cold && !!coldKind) || !!game.kind)
    levelFx.enabled = fx
    if (fx) levelFx.set(cold ? coldKind : game.kind, cold ? 0.5 : game.phase, t)
    coldHold = cold && fx
    const grade = game ? Object.assign(gradeNow, GRADE[game.level], res?.grade) : null
    const walker = res?.here ?? null
    // The film: on the screen from the seats, or the whole frame once the camera is inside it.
    const f = jy ? null : state.film
    const inFilm = !!f && f.inside >= 1
    filmScreen.visible = !!f && !inFilm && (f.show ?? 1) > 0.001
    if (f) {
      f.portrait = camera.aspect < 0.85
      getFilm().update(f, t)
      filmScreen.material.color.setScalar(f.show ?? 1)
      showOnScreen(film.rt.texture)
      if (inFilm) film.cropFor(camera.aspect, renderer.getDrawingBufferSize(drawSize).y)
      else claim(film.rt), film.renderToTexture()
    }
    if (onScreen && !cold) {
      const prev = renderer.getRenderTarget()
      renderer.setRenderTarget(gameTarget())
      renderer.clear()
      renderer.render(jy.scene, jy.camera)
      renderer.setRenderTarget(prev)
      showOnScreen(gameRT.texture)
      filmScreen.visible = (game.show ?? 1) > 0.001
      filmScreen.material.color.setScalar(game.show ?? 1)
    }
    const away = onScreen ? null : jy ?? (inFilm ? film : null) // a world other than the hall fills the frame
    renderPass.mainScene = away ? (cold ? nothing : away.scene) : scene
    renderPass.mainCamera = away ? away.camera : camera
    vol.enabled = !away
    grain.blendMode.opacity.value = grainBase * (res?.blocks && !onScreen ? 0.18 : away ? grade?.grain ?? 0.45 : 1) // the hall keeps its film grain; the painted worlds read cleaner, the block world cleanest
    // Backing out of the screen at the end of Chapter Four, the game's own grade gives way to the hall's
    // as the hall comes into view (k: 0 inside the screen, 1 at the seats), so nothing jumps at the cut.
    const k = onScreen ? game.back ?? 1 : 1
    const own = grade ?? GRADE.arcade // the films and the journey are graded like the coast
    scan.blendMode.opacity.value = grade ? grade.scan * (onScreen ? 1 - k : 1) : 0
    vignette.darkness = away ? own.vignette : THREE.MathUtils.lerp(own.vignette, 0.72, k) // a film is graded on its own; the hall's heavy vignette would muddy it
    // The films and the journey are bright, painted daylight: bloom only their true highlights and keep
    // their colour (Neutral); the dark hall keeps AgX, which holds the lamp's flood gracefully.
    const mode = away || onScreen ? ToneMappingMode.NEUTRAL : ToneMappingMode.AGX
    if (toneMap.mode !== mode) toneMap.mode = mode
    bloom.luminanceMaterial.threshold = away ? own.threshold : THREE.MathUtils.lerp(own.threshold, 0.32, k)
    if (away) bloom.intensity = own.bloom + (res?.dream ?? 0) * 0.9 // the arcade dance blooms softer and wider
    else if (onScreen) bloom.intensity = THREE.MathUtils.lerp(own.bloom, bloom.intensity, k)
    // The seams: the world as an ink drawing on the book's paper, and the wave between the two.
    const sk = state.sketch
    const su = sketch.uniforms
    sketch.cam = away ? away.camera : camera
    su.uR.value = sk ? sk.r : 1e5
    if (sk) {
      su.uOrigin.value.copy(sk.follow && walker ? walker : sk.origin)
      su.uBand.value = sk.band ?? 1.2
      su.uColorBehind.value = sk.colourBehind === false ? 0 : 1
      su.uPlane.value = sk.dir ? 1 : 0
      if (sk.dir) su.uDir.value.copy(sk.dir)
      su.uLines.value = sk.ink ?? 1
      // Each seam's own light: a tint (two-toned along the front), or the hue of the world it reveals.
      su.uTint.value.set(sk.tint ?? '#ffe2b0')
      su.uTint2.value.set(sk.tint2 ?? sk.tint ?? '#ffe2b0')
      su.uAuto.value = sk.tint ? 0 : 1
      su.uGrid.value = sk.grid ?? 0.4
      su.uShimmer.value = sk.shimmer ?? 0.8
      su.uRaw.value = sk.raw ? 1 : 0
    }
    su.uTime.value = t
    composer.render()
  }

  card('prologue', { kicker: 'Now showing', title: 'Tejas Govind' })
  // The two bakes' uploads and the hall's programs each in a frame of their own, not all in the first one
  // (~300 ms together on the desktop), so the landing answers the pointer sooner.
  renderer.initTexture(show)
  await nextFrame()
  renderer.initTexture(house)
  await nextFrame()
  await offscreen(() => compileAsync(scene, camera), composer.inputBuffer).catch(() => {})
  await nextFrame()
  // Compile both grades now, each in a frame of its own (the post's programs: ~90 ms a grade, the hall's
  // own one otherwise landing on the first frame drawn), so crossing into a film doesn't stall either.
  toneMap.mode = ToneMappingMode.NEUTRAL
  composer.render()
  await nextFrame()
  toneMap.mode = ToneMappingMode.AGX
  composer.render()
  onProgress?.(1)
  return {
    renderer, scene, camera, render, resize, loadFilm, prepare, release, setDpr, get dpr() { return renderer.getPixelRatio() },
    /** Built, compiled, uploaded and drawn once whole: crossing into it will not stall. */
    isWarm: name => !!warm[name],
    /** Set by render(): a world reached before it was ready is held under its seam's full cover this frame. */
    get held() { return coldHold },
    get busy() { return compiling ? compilingName ?? 'film' : null }, // what prepare() (or a film's warm-up) is compiling
    /** Set by the render loop every frame: the last frame's interval (ms), and whether the reader is still. */
    set gap(v) { gap = v; if (v > 0 && v < 100) pace += (v - pace) * 0.03 },
    /** The last frame ran on time for this device (prepare steps wait for one). */
    get calm() { return calm() },
    set still(v) { still = v },
    setActive: v => { active = v },
    debug: { built, warm, gpu, vol, bloom, toneMap, grain, dust, lamp, hallMat, seats, projector, screenLight, hemi, bulb, flare, streak, levelFx, scan },
  }
}
