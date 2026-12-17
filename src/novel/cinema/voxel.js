import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Whole-metre cells in the landscape, sixteenths on the traveller.
// Blocks are described by centre x/z, base y and extents, then batched by material.
const lots = [42, 57, 73, 86, 105, 124]
export function height(x, z) {
  const n = Math.sin(x * 0.17) * Math.cos(z * 0.21) + Math.sin(x * 0.05 + z * 0.08) * 1.6
  const hills = THREE.MathUtils.smoothstep(-z, 12, 33) * (10 + 6 * Math.sin(x * 0.09) * Math.cos(z * 0.13))
  const ridge = THREE.MathUtils.smoothstep(x, 78, 121) * (3 + 8 * (1 - Math.cos(z * 0.14)) + 2 * Math.sin(x * 0.4))
  let h = Math.max(0, n * 2.3 + 1.5) * THREE.MathUtils.smoothstep(Math.abs(z), 3, 11)
  if (z < 0 && z >= -13) {
    for (const cx of lots) if (Math.abs(x - cx) <= 5) return 0
    h = Math.min(h, Math.max(0, (-z - 4) * 0.35))
  }
  return Math.round(h + hills + ridge)
}

function surface(x, z, h) {
  if (h > 13) return '#f4f8ff'
  if (h > 8) return '#98999e'
  if (z > 9) return '#efd795'
  const noise = Math.sin(73 * x + 0.73 * z)
  const verge = Math.abs(z + 0.5 + Math.sin(x * 0.42) * 0.46)
  if (h === 0 && (verge < 1.32 + 0.3 * noise || (z < 0 && z > -7 && lots.some(cx => Math.abs(x - cx) <= 1)))) {
    return noise > 0.5 ? '#c6a264' : noise < -0.7 ? '#b79254' : '#cea967'
  }
  return ['#86bd49', '#79b447', '#89be4e', '#7bb249'][(x * 3 + z * 7) & 3]
}

// Build just the exposed surfaces. Each vertical run is a single quad, even
// on the cliffs. Corner colours bake the darkening against adjacent cells.
export function landGeometry(x0, x1) {
  const pos = [], normals = [], colors = [], indices = [], top = []
  const c = new THREE.Color()
  function face(x, y, z, ux, uy, uz, vx, vy, vz, nx, ny, nz, h, ao) {
    const base = pos.length / 3
    for (let j = 0; j < 4; j++) {
      const u = j === 1 || j === 2 ? 1 : 0, v = j > 1 ? 1 : 0
      pos.push(x + u * ux + v * vx, y + u * uy + v * vy, z + u * uz + v * vz)
      normals.push(nx, ny, nz)
      const k = ao[j]
      colors.push(c.r * k, c.g * k, c.b * k)
      top.push(h)
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const side = [0.58, 0.58, 1, 1]
  for (let x = x0; x < x1; x++) for (let z = -40; z < 14; z++) {
    const h = height(x, z)
    c.set(surface(x, z, h))
    const west = height(x - 1, z), east = height(x + 1, z)
    const north = height(x, z - 1), south = z === 13 ? -2 : height(x, z + 1)
    const a = west > h ? 0.61 : 1, b = east > h ? 0.61 : 1
    const d = north > h ? 0.61 : 1, e = south > h ? 0.61 : 1
    face(x, h, z + 1, 1, 0, 0, 0, 0, -1, 0, 1, 0, h, [a * e, b * e, b * d, a * d])
    if (west < h) face(x, west, z, 0, 0, 1, 0, h - west, 0, -1, 0, 0, h, side)
    if (east < h) face(x + 1, east, z + 1, 0, 0, -1, 0, h - east, 0, 1, 0, 0, h, side)
    if (north < h) face(x + 1, north, z, -1, 0, 0, 0, h - north, 0, 0, 0, -1, h, side)
    if (south < h) face(x, south, z + 1, 1, 0, 0, 0, h - south, 0, 0, 0, 1, h, side)
  }
  const geo = new THREE.BufferGeometry()
  for (const [name, values, size] of [['position', pos, 3], ['normal', normals, 3], ['color', colors, 3], ['aTop', top, 1]]) {
    geo.setAttribute(name, new THREE.Float32BufferAttribute(values, size))
  }
  return geo.setIndex(indices)
}

export function hamlet(add) {
  const log = '#755235', stone = '#8c8d89', pine = '#573b28', oak = '#bc8e55'
  for (const [i, x] of lots.entries()) {
    const z = -9.5, front = z + 2.5, roof = i % 2 ? '#75402e' : '#765130'
    // Cobble plinth, pale infill and full-height corner timbers.
    add(x + 0.5, 0, z, 7, 1, 5, stone, 5)
    add(x + 0.5, 1, z, 6.9, 3, 4.9, i % 2 ? '#dab579' : '#dfc997', 4)
    for (const s of [-1, 1]) {
      for (const end of [-2, 2]) add(x + 0.5 + s * 3, 0, z + end, 1, 4, 1, log, 2)
      const wx = x + 0.5 + s * 1.65
      add(wx, 1.6, front, 1.25, 1.5, 0.14, '#503626')
      add(wx, 1.72, front + 0.09, 1, 1.25, 0.07, '#ffc75c', 6)
      add(wx, 1.72, front + 0.14, 0.1, 1.25, 0.1, pine)
      add(wx, 2.3, front + 0.14, 1, 0.1, 0.1, pine)
      add(wx, 1.45, front + 0.15, 1.5, 0.18, 0.48, log)
      add(x - 3.06, 1.5, z + s * 0.7, 0.14, 1.3, 1.05, '#ffce71', 6)
      add(x - 3.16, 2.1, z + s * 0.7, 0.1, 0.12, 1.08, pine)
    }
    add(x + 0.5, 0, front + 0.08, 1.15, 2.5, 0.18, pine, 4)
    add(x + 0.5, 0, front + 0.42, 1.8, 0.21, 0.8, stone, 5)
    add(x + 0.76, 1.1, front + 0.23, 0.18, 0.18, 0.18, '#efb13e')
    add(x + 0.5, 3.55, front + 0.04, 7, 0.5, 0.4, log, 2)
    // Stepped overhang with a separate ridge and a chimney over the far slope.
    for (let j = 0; j < 4; j++) {
      add(x + 0.5, 4 + j * 0.75, z, 7 - j * 2, 0.75, 5, oak, 4)
      for (const s of [-1, 1]) {
        const px = x + 0.5 + s * (4 - j)
        add(px, 3.6 + j * 0.75, z, 1, 1, 7, roof, 4)
        add(px, 3.52 + j * 0.75, z, 1, 0.23, 7.1, pine)
      }
    }
    add(x + 0.5, 6.6, z, 1, 0.9, 7, roof, 4)
    add(x + 0.5, 4.4, front + 0.05, 1, 1, 0.12, '#664a32', 4)
    add(x + 2.5, 5, z - 1, 1, 2.85, 1, stone, 5)
    add(x + 2.5, 7.75, z - 1, 1.25, 0.32, 1.25, '#64615f', 5)
    for (const s of [-1, 1]) {
      const px = x + 0.5 + s * 2.5
      for (const dx of [-1, 1]) add(px + dx, 0, -3.5, 0.28, 1.22, 0.28, log, 2)
      for (const y of [0.34, 0.82]) add(px, y, -3.5, 2, 0.19, 0.18, oak, 4)
      for (let j = 0; j < 6; j++) add(px - 1 + j * 0.4, 0, -4.25, 0.25, 0.66 + (j % 3) * 0.13, 0.75, j % 2 ? '#e9bb42' : '#cf9025')
    }
  }
  // Small raised lanterns between the farms.
  for (const x of [39.5, 49.5, 63.5, 78.5]) {
    add(x, 0, -2.5, 0.45, 2.9, 0.45, log, 2)
    add(x, 0, -2.5, 0.7, 0.55, 0.7, stone, 5)
    add(x, 2.86, -2.5, 0.66, 0.72, 0.66, '#ffb838', 6)
    add(x, 3.58, -2.5, 0.9, 0.18, 0.9, pine)
  }
}

// A new trail outfit based on the traveller's printed shirt and gold helmet.
// Each joint gets one vertex-coloured mesh. The stride follows distance walked.
export function explorer() {
  const root = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
  // The worn fabric is locked to the joint's local pixel grid when the limbs turn.
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCell;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = position - normal * 0.015;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCell;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 cell = floor(vCell);
        float chip = fract(sin(dot(cell, vec3(73.14, 81.5, 65.9))) * 1918.36);
        diffuseColor.rgb *= 0.83 + floor(chip * 5.0) * 0.075;`)
  }
  const c = new THREE.Color()
  const joint = (x, y, z, pieces) => {
    const parts = pieces.map(([w, h, d, px, py, pz, tint]) => {
      const g = new THREE.BoxGeometry(w, h, d).translate(px, py, pz)
      const color = new Float32Array(24 * 3)
      c.set(tint)
      for (let i = 0; i < 24; i++) c.toArray(color, i * 3)
      return g.setAttribute('color', new THREE.BufferAttribute(color, 3))
    })
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat)
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
    return mesh
  }
  const skin = '#bc7544', hair = '#553428', shirt = '#1ca9b0', belt = '#623526', gold = '#f6bd3d'
  const head = joint(0, 23, 0, [
    [8, 8, 8, 0, 4, 0, skin], [8.1, 4, 8.2, 0, 5, -0.3, hair],
    [8.2, 3.5, 2, 0, 2.5, -3.2, hair], [8.5, 2.8, 8.5, 0, 7, 0, gold],
    [9, 1, 9, 0, 5.6, 0, '#d88226'], [4, 1, 4, 0, 8.5, 0, '#fff070'],
    [1, 2.8, 0.4, 0, 6.77, -4.43, '#c47b15'],
    [1, 1, 0.38, 2, 6.48, -4.46, '#fff578'],
    [2, 2, 0.6, 0, 6.5, 4.4, '#d0ffff'], ...[-2, 2].map(u => [1, 1, 0.3, u, 3, 4, hair]),
  ])
  joint(0, 11, 0, [
    [8, 12, 4, 0, 6, 0, shirt], [8.2, 1.5, 4.2, 0, 0.75, 0, belt],
    [6, 7, 2, 0, 6, -3, '#99522c'], [6.4, 3, 2.5, 0, 8, -3.1, '#cd763a'],
    [5.2, 1.45, 0.46, 0, 3.7, -4.08, '#ab6635'],
    [1.25, 4, 0.45, 0, 6.5, -4.4, '#563827'],
    [1.8, 1.67, 0.54, 0, 6, -4.54, gold], [8, 2, 2, 0, 10, -3, '#66d7c1'],
    ...[-2, 2].map(u => [1, 2.2, 2.2, u, 10, -3, belt]),
  ])
  const limbs = [-1, 1].map(s => ({
    arm: joint(s * 6, 22, 0, [
      [4, 11, 4, 0, -4.5, 0, skin], [4.1, 5, 4.1, 0, -1.5, 0, shirt],
      [2, 2, 0.2, 0, -1, -2.1, '#f88764'], [1, 1, 0.2, 1, -2, -2.1, '#ffffaa'],
      [4.1, 1.5, 4.1, 0, -7.1, 0, belt],
    ]),
    leg: joint(s * 2, 11, 0, [
      [3.94, 11, 4, 0, -5.5, 0, '#404b72'], [3.98, 3, 4.3, 0, -9.5, 0.1, '#502d28'],
      [3.98, 1, 4.1, 0, -7, 0, '#bf7741'],
    ]),
  }))
  root.scale.setScalar(1 / 16)
  root.rotation.y = Math.PI / 2
  return { root, pose(x, t, still, distance) {
    const swing = still ? 0 : Math.sin(distance * 2.8) * 0.56
    const breath = still ? 0 : Math.sin(t * 2.25) * 0.034
    root.position.set(x, 0.012 - 0.14 * swing * swing, 0)
    limbs[0].arm.rotation.z = -0.032 - breath
    limbs[1].arm.rotation.z = 0.032 + breath
    head.rotation.y = still ? 0 : Math.sin(t * 1.45) * 0.13
    limbs[0].arm.rotation.x = limbs[1].leg.rotation.x = swing
    limbs[1].arm.rotation.x = limbs[0].leg.rotation.x = -swing
  } }
}
