import { sunset } from './sunset.js'

const clamp = (t) => Math.max(0, Math.min(1, t))

// Give short runs of adjacent rows their own departure and arrival times.
// A seeded sequence keeps the same pattern when reversing or resizing.
export function rowBands(rows, project) {
  let seed = (project + 1) * 7919
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const bands = []
  for (let y = 0; y < rows;) {
    const height = Math.min(rows - y, 1 + Math.floor(random() * 3))
    const lag = random() * 0.7 + 0.15 * (1 + Math.cos(0.45 * y + project))
    const start = 0.34 * lag
    const end = 0.67 + 0.22 * lag + 0.11 * random()
    bands.push({ y, height, start, end })
    y += height
  }
  const first = Math.min(...bands.map((b) => b.start))
  const last = Math.max(...bands.map((b) => b.end))
  return bands.map((b) => ({
    ...b,
    start: (b.start - first) / (last - first),
    end: (b.end - first) / (last - first),
  }))
}

export function column({ start, end }, progress, edge) {
  const t = clamp((progress - start) / (end - start))
  return Math.round(edge * t)
}

// Cache each low resolution landscape until a resize. The paper and photo
// stay still. Both the canvas crops and the clipping polygon use the same
// integer columns, so there is no fractional gap between the two layers.
export function createGrid(scene, canvas, sheet) {
  const context = canvas.getContext('2d')
  const size = Math.max(9, Math.min(scene.clientWidth, scene.clientHeight) / 38)
  const cols = Math.round(scene.clientWidth / size)
  const rows = Math.round(scene.clientHeight / size)
  const edge = cols - Math.max(3, Math.round(cols * 0.118))
  const scale = Math.min(2, window.devicePixelRatio)
  const cell = Math.round(size * scale)
  const w = (canvas.width = cols * cell)
  const h = (canvas.height = rows * cell)
  scene.style.setProperty('--inset', 100 / cols + '%')
  scene.style.setProperty('--row-gap', 100 / rows + '%')
  scene.style.setProperty('--panel', ((edge - 1) * 100) / cols + '%')
  const { cut, full } = sunset(cols, rows)
  context.imageSmoothingEnabled = false

  const grid = new Path2D()
  const line = Math.max(1, Math.round(0.72 * scale))
  for (let x = 0; x <= w; x += cell) grid.rect(Math.min(w - line, x), 0, line, h)
  for (let y = 0; y <= h; y += cell) grid.rect(0, Math.min(h - line, y), w, line)

  let current, bands
  return (progress, index) => {
    if (current !== index) {
      current = index
      bands = rowBands(rows, index)
    }
    context.clearRect(0, 0, w, h)
    const points = ['0 0']
    for (const band of bands) {
      const { y, height } = band
      const x = column(band, progress, edge)
      const left = x * cell
      const top = y * cell
      const block = height * cell
      context.drawImage(cut, 0, y, cols - x, height, left, top, w - left, block)
      // Fill the silhouette into a continuous strip as each row docks.
      if (edge - x < 6) {
        context.globalAlpha = 1 - (edge - x) / 6
        context.drawImage(full, 0, y, cols - x, height, left, top, w - left, block)
        context.globalAlpha = 1
      }
      const right = (x * 100) / cols + '%'
      points.push(right + ' ' + (y * 100) / rows + '%', right + ' ' + ((y + height) * 100) / rows + '%')
    }
    context.fillStyle = 'rgba(109,108,124,.31)'
    context.fill(grid)
    sheet.style.clipPath = progress === 1 ? 'none' : 'polygon(' + points.join(',') + ',0 100%)'
    sheet.style.setProperty('--text', clamp((progress - 0.44) / 0.46))
  }
}
