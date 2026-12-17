const clamp = t => Math.max(0, Math.min(1, t))
const smooth = t => t * t * (3 - 2 * t)

function sequence(seed) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}

// One timing per row. Neighbours share a little of the wave, but each has
// its own start and finish. Reversing the same clock retraces the exact cells.
export function rowBands(rows, project) {
  const random = sequence((project + 1) * 7919)
  const bands = Array.from({ length: rows }, (_, y) => {
    const lag = 0.65 * random() + 0.175 * (1 + Math.cos(0.64 * y + project))
    return { y, start: 0.22 * lag, end: 0.78 + 0.15 * lag + 0.07 * random() }
  })
  const first = Math.min(...bands.map(b => b.start))
  const last = Math.max(...bands.map(b => b.end))
  return bands.map(({ y, start, end }) => ({
    y, start: (start - first) / (last - first), end: (end - first) / (last - first),
  }))
}

export function column({ start, end }, progress, edge) {
  const t = clamp((progress - start) / (end - start))
  return Math.round(edge * (0.7 * t + 0.3 * smooth(t)))
}

// An irregular skyline one cell wide at a time, like the stepped-morph study.
// Heights are stored as distances from the frame, for both top and bottom.
function contour(cols, depth, seed) {
  const random = sequence(seed)
  const cells = []
  let from = random() * depth
  while (cells.length < cols) {
    const span = 4 + Math.floor(random() * 7)
    const to = depth * (from > depth / 2 ? random() * 0.18 : 0.5 + random() * 0.42)
    for (let j = 0; j < span && cells.length < cols; j++) {
      const y = from + (to - from) * j / span + (random() - 0.5) * 3.4
      cells.push(Math.max(0, Math.round(y)))
    }
    from = to
  }
  const gap = Math.min(...cells)
  return {
    heights: cells.map(y => y - gap),
    delays: cells.map((_, x) => 0.18 * x / cols + 0.32 * random()),
    anchor: cells.indexOf(gap),
  }
}

function height(a, b, x, progress) {
  // Keep at least one column touching the frame throughout the handover.
  const delay = x === a.anchor ? 0.5 : x === b.anchor ? 0 : b.delays[x]
  const t = smooth(clamp(2 * (progress - delay)))
  return a.heights[x] + (b.heights[x] - a.heights[x]) * t
}

// Size the canvas once. Only the two clipping paths change during a reveal.
// The grid sits over the live shader and under the opaque, readable article.
export function createGrid(scene, canvas, sheet, art, pose = [0, 0, 1]) {
  const { width, height: h } = scene.getBoundingClientRect()
  const cols = Math.min(60, Math.max(32, Math.round(width / 9)))
  const rows = Math.round(h * cols / width)
  const edge = cols - Math.round(cols * 0.085)
  const scale = Math.min(2, window.devicePixelRatio)
  const w = canvas.width = Math.round(width * scale)
  const pixels = canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  const line = width < 540 ? 1 : Math.round(scale)
  const mark = (i, length, count) => Math.round(length * i / count - line / 2)
  ctx.fillStyle = 'white'
  for (let x = 1; x < cols; x++) ctx.fillRect(mark(x, w, cols), 0, line, pixels)
  for (let y = 1; y < rows; y++) ctx.fillRect(0, mark(y, pixels, rows), w, line)
  scene.style.setProperty('--panel', edge * 100 / cols + '%')

  const depth = Math.min(8, Math.round(rows * 0.21))
  const shapes = new Map()
  function shape(i) {
    if (!shapes.has(i)) shapes.set(i, {
      top: contour(cols, depth, (i + 1) * 7919),
      bottom: contour(cols, depth, (i + 1) * 104729),
    })
    return shapes.get(i)
  }

  const xs = Array.from({ length: cols + 1 }, (_, i) => i * 100 / cols + '%')
  const ys = Array.from({ length: rows + 1 }, (_, i) => i * 100 / rows + '%')
  let a = shape(pose[0]), b = shape(pose[1]), blend = pose[2], hover = -1
  let current, bands, reveal = 0

  function outline() {
    if (reveal === 1) {
      art.style.clipPath = 'none'
      return
    }
    const points = new Array(cols * 4)
    // As the project opens, the last few columns fill into a straight strip.
    const inset = (side, x) => {
      const flatten = smooth(clamp((reveal - 0.34 - b[side].delays[x] * 0.36) / 0.46))
      return Math.max(0, Math.round(height(a[side], b[side], x, blend) * (1 - flatten)) - (x === hover ? 1 : 0))
    }
    for (let i = 0; i < cols; i++) {
      const j = cols - 1 - i
      const y = ys[inset('top', i)]
      const bottom = ys[rows - inset('bottom', j)]
      points[2 * i] = xs[i] + ' ' + y
      points[2 * i + 1] = xs[i + 1] + ' ' + y
      points[cols * 2 + i * 2] = xs[j + 1] + ' ' + bottom
      points[cols * 2 + i * 2 + 1] = xs[j] + ' ' + bottom
    }
    art.style.clipPath = 'polygon(' + points.join(',') + ')'
  }

  return {
    pose,
    morph(from, to, t) {
      this.pose = [from, to, t]
      a = shape(from)
      b = shape(to)
      blend = t
      outline()
    },
    lift(fraction) {
      const x = Math.floor(fraction * cols)
      if (hover === x) return
      hover = x
      outline()
    },
    reveal(progress, index) {
      if (current !== index) {
        current = index
        bands = rowBands(rows, index)
      }
      reveal = progress
      const points = ['0 0']
      for (const band of bands) {
        const right = column(band, progress, edge) * 100 / edge + '%'
        points.push(right + ' ' + ys[band.y], right + ' ' + ys[band.y + 1])
      }
      sheet.style.clipPath = progress === 1 ? 'none' : 'polygon(' + points.join(',') + ',0 100%)'
      sheet.style.setProperty('--text', smooth(clamp((progress - 0.43) / 0.47)))
      outline()
    },
  }
}
