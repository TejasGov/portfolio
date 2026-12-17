import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { loadTraveller, alohaLinear } from './films/kit'
import { footShadows } from './footShadows'
import { explorer, hamlet, height as hgt, landGeometry } from './voxel'
import { buildOceanDrive, duskSky, neonSignTexture, horizonPalm } from './oceandrive'

/*
 * Chapter Four, "Press Start": an ode to the games Tejas grew up on, in two original worlds that share
 * one place.
 *   The neon coast: an 80s beach boulevard at dusk, pastel hotels with neon trim, palms, passing coupes,
 *   the sea at sunset. You walk it under a third-person chase camera.
 *   The block world: the same coast rebuilt in voxels under a bright sky.
 * At the end of the boardwalk you reach an arcade cabinet, and a wave rolls out from it: behind its
 * glowing, rippling front the coast is gone and the blocks are there (every coast material discards
 * inside the wave, every block material outside it), with glowing cubes lifting off the front.
 */
const ARCADE_Z = -0.9 // on the street side of your path, clear of the chase camera, which rides on the beach side
const WAVE_GLSL = /* glsl */ `
uniform vec3 uWaveO; uniform float uWaveR; uniform float uWaveSide; uniform float uWaveT;
varying vec3 vWaveP;
float waveD() {
  if (uWaveR == 0.0) return 1e4;
  if (uWaveR >= 9000.0) return -1e4;
  vec3 p = vWaveP;
  // The ripple grows in with the wave, so nothing near its origin (the arcade) is touched before it starts.
  float r = uWaveR + (sin(p.x * 0.8 + uWaveT * 1.3) * sin(p.z * 0.65 - uWaveT) * 0.9 + sin(p.y * 1.7 + uWaveT * 2.0) * 0.35) * min(1.0, uWaveR);
  return distance(p, uWaveO) - r; // < 0 inside the wave
}`

/** Make a material belong to one side of the wave: side +1 = the coast (gone inside), -1 = the blocks. */
function onWave(mat, side, U) {
  mat.userData.waveSide = side
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, { uWaveSide: { value: side } })
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaveP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        #ifdef USE_INSTANCING
          vWaveP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vWaveP = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + WAVE_GLSL)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float wd = waveD();
        // The coast breaks up into 30 cm cubes in a thin band just ahead of the front, each cube at its own moment.
        if (uWaveR > 0.0 && uWaveR < 9000.0) {
          float cubeAt = fract(sin(dot(floor(vWaveP / 0.3), vec3(12.99, 78.23, 37.71))) * 43758.5) * 0.6 * step(0.0, uWaveSide);
          if ((wd - cubeAt) * uWaveSide < 0.0) discard;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uWaveR > 0.0 && uWaveR < 9000.0) {
          vec3 neon = mix(vec3(1.0, 0.45, 0.85), vec3(0.45, 0.9, 1.0), 0.5 + 0.5 * sin(vWaveP.y * 2.0 + uWaveT));
          // The crest: a white-hot core in a narrow neon glow. Both stay low until the front is clear of the
          // traveller and the cabinet it starts from, so nothing closes round him like a glass dome.
          float clear = smoothstep(3.0, 8.0, uWaveR);
          totalEmissiveRadiance += neon * exp(-abs(wd) * 3.0) * 1.6 * clear + vec3(1.0, 0.96, 1.0) * exp(-abs(wd) * 9.0) * 3.0 * mix(0.3, 1.0, clear);
          // Behind it, the blocks arrive drawn in light: their edges glow cyan for a short trail behind the front.
          if (uWaveSide < 0.0) {
            vec3 g = 1.0 - smoothstep(0.0, 0.045, min(fract(vWaveP), 1.0 - fract(vWaveP)));
            float edge = max(g.x * g.y, max(g.y * g.z, g.x * g.z));
            float since = max(-wd, 0.0);
            totalEmissiveRadiance += vec3(0.35, 0.95, 1.0) * edge * smoothstep(0.0, 0.4, since) * exp(-since / 1.2) * 1.4;
          }
        }`)
  }
  mat.needsUpdate = true
  return mat
}

export function createArcade(renderer, { loader, normalize, mobile = false }) {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 700) // the hall's own lens, so leaving through the screen doesn't jump
  // Built a step at a time, as the village and night ops are, so preparing it while the reader is paused
  // never holds a frame long (all at once it took ~100 ms). Until it is whole, update() only places the
  // camera, and world.js draws nothing in its place.
  let run = null
  const held = { here: new THREE.Vector3(-10, 0.9, 0), dream: 0, blocks: false }
  const hold = (state, aspect) => {
    const portrait = state.portrait ?? aspect < 0.85
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    camera.position.set(-10 - (portrait ? 7.5 : 6.15), portrait ? 3.05 : 2.3, portrait ? 0.63 : 1.65) // where update() puts it at p = 0
    camera.lookAt(-4, portrait ? 1.22 : 1.34, portrait ? -0.53 : -1.85)
    return held
  }
  ;(async () => {
    let t0 = performance.now()
    const step = async () => {
      if (performance.now() - t0 < 4) return
      await new Promise(r => setTimeout(r))
      t0 = performance.now()
    }
    scene.fog = new THREE.Fog('#5a3a66', 55, 190)
    const U = { uWaveO: { value: new THREE.Vector3() }, uWaveR: { value: 0 }, uWaveT: { value: 0 }, uDay: { value: 0 } }
    const sky = duskSky(U)
    scene.add(sky)
    let envDusk, envDay
    // The sky also lights the street and shows in every glass, car and puddle: an environment map of it.
    {
      const envScene = new THREE.Scene()
      envScene.add(duskSky({ uDay: { value: 0 } }))
      const pm = new THREE.PMREMGenerator(renderer)
      envDusk = pm.fromScene(envScene, 0.02).texture
      await step()
      const dayScene = new THREE.Scene()
      dayScene.add(duskSky({ uDay: { value: 1 } }))
      envDay = pm.fromScene(dayScene, 0.02).texture
      scene.environment = envDusk
      scene.environmentIntensity = 1.2
    }
    const coast = m => onWave(m, 1, U)

    await step()
    // ------------------------------------------------------------ the neon coast (oceandrive.js)
    const boulevard = new THREE.Group(), landscape = new THREE.Group()
    scene.add(boulevard, landscape)
    const drive = await buildOceanDrive(boulevard, { wrap: coast, mobile })
    // Keep a fixed light count across the wave, so switching sets never compiles a new shader.
    for (const o of [...boulevard.children]) if (o.isLight) scene.add(o)
    const ARCADE_X = drive.clubX
    U.uWaveO.value.set(ARCADE_X, 1, -0.8)
    // The sea: the dusk in a long, low swell, a broken path of light toward the sun.
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(500, 300).rotateX(-Math.PI / 2), onWave(new THREE.ShaderMaterial({
      uniforms: { ...U },
      vertexShader: 'varying vec3 vWaveP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWaveP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `
        ${WAVE_GLSL}
        void main() {
          float wd = waveD(); if (wd < 0.0) discard;
          float far = smoothstep(0.0, 160.0, distance(vWaveP, cameraPosition));
          vec3 c = mix(vec3(0.16, 0.2, 0.36), vec3(0.95, 0.5, 0.52), far * far);
          float swell = sin(vWaveP.z * 0.9 + uWaveT * 0.8 + sin(vWaveP.x * 0.3)) * 0.5 + 0.5;
          c *= 0.85 + 0.25 * swell;
          float glint = step(0.72, fract(sin(floor(vWaveP.x * 1.2) * 12.9 + floor(vWaveP.z * 2.4) * 78.2 + floor(uWaveT * 2.0)) * 43758.5));
          float path = exp(-abs((vWaveP.z - cameraPosition.z) * 0.55 - (vWaveP.x - cameraPosition.x) * 0.0 - 0.0) * 0.0) * exp(-abs(atan(vWaveP.z - cameraPosition.z, vWaveP.x - cameraPosition.x) + 0.5) * 3.0);
          c += vec3(1.0, 0.72, 0.45) * glint * path * 1.4;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }), 1, U))
    sea.position.set(20, -0.05, 176)
    boulevard.add(sea)

    const props = new THREE.Group()
    const shadows = { side: 0 } // which world casts shadows right now (see update)
    boulevard.add(props)
    const gltfs = new Map()
    const place = (url, size, at, yaw, { tint = null, rough = 0.75, metal = 0 } = {}) => {
      // Normalize once per orientation. Each car shares geometry but has its own paint.
      const key = url + yaw
      if (!gltfs.has(key)) {
        if (!gltfs.has(url)) gltfs.set(url, loader.loadAsync(url))
        gltfs.set(key, gltfs.get(url).then(({ scene: model }) => {
          const group = normalize(model, size, yaw)
          group.position.y = -new THREE.Box3().setFromObject(group).min.y
          return group
        }))
      }
      return gltfs.get(key).then(template => {
        const g = template.clone()
        g.position.add(new THREE.Vector3(...at))
        g.traverse(o => {
          if (!o.isMesh) return
          o.material = coast(new THREE.MeshStandardMaterial({ map: o.material.map, color: tint ?? '#ffffff', roughness: rough, metalness: metal }))
          o.receiveShadow = true
          o.userData.caster = true
          o.castShadow = shadows.side !== -1
        })
        props.add(g)
        return g
      }).catch(() => null)
    }
    // Normalize the palm once. Slim the lower trunk and instance small groves so
    // off-camera palms and distant shadow casters can drop out together.
    loader.loadAsync('/cinema/arcade/palm.glb').then(gltf => {
      const palm = normalize(gltf.scene, 1)
      const foot = new THREE.Box3().setFromObject(palm).min.y
      const dummy = new THREE.Object3D()
      for (const part of palm.children) {
        const geo = part.geometry.translate(0, -foot, 0)
        const pos = geo.attributes.position
        for (let i = 0; i < pos.count; i++) {
          const k = 0.48 + 0.52 * THREE.MathUtils.smoothstep(pos.getY(i), 0.51, 0.75)
          pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k)
        }
        geo.computeVertexNormals()
        geo.computeBoundingSphere()
        const mat = coast(new THREE.MeshStandardMaterial({ map: part.material.map, roughness: 0.86 }))
        const farGeo = horizonPalm(), farMat = coast(new THREE.MeshStandardMaterial({ color: '#304830', side: THREE.DoubleSide }))
        for (let j = 0; j < 10; j++) {
          const far = j >= 5
          const grove = new THREE.InstancedMesh(far ? farGeo : geo, far ? farMat : mat, 3)
          for (let k = 0; k < 3; k++) {
            const i = j * 3 + k, near = k < 2
            const x = -18 + j * 17.5 + (near ? k * 8.7 : 5)
            const h = (near ? 8.9 : 7.1) + 1.55 * Math.sin(i * 7.51)
            dummy.position.set(x, 0.02, (near ? 5.4 : 11) + Math.sin(i * 4) * 1.15)
            dummy.scale.set(h * 0.8, h, h * 0.8)
            dummy.rotation.set(0, i * 2.4, Math.sin(i * 8) * 0.085)
            dummy.updateMatrix()
            grove.setMatrixAt(k, dummy.matrix)
          }
          grove.userData.caster = !far
          grove.castShadow = !far && shadows.side !== -1
          grove.receiveShadow = true
          props.add(grove)
        }
      }
    }).catch(() => {}) // the rest of the coast can still play if the model is unavailable
    // Coupes driving both lanes, on the right-hand
    // side, head- and tail-lights on. Each loops the length of the street.
    const traffic = []
    // Faint footprints of the headlights on the asphalt, all six in one draw.
    const pool = document.createElement('canvas')
    pool.width = pool.height = 64
    const ctx = pool.getContext('2d')
    const light = ctx.createRadialGradient(32, 32, 1, 32, 32, 31)
    light.addColorStop(0, '#fff1c2')
    light.addColorStop(1, 'rgba(255,218,162,0)')
    ctx.fillStyle = light
    ctx.fillRect(0, 0, 64, 64)
    const headlights = new THREE.InstancedMesh(new THREE.PlaneGeometry(6, 2.2).rotateX(-Math.PI / 2),
      coast(new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(pool), transparent: true, opacity: 0.41, blending: THREE.AdditiveBlending, depthWrite: false })), 6)
    headlights.frustumCulled = false
    headlights.count = 0
    boulevard.add(headlights)
    const LANES = [{ z: -3.0, dir: 1 }, { z: -5.0, dir: -1 }] // driving on the right
    for (const [k, tint] of ['#ffffff', '#bff3ea', '#ffd7e6', '#c9d6ff', '#fff1c9', '#e2d3ff'].entries()) {
      const lane = LANES[k % 2]
      const car = { lane, x0: -30 + k * 33, speed: 6 + k * 0.7, g: null }
      traffic.push(car)
      // The coupe model's nose points down -x: turn it round for the eastbound lane.
      place('/cinema/arcade/car.glb', 4.3, [0, 0, lane.z], lane.dir > 0 ? Math.PI : 0, { tint, rough: 0.3, metal: 0.45 }).then(g => {
        if (!g) return
        car.g = g
        const lamp = (c, k2) => new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.104, 0.31), coast(new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k2) })))
        car.lights = [lamp('#fff3d6', 5), lamp('#fff3d6', 5), lamp('#ff2a2a', 4), lamp('#ff2a2a', 4)]
        boulevard.add(...car.lights)
      })
    }
    place('/cinema/arcade/arcade.glb', 1.9, [ARCADE_X, 0.1, ARCADE_Z], -Math.PI / 2 + 0.3, { rough: 0.4 }).then(g => {
      g?.traverse(o => { if (o.isMesh) { o.material.emissiveMap = o.material.map; o.material.emissive.set('#ffffff'); o.material.emissiveIntensity = 0.55 } })
    })
    const cabinetLight = new THREE.PointLight('#d77bff', 14, 7, 1.6)
    cabinetLight.position.set(ARCADE_X - 0.8, 1.4, ARCADE_Z + 0.6)
    scene.add(cabinetLight)
    // The club: an original 80s streamline moderne nightclub (Meshy), set back behind its entrance
    // pavilion, its name in our own neon on its marquee, and searchlights sweeping the sky behind it.
    // Model (22 m deep, measured in Blender): canopy front at CLUB_FRONT, marquee band 3.2 m behind it
    // at 5-7 m, the central pylon's face 1.3 m behind it from 8.5 m up, roof ~14 m.
    await step()
    const CLUB_FRONT = -7.4, MARQUEE = CLUB_FRONT - 3.2, PYLON = CLUB_FRONT - 1.3
    place('/cinema/arcade/club.glb', 22, [ARCADE_X, 0, CLUB_FRONT - 11], 0, { rough: 0.6 })
    const dark = coast(new THREE.MeshStandardMaterial({ color: '#160c22', roughness: 0.4 }))
    const neon = (tex, w, h) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), coast(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: new THREE.Color(2.6, 2.6, 2.6) })))
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(16.2, 1.7, 0.12), dark)
    marquee.position.set(ARCADE_X, 6.0, MARQUEE + 0.06)
    const clubSign = neon(neonSignTexture('Velvet Tide', '#ff4fa3'), 6.8, 1.66)
    clubSign.position.set(ARCADE_X, 6.0, MARQUEE + 0.14)
    // A blade sign off the pylon, square to the street, so the name reads as you walk up to it.
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 8.4, 2.0), dark)
    blade.position.set(ARCADE_X, 12.8, PYLON + 1.0)
    const bladeTex = neonSignTexture('Velvet Tide', '#ff4fa3', { vertical: true })
    const bladeFaces = [-1, 1].map(s => {
      const f = neon(bladeTex, 1.9, 8.2)
      f.rotation.y = s * Math.PI / 2
      f.position.set(ARCADE_X + s * 0.17, 12.8, PYLON + 1.0)
      return f
    })
    boulevard.add(marquee, clubSign, blade, ...bladeFaces)
    const beamTex = (() => {
      const c = document.createElement('canvas')
      c.width = 64
      c.height = 256
      const g = c.getContext('2d')
      const gr = g.createLinearGradient(0, 256, 0, 0)
      gr.addColorStop(0, 'rgba(255,255,255,0.55)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, 64, 256)
      const side = g.createLinearGradient(0, 0, 64, 0)
      side.addColorStop(0, 'rgba(0,0,0,1)')
      side.addColorStop(0.5, 'rgba(0,0,0,0)')
      side.addColorStop(1, 'rgba(0,0,0,1)')
      g.globalCompositeOperation = 'destination-out'
      g.fillStyle = side
      g.fillRect(0, 0, 64, 256)
      return new THREE.CanvasTexture(c)
    })()
    const searchlights = [0, 1, 2].map(k => {
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 70).translate(0, 35, 0), coast(new THREE.MeshBasicMaterial({ map: beamTex, color: new THREE.Color('#dfe8ff').multiplyScalar(0.9), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })))
      beam.position.set(ARCADE_X - 6 + k * 6, 14.2, CLUB_FRONT - 16) // on the club's roof
      boulevard.add(beam)
      return beam
    })
    await step()
    // ------------------------------------------------------------ the block world, in the same place
    const X0 = -18, X1 = 165 // the stretch of coast the blocks rebuild, past the last hotel
    const cube = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    // The terrain mesh omits all buried and internal faces.
    const blockStd = opts => onWave(new THREE.MeshStandardMaterial(opts), -1, U)
    // Pixel-block surfaces, drawn in the shader in our own palette (no borrowed textures): 16 pixels to a
    // block, each a little lighter or darker; dark seams between blocks; occlusion toward each block's
    // foot. Kinds: 0 terrain (grass tops over earth sides with a ragged grass lip; stone; sand; snow),
    // 1 foliage, 2 bark, 3 plain, 4 planks, 5 cobbles. Lit panes use a shared emissive material.
    const blockDetail = (mat, kind) => {
      mat.defines = { ...mat.defines, BLOCK_KIND: kind }
      const prev = mat.onBeforeCompile
      mat.onBeforeCompile = sh => {
        prev(sh)
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>
            varying float vTop; varying vec3 vWaveN;
            #if BLOCK_KIND == 0
              attribute float aTop;
            #endif`)
          .replace('#include <project_vertex>', `#include <project_vertex>
            #if BLOCK_KIND == 0
              vTop = aTop;
            #else
              vTop = 0.0;
            #endif
            vWaveN = normal;`)
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
            varying float vTop; varying vec3 vWaveN;
            float bhash(vec3 p) {
              p = fract(p * vec3(0.1031, 0.11369, 0.13787));
              p += dot(p, p.yzx + 19.19);
              return fract((p.x + p.y) * p.z);
            }`)
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 bq = vWaveP - vWaveN * 0.002; // just inside the face, so each pixel's cell is stable
            vec3 px = floor(bq * 16.0);
            float n = bhash(px), n2 = bhash(px + 17.0);
            vec3 f = fract(bq);
            vec3 border = min(f, 1.0 - f) + abs(vWaveN);
            float edge = min(border.x, min(border.y, border.z));
            float clusterNoise = bhash(floor(px * 0.5));
            bool side = abs(vWaveN.y) < 0.5;
            vec3 c = diffuseColor.rgb;
            #if BLOCK_KIND == 0
              bool grassy = c.g > c.r * 1.2 && c.g > c.b * 1.2;
              float lip = (2.0 + floor(bhash(vec3(px.x + px.z, 0.0, 3.0)) * 4.0)) / 16.0;
              if (side && grassy && bq.y < vTop - lip) {
                c = mix(vec3(0.21, 0.097, 0.042), vec3(0.5, 0.255, 0.11), clusterNoise);
                if (n2 > 0.94) c = vec3(0.34, 0.285, 0.22);
              }
              c *= 0.71 + 0.31 * n + 0.29 * clusterNoise;
              if (n2 > 0.91) c *= 0.73;
            #elif BLOCK_KIND == 1
              if (n2 < 0.09 && clusterNoise < 0.53) discard;
              c *= (0.52 + 0.62 * n + 0.41 * clusterNoise) * (n2 < 0.23 ? 0.48 : 1.0);
            #elif BLOCK_KIND == 2
              float bark = bhash(vec3(px.x + px.z, floor(px.y / 6.0), 7.0));
              c *= side ? 0.52 + 0.7 * bark + 0.24 * n : 0.8 + 0.3 * n;
              if (side && c.b > 0.45 && bhash(floor(px * vec3(0.23, 0.5, 0.23))) > 0.87) c *= 0.16;
            #elif BLOCK_KIND == 4
              vec2 board = vec2(px.x + px.z, floor(px.y / 4.0));
              float joint = mod(board.x + 7.0 * board.y, 16.0);
              c *= mod(px.y, 4.0) == 0.0 || joint == 0.0 ? 0.62 : 0.75 + 0.32 * n + 0.21 * clusterNoise;
            #elif BLOCK_KIND == 5
              float row = floor(px.y / 6.0);
              float col = (px.x + px.z + row * 4.0) / 9.0;
              c *= 0.62 + 0.48 * bhash(vec3(floor(col), row, 0.0)) + 0.25 * n;
              if (side && (fract(col) < 0.1 || mod(px.y, 6.0) == 0.0)) c *= 0.52;
            #else
              c *= 0.93 + 0.1 * n;
            #endif
            float closeUp = 1.0 - smoothstep(10.0, 36.0, distance(cameraPosition, vWaveP));
            c *= 1.0 - 0.1 * (1.0 - smoothstep(0.0, 0.035, edge)) * closeUp;
            if (side) c *= (abs(vWaveN.x) > 0.5 ? 0.93 : 0.81) * (0.8 + 0.2 * smoothstep(0.0, 0.7, f.y));
            diffuseColor.rgb = c;`)
      }
      return mat
    }
    const blockMats = [0, 1, 2, 3, 4, 5].map(k => blockDetail(blockStd({ vertexColors: k === 0, roughness: k === 1 ? 0.8 : 0.92 }), k))
    blockMats.push(blockStd({ emissive: '#ffae34', emissiveIntensity: 1.7 }))
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3()
    for (let x = X0; x < X1; x += 24) {
      const grid = new THREE.Mesh(landGeometry(x, Math.min(x + 24, X1)), blockMats[0])
      grid.castShadow = grid.receiveShadow = true
      landscape.add(grid)
      await step()
    }
    const sea2 = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, 40).rotateX(-Math.PI / 2), blockStd({ color: '#428dec', roughness: 0.21 }))
    sea2.position.set((X0 + X1) * 0.5, -0.2, 34)
    sea2.receiveShadow = true
    landscape.add(sea2)
    const bits = []
    const addBlock = (x, y, z, sx, sy, sz, c, kind = 3) => bits.push([x, y, z, sx, sy, sz, c, kind])
    // Two kinds of tree: a dark-barked one with a deep green crown, and a pale-barked, lighter one. The
    // crown is a cross of leaf blocks (no square corners), a smaller layer, and a tuft on top.
    const tree = (x, z, h, pale) => {
      const [bark, leaf, leaf2] = pale ? ['#e6dfd2', '#7cc35a', '#8fd06a'] : ['#7a5232', '#4f9e3c', '#5aad45']
      const base = hgt(Math.floor(x), Math.floor(z))
      addBlock(x, base, z, 1, h, 1, bark, 2)
      addBlock(x, base + h - 1, z, 5, 2, 3, leaf, 1)
      for (const dz of [-2, 2]) addBlock(x, base + h - 1, z + dz, 3, 2, 1, leaf, 1)
      addBlock(x, base + h + 1, z, 3, 1, 3, leaf2, 1)
      addBlock(x, base + h + 2, z, 1, 1, 3, leaf2, 1)
      for (const dx of [-1, 1]) addBlock(x + dx, base + h + 2, z, 1, 1, 1, leaf2, 1)
    }
    for (let i = 0; i < 24; i++) {
      const x = 16.5 + i * 6
      tree(x, 5.5 + (i * 7 % 4), 4 + i % 3, i % 4 === 1)
      tree(x + 1, -15.5 - (i * 5 % 4), 5 + i % 3, i % 4 === 3)
      if (i % 2) tree(x + 3, 10.5, 6, false)
    }
    for (const x of [31.5, 48.5, 64.5, 79.5, 94.5]) tree(x, -6.5, 5, x === 48.5)
    hamlet(addBlock)
    // Broken decks of square clouds frame the ridge.
    for (const [x, y, z] of [[68, 10, -9], [82, 11, 9], [98, 14, -14], [106, 16, 3]]) {
      addBlock(x, y, z, 11, 1, 6, '#ffffff')
      addBlock(x + 3, y, z + 4, 8, 1, 2, '#ffffff')
    }
    for (const [x, y, z, w] of [[0, 24, -34, 11], [18, 28, -28, 9], [36, 23, -38, 13], [52, 27, -24, 10], [8, 30, 34, 12], [30, 26, 40, 9], [-10, 25, -20, 8], [74, 26, -30, 12], [98, 29, -22, 9], [122, 24, -36, 13], [146, 27, -26, 10], [86, 25, 30, 11]]) {
      addBlock(x, y, z, w, 1.5, w * 0.55, '#ffffff')
      addBlock(x + 1, y + 1.5, z, w * 0.55, 1, w * 0.35, '#ffffff')
    }
    // The arcade cabinet, rebuilt in blocks where it stood (its screen faces back down the path), so the
    // wave turns it to blocks rather than eating it. Its own mesh, marquee first, so update() can pop it
    // out block by block once you walk on.
    const AX = ARCADE_X, AZ = ARCADE_Z
    const cab = [
      [AX + 0.05, 2.0, AZ, 0.9, 0.35, 1, '#ff5fb7'], // marquee
      [AX - 0.31, 1.25, AZ, 0.04, 0.6, 0.76, '#7ff6ff'], // screen
      [AX + 0.1, 1.1, AZ, 0.8, 0.9, 1, '#3b2470'], // upper body, set back
      [AX - 0.55, 0.95, AZ, 0.3, 0.12, 0.9, '#24164a'], // control panel
      [AX, 0, AZ, 1, 1.1, 1, '#3b2470'], // base
    ]
    const cabinetBlocks = new THREE.InstancedMesh(cube, blockMats[3], cab.length)
    const upright = new THREE.Quaternion() // its own: the motes leave the shared q turned
    const placeCab = (j, k) => {
      const [x, y, z, sx, sy, sz] = cab[j]
      m4.compose(p.set(x, y, z), upright, s.set(sx, sy, sz).multiplyScalar(Math.max(1e-3, k)))
      cabinetBlocks.setMatrixAt(j, m4)
    }
    cab.forEach((b, j) => {
      placeCab(j, 1)
      cabinetBlocks.setColorAt(j, new THREE.Color(b[6]))
    })
    cabinetBlocks.castShadow = cabinetBlocks.receiveShadow = true
    landscape.add(cabinetBlocks)
    let cabProgress = -1
    for (const kind of [1, 2, 3, 4, 5, 6]) {
      const mine = bits.filter(b => b[7] === kind)
      const blocks = new THREE.InstancedMesh(cube, blockMats[kind], mine.length)
      mine.forEach(([x, y, z, sx, sy, sz, c], i) => {
        m4.compose(p.set(x, y, z), q, s.set(sx, sy, sz))
        blocks.setMatrixAt(i, m4)
        blocks.setColorAt(i, new THREE.Color(c))
      })
      blocks.castShadow = blocks.receiveShadow = true
      landscape.add(blocks)
    }
    await step()
    // Tall grass: crossed pixel tufts on the open grass either side of the path.
    const tuftTex = (() => {
      const c = document.createElement('canvas')
      c.width = c.height = 16
      const g = c.getContext('2d')
      for (let k = 0; k < 9; k++) {
        const bx = 1 + ((k * 7) % 14), top = 3 + ((k * 5) % 9)
        for (let y = top; y < 16; y++) {
          g.fillStyle = ['#4f9e3c', '#5fb347', '#3f8a32', '#6cc052'][(k + y) % 4]
          g.fillRect(bx + (y < top + 3 ? (k % 2 ? 1 : -1) : 0), y, 1, 1)
        }
      }
      const t = new THREE.CanvasTexture(c)
      t.magFilter = t.minFilter = THREE.NearestFilter
      t.colorSpace = THREE.SRGBColorSpace
      return t
    })()
    const tuftPlane = () => new THREE.PlaneGeometry(0.9, 0.9).translate(0, 0.45, 0)
    const tuftGeo = mergeGeometries([tuftPlane().rotateY(Math.PI / 4), tuftPlane().rotateY(-Math.PI / 4)])
    const TUFTS = 900
    const tufts = new THREE.InstancedMesh(tuftGeo, blockStd({ map: tuftTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), TUFTS)
    for (let i = 0; i < TUFTS; i++) {
      const x = X0 + Math.random() * (X1 - X0), z = (Math.random() < 0.5 ? -1 : 1) * (2.2 + Math.random() * 9)
      const fx = Math.floor(x), fz = Math.floor(z), h = hgt(fx, fz)
      if (z > 9 || h > 8) { tufts.setMatrixAt(i, m4.makeScale(0, 0, 0)); continue } // none on sand or stone
      m4.compose(p.set(fx + 0.5, h, fz + 0.5), q.setFromEuler(new THREE.Euler(0, Math.random() * 3, 0)), s.setScalar(0.7 + Math.random() * 0.4))
      tufts.setMatrixAt(i, m4)
    }
    q.identity()
    tufts.receiveShadow = true
    landscape.add(tufts)
    await step()
    // Flowers in the grass along the path.
    // Flowers grow in patches, one colour to a clusterNoise, small enough to read as flowers and not dice.
    const PATCHES = 90, PER = 7
    const flowers = new THREE.InstancedMesh(cube, blockStd({ color: '#ffffff', roughness: 0.7 }), PATCHES * PER * 3)
    const stem = new THREE.Color('#469037')
    const blossom = (x, y, z, w, h, d, c) => {
      m4.compose(p.set(x, y, z), q, s.set(w, h, d))
      flowers.setMatrixAt(fi, m4)
      flowers.setColorAt(fi++, c)
    }
    const petal = ['#ff6f8a', '#ffd84d', '#fffaf0', '#c9a0ff', '#ffa65c'].map(c => new THREE.Color(c))
    let fi = 0
    for (let k = 0; k < PATCHES; k++) {
      const cx = X0 + 2 + ((k * 37) % (X1 - X0 - 4)), cz = (k % 2 ? -1 : 1) * (3 + ((k * 13) % 5))
      for (let j = 0; j < PER; j++) {
        const x = cx + (Math.random() - 0.5) * 1.6, z = cz + (Math.random() - 0.5) * 1.6
        const y = hgt(Math.floor(x), Math.floor(z)), h = 0.26 + 0.14 * Math.sin(j * 7) ** 2
        blossom(x, y, z, 0.055, h, 0.055, stem)
        blossom(x, y + h, z, 0.18, 0.1, 0.18, petal[k % petal.length])
        blossom(x, y + h + 0.08, z, 0.09, 0.055, 0.09, petal[1])
      }
    }
    landscape.add(flowers)

    await step()
    // ------------------------------------------------------------ the block world's creatures
    // Our own designs in our own pixel palette, in the spirit of a block game's night: an undead
    // shambler with its arms out, a skeletal archer with a bow, and a mossy stone golem. They wander
    // beside the path and, like everything in the block world, appear as the wave reaches them.
    const tex8 = paint => {
      const c = document.createElement('canvas')
      c.width = c.height = 8
      paint(c.getContext('2d'))
      const t = new THREE.CanvasTexture(c)
      t.magFilter = t.minFilter = THREE.NearestFilter
      t.colorSpace = THREE.SRGBColorSpace
      return t
    }
    const dot = (g, col, pts) => {
      g.fillStyle = col
      for (const [x, y, w = 1, h = 1] of pts) g.fillRect(x, y, w, h)
    }
    const pixelMat = (cols, paint) => {
      const map = tex8(g => {
        for (let i = 0; i < 64; i++) dot(g, cols[Math.floor((Math.abs(Math.sin((i + cols.length * 7) * 12.9898) * 43758.5453) % 1) * cols.length)], [[i % 8, i >> 3]])
        paint?.(g)
      })
      // A faint glow of their own colours, so the creatures read against the grass at mid-distance.
      return blockStd({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.15, roughness: 0.85 })
    }
    // A box placed at [x, y, z]; a limb (hang) has its origin at its top, so it swings from its joint.
    const part = (w, h, d, mat, [x, y, z], hang = false) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, hang ? -h / 2 : 0, 0), mat)
      m.position.set(x, y, z)
      m.castShadow = true
      return m
    }
    const withFace = (side, front) => [side, side, side, side, front, side] // +x -x +y -y +z(front) -z
    const ASH = ['#7d8a6e', '#73805f', '#86937a', '#6a7658']
    const RUST = ['#a2552f', '#93492a', '#b05f36']
    const CLOTH = ['#4e3b2c', '#45342a', '#58443a']
    const BONE = ['#e4dfd0', '#d8d2c0', '#ece8dc']
    const STONE = ['#7f8683', '#737a77', '#8b928e', '#6a706d']
    const MOSS = ['#4f7f3a', '#5c8f44', '#456f33']
    const shambler = () => {
      const skin = pixelMat(ASH), shirt = pixelMat(RUST), cloth = pixelMat(CLOTH)
      const face = pixelMat(ASH, g => { dot(g, '#1c1410', [[1, 3, 2, 2], [5, 3, 2, 2], [2, 6, 4, 1]]); dot(g, '#ffb547', [[1, 3], [6, 3]]) })
      const arms = [0.33, -0.33].map(x => part(0.2, 0.66, 0.2, shirt, [x, 1.36, 0], true))
      const legs = [0.12, -0.12].map(x => part(0.22, 0.7, 0.22, cloth, [x, 0.7, 0], true))
      const g = new THREE.Group().add(part(0.46, 0.46, 0.46, withFace(skin, face), [0, 1.62, 0]), part(0.46, 0.68, 0.26, shirt, [0, 1.05, 0]), ...arms, ...legs)
      return { g, legs, arms, armRest: -Math.PI / 2 + 0.12, speed: 0.6 } // arms held out ahead
    }
    const archer = () => {
      const bone = pixelMat(BONE), wood = pixelMat(['#7a5232', '#6b4628'])
      const ribs = pixelMat(BONE, g => dot(g, '#5a5448', [[1, 1, 6, 1], [1, 3, 6, 1], [1, 5, 6, 1], [3, 0, 2, 8]]))
      const skull = pixelMat(BONE, g => dot(g, '#2a2620', [[1, 3, 2, 2], [5, 3, 2, 2], [3, 5, 2, 1], [2, 7, 4, 1]]))
      const arms = [0.25, -0.25].map(x => part(0.11, 0.62, 0.11, bone, [x, 1.36, 0], true))
      const legs = [0.1, -0.1].map(x => part(0.12, 0.7, 0.12, bone, [x, 0.7, 0], true))
      const bow = [[0.3, 0.5], [0.15, 0.58], [0, 0.6], [-0.15, 0.58], [-0.3, 0.5]].map(([y, z]) => part(0.05, 0.16, 0.05, wood, [-0.25, 1.36 + y, z]))
      const g = new THREE.Group().add(part(0.44, 0.44, 0.44, withFace(bone, skull), [0, 1.6, 0]), part(0.4, 0.64, 0.18, ribs, [0, 1.06, 0]), ...arms, ...legs, ...bow, part(0.01, 0.62, 0.01, bone, [-0.25, 1.36, 0.47]))
      return { g, legs, arms, armRest: -Math.PI / 2, speed: 0.75 }
    }
    const golem = () => {
      const stone = pixelMat(STONE, g => dot(g, MOSS[0], [[0, 0, 3, 1], [5, 0, 3, 2], [0, 1, 1, 2]]))
      const face = pixelMat(STONE, g => { dot(g, '#0e3b3f', [[1, 3, 2, 2], [5, 3, 2, 2]]); dot(g, '#5ff3ff', [[1, 3], [5, 3]]); dot(g, MOSS[1], [[0, 0, 8, 1], [2, 1, 2, 1]]) })
      const legs = [[0.3, 0.28], [-0.3, -0.28], [-0.3, 0.28], [0.3, -0.28]].map(([x, z]) => part(0.24, 0.32, 0.24, stone, [x, 0.32, z], true))
      const g = new THREE.Group().add(part(0.9, 0.62, 0.8, [stone, stone, pixelMat(MOSS), stone, face, stone], [0, 0.62, 0]), ...legs)
      return { g, legs, arms: [], armRest: 0, speed: 0.4 }
    }
    // Beside the path ahead of where the walk through the blocks begins, a few metres off it either side.
    const mobs = [shambler, archer, golem, shambler, archer, shambler, golem].map((make, i) => {
      const m = make()
      m.home = new THREE.Vector2(ARCADE_X + 7 + i * 4.2, i === 3 ? -3 : i % 2 ? -3.6 - (i % 3) * 0.8 : 4.6 + (i % 3) * 0.8) // the camera rides at z ~2 on the + side; the fourth stays close by the path, in frame as you walk
      m.pos = m.home.clone()
      m.to = m.home.clone()
      m.phase = i * 1.7
      landscape.add(m.g)
      return m
    })
    const step2 = new THREE.Vector2()

    // Glowing cubes lifting off the wave front.
    const MOTES = mobile ? 60 : 100
    const motes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd6f4').multiplyScalar(3), transparent: true, opacity: 0.9, depthWrite: false }), MOTES)
    const moteDir = Array.from({ length: MOTES }, () => { const d = new THREE.Vector3().randomDirection(); return d.set(Math.abs(d.x), Math.random() * 0.5, d.z).normalize() }) // the front's upper half, ahead of the camera
    const moteSeed = Array.from({ length: MOTES }, () => Math.random())
    motes.frustumCulled = false
    scene.add(motes)

    await step()
    // ------------------------------------------------------------ light
    const sun = new THREE.DirectionalLight('#ffb38a', 2.4)
    sun.castShadow = true
    sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
    sun.shadow.normalBias = 0.025
    sun.shadow.bias = -0.0002
    sun.shadow.radius = 2.3
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 80 })
    const hemi = new THREE.HemisphereLight('#c9b6ff', '#4a3550', 1.15)
    scene.add(sun, sun.target, hemi)

    // Dressed for the coast: his own texture with the shirt repainted as an original aloha print with an
    // open collar and buttons (scripts/cinema/aloha.py). The wave swaps in the voxel traveller.
    const aloha = alohaLinear()
    const groundShade = footShadows(scene, 1)
    const scout = explorer()
    scene.add(scout.root)
    let you = null
    loadTraveller(loader).then(t => {
      you = t.make({ look: 'pbr' }) // shaded like the street around him, not ink-and-paint
      you.root.traverse(o => {
        if (!o.isSkinnedMesh) return
        o.material.map = aloha
        o.material.roughness = 0.84
        o.material.color.setScalar(0.76)
        o.receiveShadow = true
      })
      scene.add(you.root)
    })
    // A danced moment at the arcade: a soft pink light circling him while he moves.
    const danceLight = new THREE.PointLight('#ff7ad9', 0, 6, 1.4)
    scene.add(danceLight)

    const look = new THREE.Vector3(), cam = new THREE.Vector3(), dreamCam = new THREE.Vector3(), dreamLook = new THREE.Vector3()
    const motion = new THREE.Euler()
    const dayFog = new THREE.Color('#b8deff'), daySun = new THREE.Color('#ffefd1')
    const daySky = new THREE.Color('#e1efff'), dayBounce = new THREE.Color('#b3b481')
    const grade = { bloom: 0.55, threshold: 0.87, vignette: 0.27, grain: 0.17 }
    let lastT = null, cue = '', lastX = null, movedAt = -1

    /**
     * state: { p (0..1 through the chapter) }. Walk the coast (to the arcade), the wave, walk the blocks.
     * Returns where you are, for the ink seams.
     */
    function update(state, t, aspect) {
      const P = state.p
      const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b)
      const walk1 = ss(0.04, 0.5, P), wave = ss(0.565, 0.7, P), walk2 = ss(0.78, 0.95, P)
      const x = THREE.MathUtils.lerp(-10, ARCADE_X - 1.4, walk1) + walk2 * 20
      const dt = lastT === null ? 0 : Math.min(0.1, t - lastT)
      lastT = t
      U.uWaveT.value = t
      // The late sixth-power term carries the wave through the skyline.
      // Reduced motion: one cut from the coast to the blocks.
      U.uWaveR.value = state.still ? (P < 0.62 ? 0 : 1e4) : wave <= 0 ? 0 : wave >= 1 ? 1e4 : 0.6 + 150 * Math.pow(wave, 1.5) + 250 * Math.pow(wave, 6)
      boulevard.visible = U.uWaveR.value < 9000
      landscape.visible = U.uWaveR.value > 0
      U.uDay.value = state.still ? Number(landscape.visible) : ss(0.59, 0.71, P)
      const day = U.uDay.value
      scene.fog.color.set('#db8d97').lerp(dayFog, day)
      scene.fog.near = 12 + 5 * day
      scene.fog.far = 173 - 91 * day
      sun.color.set('#ffa369').lerp(daySun, day)
      sun.intensity = 3.15 - day * 0.55
      hemi.color.set('#b4c6ff').lerp(daySky, day)
      hemi.groundColor.set('#b5738a').lerp(dayBounce, day)
      hemi.intensity = 1.72 + day * 0.73
      scene.environment = day > 0.5 ? envDay : envDusk
      scene.environmentIntensity = 1.25 - day * 0.54
      grade.bloom = 0.6 - 0.36 * day
      const streetLight = 1 - ss(0, 14, U.uWaveR.value)
      cabinetLight.intensity = 14 * streetLight
      drive.update(t, x, streetLight)
      // Traffic loops the street; its lights ride with it.
      headlights.count = 0
      if (boulevard.visible) for (const car of traffic) {
        if (!car.g) continue
        // Loops -40..160: both ends far out of frame (behind the camera, or deep in the haze).
        const span = 200
        const cx = -40 + ((((car.x0 + car.lane.dir * car.speed * t) + 40) % span) + span) % span
        car.g.position.x = cx
        const d = car.lane.dir
        headlights.setMatrixAt(headlights.count++, m4.makeTranslation(cx + d * 3.6, 0.024, car.lane.z))
        car.lights[0].position.set(cx + d * 2.05, 0.62, car.lane.z - 0.62)
        car.lights[1].position.set(cx + d * 2.05, 0.62, car.lane.z + 0.62)
        car.lights[2].position.set(cx - d * 2.1, 0.7, car.lane.z - 0.6)
        car.lights[3].position.set(cx - d * 2.1, 0.7, car.lane.z + 0.6)
      }
      if (headlights.count) headlights.instanceMatrix.needsUpdate = true
      // Searchlights: each beam turns to face the camera, then sweeps side to side about its base.
      if (boulevard.visible) for (const [k, b] of searchlights.entries()) {
        b.rotation.set(0, Math.atan2(camera.position.x - b.position.x, camera.position.z - b.position.z), 0)
        b.rotateZ(Math.sin(t * 0.35 + k * 2.1) * 0.6)
      }
      // Shadows ignore the wave's discard, so only the world in front casts them (the coast until the
      // wave has mostly passed, then the blocks); flipped once each way.
      const castSide = U.uWaveR.value > 40 ? -1 : 1
      if (castSide !== shadows.side) {
        shadows.side = castSide
        scene.traverse(o => {
          const side = o.isMesh && [o.material].flat()[0]?.userData?.waveSide
          if (side) {
            o.userData.caster ??= o.castShadow
            o.castShadow = o.userData.caster && side === castSide
          }
        })
      }

      // The dance at the arcade, in a dreamy slow motion: the camera eases in, the light softens and blooms.
      const dream = state.still ? 0 : ss(0.5, 0.515, P) * (1 - ss(0.552, 0.566, P))
      const inBlocks = U.uWaveR.value > Math.hypot(ARCADE_X - x, ARCADE_Z) + 0.3
      scout.root.visible = inBlocks
      if (inBlocks) {
        scout.pose(x, t, state.still, walk2 * 20)
        if (!state.still) scout.root.position.y += 0.48 * Math.sin(ss(0.574, 0.63, P) * Math.PI)
      }
      if (lastX !== null && Math.abs(x - lastX) > 0.001) movedAt = t
      lastX = x
      const landing = inBlocks ? 1 - scout.root.position.y * 0.5 : 1
      groundShade(0, x, inBlocks ? 0 : 0.1, 0, 1.38 * landing, 0.83 * landing)
      if (you) you.root.visible = !inBlocks
      if (you && !inBlocks) {
        you.root.position.set(x, 0.11 - 0.1 * ss(0, 2, U.uWaveR.value), 0)
        const strut = !state.still && t - movedAt < 0.18 && walk1 > 0 && walk1 < 1 // a relaxed, unhurried walk on the coast
        const atArcade = !state.still && P > 0.5 && P < 0.56
        const jumping = !state.still && P >= 0.575 && P < 0.62
        const next = jumping ? 'Regular_Jump' : atArcade ? 'Step_Hip_Hop_Dance' : strut ? 'Casual_Walk' : 'Idle'
        if (next !== cue) {
          cue = next
          you.play(you.actions[next] ? next : 'Idle', { fade: state.still ? 0 : 0.22 })
        }
        // A stride covers about 1.5 m. Scrubbing backwards reverses the footfalls too.
        const stride = you.actions.Casual_Walk
        if (strut && stride) {
          stride.timeScale = 0
          stride.time = ((x + 10) / 1.5 % 1) * you.duration('Casual_Walk')
        }
        if (you.actions.Step_Hip_Hop_Dance) you.actions.Step_Hip_Hop_Dance.timeScale = 0.72
        const face = atArcade ? -0.54 : Math.PI / 2 // he dances turned to you, three-quarters
        you.root.rotation.y += (face - you.root.rotation.y) * (state.still ? 1 : 0.1)
        you.mixer.update(dt)
      }
      danceLight.intensity = dream * 9
      danceLight.position.set(x + Math.sin(t * 1.3) * 1.3, 1.7, Math.cos(t * 1.3) * 1.3)
      // The creatures wander about their spots, legs swinging, turning the way they walk.
      if (U.uWaveR.value > 0)
        for (const m of mobs) {
          if (m.pos.distanceTo(m.to) < 0.3) m.to.set(m.home.x + (Math.random() - 0.5) * 6, m.home.y + (Math.random() - 0.5) * 1.6)
          step2.copy(m.to).sub(m.pos)
          const len = step2.length()
          m.pos.addScaledVector(step2.divideScalar(len || 1), Math.min(len, m.speed * dt))
          const turn = Math.atan2(step2.x, step2.y) - m.g.rotation.y
          m.g.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.08
          m.g.position.set(m.pos.x, hgt(Math.floor(m.pos.x), Math.floor(m.pos.y)), m.pos.y)
          const swing = Math.sin(t * 7 * m.speed + m.phase) * 0.6
          m.legs.forEach((l, k) => { l.rotation.x = k % 2 ? -swing : swing })
          m.arms.forEach((a, k) => { a.rotation.x = m.armRest + (k % 2 ? swing : -swing) * 0.12 })
        }
      // Motes: on the wave's front, drifting up and out, never over the traveller or the lens.
      if (wave > 0 && wave < 1 && !state.still) {
        const R = U.uWaveR.value
        for (let i = 0; i < MOTES; i++) {
          const k = (t * 0.25 + moteSeed[i]) % 1
          p.copy(moteDir[i]).multiplyScalar(R * (0.96 + 0.06 * k)).add(U.uWaveO.value)
          p.y = Math.max(0.2, p.y) + k * 3
          const near = THREE.MathUtils.smoothstep(p.distanceTo(camera.position), 3.5, 7) * (you ? THREE.MathUtils.smoothstep(p.distanceTo(you.root.position), 3, 4.5) : 1)
          m4.compose(p, q.setFromEuler(motion.set(k * 6, k * 4, 0)), s.setScalar((1 - k) * near))
          motes.setMatrixAt(i, m4)
        }
        motes.instanceMatrix.needsUpdate = true
        motes.visible = true
      } else motes.visible = false

      // The block cabinet pops out as you walk on, top first, so it never stands beside the path ahead.
      const cabK = THREE.MathUtils.clamp(P, 0.646, 0.697)
      if (cabK !== cabProgress) {
        for (let j = 0; j < cab.length; j++) {
          const k = ss(0.646 + j * 0.009, 0.661 + j * 0.009, cabK)
          placeCab(j, (1 - k) * (1 + 0.25 * Math.sin(k * Math.PI)))
        }
        cabinetBlocks.instanceMatrix.needsUpdate = true
        cabProgress = cabK
      }
      cabinetBlocks.visible = cabK < 0.697 && !state.still

      // The third-person chase camera: behind and a little above, looking down the boulevard.
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      const portrait = state.portrait ?? aspect < 0.85 // on the cinema's screen, framed for the phone it is seen on
      cam.set(x - (portrait ? 7.5 : 6.15 + 0.75 * day), portrait ? 3.05 : 2.3 + 0.06 * day, portrait ? 0.63 + 0.5 * day : 1.65)
      cam.lerp(dreamCam.set(x - (portrait ? 3.6 : 2.6), portrait ? 1.9 : 1.6, portrait ? 4.2 : 3.2), dream)
      camera.position.copy(cam)
      look.set(x + 6, portrait ? 1.22 : 1.34 + 0.48 * day, portrait ? -0.53 - 0.37 * day : -1.85).lerp(dreamLook.set(x, 1.15, 0), dream)
      camera.lookAt(look)
      // Dusk: the sun low behind the hotels, ahead of you; long shadows across the street.
      sun.position.set(x + 30 - 43 * day, 10 + day * 23, 5 + day * 7)
      sun.target.position.set(x + 4, 0, -2)
      return { here: inBlocks ? scout.root.position : you ? you.root.position : look, dream, grade, blocks: !boulevard.visible }
    }

    run = update
  })()

  return { scene, camera, update: (state, t, aspect) => (run ? run(state, t, aspect) : hold(state, aspect)), get built() { return !!run } }
}
