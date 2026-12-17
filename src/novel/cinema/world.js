import * as THREE from 'three'
import { compilePasses, compilePrograms, loadTextureImage } from '../lib/webgl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import {
  EffectComposer, RenderPass, Effect, EffectPass, BloomEffect, ChromaticAberrationEffect, NoiseEffect,
  VignetteEffect, ToneMappingEffect, ToneMappingMode, BlendFunction, ScanlineEffect, ShaderPass,
} from 'postprocessing'
import { noiseVolume, beamFrame, VolumetricPass, makeDust, glowTexture } from './core'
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
import { makeCurtains, PIC_ROOM, SCREENING_LIGHT, theaterSeating, TheaterFocusPass } from './theater'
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
  end: { key: 'end', kicker: 'Thanks for reading', title: 'Tejas Govind', glow: true, field: ['#04060b', '#19233a'], size: 1024 },
}
export const SCREEN_W = 18, SCREEN_H = 7.5
const FILM_ASPECT = SCREEN_W / SCREEN_H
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
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHouse: { value: 0 }, uExposure: { value: 1 }, uDetailK: { value: 0.9 }, uPic: { value: [new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0)] }, uLog: { value: new THREE.Vector2(gains.show.a, Math.log1p(gains.show.rmax * gains.show.a)) } }]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute vec2 uv1; attribute vec2 uv2; // the bake's detail UVs and material id (scripts/cinema/bake.py)
      varying vec2 vUv; varying vec2 vDet; varying float vMid; varying vec3 vWorld;
      void main() {
        vUv = uv;
        vDet = uv1;
        vMid = uv2.x;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform sampler2D tShow; uniform sampler2D tHouse; uniform sampler2D tDetail;
      uniform float uHouse; uniform float uExposure; uniform vec2 uLog; uniform float uDetailK;
      varying vec2 vUv; varying vec2 vDet; varying float vMid; varying vec3 vWorld;
      ${SCREENING_LIGHT}
      // The bakes are log-encoded radiance (see the Blender bake script): r = (exp(c * L) - 1) / A.
      vec3 radiance(vec3 c) { return (exp(c * uLog.y) - 1.0) / uLog.x; }
      // The picture on the screen as the room's light (Chapter Five): the screen's left, middle and right
      // thirds as three soft sources in its plane, each with that third's average colour (uPic, black elsewhere).
      // No shadows; the face's normal comes from the surface itself (the bake carries none).
      vec3 pictureLight() {
        if (uPic[0].r + uPic[1].r + uPic[2].r + uPic[0].g + uPic[1].g + uPic[2].g + uPic[0].b + uPic[1].b + uPic[2].b <= 0.0) return vec3(0.0);
        vec3 n = cross(dFdx(vWorld), dFdy(vWorld));
        n *= inversesqrt(max(dot(n, n), 1e-12));
        vec3 sum = vec3(0.0);
        for (int k = 0; k < 3; k++) {
          vec3 l = vec3(6.0 - 6.0 * float(k), ${SCREEN.y.toFixed(2)}, ${SCREEN.z.toFixed(2)}) - vWorld; // +x is the picture's left
          float d2 = dot(l, l);
          l *= inversesqrt(d2);
          // (a wide source: the light wraps a little past the horizon of each face; it leaves the screen's own wall dark)
          sum += uPic[k] * max(dot(n, l) + 0.25, 0.0) / 1.25 * smoothstep(0.0, 0.25, l.z) / (d2 + 40.0);
        }
        return sum;
      }
      void main() {
        vec3 a = radiance(texture2D(tShow, vUv).rgb);
        vec3 b = radiance(texture2D(tHouse, vUv).rgb);
        // Real surface under the baked light: carpet pattern, wall fabric, board-marked concrete, velvet.
        vec4 dt = texture2D(tDetail, vDet);
        float id = floor(vMid);
        float c = id < 1.5 ? dt.r : id < 2.5 ? dt.g : id < 3.5 ? dt.b : dt.a;
        float detail = id < 0.5 ? 1.0 : 1.0 + (c - 0.5) * 2.0 * uDetailK;
        // The house bake stands in for each surface's own colour under the picture's light (red curtains stay red).
        vec3 tone = b / (max(b.r, max(b.g, b.b)) + 1e-4);
        vec3 lit = mix(a, b, uHouse) * uExposure * detail + pictureLight() * mix(vec3(1.0), tone, 0.6) * mix(1.0, detail, 0.35);
        if (uScreening > 0.0) lit = mix(lit, auditorium(lit, id, detail), uScreening);
        if (id == 1.0 && uAfterglow.y > 0.0) {
          lit += reflectionAt(vWorld.xz) * (0.4 + 0.42 * detail);
        }
        gl_FragColor = vec4(lit, 1.0);
        #include <fog_fragment>
      }`,
    fog: true,
  })
  m.uniforms.tShow = { value: show }
  m.uniforms.tHouse = { value: house }
  m.uniforms.tDetail = { value: detail }
  m.uniforms.uScreening = { value: 0 }
  m.uniforms.uAfterglow = { value: new THREE.Vector2() }
  m.uniforms.uDraw = { value: 0 }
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

// Fetch and decode the booth independently of renderer creation. The stage
// owns this promise so an early jump can join a load already in progress.
export function loadCinemaAssets() {
  const loadTex = async (url, flip = false) => {
    const image = await loadTextureImage(url, flip)
    const t = new THREE.Texture(image)
    t.colorSpace = THREE.NoColorSpace
    t.flipY = flip
    t.anisotropy = 4
    t.needsUpdate = true
    return t
  }
  // Both get the 2048 px set: side by side with the 4096 px one (booth, hall, Two's seam, epilogue) no
  // difference shows in the dark hall, and it saves ~134 MB of GPU memory and ~200 ms of upload frames.
  const bake = '_2k'

  // ------------------------------------------------------------ the baked hall
  const detailTex = loadTex('/cinema/hall_detail.webp', true).then(t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = THREE.NoColorSpace
    t.anisotropy = 8
    return t
  })
  return Promise.all([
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
}

export async function createCinema(canvas, { mobile = false, onProgress, assets = loadCinemaAssets() } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, powerPreference: 'high-performance' })
  // Cache this synchronous driver query before queuing the room's shaders.
  renderer.capabilities.getMaxAnisotropy()
  const dpr = Math.min(devicePixelRatio, mobile ? 1.5 : 1.75)
  renderer.setPixelRatio(dpr)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.debug.checkShaderErrors = import.meta.env.DEV // the check reads each program's log synchronously on its first use
  RectAreaLightUniformsLib.init()
  const compileAsync = (root, cam) => compilePrograms(renderer, root, cam)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#010205')
  scene.fog = new THREE.FogExp2('#03050b', 0.022)
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 120)
  const noise = noiseVolume(64)
  const [hallGltf, show, house, gains, seatGltf, projGltf, detail] = await assets
  await new Promise(requestAnimationFrame)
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
  const frameSeats = theaterSeating(seats, hallMat.uniforms)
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
  const screenLight = new THREE.RectAreaLight('#a9c6ff', 0.9, SCREEN_W, SCREEN_H) // (its colour and level are set each frame: render)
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
  // Only the standalone film lab still uses the five original project scenes.
  let film = null
  const getFilm = createFilm => {
    if (!film) {
      film = createFilm(renderer, { mobile, loader })
      filmScreen.material.map = film.rt.texture
      filmScreen.material.needsUpdate = true
      // Compile and first-draw the screen now (compile skips hidden meshes; the driver finishes a shader
      // on its first draw).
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
      if (name === LAST) {
        // The game leaves through the cinema's screen: make its screen target now and draw this world
        // into it once, not mid-seam.
        await nextFrame()
        await whenStill()
        const prev = renderer.getRenderTarget()
        renderer.setRenderTarget(gameTarget())
        renderer.render(w.scene, w.camera)
        renderer.setRenderTarget(prev)
      }
      // Five's worlds all play on the screen, through the picture's own post (below): with the first of
      // them prepared, its buffers are made and its grade's program compiled and drawn once, on a still frame.
      if (!picWarm && five.GRADE[name]) {
        picWarm = true
        await nextFrame()
        await whenStill()
        sizePicture(theaterWidth())
        const prev = renderer.getRenderTarget()
        await offscreen(() => compileAsync(picFx.scene, picFx.camera), pic.outputBuffer)
        await compileAsync(focus.scene, focus.camera)
        picRender.mainScene = w.scene
        picRender.mainCamera = w.camera
        picFx.enabled = true
        pic.render()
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
  let fxWarm = false, picWarm = false
  // The levels a covering transition leads into, and its kind; and what is drawn under a held cover.
  const INTO = Object.fromEntries([[SEAMS, LEVELS], [five.SEAMS, five.LEVELS]].flatMap(([S, L]) => S.map((s, k) => [L[k + 1].name, s.kind])))
  // Every world's grade, Four's and Five's.
  const GRADE = { ...FOUR_GRADE, ...five.GRADE }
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
  const loadFilm = async id => {
    const { createFilm } = await import('./film')
    const scene = await getFilm(createFilm).load(id)
    if (scene) filmScenes.add(scene.scene)
    warmFilm(id, scene)
    return scene
  }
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

  // ------------------------------------------------------------ the picture (Chapter Five)
  const curtains = makeCurtains(detail, hallMat.uniforms.uDraw)
  scene.add(curtains)
  // Five's scenes are watched from a seat: each world is drawn at the screen's aspect into a post of its
  // own (its grade: bloom, tone mapping, scanlines, vignette, grain; then the covering transitions), sized
  // to what the screen measures on the display, and the result is shown on the screen in the hall. The
  // hall's post then runs over the whole frame, so the picture is handed to it as what the hall's tone
  // mapping (Neutral) turns back into the picture: the grade is the picture's alone, the hall keeps its own.
  const picture = new THREE.Mesh(filmScreen.geometry, new THREE.ShaderMaterial({
    uniforms: { tPic: { value: null }, uShow: { value: 1 }, uScreening: hallMat.uniforms.uScreening },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tPic; uniform float uShow, uScreening; varying vec2 vUv;
      void main() {
        // The picture's post leaves the colour the display should show (the site shows its post's output as it is),
        // dimmed here by the fade. Then the inverse of three's NeutralToneMapping (its highlight shoulder, then its
        // toe), so the hall's own tone mapping lands on this colour again. Whites stop at 0.97: past it the inverse runs away.
        vec2 margin = min(vUv, 1.0 - vUv) / fwidth(vUv);
        float edge = mix(1.0, smoothstep(0.0, 1.2, min(margin.x, margin.y)), uScreening);
        vec3 c = clamp(texture2D(tPic, vUv).rgb, 0.0, 1.0) * (uShow * edge);
        float peak = max(c.r, max(c.g, c.b));
        if (peak > 0.76) c *= (0.52 + 0.0576 / (1.0 - min(peak, 0.97))) / peak;
        float low = min(c.r, min(c.g, c.b));
        c += (low < 0.04 ? 0.4 * sqrt(max(low, 0.0)) : low + 0.04) - low;
        gl_FragColor = vec4(c, 1.0);
      }`,
    fog: false,
  }))
  picture.position.copy(filmScreen.position)
  picture.rotation.y = Math.PI
  picture.visible = false
  scene.add(picture)
  const pic = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: mobile ? 0 : 4 })
  pic.autoRenderToScreen = false
  pic.outputBuffer.samples = 0 // only the world's own draw (into the input buffer) needs the samples
  const picRender = new RenderPass(nothing, camera)
  const picBloom = new BloomEffect({ mipmapBlur: true, intensity: 1.0, luminanceThreshold: 0.7, luminanceSmoothing: 0.3, radius: 0.74 })
  const picVignette = new VignetteEffect({ offset: 0.28, darkness: 0.5 })
  const picGrain = new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT })
  // Restore detail before Neutral compresses the toe. Scale all channels together
  // to keep the hue, and leave true blacks, speculars and transition whites alone.
  const fill = new THREE.Uniform(0)
  const picFill = new Effect('ProjectionFill', /* glsl */ `
    uniform float fill;
    void mainImage(const in vec4 color, const in vec2 uv, out vec4 result) {
      float peak = max(color.r, max(color.g, color.b));
      float shadows = 1.0 - smoothstep(0.0, 0.55, peak);
      result = vec4(color.rgb * (1.0 + fill * shadows * shadows), color.a);
    }`, { blendFunction: BlendFunction.NORMAL, uniforms: new Map([['fill', fill]]) })
  const picScan = new ScanlineEffect({ blendFunction: BlendFunction.OVERLAY, density: 1.1 })
  picScan.blendMode.opacity.value = 0
  const picFx = new LevelFxPass(noise)
  const picFringe = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0008, 0.0005), radialModulation: true, modulationOffset: 0.25 })
  pic.addPass(picRender)
  pic.addPass(new EffectPass(camera, picFringe, picBloom, picFill, new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }), picScan, picVignette, picGrain))
  pic.addPass(picFx)
  // Its size is set here alone (EffectComposer.setSize would resize the canvas): the screen's width on the
  // display in device pixels, in steps so a browser's toolbar sliding away doesn't reallocate it.
  const picSize = new THREE.Vector2()
  const sizePicture = px => {
    const w = Math.min(mobile ? 1152 : 2048, Math.max(256, Math.ceil(px / 64) * 64)), h = Math.round(w / FILM_ASPECT)
    if (picSize.x === w) return
    picSize.set(w, h)
    pic.inputBuffer.setSize(w, h)
    pic.outputBuffer.setSize(w, h)
    for (const pass of pic.passes) pass.setSize(w, h)
  }
  /** The screen's width from Five's seat, in device pixels, for a frame of this size (timeline.js gives the share). */
  let theaterShare = 0.84
  const theaterWidth = () => theaterShare * renderer.getDrawingBufferSize(drawSize).x
  // The picture's light on the room: its left, middle and right thirds averaged (a 32x16 copy of the frame,
  // read back a frame or two late without stalling), eased, and given to the hall's surfaces (uPic), the
  // seats (the screen's area light) and the beam's haze.
  const avgRT = new THREE.WebGLRenderTarget(32, 16, { depthBuffer: false })
  const avgPass = new ShaderPass(new THREE.ShaderMaterial({
    uniforms: { tPic: { value: null } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tPic; varying vec2 vUv;
      void main() {
        vec3 c = vec3(0.0);
        for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) c += texture2D(tPic, vUv + (vec2(float(x), float(y)) - 1.5) / vec2(128.0, 64.0)).rgb;
        gl_FragColor = vec4(c / 16.0, 1.0);
      }`,
    depthWrite: false,
    depthTest: false,
  }), 'tPic')
  const avgBuf = new Uint8Array(32 * 16 * 4), picSeen = [0, 0, 0, 0, 0, 0, 0, 0, 0], picLight = hallMat.uniforms.uPic.value, picAll = new THREE.Color()
  let reading = false, picFresh = false
  const readPicture = buffer => {
    if (reading) return
    avgPass.render(renderer, buffer, avgRT)
    reading = true
    const pending = renderer.readRenderTargetPixelsAsync(avgRT, 0, 0, 32, 16, avgBuf)
    // Three rebinds its pack buffer after the fence. Release the binding in the meantime
    // so the next synchronous read (e.g. the scene timing lab) can write into a typed array.
    const gl = renderer.getContext()
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    pending.then(() => {
      picSeen.fill(0)
      // (display values: averaged as light, so a small bright thing counts for what it throws, then back)
      for (let i = 0; i < avgBuf.length; i += 4) { const k = Math.min(2, Math.floor(((i >> 2) % 32) / 10.67)) * 3; for (let c = 0; c < 3; c++) picSeen[k + c] += (avgBuf[i + c] / 255) ** 2.2 }
      for (let k = 0; k < 9; k++) picSeen[k] = (picSeen[k] / (k < 6 ? 176 : 160)) ** (1 / 2.2) // 11, 11 and 10 columns of 16 rows
      picFresh = true
    }).catch(() => {}).finally(() => { reading = false })
  }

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
  const volSteps = mobile ? 26 : 46
  const vol = new VolumetricPass(camera, beam, noise, { scale: 0.5, steps: volSteps })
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
  const fringe = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0008, 0.0005), radialModulation: true, modulationOffset: 0.25 })
  const gradePass = new EffectPass(camera, fringe, bloom, toneMap, scan, vignette, grain)
  composer.addPass(gradePass)
  // The covering transitions between Chapter Four's levels: off (and free) unless one is on screen.
  const levelFx = new LevelFxPass(noise)
  composer.addPass(levelFx)
  const focus = new TheaterFocusPass(camera, hallMat.uniforms.uScreening)
  focus.enabled = false
  composer.addPass(focus)
  const sketch = new SketchPass(camera, noise)
  composer.addPass(sketch)
  focus.renderToScreen = true // only one of these two final passes runs
  sketch.uniforms.uDpr.value = dpr

  // ------------------------------------------------------------ film frames on the screen
  // The spot's projective map is square; the screen fills its full width and a centred band of its height.
  const band = SCREEN_H / SCREEN_W
  // The visible part of the projection follows the viewport, independent
  // of the GPU quality profile chosen when the cinema was first loaded.
  const cardWidth = aspect => aspect < .54 ? .44 : aspect < .8 ? .59 : .86
  let titleWidth = cardWidth(innerWidth / innerHeight)
  let lastCard = ''
  const held = new Map() // key -> its own uploaded texture (CARDS)
  const holdCard = async spec => {
    if (held.has(spec.key)) return
    held.set(spec.key, null) // (claimed: card() shows the shared frame until it is uploaded)
    await nextFrame()
    const c = document.createElement('canvas')
    c.width = c.height = spec.size ?? frame.width
    const paintedWidth = titleWidth
    paint(c, spec)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    await nextFrame()
    if (paintedWidth !== titleWidth) paint(c, spec)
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
    // A portrait phone frames only the middle of the screen.
    const fitFont = (text, px, font) => {
      g.font = font(px)
      const fit = Math.min(1, (titleWidth * S) / g.measureText(text).width)
      if (fit < 1) g.font = font(px * fit)
      return fit
    }
    if (kicker) {
      const mono = px => `500 ${Math.round(px)}px "Geist Mono Variable", monospace`
      let spaced = kicker.toUpperCase().split('').join(' ')
      // Too wide for the phone's crop: tighter (thin-space) tracking first, then a smaller size.
      if (titleWidth < .86 && fitFont(spaced, h * 0.05, mono) < 1) spaced = kicker.toUpperCase().split('').join('\u2009')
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
  // The picture's light: how strongly it lights the hall's surfaces and the seats; the hall's post under a picture.
  const PIC_SEATS = 0.4
  const HALL_FILM = { vignette: 0.5, threshold: 1.3, bloom: 0.25, grain: 0.15, fringe: 0.25 }
  const SCREEN_GLOW = new THREE.Color('#a9c6ff'), WHITE = new THREE.Color(1, 1, 1), beamTint = new THREE.Color()
  const corner = new THREE.Vector3()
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
    const nextWidth = cardWidth(camera.aspect)
    if (nextWidth !== titleWidth) {
      titleWidth = nextWidth
      lastCard = ''
      const end = held.get('end')
      if (end) {
        paint(end.image, CARDS.end)
        end.needsUpdate = true
      }
    }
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
   * state.game (a level of Four's or a world of Five's): { level, p, kind, phase, still }, and when it plays on
   *   the cinema's screen { onScreen, show (0..1), back (Four's back-out) | theater (0..1) and share (Five: the
   *   picture path) }; state.breathe: the seat's drift in metres.
   * state: { pos, target, fov, lamp (0..∞), pull, swirl, bloom, house (0..1), card: {key, ...},
   *          sketch: { r, origin, band, colourBehind } (the ink-drawing wave; omit for the plain world),
   *          project: { id, morph, fade, dissolve, spin } | null, flare }
   */
  function render(state) {
    if (!active) return
    const t = timer.update().getElapsed()
    const screening = state.screening ?? 0
    const hallTime = screening && state.game?.still ? 0 : t
    camera.position.copy(state.pos)
    look.copy(state.target)
    // Five's seat breathes: a slow drift of a few centimetres, never under reduced motion.
    const br = state.game?.still ? 0 : state.breathe ?? 0
    if (br) camera.position.x += Math.sin(t * 0.21) * br, camera.position.y += Math.sin(t * 0.33 + 1.3) * br * 0.4, camera.position.z += Math.sin(t * 0.17 + 0.6) * br
    camera.lookAt(look)
    if (state.fov && camera.fov !== state.fov) {
      camera.fov = state.fov
      camera.updateProjectionMatrix()
    }
    if (state.card) card(state.card.key, state.card)

    const lampK = state.lamp ?? 1
    const curtain = state.curtain ?? 0
    curtains.visible = curtain > 0
    hallMat.uniforms.uDraw.value = curtain
    curtains.material.uniforms.uLeader.value = lampK / 9
    // A shutter at 24 fps never gives perfectly even light.
    const flicker = 1 + 0.015 * Math.sin(Math.floor(t * 24) * 12.9898)
    // Like the end credits: the house lights come up while the film is still running.
    lamp.intensity = 1600 * lampK * (1 - 0.6 * (state.house ?? 0)) * flicker
    vol.uniforms.uTime.value = hallTime
    vol.uniforms.uLamp.value = lampK * (1 - (state.house ?? 0) * 0.9)
    // Inside the beam you look along all of it at once: thin the haze there so it reads as light, not fog.
    const v = camera.position.clone().sub(beam.apexV)
    const bz = v.dot(beam.axis)
    const inside = bz > beam.z0 ? Math.max(Math.abs(v.dot(beam.right) / (bz * beam.tan.x)), Math.abs(v.dot(beam.up) / (bz * beam.tan.y))) : 9
    const inBeam = 1 - THREE.MathUtils.smoothstep(inside, 0.8, 1.25)
    vol.uniforms.uDensity.value = (state.density ?? 0.6) * (1 - 0.75 * inBeam)
    if (state.beamColor) vol.uniforms.uBeamColor.value.lerp(state.beamColor, 0.06)
    const du = dust.material.uniforms
    du.uTime.value = hallTime
    du.uLamp.value = vol.uniforms.uLamp.value * (1 - 0.6 * inBeam) * (state.dust ?? 1)
    du.uPull.value = state.pull ?? 0
    du.uSwirl.value = state.swirl ?? 1
    du.uFocus.value = state.focus ?? 8
    if (curtain > 0) {
      // Light in the port while the curtains meet, even with the leader dimmed.
      vol.uniforms.uLamp.value = THREE.MathUtils.lerp(vol.uniforms.uLamp.value, 1.4 + lampK * 0.18, curtain)
      du.uLamp.value = THREE.MathUtils.lerp(du.uLamp.value, 0.14, curtain)
    }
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
    hallMat.uniforms.uScreening.value = screening
    hallMat.uniforms.uAfterglow.value.set(state.reflection ?? 0, state.reflectionLight ?? 0)
    frameSeats(camera)
    houseLight.intensity = hs * 1.4
    starU.uTime.value = hallTime
    starU.uOn.value = 1 - hs * 0.85
    stars.position.y = -0.72 * screening // below the acoustic baffles from Five's back row
    scene.fog.density = THREE.MathUtils.lerp(0.022, 0.012, hs)

    // Chapter Three's journey is its own world, drawn instead of the hall.
    // ...and so is each of Chapter Four's levels, one at a time: they swap under a covering transition.
    const game = state.game
    const jy = state.journey ? worlds.journey() : game ? worlds[game.level]() : null
    // Chapter Four ends on the cinema's screen: the game plays there, framed for it, while the hall is drawn.
    const onScreen = !!game?.onScreen
    // Chapter Five plays there throughout, as a picture with its own post (theater: 0..1, how far the hall's
    // post has stepped back for it), always in its landscape framing.
    const th = onScreen ? game.theater : undefined, theater = th !== undefined
    if (game) {
      game.portrait = !theater && camera.aspect < 0.85 // Four's last world on the screen: its centre crop matches the full-frame view
      game.mobile = mobile
    }
    if (theater) {
      theaterShare = game.share ?? theaterShare
      sizePicture(theaterWidth())
    }
    // Under a picture the hall holds still: the lamp's shadow map is drawn once more and kept, and the faint
    // beam is marched in fewer steps.
    const settled = theater && th >= 1
    if (settled && lamp.shadow.autoUpdate) lamp.shadow.needsUpdate = true
    lamp.shadow.autoUpdate = !settled
    vol.uniforms.uSteps.value = settled ? Math.min(volSteps, 24) : volSteps
    // A level reached before it was prepared (a jump from the contents, or a scroll that never paused):
    // hold its transition's full cover, with nothing drawn behind it, until prepare() has it ready. On
    // the cinema's screen it is simply left off until then.
    const cold = !!game && (((!!INTO[game.level] || game.level === five.FIRST) && !warm[game.level]) || worlds[game.level]().built === false) // the coast, reached by a jump before its steps are done, is simply black for those frames
    urgent = cold ? game.level : null
    if (cold) urgentAt = performance.now()
    if (cold) prepare(game.level)
    // A world sizes its points and hairlines by the drawing buffer: for the picture that is the picture's own size.
    const bufferSize = renderer.getDrawingBufferSize
    if (theater) renderer.getDrawingBufferSize = v => v.copy(picSize)
    let res = null
    try { res = jy && !cold ? jy.update(state.journey ?? game, t, onScreen ? FILM_ASPECT : camera.aspect) : null } finally { renderer.getDrawingBufferSize = bufferSize }
    // (Five's first world, reached cold by a jump or a slow network while its models still load, holds its own seam's cover.)
    const coldKind = INTO[game?.level] ?? (game?.level === five.FIRST ? five.SEAMS[0].kind : null)
    // A transition covers the frame in Four and the picture in Five (it is part of the film there).
    const fx = !!game && (theater || !onScreen) && ((cold && !!coldKind) || !!game.kind)
    levelFx.enabled = fx && !theater
    picFx.enabled = fx && theater
    if (fx) (theater ? picFx : levelFx).set(cold ? coldKind : game.kind, cold ? 0.5 : game.phase, t)
    coldHold = cold && fx
    const grade = game ? Object.assign(gradeNow, GRADE[game.level], res?.grade) : null
    const walker = res?.here ?? null
    // The film: on the screen from the seats, or the whole frame once the camera is inside it.
    const f = jy || !film ? null : state.film
    const inFilm = !!f && f.inside >= 1
    filmScreen.visible = !!f && !inFilm && (f.show ?? 1) > 0.001
    if (f) {
      f.portrait = camera.aspect < 0.85
      film.update(f, t)
      filmScreen.material.color.setScalar(f.show ?? 1)
      showOnScreen(film.rt.texture)
      if (inFilm) film.cropFor(camera.aspect, renderer.getDrawingBufferSize(drawSize).y)
      else claim(film.rt), film.renderToTexture()
    }
    picture.visible = false
    if (theater) {
      // The picture: the world (or nothing, under a held cover) through its own grade and the transition.
      const own = grade
      picRender.mainScene = cold ? nothing : jy.scene
      picRender.mainCamera = jy.camera
      picBloom.intensity = own.bloom + (res?.dream ?? 0) * 0.9
      picBloom.luminanceMaterial.threshold = own.threshold
      fill.value = screening * (own.fill ?? 0)
      picFringe.offset.set(0.0008, 0.0005).multiplyScalar(1 - 0.44 * screening)
      picVignette.darkness = own.vignette
      picScan.blendMode.opacity.value = own.scan
      picGrain.blendMode.opacity.value = grainBase * (own.grain ?? 0.45)
      const show = cold && !fx ? 0 : game.show ?? 1
      picture.material.uniforms.uShow.value = show
      picture.visible = show > 0.001
      if (picture.visible) {
        const prev = renderer.getRenderTarget()
        pic.render()
        // The transition adds a second swap to the picture's own grade.
        const done = picFx.enabled ? pic.inputBuffer : pic.outputBuffer
        readPicture(done)
        renderer.setRenderTarget(prev)
        picture.material.uniforms.tPic.value = done.texture
      } else {
        picSeen.fill(0)
        picFresh = true
      }
      filmScreen.visible = false
      // Four's screen target is not needed again until the reader scrolls back up into Four's last frames.
      if (th >= 1 && gameRT && screenRT === gameRT) gameRT.dispose(), (screenRT = null)
    } else if (!reading && !picFresh && picAll.r + picAll.g + picAll.b > 0) picSeen.fill(0), (picFresh = true) // the picture is gone: so is its light
    // The room in the picture's light. Eased over a few frames (the read-back steps; a strike still lands at once).
    const showK = theater ? picture.material.uniforms.uShow.value : 0
    if (picFresh || theater) {
      const ease = 1 - Math.exp(-Math.min(0.1, timer.getDelta()) * 14)
      picAll.setRGB(0, 0, 0)
      for (let k = 0; k < 3; k++) {
        const c = picLight[k]
        c.r += (picSeen[k * 3] * showK * PIC_ROOM - c.r) * ease
        c.g += (picSeen[k * 3 + 1] * showK * PIC_ROOM - c.g) * ease
        c.b += (picSeen[k * 3 + 2] * showK * PIC_ROOM - c.b) * ease
        picAll.r += c.r / 3, picAll.g += c.g / 3, picAll.b += c.b / 3
      }
      if (picAll.r + picAll.g + picAll.b < 1e-5) { for (const c of picLight) c.setRGB(0, 0, 0); picAll.setRGB(0, 0, 0); picFresh = false }
    }
    // The seats: the screen's bounce is the picture's while one plays (its cool white otherwise, as Four's end leaves it).
    const mix = theater ? th : 0
    const glow = 0.9 * (1 - mix), seatK = PIC_SEATS * mix
    screenLight.color.setRGB(SCREEN_GLOW.r * glow + picAll.r * seatK, SCREEN_GLOW.g * glow + picAll.g * seatK, SCREEN_GLOW.b * glow + picAll.b * seatK)
    screenLight.intensity = 1 - hs
    if (theater) {
      // The beam carries the picture: its colour, and its strength with the picture's brightness.
      const lum = (0.2126 * picAll.r + 0.7152 * picAll.g + 0.0722 * picAll.b) / PIC_ROOM
      vol.uniforms.uBeamColor.value.lerp(beamTint.copy(picAll).multiplyScalar(1 / (PIC_ROOM * Math.max(lum, 0.02))).lerp(WHITE, 0.45), 0.2 * th)
      vol.uniforms.uLamp.value *= THREE.MathUtils.lerp(1, 0.3 + 1.4 * Math.min(lum, 0.5), th)
    }
    if (onScreen && !cold && !theater) {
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
    scan.blendMode.opacity.value = grade && !theater ? grade.scan * (onScreen ? 1 - k : 1) : 0
    vignette.darkness = away ? own.vignette : THREE.MathUtils.lerp(own.vignette, 0.72, k) // a film is graded on its own; the hall's heavy vignette would muddy it
    // The films and the journey are bright, painted daylight: bloom only their true highlights and keep
    // their colour (Neutral); the dark hall keeps AgX, which holds the lamp's flood gracefully.
    const mode = away || onScreen ? ToneMappingMode.NEUTRAL : ToneMappingMode.AGX
    if (toneMap.mode !== mode) toneMap.mode = mode
    bloom.luminanceMaterial.threshold = away ? own.threshold : THREE.MathUtils.lerp(own.threshold, 0.32, k)
    if (away) bloom.intensity = own.bloom + (res?.dream ?? 0) * 0.9 // the arcade dance blooms softer and wider
    else if (onScreen) bloom.intensity = THREE.MathUtils.lerp(own.bloom, bloom.intensity, k)
    if (theater) {
      // The picture is already graded: the hall's post steps back from it (th), keeping a glow off its
      // brightest light, a lighter vignette and little of its grain and colour fringe.
      vignette.darkness = THREE.MathUtils.lerp(0.72, HALL_FILM.vignette, th)
      bloom.luminanceMaterial.threshold = THREE.MathUtils.lerp(0.32, HALL_FILM.threshold, th)
      bloom.intensity = THREE.MathUtils.lerp(state.bloom ?? 1, HALL_FILM.bloom, th)
      grain.blendMode.opacity.value = grainBase * THREE.MathUtils.lerp(1, HALL_FILM.grain, th)
    }
    fringe.offset.set(0.0008, 0.0005).multiplyScalar(theater ? THREE.MathUtils.lerp(1, HALL_FILM.fringe, th) : 1) // (the picture has its own lens)
    // The seams: the world as an ink drawing on the book's paper, and the wave between the two.
    const sk = state.sketch
    focus.enabled = screening > 0 && !sk
    sketch.enabled = !focus.enabled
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
      su.uCell.value = sk.cell ?? 0
      su.uShimmer.value = sk.shimmer ?? 0.8
      su.uRaw.value = sk.raw ? 1 : 0
    }
    su.uTime.value = t
    composer.render()
  }

  card('prologue', { kicker: 'Portfolio', title: 'Tejas Govind' })
  // Finish uploads before linking. A texture upload can otherwise wait
  // synchronously for the driver to finish the entire shader queue.
  for (const map of [show, house, detail]) {
    await nextFrame()
    renderer.initTexture(map)
  }
  await nextFrame()
  const room = offscreen(() => compileAsync(scene, camera), composer.inputBuffer)
  const post = offscreen(() => compilePasses(renderer, camera, [
    vol.march, vol.composite, bloom.luminanceMaterial,
    bloom.mipmapBlurPass.downsamplingMaterial, bloom.mipmapBlurPass.upsamplingMaterial,
    gradePass.fullscreenMaterial,
  ]), composer.inputBuffer)
  const ink = compileAsync(sketch.scene, sketch.camera)
  await Promise.all([room, post, ink])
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
    /** Where the cinema's screen is in the frame as last drawn: [left, top, width, height] in 0..1 (Five's words sit on it). */
    screenRect() {
      // (its edges where they cross its middle: the seat looks down a little, so its sides lean by a few pixels)
      const at = (x, y) => corner.set(x, SCREEN.y + y, SCREEN.z).project(camera)
      const l = at(SCREEN_W / 2, 0).x, r = at(-SCREEN_W / 2, 0).x, top = at(0, SCREEN_H / 2).y, bottom = at(0, -SCREEN_H / 2).y // +x is screen-left
      return [l * 0.5 + 0.5, 0.5 - top * 0.5, (r - l) * 0.5, (top - bottom) * 0.5]
    },
    debug: { built, warm, gpu, vol, bloom, toneMap, grain, dust, lamp, hallMat, seats, projector, screenLight, hemi, bulb, flare, streak, levelFx, scan, pic, picSize, picLight, picFx },
  }
}
