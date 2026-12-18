// The cover borrows light from the destination. Stops run from the quiet
// background to the lit edge. The fourth and fifth double as the pixel inks.
const inks = {
  Intro: ['#060918', '#14254e', '#606ed1', '#ffad64', '#fff2dd'],
  About: ['#fff9ec', '#fae4c8', '#f8b980', '#b66951', '#ffeed2'],
  Projects: ['#302849', '#7066be', '#999df7', '#ff9b68', '#ffeace'],
  'More projects': ['#f8efe1', '#eccdb2', '#f38770', '#aa4152', '#ffdeab'],
  Lab: ['#ecfbfa', '#bdedef', '#8dbfff', '#7166d8', '#bffffa'],
  Tools: ['#f7f2e9', '#ebe3d8', '#c5bcac', '#423b36', '#fffef6'],
  'My setup': ['#051623', '#084456', '#059f9b', '#5cdeb9', '#dfffd8'],
  Work: ['#040614', '#203874', '#9776ed', '#ff9951', '#ffefca'],
  Games: ['#090828', '#39219e', '#ab2eda', '#ff5279', '#62fff9'],
  Movies: ['#030308', '#090a14', '#301f2a', '#b55b37', '#ffdb9c'],
  Contact: ['#100e22', '#3b274d', '#9875cb', '#ff7d78', '#ffd5a2'],
}
const colors = Object.fromEntries(Object.entries(inks).map(([key, stops]) =>
  [key, stops.map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)))]))

export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const mix = (a, b, t) => a + (b - a) * t
const sheet = [239, 232, 218]
const halftone = new Set(['Lab', 'About', 'More projects'])
const pixels = new Set(['Intro', 'Projects', 'Games'])
const { sin, cos, abs, floor, ceil } = Math
const seed = (i, j) => {
  let x = Math.imul(i, 1597334677) ^ Math.imul(j, 3812015801)
  x = Math.imul(x ^ x >>> 16, 2246822519)
  return ((x ^ x >>> 13) >>> 0) / 4294967296
}

// Interpolate a soft low-resolution field. The mask and fringe are drawn
// separately at display resolution, so individual pixels have hard edges.
export function createAura(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const field = document.createElement('canvas')
  const light = field.getContext('2d')
  if (!light) return null
  let width, height, grid, image, phone
  function resize() {
    const scale = Math.min(devicePixelRatio, 1.5, 1680 / Math.max(innerHeight, innerWidth))
    width = canvas.width = Math.round(innerWidth * scale)
    height = canvas.height = Math.round(innerHeight * scale)
    phone = innerWidth < 700
    grid = Math.max(5, Math.round(Math.min(19, Math.max(10, innerWidth / 94)) * scale))
    field.width = width >= height ? 200 : 96
    field.height = width >= height ? 112 : 164
    image = light.createImageData(field.width, field.height)
  }

  // Draw the Work portal into a hot thread at the height of the Loom.
  // At the cut the veil is opaque. Its two edges separate to reveal the
  // live strands in the same band as the scroll entrance from the sky.
  function work(p, origin) {
    const gather = smooth(0, .46, p)
    const open = smooth(.46, .98, p)
    const x = mix(origin?.x ?? .5, .51, gather) * width
    const y = mix(origin?.y ?? .45, .45, gather) * height
    const spread = (1-gather)*.32 + open*.63
    const veil = ctx.createLinearGradient(0, 0, 0, height)
    veil.addColorStop(0, '#02030c')
    veil.addColorStop(.45, '#161637')
    veil.addColorStop(1, '#020510')
    ctx.clearRect(0, 0, width, height)
    ctx.save()
    ctx.fillStyle = veil
    ctx.globalAlpha = smooth(.01,.4,p)
    ctx.fillRect(0,0,width,height)
    if (open > 0) {
      const gap = height * open * .78
      const slit = ctx.createLinearGradient(0,y-gap,0,y+gap)
      for (const at of [0,.21,.79,1]) slit.addColorStop(at, at === 0 || at === 1 ? 'transparent' : '#000')
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = slit
      ctx.fillRect(0,0,width,height)
    }
    ctx.translate(x,y)
    ctx.globalCompositeOperation = 'lighter'
    const light = smooth(0,.27,p) * (1 - smooth(.5,.94,p))
    const flare = ctx.createRadialGradient(0,0,0,0,0,width*.48)
    flare.addColorStop(0,'#ffdd99')
    flare.addColorStop(.22,'#c96462aa')
    flare.addColorStop(.58,'#6033d950')
    flare.addColorStop(1,'#10233100')
    ctx.save()
    ctx.scale(1,.08 + .13*(1-gather))
    ctx.globalAlpha = light
    ctx.fillStyle = flare
    ctx.fillRect(-width,-width,width*2,width*2)
    ctx.restore()
    const count = phone ? 42 : 78
    for (let i=0;i<count;i++) {
      const side = i%2 ? 1 : -1
      const a = seed(i,1) * 6.28
      const bend = height * spread
      const lift = side * open * height * (.38 + .22*seed(i,3))
      ctx.strokeStyle = ['#9071ff','#ff973d','#e9d6ff','#6096f8'][i%4]
      ctx.globalAlpha = light * (.13 + .37*seed(i,8))
      ctx.lineWidth = .65 + seed(i,6)*1.3
      ctx.beginPath()
      ctx.moveTo(-x, lift + bend * sin(a+p*7))
      ctx.bezierCurveTo(-x*.42,lift + bend*1.25*cos(a),-x*.27,lift - bend*sin(a*2+p*9),0,lift + sin(a)*2)
      ctx.bezierCurveTo(width*.12,lift + bend*.3*cos(a),width*.23,lift - bend*.6*sin(a+p*6),width-x,lift + bend*.48*sin(a))
      ctx.stroke()
    }
    ctx.restore()
  }

  function paint(mode, name, p, phase, reverse = false, origin) {
    if (mode === 'jump' && name === 'Work') return work(p, origin)
    const paper = mode === 'paper', opening = mode === 'opening'
    const leaving = opening || (mode === 'jump' && p > 0.46)
    const edge = mode !== 'jump' ? p : leaving ? (p - 0.46) / 0.54 : p / 0.46
    const offset = mix(-0.48, 1.48, mix(edge, smooth(0, 1, edge), 0.48))
    const stepped = pixels.has(name) || paper
    const dotted = halftone.has(name) && leaving
    const cell = name === 'Games' ? 2 * grid : grid
    const palette = inks[name] ?? inks.Intro
    const [sky, shade, glow, core, tip] = colors[name] ?? colors.Intro
    const film = name === 'Movies', ruled = name === 'Tools'
    const amplitude = (phone ? 0.76 : 1) * (film ? 0.2 : ruled ? 0 : 1)
    const bend = x => amplitude * ((0.5 - x) * 0.33 + 0.125 * sin(6.1*x + phase)
      + 0.052 * cos(12.3*x - phase * 0.86) + 0.017 * sin(21*x + phase))
    const { width: w, height: h, data } = image
    const fade = 1 - smooth(0.75, 1, p)
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / w
      const front = offset + bend(x)
      // A broad wash behind a narrower moving fold. Keep the top quiet,
      // especially on the opening where the type is already in place.
      const horizon = 0.63 + amplitude * (0.15 * sin(5.8*x + phase) - 0.09 * cos(3*x - phase))
      const crest = horizon + 0.12 + amplitude * 0.13 * cos(8.7*x - phase * 1.18)
      const focus = 0.5 + 0.5 * sin(4.8*x - phase * 1.4)
      const spread = film ? 0.045 : 0.11 + 0.13 * focus
      for (let j = 0; j < h; j++) {
        const y = (j + 0.5) / h, k = (j*w + i) * 4
        const d = abs(front - y)
        const edgeLight = 1 - smooth(0, stepped ? 0.11 : 0.19, d)
        if (paper) {
          const intensity = edgeLight * fade * 0.78
          for (let n = 0; n < 3; n++) data[k+n] = mix(sheet[n], mix(glow[n], core[n], focus), intensity)
        } else {
          const a = smooth(horizon - 0.62, horizon + 0.04, y)
          const b = smooth(horizon - 0.27, horizon + 0.12, y) * (1 - smooth(crest, crest + 0.42, y))
          const c = (1 - smooth(0, spread, abs(crest - y))) * (0.46 + 0.54 * focus)
          const shine = 0.58 * edgeLight * edgeLight + c*c * (film ? 0.91 : 0.38)
          for (let n = 0; n < 3; n++) {
            const base = mix(mix(sky[n], shade[n], a), glow[n], b)
            data[k+n] = mix(mix(base, core[n], c), tip[n], Math.min(1, shine))
          }
        }
        data[k+3] = 255
      }
    }
    light.putImageData(image, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.save()
    // A portal jump grows out of its actual projection, then hands back to
    // the destination's normal reveal once the screen is fully covered.
    if (origin && !leaving) {
      const cx = origin.x * width, cy = origin.y * height
      const reach = Math.hypot(Math.max(cx,width-cx), Math.max(cy,height-cy))
      const radius = (reach + 5 * grid) * edge ** 1.45
      ctx.beginPath()
      for (let y = 0; y < height; y += grid) {
        const dy = y + grid/2 - cy
        if (Math.abs(dy) >= radius) continue
        const dx = Math.sqrt(radius * radius - dy * dy)
        const step = i => grid * Math.round(i/grid)
        const left = step(cx - dx - grid * (seed(y,1)-.5)*5)
        const right = step(cx + dx + grid * (seed(y,2)-.5)*5)
        ctx.rect(left, y, Math.max(0,right-left), grid)
      }
      ctx.clip()
      ctx.drawImage(field,0,0,width,height)
      ctx.restore()
      return
    }
    if (reverse) {
      ctx.translate(0, height)
      ctx.scale(1, -1)
    }
    // One uninterrupted outline. Both halves completely cover the viewport
    // at the cut, even on narrow screens or after a resize during a jump.
    const cols = ceil(width / cell)
    const edgeY = x => (offset + bend(x)) * height
    const rowAt = i => Math.round(edgeY((i + 0.5) / cols) / cell)
    const baseY = leaving ? height : 0
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(0, baseY)
    if (stepped) {
      for (let i = 0; i < cols; i++) {
        const y = rowAt(i) * cell
        ctx.lineTo(i * cell, y)
        ctx.lineTo((i + 1) * cell, y)
      }
    } else {
      for (let i = 0; i <= w; i++) ctx.lineTo(width * i / w, edgeY(i / w))
    }
    ctx.lineTo(width, baseY)
    ctx.closePath()
    ctx.clip()
    ctx.drawImage(field, 0, 0, width, height)
    ctx.restore()

    if (dotted) {
      const depth = phone ? 5 : 8
      for (let i = 0; i < cols; i++) {
        const line = edgeY((i + 0.5) / cols) / cell
        for (let k = floor(line) - depth; k < line; k++) {
          if (k < 0 || k * cell > height) continue
          const weight = smooth(0, 1, 1 - (line - k - 0.5) / depth + 0.24 * seed(i, k))
          ctx.globalAlpha = weight * (1 - smooth(0.78, 1, edge))
          ctx.fillStyle = palette[1 + floor(seed(i + 12, k) * 3)]
          ctx.beginPath()
          ctx.arc((i + 0.5) * cell, (k + 0.5) * cell, cell * weight * 0.53, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    } else if (stepped) {
      // A single bright row, with the extra flecks confined to the arcade.
      for (let i = 0; i < cols; i++) {
        const row = rowAt(i)
        const r = seed(i, 1)
        ctx.globalAlpha = paper ? fade : 1
        ctx.fillStyle = palette[r < 0.28 ? 2 : r < 0.68 ? 3 : 4]
        ctx.fillRect(i * cell, (row - (leaving ? 0 : 1)) * cell, cell, cell)
        if (name === 'Games' && !phone && r > 0.72) {
          ctx.fillRect((i + 0.25) * cell, (row + (leaving ? -1.75 : 1.25)) * cell, cell / 2, cell / 2)
        }
      }
    }
    ctx.restore()
  }
  resize()
  return { paint, resize }
}
