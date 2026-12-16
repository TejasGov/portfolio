import { Fragment, useEffect, useRef } from 'react'
import { store } from '../lib/store'
import { useProgress } from '../lib/chapters'
import { ScrollTrigger } from '../lib/scroll'
import { LAB, MORE_PROJECTS } from '../content'
import Setup from '../tech/Setup'
import Tools from './Tools'
import ProjectGallery from './ProjectGallery'
import '../scroll/m1.css'

const ext = { target: '_blank', rel: 'noreferrer' }

export default function ChapterTwo() {
  return (
    <>
      <ProjectGallery />
      <Lobby />
    </>
  )
}

const ART = {
  // A voice, drawn as a waveform: bars from two sines.
  echoscribe: (
    <g fill="currentColor">
      {Array.from({ length: 34 }, (_, i) => {
        const h = 8 + Math.abs(Math.sin(i * 0.55) * 46 + Math.sin(i * 1.7) * 16)
        return <rect key={i} x={6 + i * 5.6} y={60 - h / 2} width="3" height={h} rx="1.5" />
      })}
    </g>
  ),
  // A wall of films; one is lit.
  'whattowatch-tonight': (
    <g>
      {Array.from({ length: 40 }, (_, i) => (
        <rect key={i} x={4 + (i % 10) * 19.4} y={4 + Math.floor(i / 10) * 28} width="15" height="23" fill="currentColor" opacity={i === 16 ? 1 : 0.16} />
      ))}
      <circle cx="139" cy="43" r="24" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.6" />
    </g>
  ),
  // A notice, read into ticks.
  'backpack-brain': (
    <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <rect x="44" y="6" width="112" height="108" rx="3" />
      {[30, 54, 78, 102].map((y, i) => (
        <g key={y} opacity={i === 3 ? 0.4 : 1}>
          <path d={`M58 ${y - 4}l5 5 9-10`} stroke="var(--ac2)" />
          <path d={`M82 ${y}h${[58, 44, 52, 34][i]}`} />
        </g>
      ))}
    </g>
  ),
  // A pixel skyline under three coins.
  'gotta-get-rich': (
    <g shapeRendering="crispEdges">
      {[[0, 60], [18, 38], [36, 74], [54, 50], [72, 88], [90, 30], [108, 64], [126, 96], [144, 44], [162, 70], [180, 56]].map(([x, h]) => (
        <rect key={x} x={x + 2} y={120 - h} width="16" height={h} fill="currentColor" opacity="0.85" />
      ))}
      {[[46, 12], [100, 4], [150, 16]].map(([x, y]) => (
        <g key={x} fill="var(--ac2)">
          <rect x={x} y={y + 3} width="12" height="6" />
          <rect x={x + 3} y={y} width="6" height="12" />
        </g>
      ))}
    </g>
  ),
}

/*
 * M1 (refs/design/scroll-integration-spec.md, section 2): the posters arrive as four small frames beside the heading,
 * each one clipped to its own drawing, and open into the wall while the block is pinned. Every style here is a
 * function of store.lobbyM1 alone, from sizes read once per refresh, so a scrub back, a reload or a jump lands in
 * the same picture. The layout and the gate are scroll/m1.css.
 */
const M1 = '(min-width: 1100px) and (min-height: 560px) and (prefers-reduced-motion: no-preference)' // = scroll/m1.css
const STAGGER = 0.05, HALF = 0.42 // poster i travels over the stage's clock -HALF + i * STAGGER .. HALF + i * STAGGER
const seg = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)))
const mix = (a, b, t) => a + (b - a) * t
const io3 = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const faint = v => Math.max(0.001, v).toFixed(3) // never 0: a layer dropped at 0 is drawn afresh when it returns, a long frame
const put = (el, prop, v) => { if (el['_' + prop] !== v) { el['_' + prop] = v; el.style[prop] = v } } // as lib/Beats.jsx: idle frames touch no styles

function useM1(ref) {
  useProgress(ref, 'lobbyM1', { start: 'top bottom', end: 'bottom bottom' })
  useEffect(() => {
    const m1 = ref.current, mq = matchMedia(M1)
    const stick = m1.firstElementChild, head = stick.firstElementChild, wall = m1.querySelector('.lobby-wall'), chips = m1.querySelectorAll('.lobby-chips i')
    const cards = [...wall.children].map(li => ({ li, ...Object.fromEntries(['shade', 'mv', 'face', 'art', 'links'].map(k => [k, li.querySelector('.one-sheet-' + k)])) }))
    let on = false, H = 0, n = 1.7
    const clear = () => [wall, ...cards.flatMap(c => [c.shade, c.mv, c.face, c.links])].forEach(el => ['maxWidth', 'pointerEvents', 'transform', 'clipPath', 'opacity'].forEach(k => put(el, k, '')))
    const measure = () => {
      put(wall, 'maxWidth', '')
      m1.classList.remove('is-flow')
      on = mq.matches
      if (on) {
        // A poster keeps its shape (its type is sized to its width): where the wall is taller than the room under
        // the heading, the wall is made narrower. Under 220 px a poster (the wall's own narrowest at four columns)
        // the block is not pinned at all: today's wall and entry.
        const cs = getComputedStyle(stick), [{ li, face }] = cards
        const room = stick.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - parseFloat(cs.rowGap) - head.offsetHeight
        if (li.offsetHeight > room) {
          const w = Math.floor((room - (li.offsetHeight - face.offsetHeight)) / 1.5)
          if (w >= 220) put(wall, 'maxWidth', cards.length * w + (cards.length - 1) * parseFloat(getComputedStyle(wall).columnGap) + 'px')
          else on = false
        }
        m1.classList.toggle('is-flow', !on)
      }
      if (!on) return clear()
      H = stick.offsetHeight
      n = m1.offsetHeight / H
      cards.forEach((c, i) => {
        // The small frame is the face clipped to the drawing as drawn (the svg is fitted inside its box) and a margin.
        // An svg has no offsetTop: its box is read against the face's, both through whatever scale the poster has at this moment.
        const chip = chips[i], vb = c.art.viewBox.baseVal, f = c.face.getBoundingClientRect(), a = c.art.getBoundingClientRect(), z = f.width / c.face.offsetWidth
        const mid = ((a.top + a.bottom) / 2 - f.top) / z
        const half = Math.min(a.height, (a.width * vb.height) / vb.width) / z / 2 + parseFloat(getComputedStyle(c.art).marginBottom)
        c.s = chip.offsetWidth / c.li.offsetWidth
        c.top = mid - half // clipped off above the drawing, and below it
        c.bottom = c.face.offsetHeight - mid - half
        c.x = chip.offsetLeft - c.li.offsetLeft
        c.y = chip.offsetTop + chip.offsetHeight / 2 - mid * c.s - c.li.offsetTop // the drawing's middle on the placeholder's
        c.r = parseFloat(getComputedStyle(c.face).borderTopLeftRadius)
      })
    }
    const render = () => {
      if (!on) return
      const s = (store.lobbyM1 ?? 0) * n, v = s < 1 ? s - 1 : (s - 1) / (n - 1) // -1..0 as the stage scrolls in, 0..1 while it is pinned
      const lag = -Math.min(v, 0) * H // still to scroll before the stage pins
      cards.forEach((c, i) => {
        const t = io3(seg(v, i * STAGGER - HALF, i * STAGGER + HALF)), k = mix(c.s, 1, t)
        const open = seg(t, 0.3, 1), shut = 1 - open // the frame opens over the last 70% of the travel, up and down from the drawing
        // Each frame trails the page a little more than the last, so the row gathers as the stage arrives.
        put(c.mv, 'transform', `translate3d(${mix(c.x, 0, t).toFixed(1)}px,${mix(c.y + lag * (0.06 + i * 0.045), 0, t).toFixed(1)}px,0) scale(${k.toFixed(4)})`)
        // The radius is divided by the scale, so the corner is the same size on screen while the poster is small.
        put(c.face, 'clipPath', shut ? `inset(${(c.top * shut).toFixed(1)}px 0 ${(c.bottom * shut).toFixed(1)}px round ${(c.r / k).toFixed(1)}px)` : 'none')
        put(c.shade, 'opacity', faint(seg(t, 0.98, 1))) // the shadow lies where the poster rests, so it comes only as the poster lands on it
        put(c.links, 'opacity', faint(seg(open, 0.7, 1))) // not visibility: a hidden link would drop out of the Tab order
      })
      put(wall, 'pointerEvents', v < HALF + (cards.length - 1) * STAGGER ? 'none' : '') // no hover or click on a poster until the last is whole
    }
    // A link focused while its poster is still a small frame, or a Contents jump to a poster (Book.jsx land() focuses
    // the <li>; not a press on it), brings the page to where the posters are whole. A frame later: after the
    // browser's own focus scroll and goToId's scrollIntoView, which aim at wherever the poster is at that moment.
    const onFocus = e => {
      const li = e.target.closest('.one-sheet')
      if (!on || !li || !(e.target === li ? !li.matches(':active') : e.target.matches(':focus-visible'))) return
      requestAnimationFrame(() => {
        const top = m1.getBoundingClientRect().top + scrollY, span = m1.offsetHeight - innerHeight
        if (scrollY < top + span * 0.7 || scrollY > top + span) scrollTo(0, top + span * 0.85)
      })
    }
    const mode = () => { measure(); render(); ScrollTrigger.refresh() } // the block changes height with the mode
    const onStore = key => key === 'lobbyM1' && render()
    measure() // before the first render: the progress trigger was made, and has reported, before any refresh
    render()
    store.listeners.add(onStore)
    ScrollTrigger.addEventListener('refreshInit', measure)
    ScrollTrigger.addEventListener('refresh', render)
    mq.addEventListener('change', mode)
    m1.addEventListener('focusin', onFocus)
    return () => {
      store.listeners.delete(onStore)
      ScrollTrigger.removeEventListener('refreshInit', measure)
      ScrollTrigger.removeEventListener('refresh', render)
      mq.removeEventListener('change', mode)
      m1.removeEventListener('focusin', onFocus)
      clear()
    }
  }, [ref])
}

function Lobby() {
  const ref = useRef(null)
  const m1 = useRef(null)
  useM1(m1)
  useEffect(() => {
    const el = ref.current, root = document.documentElement
    // Ahead of the sheet (it has not yet covered the screen): hold Three's seam title back.
    const hold = s => root.toggleAttribute('data-lobby-ahead', !s.isActive)
    const st = ScrollTrigger.create({ trigger: el, start: 'top top', end: 'max', onToggle: hold, onRefresh: hold })
    hold(st)
    // The running head names the lobby's own sections too, as the Contents does (Book.jsx keeps its pills on paper for all of them).
    // One function decides, for the lobby's own head too: ScrollTrigger runs callbacks in reverse on the way up, so two deciders overwrote each other.
    // Whichever section is up names the head (the last one that is active); none: the lobby's own. Only while the lobby's own is
    // active: two heads that end at one place are told one at a time, and the second still reads active while the first is told.
    // They end where Three's head begins (ChapterThree.jsx: its top at the foot of the screen), so one of the two always names the page.
    const heads = [] // declared first: create() calls onToggle at once when a reload restores the scroll past a trigger
    const sync = () => {
      const on = heads.filter(h => h.isActive).pop()
      heads[0]?.isActive && store.set('chapterLabel', on.vars.id)
    }
    const head = (id, name, more) => heads.push(ScrollTrigger.create({ id: name, trigger: '#' + id, start: 'top 50%', ...more, onToggle: sync }))
    head('also', LOBBY_HEAD, { endTrigger: '#three', end: 'top bottom' })
    head('lab', 'Lab', { endTrigger: '#tools', end: 'top 50%' })
    head('tools', 'Tools', { endTrigger: '#setup', end: 'top 50%' })
    head('setup', 'My setup', { endTrigger: '#three', end: 'top bottom' })
    sync() // the ones made active above were not in the list yet
    // Posters slide up and settle, the lab fades in: once, as each enters.
    const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && (e.target.classList.add('is-in'), io.unobserve(e.target))), { rootMargin: '0px 0px -12% 0px' })
    el.querySelectorAll('[data-enter]').forEach(n => io.observe(n))
    return () => {
      st.kill()
      heads.forEach(h => h.kill())
      io.disconnect()
      root.removeAttribute('data-lobby-ahead')
    }
  }, [])

  return (
    <section ref={ref} id="also" aria-labelledby="also-title" className="relative z-[2]">
      <div className="paper lobby-ground px-4 md:px-[6vw]">
        <div className="mx-auto max-w-[80rem]">
          {/* M1 (useM1, scroll/m1.css): at 1100 px and up this block pins and the posters arrive as small frames. Below that the wrappers are plain boxes. */}
          <div ref={m1} className="lobby-m1">
            <div className="lobby-m1-stick">
              <div className="lobby-m1-head">
                <p className="poster text-stamp" style={{ '--s': 2.2 }}>Chapter Two · More projects</p>
                <h2 id="also-title" className="display-title mt-4 block text-[clamp(2.3rem,5.4vw,5.2rem)] leading-[0.92] text-ink"><span>More</span> <span className="title-heavy">projects</span></h2>
                <p className="mt-5 max-w-[38ch] font-serif text-lg text-ink/80">Four more things I built.</p>
              </div>
              <div className="lobby-chips" aria-hidden="true">{MORE_PROJECTS.map(p => <i key={p.id} />)}</div>

              <ul data-enter className="lobby-wall mt-10 md:mt-14" aria-label="More projects">
                {MORE_PROJECTS.map((p, i) => (
                  <li key={p.id} id={`also-${p.id}`} className="one-sheet" style={{ '--i': i }} data-art={p.id}>
                    <i className="one-sheet-shade" aria-hidden="true" />
                    <div className="one-sheet-mv">
                      <article aria-labelledby={`also-${p.id}-t`}>
                        <div className="one-sheet-face">
                          <p className="kicker one-sheet-top">{p.shortCategory}</p>
                          <svg className="one-sheet-art" viewBox="0 0 200 120" aria-hidden="true">{ART[p.id]}</svg>
                          <h3 id={`also-${p.id}-t`} className="one-sheet-title">{p.title}</h3>
                          {p.tag && <p className="one-sheet-tag">{p.tag}</p>}
                          <p className="one-sheet-line">{p.line}</p>
                          <p className="one-sheet-bill">{dots(p.bill)}</p>
                          <span className="one-sheet-sweep" aria-hidden="true" />
                        </div>
                        <div className="one-sheet-links mt-3 flex gap-2">
                          {p.link && <a href={p.link} {...ext} className={LOBBY_BTN} aria-label={`${p.title}: live demo (opens in a new tab)`}>Live ↗</a>}
                          {p.github && <a href={p.github} {...ext} className={LOBBY_BTN} aria-label={`${p.title}: code (opens in a new tab)`}>Code ↗</a>}
                        </div>
                      </article>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div id="lab" data-enter className="lab mt-24 scroll-mt-[7.5rem] md:mt-32">
            <p className="kicker text-stamp">Machine learning · private repos</p>
            <h2 className="display-title mt-3 block text-[clamp(1.9rem,3.6vw,3.2rem)] leading-[0.95] text-ink"><span>In the</span> <span className="title-heavy">lab</span></h2>
            <ol className="tone-paper mt-8">
              {LAB.map((p, i) => (
                <li key={p.id} id={`lab-${p.id}`} className="lab-row dots-top py-5 md:py-6">
                  <span className="kicker text-ink/70">L-{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h3 className="font-display text-[1.35rem] leading-tight text-ink md:text-[1.6rem]">{p.title}</h3>
                    <p className="mt-1.5 max-w-[60ch] font-serif text-[1.02rem] leading-snug text-ink/85">{p.does}</p>
                    <p className="mt-2 font-mono text-[12.5px] leading-[1.7] tracking-[0.04em] text-ink/70">{p.how.join(' · ')}</p>
                    {p.result && (
                      <p className="mt-2 max-w-[70ch] font-serif text-[0.95rem] leading-snug text-ink/75">
                        <span className="kicker mr-2 text-[10.5px]! text-ink/70">From the README</span>“{p.result}”
                      </p>
                    )}
                  </div>
                  <p className="lab-meta kicker text-[11px]! leading-[1.8] text-ink/70">
                    <span className="block">Private repo</span>
                    <span className="block normal-case tracking-[0.06em]">{dots(p.stack)}</span>
                  </p>
                </li>
              ))}
            </ol>
          </div>
          <Tools />
          <Setup />
        </div>
      </div>
      {/* Bare paper under the hem, where Three's title is uncovered before its journey inks in. */}
      <div aria-hidden="true" className="h-[45svh]" />
    </section>
  )
}
const LOBBY_HEAD = 'More projects' // Book.jsx reads these names ('Lab' and 'My setup' too) for its paper pills
// A dotted list that only wraps between items.
const dots = s => s.split(' · ').map((t, k) => <Fragment key={t}>{k > 0 && ' · '}<span className="whitespace-nowrap">{t}</span></Fragment>)
const LOBBY_BTN = 'gloss tone-paper inline-flex min-h-11 flex-1 items-center justify-center px-3 font-mono text-[12.5px] tracking-[0.14em] uppercase'
