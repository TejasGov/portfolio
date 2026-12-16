import { useEffect, useRef, useState } from 'react'
import { Maximize2 } from 'lucide-react'
import { PROJECTS } from '../content'
import { reducedMotion } from '../lib/scroll'

const atlas = '/projects/record-covers.webp'
const size = 512

// Keep artwork out of the opening scene's download budget. One decode supplies every sleeve.
export function useSleeves(ref) {
  const [image, setImage] = useState(null)
  useEffect(() => {
    const link = document.querySelector('[data-projects]')
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => setImage(img)
    img.onerror = () => setImage(false)
    const start = () => {
      if (!img.src) img.src = atlas
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) start()
    }, { rootMargin: '100% 0px' })
    observer.observe(ref.current)
    link?.addEventListener('pointerenter', start)
    link?.addEventListener('focus', start)
    window.addEventListener('novel:projects', start)
    return () => {
      img.onload = null
      img.onerror = null
      observer.disconnect()
      link?.removeEventListener('pointerenter', start)
      link?.removeEventListener('focus', start)
      window.removeEventListener('novel:projects', start)
    }
  }, [ref])
  return image
}

function paint(ctx, image, i) {
  const side = i === undefined ? Math.min(image.width, image.height) : size
  const x = i === undefined ? (image.width - side) / 2 : i % 3 * size
  const y = i === undefined ? (image.height - side) / 2 : Math.floor(i / 3) * size
  ctx.drawImage(image, x, y, side, side, 0, 0, size, size)
}

// A staggered wave of squares. Only redraw the advancing band. The final frame
// is the complete source at full resolution, even if another reveal interrupts it.
function reveal(canvas, image, i, animate) {
  const ctx = canvas.getContext('2d')
  if (!animate || reducedMotion()) {
    paint(ctx, image, i)
    return
  }
  const source = document.createElement('canvas')
  source.width = source.height = size
  paint(source.getContext('2d'), image, i)
  const span = 16
  const cells = []
  for (let y = 0; y < size; y += span) {
    for (let x = 0; x < size; x += span) {
      const at = (x * 0.62 + y * 0.38) / size + Math.sin(y / 74) * 0.07 + Math.random() * 0.25
      cells.push({ x, y, at })
    }
  }
  cells.sort((a, b) => a.at - b.at)
  const start = performance.now()
  let frame, lead = 0, tail = 0
  const draw = now => {
    const p = (now - start) / 330
    if (p >= 1.45) return paint(ctx, image, i)
    ctx.fillStyle = 'rgba(255, 246, 220, .64)'
    while (lead < cells.length && cells[lead].at <= p) {
      const { x, y } = cells[lead++]
      ctx.fillRect(x, y, span, span)
    }
    while (tail < cells.length && cells[tail].at <= p - 0.095) {
      const { x, y } = cells[tail++]
      ctx.drawImage(source, x, y, span, span, x, y, span, span)
    }
    frame = requestAnimationFrame(draw)
  }
  frame = requestAnimationFrame(draw)
  return () => cancelAnimationFrame(frame)
}

export function Sleeve({ image, index, open }) {
  const canvas = useRef(null)
  const last = useRef(null)
  const [peek, setPeek] = useState(null)
  const project = PROJECTS[index]
  useEffect(() => {
    if (!image) return
    let stop
    // Always show the new sleeve first when the pointer is still over the cover.
    if (peek !== index || last.current !== index) {
      stop = reveal(canvas.current, image, index, last.current !== null)
      last.current = index
      return stop
    }
    const preview = new Image()
    preview.decoding = 'async'
    preview.onload = () => { stop = reveal(canvas.current, preview, undefined, true) }
    preview.src = project.image
    return () => { preview.onload = null; stop?.() }
  }, [image, index, peek, project])
  return (
    <button className="record-sleeve" aria-label={'View ' + project.title + ' details'} aria-haspopup="dialog"
      onPointerMove={e => e.pointerType === 'mouse' && peek !== index && setPeek(index)} onPointerLeave={() => setPeek(null)}
      onFocus={e => e.target.matches(':focus-visible') && setPeek(index)} onBlur={() => setPeek(null)} onClick={open}>
      <canvas ref={canvas} width={size} height={size} aria-hidden="true" />
      {image === false && <img src={project.image} alt="" />}
      <span><Maximize2 size={17} /></span>
    </button>
  )
}

// Bend a strip once, offline. First fan out its inside edge, then bow the
// horizontal rows along a parabola shared by all four sleeves. Only CSS
// transforms move the finished strips during scrolling or pointer movement.
const tile = 360
function bend(canvas, image, index, row, side) {
  const src = document.createElement('canvas')
  src.width = src.height = size
  const paper = src.getContext('2d')
  paper.beginPath()
  paper.roundRect(0, 0, size, size, 22)
  paper.clip()
  paint(paper, image, index)
  const gloss = paper.createLinearGradient(0, 0, size, size * 0.28)
  gloss.addColorStop(0, '#11132b55')
  gloss.addColorStop(0.34, '#ffffff05')
  gloss.addColorStop(0.68, '#ffffff44')
  gloss.addColorStop(0.74, '#ffffff12')
  gloss.addColorStop(1, '#18112636')
  paper.fillStyle = gloss
  paper.fillRect(0, 0, size, size)
  const fan = document.createElement('canvas')
  fan.width = tile
  fan.height = canvas.height
  const ctx = fan.getContext('2d')
  const t = row - 1.5
  for (let x = 0; x < tile; x++) {
    const scale = 1 + side * 0.29 * (x / tile - 0.5)
    const top = fan.height / 2 + (t * (scale - 1) - 0.47 * scale) * tile
    ctx.drawImage(src, x * size / tile, 0, size / tile, size, x, top, 1, 0.94 * tile * scale)
  }
  const out = canvas.getContext('2d')
  out.clearRect(0, 0, canvas.width, canvas.height)
  for (let y = 0; y < fan.height; y++) {
    const v = t + (y - fan.height / 2) / tile
    const left = (canvas.width - tile) / 2 + side * (t * t - v * v) * 0.23 * tile
    out.drawImage(fan, 0, y, tile, 1, left, y, tile, 1)
  }
}

function Panel({ image, index, row, side, choose }) {
  const ref = useRef(null)
  const previous = useRef(null)
  useEffect(() => {
    const panel = ref.current
    if (previous.current === index) return
    const animate = previous.current !== null && !reducedMotion()
    previous.current = index
    // Retain the old face only for the duration of the crossfade.
    const old = animate && panel.cloneNode()
    if (old) {
      old.getContext('2d').drawImage(panel, 0, 0)
      panel.after(old)
    }
    bend(panel, image, index, row, side)
    if (!old) return
    const fade = old.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 360, easing: 'ease-in-out', delay: 28 * (side > 0 ? row : 3 - row),
    })
    fade.onfinish = () => old.remove()
    return () => { fade.cancel(); old.remove() }
  }, [image, index, row, side])
  const title = PROJECTS[index].title
  return (
    <button className="record-panel" tabIndex={-1} aria-label={'Show ' + title} onClick={() => choose(index)}>
      <canvas ref={ref} width={2.4 * tile} height={1.6 * tile} aria-hidden="true" />
      <span>{title}</span>
    </button>
  )
}

export function Ribbon({ image, side, index, choose }) {
  return (
    <div className={'record-ribbon ' + (side === 1 ? 'is-left' : 'is-right')}>
      <div className="record-strip">
        {[-2, 1, 2, -1].map((step, row) => (
          <Panel key={row} {...{ image, row, side, choose }}
            index={(index + side * step + PROJECTS.length) % PROJECTS.length} />
        ))}
      </div>
    </div>
  )
}
