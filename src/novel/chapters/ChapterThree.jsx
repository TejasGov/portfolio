import { useEffect, useRef, useState } from 'react'
import { useBeats } from '../lib/Beats'
import { store } from '../lib/store'
import { ScrollTrigger, reducedMotion } from '../lib/scroll'
import { useProgress, useRunningHead } from '../lib/chapters'
import { JOURNEY } from '../content'
import Assemble from '../lib/Assemble'
import { Jump, goTo } from '../Book'
import { PLACES, markup, mount } from '../film/journey'
import '../film/journey.css'
import '../scroll/m3.css'

const TITLE = [['Places I ', false], ['worked', true]]

/*
 * Chapter Three: the journey, filmed. Four real places (Prayagraj, Buffalo, home, New York) on one pinned
 * WebGL canvas that the scroll drives (film/journey.js); between places the picture dips to black while the
 * odometer rolls the real distance. The 3D stage underneath stops drawing while this covers it (Stage.jsx).
 */
// One title for the Two to Three seam, on one progress that runs work 0..1 then 1 + three.
const SEAM = [{ at: [0.946, 1.05], edge: [0.01, 0.006] }] // whole from work 0.956, as the hall washes to paper
const SEAM_M3 = [{ at: [0.946, 1.1], edge: [0.01, 0.001] }] // with the sheet's edge dressed (useSheet): it stays until the sheet has covered it (three 0.1)
const seam23 = () => store.set('seam23', store.three > 0 ? 1 + store.three : store.work)
// The first stop of each filmed place, for jumps (Book.jsx goTo takes a JOURNEY index).
const FIRST_STOP = PLACES.map((_, k) => JOURNEY.findIndex(s => s.film === k))

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const seg = (x, a, b) => clamp((x - a) / (b - a))
const PHOTO = 1600 / 1000 // prayagraj.jpg, the film's first poster
// The plain seam is the default: reduced motion, or a screen under 560 px tall (clientHeight: a phone's address bar never flips it).
const wantSheet = () => !reducedMotion() && document.documentElement.clientHeight >= 560

/*
 * Into Work (scroll/m3.css). The film's sheet already rises one for one with the scroll; this dresses its edge:
 * round corners that square off under the top bar, the title in ink above the edge and in light below it, and
 * the first place's picture, veiled, behind the light title until the sheet has covered the screen.
 * Every style is a function of store.three alone; sizes are read once per ScrollTrigger refresh.
 */
function useSheet(ref, on) {
  useEffect(() => {
    if (!on) return
    ScrollTrigger.config({ ignoreMobileResize: true }) // a phone's address bar must not re-time the rise under the thumb
    const sec = ref.current, pin = sec.querySelector('.wf-pin'), panel = pin.querySelector('.wf-panel')
    const [ink, lite] = sec.querySelectorAll('.m3-mv'), liteBox = lite.closest('.m3-lite')
    pin.insertAdjacentHTML('beforeend', '<div class="wf-open" aria-hidden="true"><img src="/work-film/prayagraj.jpg" alt="" decoding="async"><i></i></div>')
    const open = pin.lastElementChild, img = open.firstElementChild
    // Style writes only on change (as lib/Beats.jsx), and remembered so leaving this mode takes every one back.
    const wrote = new Map()
    const put = (el, prop, v) => {
      const was = wrote.get(el) ?? wrote.set(el, {}).get(el)
      if (was[prop] !== v) el.style[prop] = was[prop] = v
    }
    let H = 1, SH = 1, phone = false, cx = 0, cy = 0, x0 = 0, y0 = 0, rising = null
    const measure = () => {
      H = innerHeight // the height the 'three' trigger measures with
      SH = sec.offsetHeight
      phone = innerWidth <= 760
      const W = pin.offsetWidth, PH = pin.offsetHeight, bw = Math.max(W, PH * PHOTO), bh = bw / PHOTO
      img.style.width = bw + 'px'
      img.style.height = bh + 'px'
      cx = W / 2; cy = PH / 2; x0 = (W - bw) / 2; y0 = (PH - bh) / 2
    }
    const render = () => {
      const top = H - store.three * SH // the section's top on screen ('top bottom' → 'bottom bottom')
      const S = clamp(top, 0, H), rise = 1 - S / H, past = -top / H // past: screens scrolled since the sheet covered the screen
      const R = clamp((S - 90) * 0.25, 0, phone ? 24 : 36).toFixed(1) // the corners square off before the edge reaches the bar
      put(pin, 'borderRadius', `${R}px ${R}px 0 0`)
      // The title goes down a little as the sheet comes up; both copies take the same move, so they stay on the same pixels.
      const ty = `translate3d(0,${(rise * H * 0.14).toFixed(1)}px,0)`
      put(ink, 'transform', ty)
      put(lite, 'transform', ty)
      const a = S < H ? 1 - seg(past, 0, 0.04) : 0
      put(liteBox, 'clipPath', S > 0 ? `inset(${S.toFixed(1)}px 0 0 0)` : 'none')
      put(liteBox, 'opacity', a.toFixed(3))
      put(liteBox, 'visibility', a ? 'visible' : 'hidden')
      // The picture: 8% over-scale and 30% behind the sheet while it rises. Then it gives way to the film, and is
      // gone by the film's first landing (journey.js landAt(0) = 0.012 of the film = 0.108 of a screen).
      const z = 1.08 - 0.08 * rise, c = 1 - seg(past, 0.03, 0.1)
      put(img, 'transform', `translate3d(${(cx + (x0 - cx) * z).toFixed(1)}px,${(cy + (y0 - cy) * z - 0.3 * S).toFixed(1)}px,0) scale(${z.toFixed(4)})`)
      put(open, 'opacity', c.toFixed(3))
      put(open, 'visibility', c ? 'visible' : 'hidden')
      if (panel.inert !== c > 0.5) panel.inert = c > 0.5 // its links are under the picture: Tab reaches them once a place's jump has landed
      if (rising !== S < H) sec.toggleAttribute('data-rise', (rising = S < H))
    }
    const onStore = key => key === 'three' && render()
    const again = () => { measure(); render() }
    measure()
    render()
    store.listeners.add(onStore)
    ScrollTrigger.addEventListener('refreshInit', measure)
    ScrollTrigger.addEventListener('refresh', render)
    // Each new layer is drawn once while the reader is still in the lobby and not scrolling, so its first paint is not in the rise.
    let warmed = false
    const warm = async () => {
      if (warmed || store.three > 0 || ScrollTrigger.isScrolling()) return
      warmed = true
      await img.decode().catch(() => {})
      for (const el of [open, liteBox]) {
        el.classList.add('warm')
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        el.classList.remove('warm')
      }
    }
    const near = new IntersectionObserver(([e]) => e.isIntersecting && warm(), { rootMargin: '300% 0px' })
    near.observe(sec)
    ScrollTrigger.addEventListener('scrollEnd', warm)
    return () => {
      store.listeners.delete(onStore)
      ScrollTrigger.removeEventListener('refreshInit', measure)
      ScrollTrigger.removeEventListener('refresh', render)
      ScrollTrigger.removeEventListener('scrollEnd', warm)
      near.disconnect()
      warmed = true
      open.remove()
      wrote.forEach((props, el) => Object.keys(props).forEach(k => (el.style[k] = '')))
      panel.inert = false
      sec.removeAttribute('data-rise')
    }
  }, [ref, on])
}

// The seam title. Its light copy is the same markup, already assembled, so the two lay out to the same pixels.
const Title = ({ lite }) => (
  <div className="m3-mv">
    <p className={`poster ${lite ? '' : 'text-stamp'}`} style={{ '--s': 2.6 }}>Chapter Three</p>
    <Assemble as={lite ? 'p' : 'h2'} id={lite ? undefined : 'three-title'} standalone={lite} parts={TITLE} className="mt-4 block text-[clamp(2.5rem,6vw,5.8rem)] leading-[0.92]" />
    <p className={`mt-5 max-w-[34ch] font-serif text-lg ${lite ? '' : 'text-ink/85'}`}>Prayagraj, 2022 to New York, 2026.</p>
  </div>
)

export default function ChapterThree() {
  const ref = useRef(null)
  const [sheet, setSheet] = useState(wantSheet)
  useProgress(ref, 'three', { start: 'top bottom', end: 'bottom bottom' })
  useRunningHead(ref, 'Work', { start: 'top bottom', end: 'bottom bottom' })
  useEffect(() => {
    seam23()
    const on = key => (key === 'work' || key === 'three') && seam23()
    store.listeners.add(on)
    return () => store.listeners.delete(on)
  }, [])
  useEffect(() => {
    const s = ref.current
    s.querySelector('.wf-pin').innerHTML = markup()
    return mount(s, { onJump: k => goTo({ chapter: 'three', k: FIRST_STOP[k] }) })
  }, [])
  useEffect(() => {
    const test = () => setSheet(wantSheet())
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    addEventListener('resize', test)
    still.addEventListener('change', test)
    return () => {
      removeEventListener('resize', test)
      still.removeEventListener('change', test)
    }
  }, [])
  useSheet(ref, sheet) // after the film's own markup is in
  const bindSeam = useBeats('seam23', sheet ? SEAM_M3 : SEAM)

  return (
    <section ref={ref} id="three" aria-labelledby="three-title" className={`wf wf-book ${sheet ? 'wf-m3' : ''}`}>
      {/* Fixed, so the title never rides Two's sticky up or Three's in; it spans the seam alone. */}
      <div className="pointer-events-none fixed inset-0 z-[1] grid place-items-center px-6">
        <div ref={bindSeam(0)} className="max-w-[min(90vw,60rem)] text-ink opacity-0">
          <Title />
        </div>
      </div>
      {sheet && (
        <div aria-hidden="true" inert="" className="m3-lite pointer-events-none fixed inset-0 z-[3] grid place-items-center px-6">
          <div className="max-w-[min(90vw,60rem)]">
            <Title lite />
          </div>
        </div>
      )}
      {PLACES.map((P, k) => <Jump key={P.id} to={{ chapter: 'three', k: FIRST_STOP[k] }}>{P.year} · {P.name}</Jump>)}
      <div className="wf-pin grain-night" />
    </section>
  )
}
