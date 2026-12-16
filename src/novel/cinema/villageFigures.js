import * as THREE from 'three'

// Ring sections running up a body or limb. Each row is [height, half-width,
// half-depth, forward offset, lateral offset]. The centreline can bow at the elbow or spine.
export function sculpt(rows, segments = 16) {
  const positions = [], indices = []
  for (const [j, [y, w, d, z = 0, x = 0]] of rows.entries()) {
    for (let i = 0; i < segments; i++) {
      const a = i * Math.PI * 2 / segments
      positions.push(x + w * Math.sin(a), y, z + d * Math.cos(a))
      if (!j) continue
      const l = (j - 1) * segments + i, r = (j - 1) * segments + (i + 1) % segments
      indices.push(l, r, l + segments, r, r + segments, l + segments)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// The same material covers a whole articulated part. Vary its finish across
// soft cloth, worn leather and polished details without splitting draw calls.
export function costumeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true })
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float polish; varying float vPolish;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPolish = polish;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPolish;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.86, 0.32, vPolish);')
      .replace('#include <opaque_fragment>', `
        // A cool skylight edge opposite the sun, and a warm ground reflection.
        vec3 eye = normalize(vViewPosition);
        float rim = pow(1.0 - clamp(dot(normal, eye), 0.0, 1.0), 2.3);
        float edge = smoothstep(-0.4, 0.88, dot(normal, vec3(0.87, 0.49, 0.0)));
        outgoingLight += rim * (0.05 + 0.31 * edge) * (vec3(0.57,0.80,1.0) + 0.42 * diffuseColor.rgb);
        vec3 ref = reflect(-eye, normal);
        float sky = smoothstep(0.0, 0.15, ref.y - 0.22 * ref.x);
        float glint = pow(max(0.0, dot(ref, vec3(0.64, 0.70, 0.316))), 15.0);
        vec3 bounce = mix(vec3(0.52,0.31,0.22), vec3(0.73,0.89,1.23), sky);
        vec3 shine = diffuseColor.rgb * (bounce + 0.19 + 0.67 * glint) + vec3(0.42 * glint);
        outgoingLight = mix(outgoingLight, shine, 0.68 * vPolish * vPolish);
        #include <opaque_fragment>`)
  }
  return mat
}

// Hand-drawn expression maps. These share landmarks with the head surface
// below so the gaze, nose and teeth follow the relief even in three-quarter view.
function complexion(skin, role) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  const mage = role === 'mage', scout = role === 'scout', big = role === 'giant', shout = role === 'brawler'
  const hair = mage ? '#fff3dc' : scout ? '#751039' : big ? '#602523' : shout ? '#813016' : '#301923'
  const eye = scout ? '#129e84' : mage ? '#22efff' : '#844124'
  const oval = (x, y, w, h, ink) => {
    g.fillStyle = ink
    g.beginPath()
    g.ellipse(x, y, w, h, 0, 0, Math.PI * 2)
    g.fill()
  }
  const path = (d, ink) => { g.fillStyle = ink; g.fill(new Path2D(d)) }
  const blush = (x, y, r, ink) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, ink)
    grad.addColorStop(1, ink.slice(0, 7) + '00')
    oval(x, y, r, r, grad)
  }
  g.fillStyle = skin
  g.fillRect(0, 0, 256, 256)
  blush(115, 86, 119, '#ffebb359')
  blush(126, 221, 75, '#91272c6a')
  blush(128, 135, 20, '#eb643da1')
  if (big) path('M18 103 Q57 172 80 186 Q143 201 174 185 Q214 148 239 99 L235 236 L20 236Z', '#743427')
  if (mage) path('M18 99 Q61 165 126 167 Q201 161 239 99 L226 244 L26 244Z', '#c5cbec')
  if (shout) {
    path('M185 64 L175 136 L190 67 Z', '#a34632')
    path('M190 65 L177 129 L194 65 Z', '#ffbc84')
  }
  for (const s of [-1, 1]) {
    g.save()
    g.translate(128 + (scout ? 44 : 40) * s, scout ? 112 : 106)
    g.scale(s, 1)
    blush(20, 35, 33, '#f6493a84')
    blush(0, -5, 42, '#722416af')
    g.save()
    g.scale(scout ? 1.22 : 1.02, scout ? 1.27 : mage ? 0.87 : big ? 0.77 : 0.93)
    const lid = new Path2D(scout
      ? 'M-21 4 Q-13 -16 23 -10 C18 13 -3 19 -21 4'
      : 'M-25 4 Q-11 -15 25 -13 C24 9 6 18 -12 12 Q-23 10 -25 4')
    g.save()
    g.clip(lid)
    g.fillStyle = mage ? '#7ffaff' : '#fffde8'
    g.fillRect(-26, -20, 56, 42)
    const gaze = -5 + s * (role === 'builder' ? -3 : big ? 3 : 0)
    oval(gaze, 0, 12.7, 14.7, '#461825')
    oval(gaze, 1, 11, 12.6, eye)
    oval(gaze, -2, mage ? 4 : 8, 10, mage ? '#edffff' : '#200e18')
    oval(gaze - s * 4, -6, 3.7, 3.7, '#ffffff')
    oval(gaze + s * 4, 5, 1.8, 1.8, '#fff3bd')
    g.restore()
    path('M-24 5 Q-15 -17 24 -15 L32 -21 L25 -9 Q-7 -10 -24 5', '#401625')
    if (scout) path('M-19 2 Q-9 -18 25 -14 L31 -18 L27 -8 Q-7 -11 -19 2', '#371326')
    g.restore()
    g.save()
    if (role === 'builder') g.translate(0, s * 5 - 9)
    if (scout) g.translate(0, -6)
    path(big || shout || mage
      ? 'M-33 -14 Q-12 -22 23 -34 L43 -22 L30 -22 L38 -15 Q13 -19 -21 0 L-29 -1 Z'
      : 'M-29 -18 Q0 -30 20 -29 L38 -19 L18 -21 Q0 -20 -22 -10 Z', hair)
    if (big || shout || mage) path('M-25 -13 L23 -33 L33 -27 Q13 -25 -25 -13', mage ? '#fff' : '#b25029')
    g.restore()
    if (scout) for (const [x, y] of [[18, 24], [29, 22], [24, 28]]) oval(x, y, 1.6, 1.6, '#ae5030')
    oval(-29, scout ? 25 : 31, big ? 5.3 : 3.8, 1.8, '#8e3b29')
    g.restore()
  }
  if (shout) {
    path('M69 192 Q76 141 113 145 L151 144 Q191 142 190 191 Q128 209 69 192', '#742a23')
    path('M75 188 Q79 147 110 148 L149 147 Q182 147 184 187 Q130 201 75 188', '#321322')
    path('M88 155 Q125 144 174 154 L170 165 Q123 159 88 167 Z', '#fff9dd')
    path('M90 190 Q124 162 168 185 L164 193 L100 194', '#e4525a')
    path('M78 184 Q116 191 182 181 L180 189 Q125 199 79 191 Z', '#fff9df')
  } else if (mage) {
    path('M90 164 Q121 158 162 162 Q155 176 93 169', '#512437')
  } else if (scout) {
    path('M91 159 Q123 170 166 152 Q143 182 111 170 Z', '#a3254f')
    path('M109 165 Q129 166 154 159 Q137 168 109 165', '#fff6df')
  } else if (big) {
    path('M76 157 Q119 166 186 147 Q162 189 101 177 Z', '#712b21')
    path('M85 159 Q123 166 178 151 L164 165 Q126 176 95 169 Z', '#fffbe7')
    path('M127 159 L130 166 L132 159', '#bb947c')
  } else {
    path('M61 150 Q133 166 191 146 Q181 187 133 189 Q85 189 61 150', '#6a2726')
    path('M70 154 Q133 167 185 151 L174 170 Q127 182 84 171 Z', '#fff9e3')
    path('M119 160 L122 167 L123 160', '#bda68e')
    path('M103 182 Q132 174 155 182 Q128 191 103 182', '#f78876')
  }
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.NoColorSpace
  return map
}

export function portraitMesh(role, skin, at, radius) {
  const pos = [], uv = [], index = []
  const distant = role === 'worker', big = role === 'giant', scout = role === 'scout'
  const square = big || role === 'brawler', mage = role === 'mage'
  const cols = distant ? 24 : 60, rows = distant ? 16 : 40
  const bell = (x, y) => Math.exp(-x * x - y * y)
  const power = square ? 0.67 : mage ? 0.78 : 0.94
  for (let j = 0; j <= rows; j++) {
    const a = j * Math.PI / rows
    const y = Math.cos(a), ring = Math.pow(Math.sin(a), power)
    const jaw = 1 + (square ? 0.091 : scout || mage ? -0.22 : 0.04) * bell(0, (y + 0.62) / 0.32)
    for (let i = 0; i <= cols; i++) {
      const theta = (i / cols - 0.5) * 2 * Math.PI
      const x = Math.sin(theta) * ring * jaw, cheek = Math.abs(x)
      let z = Math.cos(theta) * ring
      if (z > 0) {
        z += (square ? 0.14 : 0.09) * bell((cheek - 0.57) / 0.3, (y + 0.13) / 0.28)
        z += 0.14 * bell((cheek - 0.34) / 0.34, (y - 0.34 - cheek * 0.2) / 0.16)
        z -= 0.083 * bell((cheek - 0.37) / 0.2, (y - 0.15) / 0.14)
        z += 0.134 * bell(x / 0.14, (y - 0.09) / 0.37)
        z += (scout ? 0.17 : 0.264) * bell(x / (square ? 0.211 : 0.18), (y + 0.024) / 0.119)
        z += 0.13 * bell(x / 0.63, (y + 0.39) / 0.28)
        z += (square ? 0.29 : 0.15) * bell(x / 0.54, (y + 0.69) / 0.23)
      }
      pos.push(radius * x * (big ? 1.06 : mage ? 0.86 : 1), radius * y * (square ? 1.08 : 1), radius * z)
      uv.push(z < 0 ? (theta < 0 ? 0.003 : 0.997) : 0.5 + x * 0.445, 0.5 + y * 0.445)
      if (j < rows && i < cols) {
        const a = j * (cols + 1) + i, b = a + cols + 1
        index.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: complexion(skin, role), roughness: 0.63 }))
  mesh.position.y = at
  mesh.rotation.x = scout ? -0.204 : -0.163
  // Hair and hats already provide the silhouette in the shadow map.
  mesh.receiveShadow = true
  return mesh
}
