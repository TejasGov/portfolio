import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/*
 * The neon coast of Chapter Four, modelled the way 1980s Miami Beach actually looked: an Ocean Drive of
 * Art Deco hotels (symmetrical stucco facades, eyebrow ledges over every window row, a central fin
 * rising past a stepped parapet with its name in neon, rounded corner towers, porthole windows, café
 * awnings, neon tracing the cornice), a road, a palm-lined promenade, a beach with lifeguard huts and
 * the sea, at dusk. Physically based materials (CC0 Poly Haven stucco, asphalt, pavement and sand),
 * lit by the sky itself (a PMREM of it) and by the neon. Every name and sign is our own.
 *
 * `wrap(material)` lets the caller hang its wave on every material (see arcade.js).
 */
const TEX = '/cinema/arcade/tex/'

const PALETTES = [
  { wall: '#f7c9cf', trim: '#ffffff', accent: '#e9809a', neon: '#ff4fa3' },
  { wall: '#bfeee0', trim: '#fdfbf4', accent: '#4fbfa3', neon: '#3dffd8' },
  { wall: '#fde4b8', trim: '#ffffff', accent: '#f2a65a', neon: '#ffb83d' },
  { wall: '#dccff7', trim: '#fdfbff', accent: '#9b7fe0', neon: '#c46bff' },
  { wall: '#f9f6ee', trim: '#bfe7f2', accent: '#4fb0d6', neon: '#3dd6ff' },
  { wall: '#c9e8f7', trim: '#ffffff', accent: '#f08ab0', neon: '#ff5fb0' },
]
export const CLUB_W = 24
const NAMES = ['Solara', 'Miramar', 'Coral Bay', 'Paloma', 'Starlite', 'Azura', 'Neptune', 'Estrella', 'Laguna']

/** One mesh per material: a hotel is ~60 pieces but only ~8 materials, and draw calls are the cost here. */
function mergeByMaterial(group) {
  const byMat = new Map()
  for (const m of [...group.children]) {
    if (!m.isMesh || m.material.transparent) continue // neon signs keep their own draw (blending)
    m.updateMatrix()
    if (!byMat.has(m.material)) byMat.set(m.material, [])
    byMat.get(m.material).push(m.geometry.clone().applyMatrix4(m.matrix))
    group.remove(m)
  }
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos, false)
    if (merged) group.add(new THREE.Mesh(merged, mat))
  }
}

/** Box with UVs in metres (one texture tile per `tile` m on every face), so stucco never stretches. */
function box(w, h, d, tile = 3) {
  const g = new THREE.BoxGeometry(w, h, d)
  const uv = g.attributes.uv
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]] // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++)
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile)
    }
  return g
}

export const neonSignTexture = (...a) => neonTexture(...a)

/** Neon lettering on a dark-transparent canvas: a glowing core and a soft halo, for an emissive plane. */
function neonTexture(text, color, { vertical = false, font = 'Archivo Variable', weight = 700 } = {}) {
  const c = document.createElement('canvas')
  const W = vertical ? 256 : 1024, H = vertical ? 1024 : 256
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const draw = (blur, col, lw) => {
    g.shadowColor = color
    g.shadowBlur = blur
    g.fillStyle = col
    g.strokeStyle = col
    g.lineWidth = lw
    if (vertical) {
      const letters = text.toUpperCase().split('') // a space stays a gap between words
      const step = H / (letters.length + 1)
      g.font = `800 extra-condensed ${Math.min(step * 0.92, 180)}px "Archivo Variable", Impact, sans-serif`
      letters.forEach((ch, i) => g.fillText(ch, W / 2, step * (i + 1)))
    } else {
      g.font = `${weight} semi-expanded ${H * 0.44}px "${font}", sans-serif`
      g.fillText(text, W / 2, H / 2)
    }
  }
  draw(40, color, 0)
  draw(12, '#ffffff', 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function stripes(a, b, n = 8) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 16
  const g = c.getContext('2d')
  for (let i = 0; i < n; i++) {
    g.fillStyle = i % 2 ? b : a
    g.fillRect((i * 256) / n, 0, 256 / n + 1, 16)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// A narrow strip of radiance along the facades. Project the reflected view ray into
// it, broken up by the surface normal. No mirror camera or second scene render.
function streetLights(hotels, clubX) {
  const data = new Uint8Array(512 * 4)
  const color = new THREE.Color()
  for (const h of [...hotels, { x: clubX, w: CLUB_W, color: '#fc4594' }]) {
    color.set(h.color)
    for (let j = 0; j < 512; j++) {
      const d = Math.abs(j * 0.32 - 24 - h.x)
      if (d > h.w / 2) continue
      const k = 0.28 + 0.72 * Math.exp(-d * d * 0.6)
      data[j * 4] = 255 * color.r * k
      data[j * 4 + 1] = 255 * color.g * k
      data[j * 4 + 2] = 255 * color.b * k
      data[j * 4 + 3] = 255
    }
  }
  const lights = new THREE.DataTexture(data, 512, 1)
  lights.minFilter = lights.magFilter = THREE.LinearFilter
  lights.needsUpdate = true
  return lights
}

function wetStreet(mat, lights) {
  // Register the strip with the world's normal texture upload/release traversal.
  mat.streetLights = lights
  const wave = mat.onBeforeCompile
  mat.onBeforeCompile = sh => {
    wave(sh)
    sh.uniforms.uStrip = { value: lights }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uStrip;')
      .replace('#include <opaque_fragment>', `
        vec3 V = cameraPosition - vWaveP;
        vec3 N = inverseTransformDirection(normal, viewMatrix);
        float reach = (vWaveP.z + 7.3) / max(V.z, 0.25);
        vec2 hit = vec2(vWaveP.x - V.x * reach, V.y * reach) + N.xz * 2.3;
        vec3 light = texture2D(uStrip, vec2((hit.x + 24.0) / 163.84, 0.5)).rgb;
        float band = exp(-abs(hit.y - 3.3) * 1.85);
        float wet = clamp(1.1 - roughnessFactor * 1.25, 0.0, 1.0);
        float fresnel = pow(1.0 - clamp(normalize(V).y, 0.0, 1.0), 2.0);
        float road = 1.0 - smoothstep(-2.0, -1.6, vWaveP.z);
        outgoingLight += light * (0.23 + 1.55 * band) * wet * (0.2 + fresnel)
                         * (0.42 + road * 0.58) * (1.0 - smoothstep(9.0, 18.0, hit.y));
        outgoingLight += vec3(0.38, 0.14, 0.07) * fresnel * wet;
        #include <opaque_fragment>`)
  }

}

// Slatted seating, stamped lamp bases and beds of fan-shaped tropical leaves.
// Each repeated part uses one instance buffer all the way down the walk.
function promenade(scene, std) {
  const slats = [], fronds = []
  const timber = '#d89359', iron = '#2c4148'
  for (let i = 0; i < 12; i++) {
    const x = -11 + i * 9.5
    for (let j = 0; j < 5; j++) slats.push([x, 0.52, 2.12 + j * 0.115, 2.1, 0.065, 0.1, timber])
    for (let j = 0; j < 3; j++) slats.push([x, 0.69 + j * 0.14, 2.64 + j * 0.025, 2.1, 0.117, 0.06, timber])
    for (const s of [-0.77, 0.77]) {
      slats.push([x + s, 0.29, 2.18, 0.075, 0.46, 0.075, iron], [x + s, 0.55, 2.64, 0.08, 0.98, 0.08, iron])
      slats.push([x + s, 0.46, 2.36, 0.085, 0.08, 0.64, iron])
    }
    for (let j = 0; j < 6; j++) {
      const px = x + 2 + j * 1.19, pz = 3.6 + 0.71 * Math.sin(j * 3 + i)
      for (let k = 0; k < 9; k++) {
        const a = k * 2.4 + px, h = 0.38 + 0.48 * Math.abs(Math.sin(px * 4 + k))
        fronds.push([px, 0.06, pz, 0.22, h, 0.105, ['#43864a', '#79a538', '#2a6850'][k % 3], a, 0.34 + k * 0.11])
      }
    }
  }
  const batch = (geo, list) => {
    const mesh = new THREE.InstancedMesh(geo, std({ roughness: 0.74 }), list.length)
    const dummy = new THREE.Object3D(), color = new THREE.Color()
    list.forEach(([x, y, z, w, h, d, c, ry = 0, rx = 0], i) => {
      dummy.position.set(x, y, z)
      dummy.scale.set(w, h, d)
      dummy.rotation.set(rx, ry, 0, 'YXZ')
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      mesh.setColorAt(i, color.set(c))
    })
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
  }
  batch(new THREE.BoxGeometry(), slats)
  batch(new THREE.OctahedronGeometry(0.5).translate(0, 0.5, 0), fronds)
}

export async function buildOceanDrive(scene, { wrap = m => m, mobile = false } = {}) {
  // Built in steps of a few milliseconds between frames (arcade.js awaits it), so it never holds one long.
  let t0 = performance.now()
  const step = async () => {
    if (performance.now() - t0 < 4) return
    await new Promise(r => setTimeout(r))
    t0 = performance.now()
  }
  // Decoded off the main thread into bitmaps: an <img> is decoded inside the upload itself, ~20 ms a
  // texture, which froze the first stop of Chapter Three while these were prepared. Flipped as a
  // TextureLoader's would be, and with no colour conversion (normal and roughness maps are data).
  const loader = new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const tex = (name, srgb, rep) => {
    const t = new THREE.Texture()
    t.flipY = false // done in the decode
    loader.load(TEX + name, bmp => { t.image = bmp; t.needsUpdate = true })
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    if (rep) t.repeat.set(...rep)
    return t
  }
  const pbrSet = (name, rep) => ({ map: tex(`${name}_col.webp`, true, rep), normalMap: tex(`${name}_nor.webp`, false, rep), roughnessMap: tex(`${name}_rough.webp`, false, rep) })
  const stucco = pbrSet('stucco')
  const std = opts => wrap(new THREE.MeshStandardMaterial(opts))
  const glow = (color, k = 4) => wrap(new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), toneMapped: true }))

  const neonLights = []
  const add = (o, parent = scene) => {
    o.traverse?.(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true } })
    parent.add(o)
    return o
  }

  await step()
  // ------------------------------------------------------------ ground: sidewalk, road, promenade, lawn, beach
  const X0 = -24, X1 = 170, L = X1 - X0 // past the last hotel (x ~123), so the boulevard runs on into the haze
  const strip = (z0, z1, mat, y = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(L, z1 - z0).rotateX(-Math.PI / 2), mat)
    m.position.set((X0 + X1) / 2, y, (z0 + z1) / 2)
    m.receiveShadow = true
    scene.add(m)
    return m
  }
  strip(-8.6, -6.2, std({ ...pbrSet('pavement', [L / 3, 1]), color: '#efe2dc' }), 0.12)
  const road = std({ ...pbrSet('asphalt', [L / 4, 1.2]), color: '#a29abb', roughness: 0.46 })
  strip(-6.2, -1.8, road)
  const walk = std({ ...pbrSet('pavement', [L / 2.5, 1.4]), color: '#fbe7df', roughness: 0.73 })
  strip(-1.8, 1.8, walk, 0.1)
  // Each lower strip tucks under its higher neighbour, so no crack opens at the step between them.
  strip(1.5, 6.5, std({ map: tex('grass_col.webp', true, [L / 2.5, 2]), normalMap: tex('grass_nor.webp', false, [L / 2.5, 2]), color: '#a2cf74', roughness: 0.95 }), 0.05) // CC0 Poly Haven blade detail, tinted
  strip(6.2, 26, std({ ...pbrSet('sand', [L / 4, 5]), color: '#f6dcae' }), 0.02)
  // Kerbs and lane marks.
  for (const z of [-6.2, -1.8]) {
    const k = new THREE.Mesh(box(L, 0.16, 0.25, 1), std({ color: '#d9d2cf', roughness: 0.8 }))
    k.position.set((X0 + X1) / 2, 0.08, z)
    scene.add(k)
  }
  const marks = new THREE.Group()
  const dash = std({ color: '#f3e6a8', roughness: 0.6 })
  for (let x = X0; x < X1; x += 4) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(2, 0.13).rotateX(-Math.PI / 2), dash)
    d.position.set(x, 0.012, -4)
    marks.add(d)
  }
  mergeByMaterial(marks)
  scene.add(marks)

  await step()
  // ------------------------------------------------------------ the hotels
  const FLOOR = 3.1
  function hotel(x, i) {
    const P = PALETTES[i % PALETTES.length]
    const floors = [3, 4, 3, 5, 3, 4, 3, 4, 3][i % 9]
    const w = [12, 10, 14, 11, 12, 13, 10, 12, 11][i % 9]
    const H = floors * FLOOR + 0.9
    const D = 12
    const g = new THREE.Group()
    g.position.set(x, 0, -8.6)
    const wall = std({ ...stucco, color: P.wall })
    const trim = std({ ...stucco, color: P.trim })
    const accent = std({ ...stucco, color: P.accent })
    const body = new THREE.Mesh(box(w, H, D), wall)
    body.position.set(0, H / 2, -D / 2)
    g.add(body)
    // Ground-floor base band and a raised entrance.
    const base = new THREE.Mesh(box(w + 0.1, 0.9, 0.3), accent)
    base.position.set(0, 0.45, 0.1)
    g.add(base)
    // Window rows with eyebrow ledges; some rooms are lit at dusk.
    const n = Math.max(3, Math.floor((w - 2.4) / 2.2))
    const glass = std({ color: '#47618a', roughness: 0.15, metalness: 0.5, emissive: '#344061', emissiveIntensity: 0.5 })
    const lit = std({ color: '#2b2a30', roughness: 0.2, metalness: 0.2, emissive: '#ffcf8a', emissiveIntensity: 0.9 })
    const finW = Math.max(1.6, w * 0.16)
    for (let f = 1; f < floors; f++) {
      const y = f * FLOOR + 1.1
      const brow = new THREE.Mesh(box(w + 0.3, 0.12, 0.7, 1), trim)
      brow.position.set(0, y + 1.0, 0.35)
      g.add(brow)
      for (let k = 0; k < n; k++) {
        const wx = -w / 2 + 1.4 + (k + 0.5) * ((w - 2.8) / n)
        if (Math.abs(wx) < finW / 2 + 0.5) continue // the fin runs up the middle
        const frame = new THREE.Mesh(box(1.5, 1.7, 0.1, 1), trim)
        frame.position.set(wx, y, 0.03)
        const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.45), (k * 7 + f * 3 + i) % 5 < 2 ? lit : glass)
        pane.position.set(wx, y, 0.085)
        const bar = new THREE.Mesh(box(0.045, 1.46, 0.045), trim)
        bar.position.set(wx, y, 0.105)
        g.add(frame, pane, bar)
      }
    }
    // Ground floor: glass shopfront under a striped café awning, with a couple of porthole windows.
    // The shopfront: dark glass with a warm room behind it, split by slim mullions.
    const shopW = w * 0.62
    const shop = new THREE.Mesh(new THREE.PlaneGeometry(shopW, 2.1), std({ color: '#1d1b22', roughness: 0.12, metalness: 0.4, emissive: '#ff9f5a', emissiveIntensity: 0.28 }))
    shop.position.set(0, 1.88, 0.17)
    g.add(shop)
    for (let k = 0; k <= 4; k++) {
      const mull = new THREE.Mesh(box(0.08, 2.1, 0.08, 1), trim)
      mull.position.set(-shopW / 2 + (k * shopW) / 4, 1.9, 0.21)
      g.add(mull)
    }
    const awn = new THREE.Mesh(box(w * 0.7, 0.08, 1.8, 1), std({ map: stripes(P.accent, '#ffffff', Math.round(w)), roughness: 0.8 }))
    awn.position.set(0, 3.15, 0.95)
    awn.rotation.x = 0.18
    g.add(awn)
    const lip = new THREE.Mesh(box(w * 0.7, 0.24, 0.06, 1), awn.material)
    lip.position.set(0, 2.9, 1.82)
    g.add(lip)
    for (const s of [-1, 1]) {
      // A projecting glazed lobby, brass doors and a pair of warm pendant lights.
      const entry = new THREE.Mesh(box(0.79, 2.6, 0.16), glass)
      entry.position.set(s * 0.43, 1.41, 1.07)
      const handle = new THREE.Mesh(box(0.04, 0.54, 0.07), lit)
      handle.position.set(s * 0.13, 1.32, 1.18)
      const pendant = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 6), lit)
      pendant.position.set(s * w * 0.21, 2.64, 1.24)
      const cable = new THREE.Mesh(box(0.03, 0.38, 0.03), glass)
      cable.position.set(s * w * 0.21, 2.9, 1.24)
      const sill = new THREE.Mesh(box(0.06, 2.63, 0.2), trim)
      sill.position.set(s * 0.85, 1.42, 1.07)
      g.add(entry, handle, pendant, cable, sill)
    }
    for (const s of [-1, 1]) {
      const port = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.12, 28).rotateX(Math.PI / 2), trim)
      port.position.set(s * (w / 2 - 1.4), 1.9, 0.06)
      const pg = new THREE.Mesh(new THREE.CircleGeometry(0.34, 28), glass)
      pg.position.set(s * (w / 2 - 1.4), 1.9, 0.13)
      g.add(port, pg)
    }
    // The fin: up the middle and past the roof, with the hotel's name stacked in neon.
    const finH = H + 3.6
    const fin = new THREE.Mesh(box(finW, finH, 1.0), accent)
    fin.position.set(0, finH / 2, 0.5)
    g.add(fin)
    const name = NAMES[i % NAMES.length]
    const vsign = new THREE.Mesh(new THREE.PlaneGeometry(finW * 0.8, finH * 0.62), wrap(new THREE.MeshBasicMaterial({ map: neonTexture(name, P.neon, { vertical: true }), transparent: true, depthWrite: false, color: new THREE.Color(2.6, 2.6, 2.6) })))
    vsign.position.set(0, finH * 0.6, 1.02)
    g.add(vsign)
    // A stepped parapet either side of the fin, and neon tracing the cornice.
    for (const [sw, sh] of [[w * 0.62, 0.7], [w * 0.36, 1.5]]) {
      const step = new THREE.Mesh(box(sw, sh, 2.2), trim)
      step.position.set(0, H + sh / 2, -1.1)
      g.add(step)
    }
    const trimLight = glow(P.neon, 4.5)
    const tube = (len, y, z = 0.12) => {
      const t = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.07), trimLight)
      t.position.set(0, y, z)
      g.add(t)
    }
    tube(w, H - 0.25)
    tube(w * 0.7, 3.32, 1.0)
    for (let f = 1; f < floors; f++) tube(w + 0.25, f * FLOOR + 2.1, 0.72)
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(box(0.06, finH - 3.4, 0.065), trimLight)
      rail.position.set(s * (finW / 2 - 0.1), (finH + 3.3) / 2, 1.03)
      g.add(rail)
    }
    // Rounded corner towers on the larger hotels, with banded windows.
    if (w >= 12) {
      for (const s of [-1, 1]) {
        const r = 1.6
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, H, 40), wall)
        cyl.position.set(s * (w / 2 - r * 0.7), H / 2, 0.2 - r * 0.6)
        g.add(cyl)
        for (let f = 1; f < floors; f++) {
          const band = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.02, r + 0.02, 0.9, 40, 1, true, s > 0 ? -0.2 : Math.PI * 0.2, Math.PI * 1.0), glass)
          band.position.set(s * (w / 2 - r * 0.7), f * FLOOR + 1.1, 0.2 - r * 0.6)
          const brow = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.35, r + 0.35, 0.1, 40), trim)
          brow.position.set(s * (w / 2 - r * 0.7), f * FLOOR + 2.1, 0.2 - r * 0.6)
          g.add(band, brow)
        }
      }
    }
    // A script sign over the awning.
    const script = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.5, w * 0.125), wrap(new THREE.MeshBasicMaterial({ map: neonTexture(name, P.neon), transparent: true, depthWrite: false, color: new THREE.Color(2.4, 2.4, 2.4) })))
    script.position.set(0, 3.9, 1.6)
    g.add(script)
    mergeByMaterial(g)
    add(g)
    // Neon spill onto the facade and the street.
    neonLights.push({ x, w, color: P.neon, y: finH * 0.6 })
    return g
  }
  let hx = -18, clubX = 0
  for (let i = 0; i < 9; i++) {
    if (i === 4) {
      // A gap in the row for the club (arcade.js places it): the landmark at the end of your walk.
      clubX = hx + CLUB_W / 2
      hx += CLUB_W + 1.2
    }
    const w = [12, 10, 14, 11, 12, 13, 10, 12, 11][i % 9]
    await step()
    hotel(hx + w / 2, i)

    hx += w + 1.2
  }

  await step()
  // A city skyline across the water at the end of the boulevard, lit windows and red beacons in the haze.
  const winTex = (() => {
    const c = document.createElement('canvas')
    c.width = 64
    c.height = 128
    const g = c.getContext('2d')
    g.fillStyle = '#2a2140'
    g.fillRect(0, 0, 64, 128)
    for (let y = 4; y < 128; y += 8) for (let x = 4; x < 64; x += 8) if (Math.random() < 0.38) {
      g.fillStyle = Math.random() < 0.7 ? '#ffd9a0' : '#bfe4ff'
      g.fillRect(x, y, 4, 5)
    }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    return t
  })()
  const skyline = new THREE.Group()
  const skylineMat = wrap(new THREE.MeshBasicMaterial({ map: winTex, fog: true, color: new THREE.Color(1.3, 1.3, 1.3) }))
  const red = glow('#ff3030', 6)
  for (let k = 0; k < 16; k++) {
    const h = 28 + ((k * 37) % 60), w = 9 + ((k * 13) % 9)
    const tower = new THREE.Mesh(box(w, h * 0.65, w, 14), skylineMat)
    tower.position.set(141 + k * 5, h * 0.325 - 2, -88 + ((k * 23) % 69))
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 6, 4), red)
    beacon.position.set(tower.position.x, h * 0.65 - 1.5, tower.position.z)
    skyline.add(tower, beacon)
  }
  mergeByMaterial(skyline)
  scene.add(skyline)
  // A handful of real lights for the neon (the rest is bloom): the nearest few to where you walk.
  const pool = Array.from({ length: mobile ? 2 : 4 }, () => {
    const l = new THREE.PointLight('#ffffff', 0, 14, 1.6)
    scene.add(l)
    return l
  })

  await step()
  // ------------------------------------------------------------ the promenade: lamps, palms' places
  const lampMat = std({ color: '#1f3438', roughness: 0.45, metalness: 0.5 }) // dark painted iron: a slim silhouette at dusk, the globe does the glowing
  const lamps = new THREE.Group()
  const globeMat = glow('#ffe2b3', 3)
  for (let x = -20; x < X1 - 4; x += 8) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.2, 10), lampMat)
    pole.position.set(x, 2.1, -1.55)
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), globeMat)
    globe.position.set(x, 4.35, -1.55)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.25, 16), lampMat)
    cap.position.set(x, 4.66, -1.55)
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.18, 0.62, 10), lampMat)
    foot.position.set(x, 0.4, -1.55)
    lamps.add(pole, globe, cap, foot)
  }
  mergeByMaterial(lamps) // one draw for every post, one for every globe
  add(lamps)
  promenade(scene, std)
  await step()
  // Lifeguard huts on the sand, in the beach's own pastel stripes.
  for (const [x, c] of [[4, '#ff9fc4'], [30, '#8fe3d0'], [52, '#ffd27f']]) {
    const hut = new THREE.Group()
    const cabin = new THREE.Mesh(box(2.6, 2.0, 2.2, 1), std({ map: stripes(c, '#ffffff', 6), roughness: 0.7 }))
    cabin.position.y = 2.6
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.0, 0.9, 4).rotateY(Math.PI / 4), std({ color: c, roughness: 0.6 }))
    roof.position.y = 4.05
    const deck = new THREE.Mesh(box(3.4, 0.12, 3.0, 1), std({ color: '#f4efe6', roughness: 0.8 }))
    deck.position.y = 1.55
    hut.add(cabin, roof, deck)
    for (const [sx, sz] of [[-1.4, -1.2], [1.4, -1.2], [-1.4, 1.2], [1.4, 1.2]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.6, 8), std({ color: '#efe9df' }))
      leg.position.set(sx, 0.8, sz)
      hut.add(leg)
    }
    hut.position.set(x, 0, 14)
    hut.rotation.y = -0.3
    add(hut)
  }
  const stripLight = streetLights(neonLights, clubX)
  wetStreet(road, stripLight)
  wetStreet(walk, stripLight)

  // The two lamps nearest the walker cast real, warm pools of light on the promenade.
  const lampPool = Array.from({ length: mobile ? 1 : 2 }, () => {
    const l = new THREE.PointLight('#ffd6a0', 0, 10, 1.5)
    scene.add(l)
    return l
  })

  const near = [...neonLights]
  let lastX = Infinity
  function update(t, walkerX, strength) {
    if (strength === 0 && lastX === Infinity) return
    const lamp0 = Math.round((walkerX + 20) / 8) * 8 - 20
    lampPool.forEach((l, k) => {
      const lx = lamp0 + (k ? (walkerX > lamp0 ? 8 : -8) : 0)
      l.position.set(lx, 4.1, -1.3)
      l.intensity = 22 * strength
    })
    // Move the real neon lights to the hotels nearest the walker.
    if (Math.abs(lastX - walkerX) > 0.2) {
      near.sort((a, b) => Math.abs(a.x - walkerX) - Math.abs(b.x - walkerX))
      lastX = walkerX
    }
    if (!strength) lastX = Infinity
    pool.forEach((l, k) => {
      const n = near[k]
      if (!n) return
      l.color.set(n.color)
      l.intensity = 30 * strength * (0.92 + 0.08 * Math.sin(t * 13 + k * 2)) // a slight neon buzz
      l.position.set(n.x, Math.min(n.y, 9), -6.6)
    })
  }

  return { clubX, update }
}

// Beyond the club, the palms are always distant silhouettes. A tapered trunk
// and a dozen folded, drooping fronds take the place of the detailed GLB.
export function horizonPalm() {
  const parts = [new THREE.CylinderGeometry(0.012, 0.022, 0.82, 7).translate(0, 0.41, 0)]
  for (let j = 0; j < 13; j++) {
    const leaf = new THREE.PlaneGeometry(1, 1, 2, 6)
    const p = leaf.attributes.position
    for (let i = 0; i < p.count; i++) {
      const u = p.getY(i) + 0.5, v = p.getX(i)
      const lift = 0.82 + Math.sin(u * 2.6) * (0.11 + (j % 3) * 0.032)
      p.setXYZ(i, v * Math.sin(Math.PI * u) * 0.14, lift - 0.039 * Math.abs(v) - u * u * (0.16 + 0.09 * (j % 3)), u * (0.43 - 0.06 * (j % 3)))
    }
    leaf.computeVertexNormals()
    parts.push(leaf.rotateY(j * 2.4))
  }
  return mergeGeometries(parts)
}

/** A dusk sky (deep blue overhead, violet, a peach-orange horizon, a low sun and lit clouds); `uDay` turns it to clear day. */
export function duskSky(U) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(300, 48, 24),
    new THREE.ShaderMaterial({
      uniforms: { uDay: U.uDay },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww; }',
      fragmentShader: /* glsl */ `
        uniform float uDay; varying vec3 vDir;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p) { float a = 0.0, w = 0.5; for (int i = 0; i < 5; i++) { a += vnoise(p) * w; p *= 2.03; w *= 0.5; } return a; }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 sunDir = normalize(vec3(1.0, 0.092, 0.007));
          float sd = max(dot(d, sunDir), 0.0);
          vec3 dusk = mix(vec3(1.0, 0.62, 0.38), vec3(0.96, 0.42, 0.52), smoothstep(-0.02, 0.1, h));
          dusk = mix(dusk, vec3(0.44, 0.27, 0.62), smoothstep(0.08, 0.3, h));
          dusk = mix(dusk, vec3(0.09, 0.11, 0.3), smoothstep(0.3, 0.8, h));
          dusk += vec3(1.0, 0.65, 0.35) * pow(sd, 8.0) * 0.6 + vec3(1.0, 0.9, 0.7) * smoothstep(0.9988, 0.99905, sd) * 4.2 + vec3(1.0, 0.32, 0.09) * pow(sd, 98.0) * 0.75;
          // Clouds: streaks of lit cirrus in the low sky, pink on the sun side.
          vec2 cp = d.xz / max(h + 0.12, 0.05) * 1.4;
          float cl = smoothstep(0.52, 0.8, fbm(cp * vec2(0.6, 1.8) + 3.0)) * smoothstep(0.02, 0.12, h) * (1.0 - smoothstep(0.45, 0.7, h));
          vec3 cloudCol = mix(vec3(0.55, 0.3, 0.55), vec3(1.0, 0.62, 0.55), pow(sd, 2.0));
          dusk = mix(dusk, cloudCol, cl * 0.8);
          vec3 day = mix(vec3(0.74, 0.87, 1.0), vec3(0.12, 0.39, 0.96), smoothstep(0.0, 0.35, h));
          // The block world's sun: a flat square of light low ahead, with a soft halo.
          vec3 sunD = normalize(vec3(1.0, 0.158, -0.006));
          vec3 sX = normalize(cross(sunD, vec3(0.0, 1.0, 0.0))), sY = cross(sX, sunD);
          float toSun = dot(d, sunD);
          vec2 sp = vec2(dot(d, sX), dot(d, sY)) / max(toSun, 1e-3);
          day += vec3(1.0, 0.95, 0.75) * pow(max(toSun, 0.0), 20.0) * 0.4;
          day = mix(day, vec3(1.6, 1.55, 1.35), step(max(abs(sp.x), abs(sp.y)), 0.05) * step(0.0, toSun));
                    gl_FragColor = vec4(mix(dusk, day, uDay), 1.0);
        }`,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  )
}
