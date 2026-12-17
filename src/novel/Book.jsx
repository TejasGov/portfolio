import { useEffect, useRef, useState } from 'react'
import { store } from './lib/store'
import { sound } from './lib/sound'
import { turnPage } from './scroll/PageTurn'
import { reducedMotion } from './lib/scroll'
import { UNIT } from './cinema/movies'
import { ALSO_BUILT, CONTACT, JOURNEY, LAB, MORE_PROJECTS, PROJECTS, RESUME } from './content'
import { landAt, landRole } from './film/journey'
import './book.css'

/*
 * Shared destinations for the Contents and the stone portals. Every section in the site's order, with
 * each project and each role (newest first, Daiwa first) under it. `go` is { chapter, project | k } for goTo or
 * { id } for goToId; `worlds` are the 3D worlds prepared before the jump lands in them (warmed, below).
 */
// Only the roles the film shows (film/journey.js ROLES_AT leaves out the ones still ahead); p: the role's own place in the film.
const ROLES = [...JOURNEY].reverse().flatMap((s, r) => [...s.roles].reverse().filter(x => !x.future).map(x => ({ label: `${x.role} · ${x.org} · ${x.period}`, go: { chapter: 'three', k: JOURNEY.length - 1 - r, p: landRole(x) } })))
export const CONTENTS = [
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
  if (!el) return
  const experiment = el.matches('#lab li') ? el.querySelector('details') : null
  if (experiment) experiment.open = true
  // Jump past the pinned entrance so every poster is already a usable link.
  const posters = id === 'also' && el.querySelector('.lobby-m1')
  if (posters && getComputedStyle(posters.firstElementChild).position === 'sticky') {
    const top = posters.getBoundingClientRect().top + scrollY
    scrollTo({ top: top + (posters.offsetHeight - innerHeight) * .85, behavior })
  } else {
    el.scrollIntoView({ behavior })
  }
  land(experiment?.querySelector('summary') ?? el)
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

// The running head adapts to paper, the film and the bright outdoor scenes.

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
  const dialog = useRef(null)
  const [busy, setBusy] = useState(null) // the Contents entry whose 3D world is being prepared
  const run = useRef(0)
  const [expanded, setExpanded] = useState(null)
  const sheet = (!night && label !== 'Intro') || ['About', 'Projects', 'More projects', 'Lab', 'Tools', 'My setup'].includes(label)
  const paper = sheet || (label === 'Work' && !filmUp)
  const surface = !paper ? (bright ? 'bright' : 'night') : label === 'About' || label === 'Work' ? 'paper' : 'gallery'

  useEffect(() => {
    const fn = (key, value) =>
      key === 'landing' ? setLanding(value < .97)
      : key === 'chapterLabel' ? setLabel(value)
      : key === 'night' ? setNight(value)
      : key === 'bright' ? setBright(!!value)
      : key === 'three' ? setFilmUp(value > 0.095) // 'top bottom' → 'bottom bottom' over 1000svh: its top is at the pills
      : undefined
    store.listeners.add(fn)
    setLanding((store.landing ?? 0) < .97)
    const colophon = document.querySelector('footer[aria-label="Colophon"]')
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
    const d = dialog.current, onClose = () => {
      run.current++
      setBusy(null)
      setExpanded(null)
      d.scrollTop = 0
    }
    d.addEventListener('close', onClose)
    return () => {
      removeEventListener('keydown', onKey)
      d.removeEventListener('close', onClose)
      ioTop.disconnect()
      store.listeners.delete(fn)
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
      <header className={`running-head ${OFF}`} data-surface={surface} data-gallery={label === 'Projects' || undefined} data-credits={credits || undefined}>
        <a href="#landing" className="book-name">Tejas Govind</a>
        <p className="readout">{label}</p>
        <div className="book-actions">
          <button type="button" aria-pressed={audible} aria-label="Sound" title={audible ? 'Mute sound' : 'Enable sound'} onClick={() => sound.toggle()}>
            <SoundIcon on={audible} />
          </button>
          <a href={RESUME} target="_blank" rel="noreferrer">Résumé ↗</a>
          <a href={`mailto:${CONTACT.email}`}>Email</a>
          <button type="button" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K /" onClick={openContents}>
            Contents <kbd aria-hidden="true">{SHORTCUT}</kbd>
          </button>
        </div>
      </header>
      <dialog ref={dialog} id="contents" aria-labelledby="contents-title" data-lenis-prevent
        onKeyDown={ownKeys} onClick={e => e.target === dialog.current && dialog.current.close()}>
        <div className="contents-page">
          <div className="contents-top">
            <h2 id="contents-title">Contents</h2>
            <button type="button" autoFocus onClick={() => dialog.current.close()}>Close <kbd aria-hidden="true">Esc</kbd></button>
          </div>
          <ol>
            {CONTENTS.map((c, n) => {
              const open = expanded === c.title
              return (
                <li key={c.title}>
                  <button type="button" aria-current={c.title === label ? 'location' : undefined}
                    aria-busy={busy === c.title} onClick={() => pick(c, c.title)}>
                    <span className="contents-number">{String(n + 1).padStart(2, '0')}</span>
                    <span>{c.title}</span>
                    <span className="contents-note">{busy === c.title ? 'Loading…' : c.sub}</span>
                  </button>
                  {c.items && <>
                    <button type="button" aria-label={`${c.title} links`} aria-expanded={open}
                      aria-controls={'links-' + n} onClick={() => setExpanded(open ? null : c.title)}>
                      <span aria-hidden="true">{open ? '−' : '+'}</span>
                    </button>
                    <ul id={'links-' + n} hidden={!open} className={c.stack ? 'roles' : ''}>
                      {c.items.map(t => (
                        <li key={t.label}>
                          <button type="button" aria-busy={busy === t.label} onClick={() => pick(t, t.label, c.title)}>
                            {t.label}{busy === t.label && ' · loading…'}
                          </button>
                        </li>
                      ))}
                      {c.links?.map(p => (
                        <li key={p.title}>
                          <a href={p.href} target="_blank" rel="noreferrer">{p.title} ↗</a>
                        </li>
                      ))}
                    </ul>
                  </>}
                </li>
              )
            })}
          </ol>
          <p className="sr-only" aria-live="polite">{busy ? `Loading ${busy}…` : ''}</p>
          <div className="contents-links">
            <a href={`mailto:${CONTACT.email}`}>{CONTACT.email} ↗</a>
            {CONTACT.links.map(l => <a key={l.label} href={l.href} target="_blank" rel="noreferrer">{l.label} ↗</a>)}
            <a href="/os/">2023 edition →</a>
          </div>
        </div>
      </dialog>
    </>
  )
}
