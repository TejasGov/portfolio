import * as THREE from 'three'
import { sculpt } from './villageFigures'

// The six travellers share a rig and a palette. Shapes are built in bind pose
// and baked together per limb. Details like hair locks add no separate meshes.
const sides = [-1, 1]
const metal = { polish: 0.96, ao: 0.12, seg: 16 }
const leather = { polish: 0.34, ao: 0.32 }
const cloth = { ao: 0.34 }
const brass = '#ffbc41'
const dark = '#472131'
const silver = '#b3d4ef'

function buckle(b, y, z, w, tint) {
  b.rbox(w, w * 0.78, 0.054, 0, y - w * 0.39, z, tint, { ...metal, r: 0.024, seg: 1 })
  b.rbox(w * 0.63, w * 0.41, 0.024, 0, y - w * 0.205, z + 0.026, dark, { r: 0.012 })
  b.box(w * 0.42, w * 0.11, 0.028, w * 0.21, y - w * 0.055, z + 0.047, tint, metal)
}

function cuff(a, y, r, base, trim) {
  a.cyl(r, r * 0.86, 0.157, 0, y + 0.031, 0.026, base, { ...leather, seg: 14 })
  for (const i of [0, 1]) {
    const w = r * (0.937 + 0.12 * i)
    a.cyl(w, w, 0.033, 0, y + 0.039 + i * 0.123, 0.026, trim, metal)
  }
  for (const dx of [-0.57, 0, 0.57]) a.ball(0.022, r * dx, y + 0.121, 0.026 + r * (dx ? 0.78 : 0.91), trim, { polish: 0.9 })
}

function crystal(b, x, y, z, r, color) {
  b.geo(new THREE.OctahedronGeometry(r).scale(1, 1.37, 0.55), brass, x, y, z, metal)
  b.geo(new THREE.OctahedronGeometry(r * 0.77).scale(1, 1.36, 0.55), color, x, y, z + r * 0.26, { glow: 1.63, polish: 0.63 })
}

export function designCompany(figure, portrait, C) {
  // A bare-armed prizefighter with a windswept copper crest and a trailing sash.
  const brawler = () => {
    const skin = '#e9965d'
    return figure({
      s: 1.45, boots: '#5e3030', stance: 0.174, sleeve: skin, hand: '#a63425',
      armX: 0.384, armY: 0.92, armLen: 0.447, armR: 0.148, fist: 0.177,
      fill: b => {
        b.geo(sculpt([[0.233, 0.343, 0.246], [0.39, 0.311, 0.231], [0.52, 0.26, 0.205]]), '#274368', 0, 0, 0, cloth)
        b.geo(sculpt([[0.45, 0.286, 0.203], [0.666, 0.304, 0.239], [0.88, 0.407, 0.278], [0.987, 0.369, 0.231], [1.046, 0.167, 0.17]]), '#ba3626', 0, 0, 0, leather)
        b.cyl(0.318, 0.338, 0.124, 0, 0.404, 0, '#4a2331', leather)
        buckle(b, 0.47, 0.325, 0.21, brass)
        b.geo(sculpt([[0.493, 0.073, 0.038, 0.243, -0.19], [0.715, 0.064, 0.039, 0.268, 0.012], [0.972, 0.085, 0.066, 0.191, 0.26], [1.043, 0.07, 0.06, 0.132, 0.273]], 10), '#ff9d23', 0, 0, 0)
        b.cyl(0.195, 0.243, 0.102, 0, 0.958, 0, '#752039')
        crystal(b, 0.162, 0.871, 0.272, 0.068, '#1be8d9')
        portrait(b, 'brawler', skin, 1.225, 0.301)
        b.ball(0.312, 0, 1.302, -0.119, '#863329', { sy: 0.96, detail: 2 })
        for (const sx of sides) b.ball(0.059, sx * 0.293, 1.276, 0.076, '#993825', { sy: 1.59 })
        for (let j = -2; j <= 2; j++) {
          const h = 1.737 - 0.033 * j * j, x = j * 0.114
          b.geo(sculpt([
            [1.417, 0.087, 0.135, 0.012, x], [1.464, 0.106, 0.216, 0.06, x],
            [h - 0.09, 0.101, 0.188, 0.014, x + 0.031], [h - 0.026, 0.077, 0.109, -0.048, x + 0.063],
            [h, 0, 0, -0.169, x + 0.139],
          ], 12), ['#c45120', '#eb681d', '#ff9e29', '#f77816', '#ca3915'][j + 2], 0, 0, 0, { polish: 0.38, ao: 0.41 })
        }
        b.cyl(0.339, 0.338, 0.084, 0, 1.41, -0.022, '#08cab8', { seg: 24, ao: 0.12 })
        b.cyl(0.342, 0.342, 0.019, 0, 1.4, -0.022, '#087882', { seg: 24 })
        crystal(b, -0.197, 1.443, 0.256, 0.053, '#ffd359')
        for (const s of sides) b.geo(sculpt([[1.04, 0, 0, -0.436, -0.41], [1.154, 0.09, 0.03, -0.423, -0.291], [1.435, 0.051, 0.035, -0.238, -0.194]]), '#0da392', 0, 0, 0, { ry: 0.225 * s })
      },
      arm: (a, sx, hy) => {
        cuff(a, hy, 0.172, dark, brass)
        a.cyl(0.193, 0.191, 0.062, 0, -0.092, 0, '#d54021', { seg: 14 })
      },
    })
  }

  // A travelling outrider. The long layered fringe, back sweep and half-cape
  // are all asymmetric to keep her profile legible while crossing the village.
  const archer = () => {
    const skin = '#f5ba90'
    return figure({
      s: 1.42, boots: '#68362c', stance: 0.123, leggings: '#362643',
      sleeve: skin, hand: '#63303d', armR: 0.082, fist: 0.089, armY: 0.838, armX: 0.235, armLen: 0.423,
      fill: b => {
        b.geo(sculpt([[0.15, 0.371, 0.235, -0.253], [0.38, 0.321, 0.203, -0.208], [0.842, 0.234, 0.173, -0.116]]), '#145957', 0, 0, 0, cloth)
        b.geo(sculpt([[0.314, 0.269, 0.201], [0.43, 0.248, 0.193], [0.593, 0.174, 0.148], [0.755, 0.221, 0.209], [0.86, 0.203, 0.163], [0.949, 0.114, 0.128]]), '#279460', 0, 0, 0, cloth)
        b.cyl(0.214, 0.236, 0.091, 0, 0.48, 0, '#6f342e', leather)
        buckle(b, 0.531, 0.221, 0.119, brass)
        b.cyl(0.275, 0.282, 0.029, 0, 0.299, 0, '#b6db54', { seg: 16 })
        b.geo(sculpt([[0.752, 0.344, 0.245], [0.865, 0.327, 0.24], [0.969, 0.214, 0.193], [0.995, 0.122, 0.133]], 20), '#78c82e', 0, 0, 0)
        b.cyl(0.227, 0.282, 0.049, 0, 0.824, 0, '#c3e948')
        crystal(b, -0.089, 0.819, 0.242, 0.06, '#3affbd')
        portrait(b, 'scout', skin, 1.162, 0.273)
        b.ball(0.308, 0, 1.233, -0.11, '#ad1956', { detail: 3, sy: 0.972 })
        for (const sx of sides) {
          b.geo(sculpt([
            [0.918, 0, 0, 0.193, sx * 0.215], [1.057, 0.058, 0.084, 0.138, sx * 0.247],
            [1.208, 0.074, 0.112, 0.088, sx * 0.249], [1.355, 0.080, 0.134, 0.042, sx * 0.224],
            [1.464, 0, 0, 0.027, sx * 0.141],
          ], 12), '#f32c77', 0, 0, 0, { polish: 0.23 })
          b.ball(0.029, sx * 0.271, 1.063, 0.128, brass, metal)
        }
        for (let j = 0; j < 4; j++) {
          const offset = j * 0.095
          b.geo(sculpt([
            [1.198 + j * 0.045, 0, 0, 0.236, -0.264 + offset], [1.326 + j * 0.022, 0.122, 0.074, 0.197, -0.198 + offset],
            [1.441, 0.129, 0.115, 0.112, -0.092 + offset * 0.77], [1.516, 0.084, 0.067, 0.038, 0.046 + offset * 0.49],
            [1.541, 0, 0, -0.024, 0.123],
          ], 12), ['#d31962', '#ff357b', '#fe5f8b', '#e9266f'][j], 0, 0, 0, { ao: 0.16, polish: 0.38 })
        }
        b.geo(sculpt([[1.017, 0, 0, -0.426, 0.448], [1.158, 0.104, 0.081, -0.391, 0.346], [1.361, 0.143, 0.126, -0.342, 0.313], [1.46, 0.135, 0.11, -0.262, 0.182], [1.494, 0, 0, -0.205, 0.098]]), '#df195b', 0, 0, 0, { ao: 0.45 })
        b.ball(0.098, 0.214, 1.404, -0.212, brass, { polish: 0.8, sy: 1.34 })
        b.cyl(0.083, 0.059, 0.621, -0.107, 0.441, -0.283, C.woodDark, { seg: 9, rz: 0.41 })
        for (let i = 0; i < 3; i++) b.cone(0.046, 0.19, -0.325 - i * 0.051, 0.974 + i * 0.046, -0.28, '#f33f6a', { seg: 5, rz: 0.37 })
      },
      arm: (a, sx, hy) => {
        cuff(a, hy, 0.097, '#814828', brass)
        if (sx === 1) return
        const wood = new THREE.TorusGeometry(0.601, 0.034, 7, 24, 2.67).rotateZ(-1.335).scale(0.61, 1, 1).translate(-0.366, 0, 0)
        a.geo(wood, '#a45422', 0, hy, 0.112, { ry: -0.582, polish: 0.31 })
        a.cyl(0.008, 0.008, 1.165, -0.233, hy - 0.582, -0.042, C.white, { seg: 5 })
        for (const side of sides) a.ball(0.037, -0.233, hy + side * 0.582, -0.042, brass, metal)
      },
    })
  }

  const giant = () => {
    const skin = '#e79c6c', beard = '#783122'
    return figure({
      s: 2.2, boots: '#653834', leggings: '#44222d', stance: 0.203,
      sleeve: skin, hand: skin, armX: 0.514, armY: 0.951, armLen: 0.524, armR: 0.204, fist: 0.203,
      fill: b => {
        b.geo(sculpt([
          [0.269, 0.332, 0.268], [0.367, 0.408, 0.328], [0.641, 0.459, 0.377],
          [0.91, 0.559, 0.421], [1.037, 0.54, 0.364], [1.12, 0.39, 0.276], [1.18, 0.187, 0.2],
        ], 24), '#7d4231', 0, 0, 0, leather)
        b.cyl(0.224, 0.271, 0.181, 0, 1.061, 0.012, skin)
        b.geo(sculpt([[0.679, 0.031, 0.021, 0.39], [0.946, 0.039, 0.021, 0.415], [1.057, 0.023, 0.018, 0.356]], 8), dark, 0, 0, 0)
        for (let i = 0; i < 3; i++) {
          const y = 0.73 + i * 0.089, z = 0.398 + i * 0.012
          b.rbox(0.168, 0.027, 0.037, 0, y, z, '#df9056', { rz: 0.095, r: 0.012 })
          for (const sx of sides) b.ball(0.027, sx * 0.082, y + 0.013, z, brass, metal)
        }
        b.cyl(0.465, 0.449, 0.144, 0, 0.426, 0, dark, { ...leather, seg: 20 })
        buckle(b, 0.498, 0.461, 0.243, brass)
        for (const sx of sides) {
          b.geo(sculpt([
            [0.546, 0.079, 0.035, 0.362, sx * 0.129], [0.792, 0.087, 0.044, 0.376, sx * 0.238],
            [1.022, 0.098, 0.055, 0.286, sx * 0.356], [1.121, 0.092, 0.167, 0.093, sx * 0.324],
            [1.145, 0.091, 0.142, -0.063, sx * 0.314],
          ], 12), '#174958', 0, 0, 0, leather)
          for (const u of [0.17, 0.34]) b.ball(0.024, sx * u, 0.508, 0.463 - 1.23 * u * u, brass, metal)
          b.ball(0.052, sx * 0.267, 0.864, 0.38, brass, { ...metal, sz: 0.68 })
          b.geo(sculpt([[0.998, 0.226, 0.262], [1.071, 0.214, 0.248], [1.177, 0.126, 0.179], [1.213, 0, 0]], 14), '#245069', sx * 0.464, 0, -0.035, { polish: 0.63 })
          b.cyl(0.246, 0.259, 0.031, sx * 0.464, 0.996, -0.035, brass, metal)
        }
        portrait(b, 'giant', skin, 1.341, 0.294)
        b.ball(0.321, 0, 1.411, -0.102, beard, { detail: 3, sy: 0.879 })
        // Wind-combed locks gather high at the nape, clear of the brows.
        for (let i = -2; i <= 2; i++) {
          const x = i * 0.117
          b.geo(sculpt([
            [1.547 - 0.023 * i * i, 0.022, 0.024, 0.183 - i * i * 0.024, x * 0.87],
            [1.596 - 0.018 * i * i, 0.106, 0.101, 0.126 - i * i * 0.016, x],
            [1.677 - 0.018 * i * i, 0.093, 0.142, 0.033, x * 1.05 + 0.03],
            [1.704, 0.069, 0.103, -0.09, x * 0.55], [1.73, 0, 0, -0.21, x * 0.22],
          ], 12), i % 2 ? '#9f3f20' : '#b64c23', 0, 0, 0, { polish: 0.34 })
        }
        b.ball(0.131, 0, 1.711, -0.209, '#73272a', { detail: 2, sy: 0.853 })
        b.cyl(0.093, 0.101, 0.068, 0, 1.6, -0.211, brass, metal)
        for (const sx of sides) {
          b.geo(sculpt([[1.158, 0, 0, 0.168], [1.199, 0.052, 0.067, 0.151], [1.365, 0.069, 0.093, 0.086], [1.528, 0.046, 0.094, 0.041], [1.586, 0, 0, -0.007]], 12), beard, sx * 0.28, 0, 0)
          b.geo(sculpt([
            [1.47, 0.009, 0.014, 0.313, sx * 0.047], [1.488, 0.071, 0.029, 0.299, sx * 0.096],
            [1.51, 0.09, 0.036, 0.259, sx * 0.133], [1.532, 0, 0, 0.19, sx * 0.227],
          ], 10), '#702021', 0, 0, 0)
          b.ball(0.036, sx * 0.334, 1.291, 0.046, brass, metal)
          b.geo(sculpt([[1.014, 0, 0, 0.279, sx * 0.052], [1.078, 0.126, 0.063, 0.235, sx * 0.051], [1.13, 0.095, 0.04, 0.241, sx * 0.114], [1.201, 0, 0, 0.173, sx * 0.236]], 12), '#783226', 0, 0, 0)
        }
      },
      arm: (a, sx, hy) => {
        cuff(a, hy, 0.231, '#1e374f', brass)
        a.ball(0.056, sx * 0.21, hy + 0.121, 0.07, brass, metal)
        a.cyl(0.261, 0.26, 0.062, 0, -0.125, 0, '#67252a', { ...leather, seg: 16 })
      },
    })
  }

  const wizard = () => {
    const skin = '#aa6551', robe = '#204593'
    return figure({
      s: 1.515, sleeve: robe, hand: skin, armR: 0.092, armLen: 0.436, armX: 0.269, armY: 0.865,
      boots: '#37254d', stance: 0.15,
      fill: b => {
        b.geo(sculpt([[0.127, 0.358, 0.334, -0.105], [0.374, 0.282, 0.249, -0.052], [0.597, 0.207, 0.189], [0.878, 0.298, 0.238], [1, 0.188, 0.174]]), robe, 0, 0, 0, cloth)
        b.cyl(0.351, 0.366, 0.058, 0, 0.109, -0.105, brass, metal)
        b.cyl(0.237, 0.261, 0.104, 0, 0.556, 0, dark, leather)
        for (const s of sides) {
          b.box(0.037, 0.437, 0.039, s * 0.136, 0.132, 0.19, brass, { rz: s * 0.189, polish: 0.96 })
          b.ball(0.156, s * 0.227, 0.919, 0.009, '#3578eb', { sy: 0.68 })
        }
        b.ball(0.385, 0, 1.154, -0.105, '#10245a', { detail: 3, sy: 1.069, sz: 0.729 })
        portrait(b, 'mage', skin, 1.187, 0.259)
        for (const s of sides) {
          // Fold the hood down and inward over the temples.
          const edge = [
            [0.803, 0.056, 0.057, 0.203, s * 0.136], [0.963, 0.099, 0.164, 0.088, s * 0.245],
            [1.238, 0.091, 0.189, 0.077, s * 0.277], [1.406, 0.113, 0.202, 0.053, s * 0.209],
            [1.518, 0.118, 0.233, 0.014, s * 0.089], [1.596, 0, 0, -0.12, 0],
          ]
          b.geo(sculpt(edge, 14), '#2458c4', 0, 0, 0)
          b.geo(sculpt(edge.map(([y, w, d, z, x]) => [y, w * 0.23, w * 0.212, z + d * 0.924, x - s * w * 0.26]), 8), brass, 0, 0, 0, metal)
          b.geo(sculpt([[0.958, 0, 0, 0.285, 0.198 * s], [1.063, 0.057, 0.06, 0.25, 0.127 * s], [1.137, 0.042, 0.034, 0.268, 0.064 * s], [1.158, 0, 0, 0.233, 0.023 * s]], 12), '#fff5df', 0, 0, 0)
        }
        for (let j = -2; j <= 2; j++) {
          const x = j * 0.067
          b.geo(sculpt([[0.684 + j * j * 0.043, 0, 0, 0.337, x * 0.65], [0.861 + j * j * 0.027, 0.067, 0.063, 0.255, x], [0.973 + j * j * 0.015, 0.079, 0.058, 0.194, x * 1.08], [1.061, 0, 0, 0.169, x * 1.29]], 10), j % 2 ? '#c2d7f7' : '#ebf2ff', 0, 0, 0, cloth)
        }
        crystal(b, 0, 1.454, 0.246, 0.069, '#48dcff')
        crystal(b, 0, 0.612, 0.248, 0.071, '#48dcff')
      },
      arm: (a, sx, hy) => {
        a.cyl(0.102, 0.174, 0.224, 0, hy + 0.035, 0, '#315ad2', { seg: 14, ao: 0.36 })
        a.cyl(0.163, 0.181, 0.047, 0, hy + 0.033, 0, brass, metal)
        if (sx === 1) {
          a.cyl(0.034, 0.027, 1.464, 0, hy - 0.49, 0.151, '#67313c', { seg: 9 })
          a.cyl(0.12, 0.041, 0.147, 0, hy + 0.806, 0.151, brass, metal)
          a.geo(new THREE.OctahedronGeometry(0.111).scale(0.9, 1.76, 0.9), '#61eeff', 0, hy + 1.089, 0.151, { glow: 2.18, ao: 0.43 })
          for (const s of sides) a.geo(sculpt([[0.874, 0.036, 0.03, 0, s * 0.052], [0.956, 0.031, 0.039, 0, s * 0.13], [1.118, 0, 0, 0, s * 0.131]], 8), brass, 0, hy, 0.151, metal)
        }
      },
    })
  }

  const knight = () => {
    const steel = '#415377'
    return figure({
      s: 1.53, sleeve: steel, hand: '#577da9', stance: 0.177, armY: 0.867, armX: 0.36, armR: 0.119, fist: 0.127, boots: '#5a6078',
      fill: b => {
        b.geo(sculpt([[0.201, 0.352, 0.236], [0.472, 0.279, 0.212], [0.619, 0.284, 0.239], [0.821, 0.398, 0.284], [0.938, 0.259, 0.209]]), '#335086', 0, 0, 0, metal)
        b.rbox(0.38, 0.53, 0.11, 0, 0.27, 0.284, '#af2c42')
        b.geo(new THREE.OctahedronGeometry(0.119).scale(1, 1.42, 0.37), C.gold, 0, 0.552, 0.347)
        b.cyl(0.32, 0.33, 0.096, 0, 0.391, 0, C.gold)
        for (const sx of sides) {
          for (let i = 0; i < 2; i++) {
            const y = 0.762 + i * 0.11
            b.geo(sculpt([[0, 0.186, 0.219], [0.104, 0.15, 0.188], [0.172, 0.083, 0.111], [0.193, 0, 0]]), i ? '#5e8fc6' : '#334771', sx * 0.36, y, 0, metal)
            b.cyl(0.201, 0.211, 0.033, sx * 0.36, y, 0, i ? brass : silver, metal)
          }
        }
        b.geo(sculpt([[0.885, 0.24, 0.237], [0.969, 0.306, 0.295], [1.182, 0.338, 0.349], [1.34, 0.317, 0.317], [1.45, 0.226, 0.241], [1.521, 0, 0]], 24), '#4877ab', 0, 0, 0, metal)
        b.cyl(0.36, 0.36, 0.114, 0, 1.164, 0, '#231a33', { seg: 24 })
        for (const sx of sides) {
          b.ball(0.041, sx * 0.138, 1.218, 0.332, '#64eaff', { sx: 1.715, sy: 0.63, rz: sx * 0.293, glow: 2.56 })
          b.ball(0.095, sx * 0.315, 1.195, 0, '#b98137', { sy: 1.2 })
          for (let i = 1; i < 4; i++) b.box(0.02, 0.113, 0.053, sx * 0.057 * i, 1.008, 0.305 - i * i * 0.0053, '#151932')
        }
        b.rbox(0.072, 0.329, 0.063, 0, 1.008, 0.343, brass, { polish: 0.95 })
        b.cyl(0.334, 0.365, 0.067, 0, 1.273, 0, C.gold, { seg: 24 })
        b.cyl(0.097, 0.116, 0.087, 0, 1.452, 0, brass, metal)
        for (let j = -1; j <= 1; j++) {
          const x = j * 0.057
          b.geo(sculpt([[1.522, 0.036, 0.049], [1.656, 0.06, 0.134], [1.751, 0.071, 0.166, -0.126], [1.785, 0.042, 0.134, -0.248], [1.783, 0, 0, -0.461]], 12), j ? '#d92144' : '#fc5240', x, 0, 0, cloth)
        }
        crystal(b, 0, 1.332, 0.347, 0.059, '#66f6ff')
      },
      arm: (a, sx, hy) => {
        cuff(a, hy, 0.147, '#305890', brass)
        if (sx !== -1) return
        a.cyl(0.292, 0.31, 0.079, 0, hy, 0.11, brass, { ...metal, seg: 20, rx: 1.57 })
        a.cyl(0.254, 0.263, 0.031, 0, hy, 0.186, '#24508f', { ...metal, seg: 20, rx: 1.57 })
        crystal(a, 0, hy, 0.223, 0.131, '#e33242')
        for (const i of [0, 1, 2, 3]) a.ball(0.026, 0.208 * Math.sin(i * 1.571), hy + 0.208 * Math.cos(i * 1.571), 0.218, brass, metal)
      },
    })
  }

  const traveller = () => {
    const skin = '#c78256'
    return figure({
      s: 1.47, sleeve: '#266e83', boots: '#58392b', hand: skin, armX: 0.314, armR: 0.103, armY: 0.86,
      fill: b => {
        b.geo(sculpt([[0.212, 0.306, 0.24], [0.432, 0.275, 0.224], [0.81, 0.315, 0.265], [0.96, 0.193, 0.154]]), '#247583', 0, 0, 0)
        b.rbox(0.419, 0.48, 0.103, 0, 0.354, 0.239, '#9c5431', { r: 0.05 })
        b.cyl(0.313, 0.314, 0.125, 0, 0.4, 0, '#4b2b27', { seg: 16 })
        buckle(b, 0.463, 0.314, 0.162, brass)
        for (const side of sides) {
          b.box(0.073, 0.249, 0.102, side * 0.16, 0.735, 0.185, '#884122', { rx: -0.46 })
          b.ball(0.037, side * 0.16, 0.774, 0.291, C.gold)
        }
        portrait(b, 'builder', skin, 1.143, 0.294)
        b.ball(0.306, 0, 1.176, -0.116, '#2f2028', { detail: 2 })
        for (const side of sides) {
          b.ball(0.073, side * 0.265, 1.228, 0.085, '#3d1b1f', { sy: 1.288 })
          b.ball(0.049, side * 0.265, 1.151, 0.073, '#502126', { sy: 1.48 })
          b.ball(0.087, side * 0.242, 0.475, 0.227, '#884124', { sy: 1.14, sz: 0.744 })
          b.ball(0.021, side * 0.242, 0.483, 0.289, brass, metal)
        }
        b.ball(0.357, 0, 1.393, -0.029, C.hat, { sy: 0.614, detail: 3, polish: 0.59 })
        b.cyl(0.367, 0.378, 0.04, 0, 1.381, -0.027, '#ffaf0a', { seg: 20 })
        b.rbox(0.406, 0.043, 0.113, 0, 1.381, 0.294, C.hat, { r: 0.023 })
        b.rbox(0.094, 0.078, 0.432, 0, 1.532, -0.031, '#ffe043', { r: 0.032 })
        b.cyl(0.313, 0.363, 0.08, 0, 1.417, -0.034, '#753d25', leather)
        for (const side of sides) {
          const x = side * 0.114
          b.cyl(0.117, 0.121, 0.079, x, 1.471, 0.24, dark, { rx: Math.PI / 2, seg: 16 })
          b.cyl(0.103, 0.104, 0.035, x, 1.471, 0.311, brass, { ...metal, rx: Math.PI / 2 })
          b.ball(0.083, x, 1.471, 0.341, '#187396', { sz: 0.41, polish: 0.952, detail: 2 })
          b.ball(0.021, x - 0.028, 1.501, 0.369, '#e7ffff', { glow: 2.1 })
        }
      },
      arm: (a, sx, hy) => {
        a.cyl(0.133, 0.129, 0.044, 0, -0.112, 0, '#25969a', { seg: 14 })
        cuff(a, hy, 0.12, dark, brass)
        if (sx === 1) {
          a.cyl(0.039, 0.046, 0.61, 0, hy, -0.117, C.woodDark, { rx: Math.PI / 2 })
          a.rbox(0.182, 0.351, 0.185, 0, hy - 0.145, 0.44, '#6f8da7', { polish: 0.81 })
          a.rbox(0.202, 0.052, 0.208, 0, hy + 0.164, 0.44, C.steel)
        }
      },
    })
  }
  return { knight, brawler, archer, wizard, giant, traveller }
}
