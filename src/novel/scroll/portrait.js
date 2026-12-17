import { smooth } from './aura'

// Develop one local photograph. The original img reserves its space, provides
// the accessible name and is the only visible layer once the ink resolves.
export function portraitPrint(figure, timeline) {
  const img = figure.querySelector('img')
  const canvas = figure.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const clock = { p: 0 }
  const cell = 8
  let dots

  function draw() {
    const { p } = clock
    if (!dots || p >= 1) {
      canvas.hidden = true
      return
    }
    canvas.hidden = false
    canvas.style.opacity = 1 - smooth(0.68, 1, p)
    ctx.fillStyle = '#fbf8f0'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#252238'
    ctx.beginPath()
    for (const { x, y, ink, start } of dots) {
      const r = ink * smooth(start, start + 0.32, p)
      if (r <= 0) continue
      ctx.moveTo(x + r, y)
      ctx.arc(x, y, r, 0, 2 * Math.PI)
    }
    ctx.fill()
  }

  function sample() {
    if (!img.naturalWidth || dots) return
    const w = innerWidth < 700 ? 30 : 52
    const h = Math.round(w * img.naturalHeight / img.naturalWidth)
    canvas.width = w
    canvas.height = h
    let data
    try {
      ctx.drawImage(img, 0, 0, w, h)
      data = ctx.getImageData(0, 0, w, h).data
    } catch {
      // A blocked read or unavailable image leaves the real photo untouched.
      return
    }
    canvas.width = cell * w
    canvas.height = cell * h
    dots = Array.from({ length: w * h }, (_, i) => {
      const x = i % w, y = Math.floor(i / w), k = i * 4
      const luma = (0.213 * data[k] + 0.715 * data[k + 1] + 0.072 * data[k + 2]) / 255
      const ink = 0.5 * cell * Math.sqrt((1 - luma) * data[k + 3] / 255)
      const start = 0.19 * y / h + 0.1 * luma + 0.07 * ((x * 7 + y * 11) % 13) / 13
      return { x: (x + 0.5) * cell, y: (y + 0.5) * cell, ink, start }
    })
    draw()
  }

  if (img.complete) sample()
  else img.addEventListener('load', sample, { once: true })
  timeline.to(clock, { p: 1, ease: 'none', duration: 0.62, onUpdate: draw }, 0.16)
  return () => {
    img.removeEventListener('load', sample)
    canvas.hidden = true
  }
}
