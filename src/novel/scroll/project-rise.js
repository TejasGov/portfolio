// Adapted from Cycloto's Scroll Gradient Reveal. A texel is a whole square
// of the page, so the same bell fits in a few thousand samples without
// creating another WebGL context alongside the city, horizon and stage.
const clamp = x => Math.max(0, Math.min(1, x))
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// From the scrapbook paper, through peach and violet, to the gallery stock.
const inks = [0xefe8da, 0xffd1a2, 0xff9889, 0xf887c6, 0xb397fa, 0xb6caff, 0xfcfbf8]
const ramp = new Uint8ClampedArray(256 * 3)
for (let i = 0; i < 256; i++) {
  const t = i / 255 * (inks.length - 1)
  const j = Math.min(inks.length - 2, Math.floor(t))
  for (let c = 0; c < 3; c++) {
    const channel = ink => (ink >> (16 - c * 8)) & 255
    const from = channel(inks[j])
    ramp[3 * i + c] = from + (channel(inks[j + 1]) - from) * (t - j)
  }
}

export function createRise(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  let field, bell, width, height
  function resize(w, h, center = .5) {
    const step = Math.max(9, Math.min(20, Math.round(w / 90)))
    width = canvas.width = Math.max(1, Math.round(w / step))
    height = canvas.height = Math.max(1, Math.round(h / step))
    field = ctx.createImageData(width, height)
    const spread = .28 * Math.max(1, Math.min(1.85, 1.6 * h / w))
    bell = Float32Array.from({ length: width }, (_, x) => {
      const a = ((x + .5) / width - center) / spread
      return Math.exp(-a * a)
    })
  }

  function paint(progress, jump = false) {
    // A jump must be completely opaque before PageTurn moves the scroll.
    // For a scrub, each cell has exactly the same colour in both directions.
    const p = clamp(progress / (jump ? .45 : .76))
    const grow = 1 - (1 - clamp(p / .5)) ** 2
    const rise = smooth(0, 1, p) ** 1.35
    const band = .39
    const base = smooth(0, jump ? .35 : .31, progress)
    // Carry the same arc through the exit. The first rows of artwork come
    // through below the title before the title disappears.
    const clear = smooth(jump ? .53 : .66, 1, progress)
    const data = field.data
    for (let x = 0; x < width; x++) {
      const edge = rise * (1.02 + band) + .44 * grow * bell[x]
      const reveal = 1.45 * clear + .36 * clear * (1 - clear) * bell[x]
      for (let y = 0; y < height; y++) {
        const row = 1 - (y + .5) / height
        const d = (edge - row) / band
        const i = Math.round(255 * smooth(0, 1, d)) * 3
        const k = (y * width + x) * 4
        data[k] = ramp[i]
        data[k + 1] = ramp[i + 1]
        data[k + 2] = ramp[i + 2]
        const cover = base + (1 - base) * smooth(0, .22, d)
        data[k + 3] = 255 * cover * (1 - smooth(0, .45, reveal - row))
      }
    }
    ctx.putImageData(field, 0, 0)
  }
  return { resize, paint }
}

export function titleOpacity(progress, jump = false) {
  return jump
    ? smooth(.24, .43, progress) * (1 - smooth(.62, .86, progress))
    : smooth(.21, .365, progress) * (1 - smooth(.72, .84, progress))
}
