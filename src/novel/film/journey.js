/*
 * Work, as one filmed journey, laid out as a case study (Chapter Three, and the lab work-film-lab.html):
 * a panel on the left with a timeline of four places and the full details of each role, and the live scene
 * in a frame on the right. Scroll drives everything as a pure function of progress p (so it scrubs backwards
 * and deep-links), except the ambient clock (rain, water, snow), which keeps the frame alive while the reader
 * stops. Between places the frame dips to black while the odometer rolls the real great-circle distance.
 * Inside a place with several roles, the scroll steps through them one at a time.
 * Markup is markup(); styles are journey.css, scoped under .wf.
 */
import { reel } from './engine.js'
import { sangam } from './sangam.js'
import { buffalo } from './buffalo.js'
import { remote } from './remote.js'
import { nyc } from './nyc.js'
import { ALL_ROLES } from '../content'

// span: the stretch of p a place owns (sized by how many roles it holds); the gaps between are the travel dips.
// t: the scene's story time across the span. loc: the workData location whose roles belong here.
export const PLACES = [
  { id: 'prayagraj', scene: sangam, name: 'Prayagraj', loc: 'Prayagraj, India', where: 'Prayagraj · 25.43° N 81.85° E', km: 0, year: '2022', span: [0, 0.1], t: [8, 13],
    line: 'The city I’m from.', posters: [[0, 'prayagraj']] },
  { id: 'buffalo', scene: buffalo, name: 'Buffalo', loc: 'Buffalo, NY', where: 'Buffalo · 43.00° N 78.79° W', km: 12153, year: '2024', span: [0.14, 0.53], t: [8, 14],
    line: 'Then Buffalo, for university.', posters: [[0, 'buffalo']] },
  { id: 'remote', scene: remote, name: 'Remote', loc: 'Remote', where: 'Remote · no fixed coordinates', km: 12153, year: '2025', span: [0.57, 0.69], t: [8, 13],
    line: 'Some work happened from home.', posters: [[0, 'remote']] },
  { id: 'nyc', scene: nyc, name: 'New York', loc: 'New York, NY', where: 'New York · 40.70° N 74.01° W', km: 12624, year: '2026', span: [0.73, 1], t: [8, 21],
    line: 'Now, New York.', posters: [[0, 'nyc'], [0.45, 'nyc-top']] },
]

// Headline figures, only where the role has a real one; and the Daiwa bullets, shortened from workData.
const FIGURES = {
  'Daiwa Capital Markets America': [['$15K', 'saved per month'], ['80+ min', 'back to each employee, monthly']],
  'Clean Campus': [['125%', 'growth in outreach']],
  'UB Campus Dining & Shops': [['800+', 'students served a night']],
}
const SHORT = {
  'Daiwa Capital Markets America': [
    'Built the primary project, an internal AI FAQ tool that saves each employee 80+ minutes a month.',
    'Found and fixed a process bug that cut spending by $15K a month (about $180K a year).',
    'Worked with the CEO and Chairman to bring AI into meetings, client calls and P&L views.',
    'Built multi-agent workflows within FINRA and SEC rules, and trained five departments on safe use of generative AI.',
  ],
}
/** Each place's roles, oldest first (roles still ahead are left out). */
export const ROLES_AT = PLACES.map(P => ALL_ROLES.filter(r => r.place === P.loc && !r.future).reverse())

/** Where a jump to place k lands, in p: just after its first role has come in. */
export const landAt = k => PLACES[k].span[0] + 0.012

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const ease = x => x * x * (3 - 2 * x)
const out4 = x => 1 - (1 - x) ** 4

/** The state of the film at progress p: which place, its story time, the exposure dip, the odometer. */
export function at(p) {
  for (let k = 0; k < PLACES.length; k++) {
    const P = PLACES[k], [s0, s1] = P.span, N = PLACES[k + 1]
    const local = q => P.t[0] + (P.t[1] - P.t[0]) * q
    if (p <= s1 || !N) return { k, q: (p - s0) / (s1 - s0), t: local(clamp((p - s0) / (s1 - s0), -0.2, 1)), exposure: 1, km: P.km, travel: 0 }
    if (p < N.span[0]) {
      const g = (p - s1) / (N.span[0] - s1), km = P.km + (N.km - P.km) * ease(g)
      if (g < 0.5) return { k, q: 1, t: local(1 + g * 0.2), exposure: (1 - 2 * g) ** 2, km, travel: Math.sin(Math.PI * g) }
      return { k: k + 1, q: 0, t: N.t[0] - (1 - g) * 0.6, exposure: (2 * g - 1) ** 2, km, travel: Math.sin(Math.PI * g) }
    }
  }
}

// Each role's window in p: a place's span split evenly between its roles; the first and last reach out to the
// middle of the dips around it, so the panel always holds exactly one role.
const WINDOWS = PLACES.flatMap((P, k) => {
  const [s0, s1] = P.span, n = ROLES_AT[k].length
  const before = k ? (PLACES[k - 1].span[1] + s0) / 2 : -1, after = PLACES[k + 1] ? (s1 + PLACES[k + 1].span[0]) / 2 : 2
  return ROLES_AT[k].map((r, j) => ({ k, j, r, a: j ? s0 + ((s1 - s0) * j) / n : before, b: j < n - 1 ? s0 + ((s1 - s0) * (j + 1)) / n : after }))
})

/** Where a jump to one role lands, in p: once its block has risen (a place's first role: with the place's line, as landAt). */
export const landRole = r => (w => (w ? (w.j ? w.a + 0.013 : landAt(w.k)) : null))(WINDOWS.find(w => w.r === r))

// The frame is narrower than the film was composed for (16:10): widen the field part of the way, so the
// sides aren't lost and nothing is stretched.
const fit = (cam, aspect) => {
  if (aspect >= 1.6) return cam
  const m = (1.6 / aspect) ** 0.45
  return { ...cam, fov: 2 * Math.atan(Math.tan(cam.fov * Math.PI / 360) * m) * 180 / Math.PI }
}

const fmtKm = km => `${Math.round(km).toLocaleString('en-US')} km`
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 }
const month = (s, now) => (/present/i.test(s) ? now.getFullYear() * 12 + now.getMonth() : (([m, y]) => +y * 12 + MON[m.slice(0, 3).toLowerCase()])(s.trim().split(/\s+/)))
/** "Jun 2026 – Present" → "7 mo"; a period without a range (or one that doesn't parse) gets no length. */
export function length(period, now = new Date()) {
  const [a, b] = period.split('–')
  if (!b) return ''
  const n = month(b, now) - month(a, now) + 1
  if (!(n > 0)) return ''
  const y = Math.floor(n / 12), m = n % 12
  return [y && `${y} yr`, m && `${m} mo`].filter(Boolean).join(' ')
}
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
// Figures ($15K, 80+, 125%, 800+) carry the weight, so a bullet reads at a glance.
const figures = s => esc(s).replace(/(?<![A-Za-z\d])(\$?\d[\d,]*(?:\+|%|K)?(?: minutes)?)/g, '<strong>$1</strong>')

function roleHTML({ k, j, r }) {
  const P = PLACES[k], n = ROLES_AT[k].length, len = length(r.period)
  const figs = FIGURES[r.org], bullets = SHORT[r.org] ?? r.bullets
  return `
    <p class="wf-kick">${String(k + 1).padStart(2, '0')} / ${String(PLACES.length).padStart(2, '0')} · ${P.name}${n > 1 ? ` · role ${j + 1} of ${n}` : ''}</p>
    <h3 class="wf-role">${esc(r.role)}</h3>
    <p class="wf-org">${esc(r.org)}${r.team ? `<br>${esc(r.team)}` : ''}</p>
    <p class="wf-meta">${esc(r.period)}${len ? ` · ${len}` : ''}${r.type ? ` · ${esc(r.type)}` : ''}</p>
    ${figs ? `<div class="wf-figs">${figs.map(([b, s]) => `<p><b>${b}</b><span>${s}</span></p>`).join('')}</div>` : ''}
    <ul class="wf-bul">${bullets.map(b => `<li>${figures(b)}</li>`).join('')}</ul>`
}

/** The pinned frame's inner HTML (the section around it is the caller's, at height 1000svh). */
export const markup = () => `
  <div class="wf-panel">
    <nav class="wf-tl" aria-label="Places">${PLACES.map((P, k) => `<a href="#work-${P.id}" data-k="${k}"><span>${P.year}</span><span>${P.name}</span></a>`).join('')}</nav>
    <div class="wf-body">${WINDOWS.map(w => `<article class="wf-roleblock" aria-label="${esc(w.r.role)}, ${esc(w.r.org)}">${roleHTML(w)}</article>`).join('')}</div>
  </div>
  <div class="wf-frame">
    <img class="wf-poster" alt="" decoding="async" />
    <canvas aria-hidden="true"></canvas>
    <p class="wf-hud"><span class="wf-where"></span><span class="wf-odo"></span></p>
    <div class="wf-travel" aria-hidden="true"></div>
    ${PLACES.map(P => `<p class="wf-line" aria-hidden="true">${P.line.split(' ').map(w => `<span class="wf-w"><span>${w}</span></span>`).join(' ')}</p>`).join('')}
  </div>`

/**
 * Run the film in `section` (its .wf-pin holds markup()). onJump(k), if given, handles the timeline links (the
 * site scrolls with its own smooth scroll); otherwise they are plain #work-<id> anchors. p, if given, holds the
 * film at that progress instead of the scroll's (stills for review). Returns a cleanup.
 */
export function mount(section, { onJump, p: held } = {}) {
  const $ = s => section.querySelector(s)
  const canvas = $('canvas'), poster = $('.wf-poster'), where = $('.wf-where'), odo = $('.wf-odo'), travel = $('.wf-travel')
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const lines = [...section.querySelectorAll('.wf-line')].map(l => [...l.querySelectorAll('.wf-w > span')])
  const blocks = [...section.querySelectorAll('.wf-roleblock')]
  const links = [...section.querySelectorAll('.wf-tl a')]
  const jump = e => { e.preventDefault(); onJump(+e.currentTarget.dataset.k) }
  if (onJump) links.forEach(a => a.addEventListener('click', jump))

  const progress = () => { if (held != null) return held; const b = section.getBoundingClientRect(); return clamp(-b.top / (b.height - innerHeight)) }

  function ui(p, s) {
    const P = PLACES[s.k]
    where.textContent = P.where
    odo.textContent = fmtKm(s.km)
    travel.textContent = fmtKm(s.km)
    travel.style.opacity = s.travel
    // The scene's one line, word by word, in the frame's lower left.
    lines.forEach((words, k) => {
      const [s0, s1] = PLACES[k].span, gone = k === PLACES.length - 1 ? 0 : clamp((p - (s1 - 0.012)) / 0.01)
      words[0].closest('.wf-line').style.visibility = p > s0 - 0.03 && gone < 1 ? 'visible' : 'hidden'
      words[0].closest('.wf-line').style.opacity = 1 - gone
      words.forEach((w, i) => {
        const a = out4(clamp((p - (s0 + 0.004 + i * 0.003)) / 0.016))
        w.style.transform = still ? '' : `translateY(${(1 - a) * 105}%)`
        w.style.opacity = still ? +(a > 0) : 1
      })
    })
    // One role at a time: it rises in over 0.012 of p and lifts out over the last 0.008 of its window.
    WINDOWS.forEach(({ a, b }, i) => {
      const inn = out4(clamp((p - a) / 0.012)), out = clamp((p - (b - 0.008)) / 0.008), v = inn * (1 - out)
      const el = blocks[i]
      el.style.visibility = v > 0.001 ? 'visible' : 'hidden'
      el.style.opacity = v
      el.style.transform = still ? '' : `translateY(${((1 - inn) * 28 - out * 18).toFixed(1)}px)`
    })
    links.forEach((a, k) => a.toggleAttribute('aria-current', k === s.k))
    const src = `/work-film/${(P.posters.filter(([q]) => s.q >= q).pop() ?? P.posters[0])[1]}.jpg`
    if (!poster.src.endsWith(src)) poster.src = src
    poster.style.opacity = s.exposure
  }

  // The reel is made (and every scene starts compiling in the background) once the section is within two
  // screens, so the page above never pays for it.
  let r = null, failed = still
  const make = () => {
    if (r || failed) return
    try { r = reel(canvas, PLACES.map(P => P.scene)); r.warm() } catch (e) { failed = true; console.warn('work film: falling back to stills', e) }
  }

  // Quality ladder: if frames run long, march fewer pixels (down to half size).
  let ema = 16, lastNow = 0, slow = 0, pPrev = -1, visible = false, raf = 0
  function tick(now) {
    raf = visible ? requestAnimationFrame(tick) : 0
    const p = progress(), s = at(p)
    ui(p, s)
    if (r && r.ready(s.k)) {
      const blend = pPrev < 0 ? 1 : Math.min(1, 0.3 + Math.abs(p - pPrev) * 300)   // fresh frames while the camera moves fast
      r.frame(s.k, s.t, blend, { clock: 8 + now / 1000, exposure: s.exposure, cam: fit })
      canvas.classList.add('on')
      if (lastNow && now - lastNow < 100) {   // longer gaps are a throttled or hidden tab, not a slow GPU
        ema += (now - lastNow - ema) * 0.1
        slow = ema > 24 ? slow + 1 : 0
        if (slow > 40 && r.scale > 0.5) { r.setScale(Math.max(0.5, r.scale * 0.8)); slow = 0 }
      }
      lastNow = now
    } else { canvas.classList.remove('on'); lastNow = 0 }
    pPrev = p
  }
  const near = new IntersectionObserver(([e]) => e.isIntersecting && make(), { rootMargin: '200% 0px' })
  const onScreen = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
    if (visible && !raf) { lastNow = 0; pPrev = -1; raf = requestAnimationFrame(tick) }
  })
  near.observe(section)
  onScreen.observe(section)
  ui(progress(), at(progress()))
  window.__work = { at, progress, get reel() { return r } }

  return () => {
    near.disconnect()
    onScreen.disconnect()
    cancelAnimationFrame(raf)
    raf = 0
    visible = false
    if (onJump) links.forEach(a => a.removeEventListener('click', jump))
    r?.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
