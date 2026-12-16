// Render at one texel per square. The full field also supplies the narrow
// band of sunset left behind when the project is open.
const { abs, cos, floor, max, min, round, sin } = Math
const clip = (x, lo = 0, hi = 1) => max(lo, min(x, hi))
function hash(x, y) {
  let v = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0
  v = Math.imul(v ^ (v >>> 13), 1274126177)
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296
}

const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * clip(t))
function gradient(stops) {
  const rgb = stops.map(([y, c]) => [y, [c >> 16, (c >> 8) & 255, c & 255]])
  return (t) => {
    let j = 1
    while (j < rgb.length - 1 && rgb[j][0] < t) j++
    const [a, c] = rgb[j - 1],
      [b, d] = rgb[j]
    return mix(c, d, (t - a) / (b - a))
  }
}
const dusk = gradient([
  [0, 0x6b70be],
  [0.14, 0xaaa1ed],
  [0.27, 0xeda5d8],
  [0.39, 0xff9189],
  [0.52, 0xffb77e],
  [0.66, 0xffdb97],
  [1, 0xdea1cf],
])
const water = gradient([
  [0, 0xea8faa],
  [0.19, 0xc098d7],
  [0.43, 0x908ada],
  [0.74, 0x6466b4],
  [1, 0x393e84],
])
const light = [255, 234, 170],
  core = [255, 252, 221]
const ridges = [
  [0xefa1aa, 0xf9b199, [0.43, 0.455, 0.466, 0.42, 0.47, 0.5, 0.524, 0.491, 0.468, 0.49, 0.41, 0.444, 0.395]],
  [0xd388af, 0xe99cb2, [0.41, 0.437, 0.486, 0.5, 0.487, 0.52, 0.554, 0.548, 0.495, 0.46, 0.47, 0.414, 0.441]],
  [0x986fb6, 0xc381ae, [0.447, 0.499, 0.51, 0.534, 0.56, 0.543, 0.592, 0.557, 0.526, 0.513, 0.483, 0.492, 0.436]],
  [0x6c63ae, 0x9a78b5, [0.49, 0.497, 0.543, 0.56, 0.593, 0.606, 0.612, 0.588, 0.583, 0.532, 0.526, 0.498, 0.46]],
  [0x42458a, 0x705b9e, [0.522, 0.558, 0.584, 0.611, 0.625, 0.635, 0.654, 0.64, 0.61, 0.595, 0.579, 0.533, 0.503]],
].map(([a, b, p]) => [
  gradient([
    [0, a],
    [1, b],
  ]),
  p,
])
function smoothLine(knots, u) {
  let i = u * (knots.length - 1),
    k = min(knots.length - 2, floor(i)),
    t = i - k
  const a = knots[max(k - 1, 0)],
    b = knots[k],
    c = knots[k + 1],
    d = knots[min(k + 2, knots.length - 1)]
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * b - a - (3 * c - d))))
}
const fall = (x) => Math.exp(-x * x)
const landHeight = (k, u) =>
  smoothLine(ridges[k][1], u) + 0.005 * sin(34 * u + 2 * k) + 0.004 * cos(63 * u - 7 * k)
function landscape(u, v, x, y, aspect) {
  const dx = (u - 0.566) * aspect,
    dy = v - 0.344,
    r = Math.sqrt(dx * dx + dy * dy)
  const sun = fall(r / 0.205)
  const tint = fall((dx + 0.08 * sin(v * 7)) / 0.41)
  let c = dusk(v + 0.045 * sin(u * 5 + v * 6) - 0.05 * (u - 0.5))
  c = mix(c, [247, 135, 184], 0.52 * fall((v - 0.305 + 0.11 * sin(u * 4 - 2)) / 0.11) * fall((u - 0.35) / 0.7))
  c = mix(c, [243, 206, 250], 0.32 * fall((v - 0.208 + 0.075 * cos(u * 5.8)) / 0.053))
  c = mix(c, light, 0.74 * sun + 0.11 * tint)
  c = mix(c, [255, 213, 139], 0.83 * fall(r / 0.139))
  c = mix(c, core, clip((0.102 - r) * 26) * 0.76 + 0.18 * fall(r / 0.12))
  c = mix(c, [255, 255, 239], 0.88 * fall(r / 0.056))
  const level = 0.672
  if (v < level) {
    for (let k = 0; k < ridges.length; k++) {
      const depth = v - landHeight(k, u)
      if (depth < 0) continue
      const haze = fall((u - 0.546) / 0.305)
      c = ridges[k][0](depth * 7 + (u - 0.49) * 0.23)
      c = mix(c, [255, 157, 137], haze * (0.77 - k * 0.098))
      c = mix(c, [255, 211, 144], fall(dx / 0.138) * (0.51 - 0.072 * k))
      c = mix(c, [255, 182, 158], fall(depth / 0.019) * 0.13)
    }
  } else {
    const z = (v - level) / (1 - level)
    const offset = 0.024 * sin(y * 5.8) + 0.013 * cos(y * 3.63)
    const span = 0.105 + 0.07 * z
    const path = fall((dx + offset) / span)
    c = water(z + 0.023 * sin(49 * z))
    c = mix(c, [255, 147, 154], 0.84 * fall(dx / 0.28))
    c = mix(c, [255, 203, 144], path * (0.62 + 0.25 * sin(83 * z + 0.9)))
    c = mix(c, core, fall((dx + offset * 1.5) / (0.03 + 0.022 * z)) * (0.48 + 0.38 * cos(z * 105)))
    const bank = abs(u - 0.535) * 2
    const mir = 0.69 + 0.38 * (1 - bank) + 0.02 * sin(13 * u + 2) + 0.008 * sin(54 * u)
    if (v > mir) c = mix([93, 83, 165], [45, 45, 101], clip((u < 0.535 ? 0.11 : 0) + (v - mir) * 3 + 0.2 * bank))
    if (v > mir + 0.076 + 0.035 * sin(u * 20)) c = mix([48, 48, 104], [26, 28, 69], (v - mir) * 3)
    if (v > 0.95 + 0.036 * cos(13 * u) - 0.16 * bank ** 3)
      c = mix([43, 39, 94], [97, 71, 135], fall((u - 0.518) / 0.35))
  }
  const value = (hash(x + 91, y + 62) - 0.5) * 6 + (hash(x >> 1, y) - 0.5) * 3
  return c.map((e, i) => clip(round(e + value * (i === 2 ? 1 : 0.82)), 0, 255))
}

export function sunset(cols, rows) {
  const full = document.createElement('canvas')
  const cut = document.createElement('canvas')
  full.width = cut.width = cols
  full.height = cut.height = rows
  const sky = full.getContext('2d')
  const shape = cut.getContext('2d')
  const steps = [0, 0.038, 0.105, 0.194, 0.307, 0.464, 0.638, 0.757, 0.879, 0.956, 1]
  const top = [0.274, 0.164, 0.117, 0.071, 0.098, 0, 0.048, 0.106, 0.137, 0.209]
  const bottom = [0.765, 0.826, 0.896, 0.948, 0.917, 0.986, 0.952, 0.878, 0.912, 0.761]
  const pixels = sky.createImageData(cols, rows)
  for (let x = 0; x < cols; x++) {
    const u = (x + 0.5) / cols
    for (let y = 0; y < rows; y++) {
      const c = landscape(u, (y + 0.5) / rows, x, y, cols / rows)
      pixels.data.set([...c, 255], (y * cols + x) * 4)
    }
  }
  sky.putImageData(pixels, 0, 0)
  for (let i = 0; i < top.length; i++) {
    const x = round(steps[i] * cols),
      y = round(top[i] * rows)
    const w = round(steps[i + 1] * cols) - x,
      h = round(bottom[i] * rows) - y
    shape.drawImage(full, x, y, w, h, x, y, w, h)
  }
  return { full, cut }
}

export function drawAccent(el, tone) {
  const base = !tone,
    c = el.getContext('2d')
  let w = (el.width = base ? 42 : 18),
    h = (el.height = base ? 12 : 8)
  const ink = base ? ['#a29bfa', '#c4a2f7', '#fbadbd', '#ffb272', '#ffc9a2'] : [tone, tone, '#ffc296']
  const ramp = c.createLinearGradient(0, 0, w, 0)
  ink.forEach((v, i) => ramp.addColorStop(i / (ink.length - 1), v))
  c.fillStyle = ramp
  for (let x = 0; x < w; x++) {
    const t = x / w
    const k = base ? round(2 + 6 * t + 1.3 * sin(t * 6)) : round(5 - 3 * t)
    for (let y = 0; y < h; y++) {
      const a = base
        ? clip((2.8 - abs(y - k)) * 0.34) * (1 - t) ** 1.2
        : clip((2.1 - abs(y - k)) * 0.5) * clip((t - 0.07) * 1.7)
      if (a < 0.032) continue
      c.globalAlpha = a * (0.72 + 0.22 * hash(x, 9 + y)) * (base ? 0.9 : 0.69)
      c.fillRect(x, y, 1, 1)
    }
  }
}

// Each column of the chapter break follows the same arc, in whole squares.
export function drawWave(canvas) {
  const w = (canvas.width = max(56, round(canvas.clientWidth / 12)))
  const h = (canvas.height = max(38, round(canvas.clientHeight / 12)))
  const c = canvas.getContext('2d')
  const spectrum = gradient([
    [0, 0xffc284],
    [0.28, 0xff947e],
    [0.48, 0xff80bd],
    [0.68, 0xc78fff],
    [1, 0x91aaff],
  ])
  const size = round(h * 0.25)
  for (let x = 0; x < w; x++) {
    const y = round(h * (0.23 + 0.155 * (1 + cos((2 * Math.PI * x) / w))))
    c.fillStyle = '#fcfbf8'
    c.fillRect(x, y + floor(size / 2), 1, h)
    for (let i = -3; i < size + 3; i++) {
      const t = i / size
      const fade = clip(min(t, 1 - t) * 2.4)
      c.fillStyle = 'rgb(' + spectrum(t).map(round).join(',') + ')'
      c.globalAlpha = 0.75 * fade + (hash(x, i) > 0.86 ? 0.16 : 0)
      c.fillRect(x, y + i, 1, 1)
    }
    c.globalAlpha = 1
  }
}
