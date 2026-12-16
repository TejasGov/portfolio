import { useEffect, useRef, useState } from 'react'
import { store } from './lib/store'
import { sound } from './lib/sound'
import { turnPage } from './scroll/PageTurn'
import { reducedMotion } from './lib/scroll'
import { UNIT } from './cinema/movies'
import { ALSO_BUILT, CONTACT, JOURNEY, LAB, MORE_PROJECTS, PROJECTS, RESUME } from './content'
import { landAt, landRole } from './film/journey'

/*
 * The Contents: the site's one way to jump around. Every section in the site's order, by its plain name, with
 * each project and each role (newest first, Daiwa first) under it. `go` is { chapter, project | k } for goTo or
 * { id } for goToId; `worlds` are the 3D worlds prepared before the jump lands in them (warmed, below).
 */
// Only the roles the film shows (film/journey.js ROLES_AT leaves out the ones still ahead); p: the role's own place in the film.
const ROLES = [...JOURNEY].reverse().flatMap((s, r) => [...s.roles].reverse().filter(x => !x.future).map(x => ({ label: `${x.role} · ${x.org} · ${x.period}`, go: { chapter: 'three', k: JOURNEY.length - 1 - r, p: landRole(x) } })))
const CONTENTS = [
  { title: 'About', sub: 'Who I am, where I’m from', go: { chapter: 'one' } },
  { title: 'Projects', sub: 'Five things I built', go: { chapter: 'two' }, items: PROJECTS.map(p => ({ label: p.title, go: { chapter: 'two', project: p.id } })) },
  { title: 'More projects', sub: 'Four more things I built', go: { id: 'also' }, items: MORE_PROJECTS.map(p => ({ label: p.title, go: { id: `also-${p.id}` } })), links: ALSO_BUILT },
  { title: 'Lab', sub: 'Machine-learning experiments', go: { id: 'lab' }, items: LAB.map(p => ({ label: p.title, go: { id: `lab-${p.id}` } })) },
  { title: 'Tools', sub: 'What I used, and where', go: { id: 'tools' } },
  { title: 'My setup', sub: 'My desk, in 3D', go: { id: 'setup' } },
  { title: 'Work', sub: 'Prayagraj to New York', go: { id: 'three' }, items: ROLES, stack: true },
  {
    title: 'Games', sub: 'The games I grew up on', go: { id: 'four' }, worlds: ['arcade'],
    items: [['arcade', 'Neon coast', 'arcade'], ['blocks', 'Block world', 'arcade'], ['village', 'The village', 'village'], ['ops', 'Night ops', 'ops']].map(([id, label, world]) => ({ label, go: { id: `scene-${id}` }, worlds: [world] })),
  },
  { title: 'Movies', sub: 'Ten film scenes I like', go: { chapter: 'five' }, worlds: ['swing'] },
  { title: 'Contact', sub: 'How to reach me', go: { id: 'epilogue' } },
]
export const openContents = () => document.getElementById('contents')?.showModal()
// Enter and Space stay with the control they are pressed on: the landing's hold-to-enter (landing/scene.js) takes both on the window.
export const ownKeys = e => (e.key === ' ' || e.key === 'Enter') && e.stopPropagation()
/** The Contents' shortcut, as its hint is written ("/" works too). */
export const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'

/*
 * A cold 3D world is prepared before a jump lands in it (Stage.jsx: 'novel:warm' with { worlds }, answered by
 * 'novel:warmed' with the same detail, at once if they are warm). Capped at 2.5 s: world.js holds a cover past that.
 */
export const warm = worlds => dispatchEvent(new CustomEvent('novel:warm', { detail: { worlds } }))
export const warmed = worlds =>
  new Promise(res => {
    const done = () => {
      clearTimeout(cap)
      removeEventListener('novel:warmed', on)
      res()
    }
    const on = e => e.detail?.worlds?.join() === worlds.join() && done()
    const cap = setTimeout(done, 2500)
    addEventListener('novel:warmed', on)
    warm(worlds)
  })

// Reduced motion: no long sweep through every world on the way down.
const glide = () => (reducedMotion() ? 'instant' : 'smooth')
// Set while we move focus ourselves: a Jump's onFocus (land, or the dialog handing focus back) would re-jump.
let quiet = false
const hush = fn => {
  quiet = true
  try { fn() } finally { quiet = false }
}
const closeContents = () => hush(() => document.querySelector('dialog[open]')?.close())
// Keyboard and screen-reader users land where they jumped, not back at the top of the tab order.
function land(el) {
  if (!el) return
  if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) el.tabIndex = -1
  hush(() => el.focus({ preventScroll: true }))
}
const jumpKey = ({ chapter, i, k, id }) => id ?? `${chapter}${i ?? k ?? ''}`

export function goToId(id, behavior = glide()) {
  closeContents()
  const el = document.getElementById(id)
  el?.scrollIntoView({ behavior })
  land(el)
}
// The exact scroll where an item's card is opaque, from each chapter's progress range (lib/chapters useProgress).
export function goTo(to, behavior = glide()) {
  const { chapter, project, k, p } = to
  closeContents()
  const el = document.getElementById(chapter)
  if (!el) return
  if (chapter === 'two') {
    el.scrollIntoView({ behavior })
    el.dispatchEvent(new CustomEvent('novel:select-project', { detail: project ?? null }))
    land(project ? document.getElementById('choose-' + project) : el)
    return
  }
  const h = el.offsetHeight, top = el.getBoundingClientRect().top + scrollY
  const y = chapter === 'one'
    ? top + innerHeight * 0.3 // the About card at rest (ChapterOne.jsx onFocus)
    : chapter === 'five'
    ? top - innerHeight + h * 0.03 * UNIT // 'top bottom' → 'bottom bottom'; the middle of the title card's opaque window (ChapterFive.jsx BEATS[0]), before the perch
    : top + (h - innerHeight) * (p ?? landAt(JOURNEY[k].film)) // Three: its own progress ('top top' → 'bottom bottom'); a role's own window, else just after the place's line has risen
  scrollTo({ top: y, behavior })
  // The item's Jump (its next Tab enters the card's links), else the chapter itself.
  land(document.querySelector(`[data-jump="${jumpKey(to)}"]`) ?? el)
}

/**
 * Keyboard way into a card that only exists at one scroll position (a job): hidden cards are inert,
 * so Tab would skip the whole chapter. Focusing this jumps to the card; the next Tab enters its links.
 * A scene's anchor ({ id, worlds }) is scrolled to in place and its world warmed: focus stays on the Jump.
 */
const jumpTo = to => {
  if (!to.id) return goTo(to, 'instant')
  to.worlds && warm(to.worlds)
  document.getElementById(to.id)?.scrollIntoView({ behavior: 'instant' })
}
export const Jump = ({ to, children }) => (
  <button
    type="button"
    data-jump={jumpKey(to)}
    onFocus={() => quiet || requestAnimationFrame(() => jumpTo(to))} // after the browser's own focus scroll
    onClick={() => jumpTo(to)}
    className="kicker gloss tone-night sr-only z-50 focus-visible:not-sr-only focus-visible:px-3 focus-visible:py-2 focus-visible:fixed focus-visible:top-20 focus-visible:left-5 md:focus-visible:top-24 md:focus-visible:left-7"
  >
    {children}
  </button>
)

// Speaker, with two waves when the sound is on and an x when it is not.
export const SoundIcon = ({ on }) => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 6.5h3l4-3.5v12l-4-3.5h-3z" />
    {on ? <path d="M12 6.5a3.5 3.5 0 0 1 0 5M14.2 4.3a6.6 6.6 0 0 1 0 9.4" /> : <path d="M12.2 6.8l4 4.4M16.2 6.8l-4 4.4" />}
  </svg>
)

/**
 * The book's chrome: a running head (name · current chapter · contents) and a page counter.
 * Every item sits on a small pill, like the corner readouts: blend modes went grey or vanished over the
 * bright worlds. Dark over the 3D, cream over paper, so it never fights the page; the swap crossfades.
 */

export default function Book() {
  const [label, setLabel] = useState('Intro')
  const [night, setNight] = useState(store.night)
  const [bright, setBright] = useState(!!store.bright) // a bright 3D frame (Chapter Four's clouds, village): the stage publishes 'bright'
  const [filmUp, setFilmUp] = useState(false) // Chapter Three's dark film has reached the header (its seam title before that is on paper)
  const [credits, setCredits] = useState(false) // the colophon's text is passing under the header
  const [audible, setAudible] = useState(sound.on)
  // The page opens on the landing, with its own actions (landing/Landing.jsx): the chrome waits until it has gone to black.
  const [landing, setLanding] = useState(true)
  const OFF = landing ? 'invisible opacity-0' : ''
  useEffect(() => sound.subscribe(setAudible), [])
  const page = useRef(null)
  const dialog = useRef(null)
  const [busy, setBusy] = useState(null) // the Contents entry whose 3D world is being prepared
  const run = useRef(0)
  // Paper: a paper chapter covers the screen (store.night), or Chapter Three's paper-coloured world is up.
  // Not the landing ('Intro' with the stage stopped): it has gone to black by the time the chrome shows.
  const sheet = (!night && label !== 'Intro') || ['Projects', 'More projects', 'Lab', 'Tools', 'My setup'].includes(label) // a paper page in the DOM (ChapterTwo.jsx's lobby is a paper sheet over a live stage)
  const paper = sheet || (label === 'Work' && !filmUp)
  // index.css "Chrome": a tone (dark over the 3D, paper on paper; both opaque), a flat readout for what only tells, gloss for what can be pressed.
  const PILL = `readout px-2 whitespace-nowrap md:px-3 ${paper ? 'tone-paper' : 'tone-night'}` // px-2 on phones: the four pills fit 390 px on one line
  const TAP = `gloss inline-flex items-center min-h-11 px-2 whitespace-nowrap md:px-3 ${paper ? 'tone-paper' : 'tone-night'}` // 44 px tap target

  useEffect(() => {
    const fn = (key, value) =>
      key === 'chapterLabel' ? setLabel(value)
      : key === 'night' ? setNight(value)
      : key === 'bright' ? setBright(!!value)
      : key === 'three' ? setFilmUp(value > 0.095) // 'top bottom' → 'bottom bottom' over 1000svh: its top is at the pills
      : undefined
    store.listeners.add(fn)
    let raf, land = true
    const tick = () => {
      if (land !== (store.landing ?? 0) < 0.97) setLanding((land = !land)) // once the landing has faded out (landing.css .ld-veil)
      const max = document.documentElement.scrollHeight - innerHeight
      const n = 1 + Math.round((scrollY / Math.max(1, max)) * 95)
      if (page.current && page.current.dataset.n !== String(n)) {
        page.current.dataset.n = n
        page.current.textContent = `p. ${String(n).padStart(2, '0')} / 96`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    // The folio steps aside for the colophon, so it never sits on its text.
    const io = new IntersectionObserver(([e]) => page.current?.classList.toggle('invisible', e.isIntersecting))
    const colophon = document.querySelector('footer[aria-label="Colophon"]')
    if (colophon) io.observe(colophon)
    // Once the colophon is under the header (the top eighth of the screen), the header's band goes solid.
    const ioTop = new IntersectionObserver(([e]) => setCredits(e.isIntersecting), { rootMargin: '0px 0px -88% 0px' })
    if (colophon) ioTop.observe(colophon)
    // Ctrl/Cmd+K or "/" opens the Contents (and closes it again).
    const onKey = e => {
      const k = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k'
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input, textarea, select, [contenteditable]')
      if (!k && !slash) return
      e.preventDefault()
      dialog.current.open ? dialog.current.close() : dialog.current.showModal()
    }
    addEventListener('keydown', onKey)
    // A world still being prepared for a jump gives way when the Contents closes.
    const d = dialog.current, onClose = () => (run.current++, setBusy(null))
    d.addEventListener('close', onClose)
    return () => {
      removeEventListener('keydown', onKey)
      d.removeEventListener('close', onClose)
      io.disconnect()
      ioTop.disconnect()
      store.listeners.delete(fn)
      cancelAnimationFrame(raf)
    }
  }, [])

  // Instant: a smooth scroll would sweep through every 3D world on the way.
  const pick = async (t, name, chapter = name) => {
    const me = ++run.current
    setBusy(t.worlds ? name : null)
    if (t.worlds) {
      await warmed(t.worlds)
      if (me !== run.current) return // the Contents was closed, or another entry picked, meanwhile
      setBusy(null)
    }
    closeContents()
    turnPage(chapter, () => t.go.chapter ? goTo(t.go, 'instant') : goToId(t.go.id, 'instant'))
  }

  return (
    <>
      {/* Over the night worlds, the screen's lit top rail fades out under the header band. Not over a bright frame: there it reads as a smear. */}
      <div aria-hidden="true" className={`pointer-events-none fixed inset-x-0 top-0 z-[49] h-[104px] bg-gradient-to-b from-[rgb(3_5_11/0.9)] via-[rgb(3_5_11/0.55)] to-transparent transition-opacity duration-200 md:h-[120px] ${paper || landing || bright ? 'opacity-0' : 'opacity-100'}`} />
      {/* On a paper page, its text fades into paper before it reaches the pills, so nothing reads half-hidden between them. */}
      <div aria-hidden="true" className={`pointer-events-none fixed inset-x-0 top-0 z-[49] h-[88px] bg-gradient-to-b from-paper from-65% to-transparent transition-opacity duration-200 min-[380px]:h-[104px] md:h-[120px] ${paper && label !== 'Projects' && !landing ? 'opacity-100' : 'opacity-0'}`} />
      {/* Over the colophon, the same in night: its lines fade out before the buttons instead of showing between them. */}
      <div aria-hidden="true" className={`pointer-events-none fixed inset-x-0 top-0 z-[49] h-[88px] bg-gradient-to-b from-night from-65% to-transparent transition-opacity duration-200 min-[380px]:h-[104px] md:h-[120px] ${credits && !paper ? 'opacity-100' : 'opacity-0'}`} />
      <header data-gallery={label === 'Projects' || undefined} className={`pointer-events-none fixed inset-x-0 top-0 z-50 flex items-start justify-between p-3 transition-[opacity,visibility] duration-300 min-[380px]:p-5 md:p-7 ${OFF}`}>
        <a href="#landing" className={`kicker pointer-events-auto ${TAP}`}>Tejas Govind</a>
        <p className={`kicker hidden min-h-11 items-center md:inline-flex ${PILL}`}>{label}</p>
        {/* Under 380px the four 12px pills need the tighter gutter and gap to fit. */}
        <div className="flex items-start gap-1 min-[380px]:gap-2 md:gap-3">
          <button type="button" aria-pressed={audible} aria-label="Sound" onClick={() => sound.toggle()} className={`kicker pointer-events-auto min-w-11 justify-center gap-2 ${TAP}`}>
            <SoundIcon on={audible} />
            {/* On a phone the icon alone says it. */}
            <span className="hidden md:inline" aria-hidden="true">Sound {audible ? 'on' : 'off'}</span>
          </button>
          {/* Desktop only: a phone's header has room for four pills, and its Contents carries the résumé. */}
          <a href={RESUME} target="_blank" rel="noreferrer" className={`kicker pointer-events-auto max-lg:hidden ${TAP}`}>
            Résumé
          </a>
          <a href={`mailto:${CONTACT.email}`} className={`kicker pointer-events-auto ${TAP}`}>
            Email
          </a>
          <button type="button" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K /" onClick={openContents} className={`kicker pointer-events-auto gap-2 ${TAP}`}>
            Contents
            {/* The shortcut, where there is a keyboard and room for it. */}
            <kbd className="keycap hidden lg:inline" aria-hidden="true">{SHORTCUT}</kbd>
          </button>
        </div>
      </header>
      <p ref={page} data-folio className={`kicker pointer-events-none fixed right-5 bottom-5 z-50 py-1 tabular-nums md:right-7 md:bottom-7 ${PILL} ${landing ? 'opacity-0' : ''}`} aria-hidden="true">
        p. 01 / 96
      </p>

      <dialog
        ref={dialog}
        id="contents"
        aria-labelledby="contents-title"
        data-lenis-prevent
        onKeyDown={ownKeys}
        onClick={e => e.target === dialog.current && dialog.current.close()}
        className="paper tone-paper m-auto max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-[var(--r-panel)] p-0 shadow-[0_0_0_1px_rgb(23_20_15/0.2),0_30px_80px_rgb(0_0_0/0.45)] backdrop:bg-black/55"
      >
        <div className="p-6 md:p-10">
          <div className="flex items-center justify-between">
            <h2 id="contents-title" className="font-display text-3xl tracking-[-0.01em]">Contents</h2>
            <button type="button" autoFocus onClick={() => dialog.current?.close()} className="kicker gloss inline-flex min-h-11 items-center gap-2 px-3">
              Close <kbd className="keycap hidden lg:inline" aria-hidden="true">Esc</kbd>
            </button>
          </div>
          <div className="dither-strip mt-4" aria-hidden="true" />
          <ol className="mt-4">
            {CONTENTS.map((c, n) => (
              <li key={c.title} className="dots-top py-1">
                {/* Under 480px the subtitle stacks under the title instead of squeezing the leader to a stub. */}
                <button type="button" aria-busy={busy === c.title} onClick={() => pick(c, c.title)} className="dither-hover group flex min-h-11 w-full flex-wrap items-baseline gap-x-4 py-2 text-left min-[480px]:flex-nowrap">
                  <span className="kicker w-8 opacity-70">{String(n + 1).padStart(2, '0')}</span>
                  <span className="font-display text-xl whitespace-nowrap group-hover:text-stamp">{c.title}</span>
                  <span className="mx-2 hidden flex-1 border-b border-dotted border-ink/30 min-[480px]:block" aria-hidden="true" />
                  <span className="block basis-full pl-12 font-serif text-sm opacity-75 min-[480px]:basis-auto min-[480px]:pl-0">{busy === c.title ? 'Loading…' : c.sub}</span>
                </button>
                {busy === c.title && <span className="dither-load" aria-hidden="true" />}
                {c.items && (
                  <ul className={`mb-2 ml-12 font-serif text-[15px] leading-snug ${c.stack ? '' : 'flex flex-wrap gap-x-4'}`}>
                    {c.items.map(t => (
                      <li key={t.label}>
                        <button type="button" aria-busy={busy === t.label} onClick={() => pick(t, t.label, c.title)} className="inline-flex min-h-11 items-center text-left underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
                          {t.label}{busy === t.label && ' · loading…'}
                        </button>
                      </li>
                    ))}
                    {c.links?.map(p => (
                      <li key={p.title}>
                        <a href={p.href} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
                          {p.title} ↗
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          <p className="sr-only" aria-live="polite">{busy ? `Loading ${busy}…` : ''}</p>
          <div className="dots-top pt-5">
            <p className="kicker opacity-70">Write to me</p>
            <a href={`mailto:${CONTACT.email}`} className="gloss mt-3 flex min-h-11 w-full items-center justify-center px-4 py-2 font-display text-[clamp(14px,4.6vw,18px)] whitespace-nowrap min-[480px]:text-2xl">
              {CONTACT.email}
            </a>
            <ul className="kicker mt-2 flex flex-wrap gap-x-4">
              {CONTACT.links.map(l => (
                <li key={l.label}>
                  <a href={l.href} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">
                    {l.label} ↗
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <p className="dots-top mt-3 pt-5 font-serif opacity-80">
            Also available: <a href="/os/" className="underline underline-offset-4 hover:opacity-70">the 2023 edition, as a desktop OS →</a>
          </p>
        </div>
      </dialog>
    </>
  )
}
