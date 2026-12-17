/*
 * M2: My setup's picture in four frame shapes: a 4:5 card, a 16:10 frame, the whole screen, then the tray
 * (refs/design/scroll-integration-spec.md, section 3; the motion is the lab's, src/labs/scroll/final/final.js).
 * One render of the section's scroll progress writes transform, opacity and clip-path; nothing remembers the last
 * frame, so scrubbing back, a reload and a jump all land in the same picture. Sizes are read once per refresh.
 * At rest the picture hands over to the live figure, which is the same drawing in the same place (still.mjs).
 */
import { ScrollTrigger } from '../lib/scroll'
import { store } from '../lib/store'

const GATE = '(min-width: 761px) and (min-height: 560px) and (prefers-reduced-motion: no-preference)' // scroll/m2.css has the same line
const KEY = 'setupM2' // Setup.jsx feeds it: 0 as the section's top meets the foot of the screen, 1 as its foot does
const REST = 0.86 // the frame is in the tray from here to the end of the pin

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const mix = (a, b, t) => a + (b - a) * t
const seg = (p, a, b) => clamp((p - a) / (b - a))
const io3 = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const inv3 = y => (y < 0.5 ? Math.cbrt(y / 4) : 1 - Math.cbrt((1 - y) * 2) / 2) // where io3 reaches y
const px = v => v.toFixed(1) + 'px'
const move = (x, y) => `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`
const faint = v => Math.max(0.001, v).toFixed(3) // never 0: a layer dropped at 0 is drawn afresh when it returns

/**
 * sec: the <section>. figBox(): where the live drawing sits inside the tray ({ x, y, w, h }), or null before its page has loaded.
 * Returns { refresh, reveal, stop }.
 */
export function mountM2(sec, figBox) {
  const $ = s => sec.querySelector(s)
  const head = $('.setup-head'), tray = $('.tray-paper'), fx = $('.setup-fx'), frame = $('.setup-frame'), rim = $('.setup-rim'), shade = $('.setup-shade'), img = $('.setup-frame img')
  const stops = ['.s0', '.s1', '.s2'].map($)
  const mq = matchMedia(GATE)
  let on = false, live = false, S = [], W = 0, H = 0, bw = 0, bh = 0, n = 2.8, gone = 0.03, back = 0.62

  // Style writes: only on change, and remembered so that leaving the gate takes every one of them back.
  const touched = new Set()
  const put = (el, k, v) => { if (el['$' + k] !== v) { el['$' + k] = v; el.style[k] = v; touched.add(el) } }
  const unput = () => {
    for (const el of touched) { el.removeAttribute('style'); for (const k of Object.keys(el)) if (k[0] === '$') delete el[k] }
    touched.clear()
  }
  const setLive = v => { if (live !== v) sec.toggleAttribute('data-live', (live = v)) }

  function measure() {
    if (on !== mq.matches && !(on = mq.matches)) { unput(); setLive(false) }
    if (!on) return
    const root = document.documentElement, a = img.naturalWidth / img.naturalHeight || 1.6
    W = root.clientWidth
    put(fx, 'left', -$('.setup-stick').getBoundingClientRect().left + 'px')
    put(fx, 'width', W + 'px')
    H = fx.offsetHeight
    bw = Math.max(W, H * a); bh = bw / a // the picture's own box covers the screen; from here it is only transformed
    put(img, 'width', bw + 'px'); put(img, 'height', bh + 'px')
    n = sec.offsetHeight / H
    const o = fx.getBoundingClientRect(), dpr = devicePixelRatio || 1, snap = v => Math.round(v * dpr) / dpr
    const box = el => { const r = el.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height } }
    S = stops.map(el => {
      const cs = getComputedStyle(el), num = k => parseFloat(cs.getPropertyValue(k)), b = box(el)
      return { ...b, r: parseFloat(cs.borderTopLeftRadius) || 0, k: Math.max(b.w / bw, b.h / bh) * (num('--z') || 1), fx: num('--fx') || 0.5, fy: num('--fy') || 0.5, ay: 0.5 }
    })
    // The last stop is the tray, and the picture there is the live drawing's own box: same height, same middle, on
    // whole device pixels as the figure's page is. Before that page has loaded, where it will be: inside the tray's
    // 8 px padding, less the 12 px the page keeps under the drawing.
    const t = box(tray), f = figBox() || { x: 8, y: 8, w: t.w - 16, h: Math.max(320, t.h - 28) }
    const k = f.h / bh, y = snap(t.y + f.y), x = snap(t.x + f.x) + f.w / 2 - (bw * k) / 2
    S.push({ ...t, r: parseFloat(getComputedStyle(tray).borderTopLeftRadius) || 0, k, fx: (t.x + t.w / 2 - x) / (bw * k), fy: 0.5, ay: (y - t.y) / (t.h - f.h) })
    // The heading has gone before the growing frame's edge reaches it, and is back only once the frame's top has cleared it.
    const [, s1, s2, s3] = S, hl = head.offsetLeft + $('.setup-stick').getBoundingClientRect().left - o.left
    const hr = hl + head.offsetWidth, hb = head.offsetTop + head.offsetHeight
    const bL = s1.x > hr ? (s1.x - hr) / (s1.x - s2.x) : 0, bT = s1.y > hb ? (s1.y - hb) / (s1.y - s2.y) : 0
    gone = clamp(Math.max(bL, bT) * 0.85, 0.03, 1)
    back = 0.62 + inv3(clamp((hb + 6 - s2.y) / (s3.y - s2.y))) * (REST - 0.62)
  }

  /** u: a place along the stops (1.5 = halfway from the second to the third). dy shifts the whole frame. */
  function at(u, dy) {
    const i = Math.min(S.length - 2, Math.floor(u)), t = u - i, A = S[i], B = S[i + 1]
    // On the first leg the frame goes sideways before it goes up, so it passes under the heading and not through it.
    const th = i ? t : 1 - (1 - t) ** 2, tv = i ? t : t * t
    const x = mix(A.x, B.x, th), y = mix(A.y, B.y, tv) + dy, w = mix(A.w, B.w, th), h = mix(A.h, B.h, tv), k = mix(A.k, B.k, t), r = mix(A.r, B.r, t)
    // The focal point goes to the middle of the frame, then the picture is held against any edge it would leave.
    // A picture smaller than the frame (the tray) sits in it by its anchor instead.
    const iw = bw * k, ih = bh * k
    const tx = iw >= w ? clamp(x + w / 2 - mix(A.fx, B.fx, t) * iw, x + w - iw, x) : x + w / 2 - mix(A.fx, B.fx, t) * iw
    const ty = ih >= h ? clamp(y + h / 2 - mix(A.fy, B.fy, t) * ih, y + h - ih, y) : y + (h - ih) * mix(A.ay, B.ay, t)
    const R = W - x - w, Bt = H - y - h
    put(frame, 'clipPath', `inset(${px(y)} ${px(R)} ${px(Bt)} ${px(x)} round ${px(r)})`)
    put(rim, 'clipPath', `inset(${px(y - 1)} ${px(R - 1)} ${px(Bt - 1)} ${px(x - 1)} round ${px(r + 1)})`)
    put(shade, 'transform', `${move(x, y)} scale(${(w / 100).toFixed(4)},${(h / 100).toFixed(4)})`)
    put(shade, 'opacity', clamp(Math.abs(u - 2) * 2).toFixed(3)) // no shadow while the frame is the whole screen
    put(img, 'transform', `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0) scale(${k.toFixed(5)})`)
  }

  function render() {
    if (!on) return
    const s = (store[KEY] || 0) * n, v = s < 1 ? s - 1 : (s - 1) / (n - 1) // -1..0 as the stage scrolls in, 0..1 while it is pinned
    const a = io3(seg(v, -0.12, 0.2)), b = io3(seg(v, 0.28, 0.56)), c = io3(seg(v, 0.62, REST))
    at(a + b + c, -Math.min(v, 0) * H * 0.1 * (1 - a)) // the small card trails the page a little on the way in
    const out = seg(b, 0, gone), inn = seg(v, back, back + 0.08)
    put(head, 'opacity', faint(c ? inn : 1 - out))
    put(head, 'transform', c ? move(0, (1 - inn) * -14) : move(-out * 40, 0))
    setLive(v >= REST && !!figBox())
  }

  const refresh = () => { measure(); render() }
  const onStore = k => k === KEY && render()
  const onGate = () => ScrollTrigger.refresh() // the section's height has changed (a resize brings its own refresh; reduced motion does not)
  ScrollTrigger.addEventListener('refreshInit', measure)
  ScrollTrigger.addEventListener('refresh', render)
  store.listeners.add(onStore)
  mq.addEventListener('change', onGate)
  img.decode?.().then(refresh, () => {})
  refresh() // a trigger renders as it is made, before the first refresh

  return {
    refresh,
    /** Keyboard focus has gone into the figure while it is not on screen yet: go to where it is. */
    reveal() {
      if (on && !live) scrollTo(0, sec.getBoundingClientRect().top + scrollY + (sec.offsetHeight - H) * 0.93)
    },
    stop() {
      ScrollTrigger.removeEventListener('refreshInit', measure)
      ScrollTrigger.removeEventListener('refresh', render)
      store.listeners.delete(onStore)
      mq.removeEventListener('change', onGate)
      unput(); setLive(false)
    },
  }
}
