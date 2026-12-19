import { useEffect, useRef, useState } from 'react'
import { useProgress, usePaper, useRunningHead } from '../lib/chapters'
import { ScrollTrigger } from '../lib/scroll'
import { sound } from '../lib/sound'
import { CONTACT, RESUME, ROLES } from '../content'
import { CONTENTS, goTo, goToId, openContents, ownKeys, SHORTCUT, SoundIcon, warmed } from '../Book'
import { turnPage } from '../scroll/PageTurn'
import { startOpening } from '../scroll/opening'
import './landing.css'

/*
 * The landing: the first thing on the page, before Work. A stone circle under the Milky Way, the bust in
 * points over its pool, the name standing on the floor (the 3D: landing/scene.js, which runs once this has mounted).
 * It covers the screen for its whole length, so the 3D stage behind stops drawing meanwhile (usePaper), and the book's
 * own header waits until it has gone (Book.jsx, store.landing). The sky carries into the Work chapter.
 * Without WebGL (or if the scene fails) the name and the actions stand on their own over the dark.
 */
const DAIWA = ROLES.find(r => r.org === 'Daiwa Capital Markets America')
const COA = ROLES.find(r => r.org === 'COA')

export default function Landing() {
  const ref = useRef(null)
  useProgress(ref, 'landing')
  useRunningHead(ref, 'Intro', { start: -1, end: 'bottom 112%' })
  usePaper(ref)
  const [audible, setAudible] = useState(sound.on)
  useEffect(() => sound.subscribe(setAudible), [])
  const [failed, setFailed] = useState(() => 'nogl' in document.documentElement.dataset)
  const opening = useRef(null)
  const scene = useRef(null)
  const request = useRef(0)
  const [waiting,setWaiting] = useState(null)
  function cancelRequest() {
    request.current++
    setWaiting(null)
  }
  // A cold Games or Movies scene can take a moment. Scrolling away or
  // choosing Contents in the meantime cancels that pending navigation.
  useEffect(() => {
    if (!waiting) return
    const dialog = document.getElementById('contents')
    const opened = new MutationObserver(cancelRequest)
    opened.observe(dialog, { attributes: true, attributeFilter: ['open'] })
    window.addEventListener('scroll', cancelRequest, {once:true})
    return () => {
      opened.disconnect()
      window.removeEventListener('scroll',cancelRequest)
    }
  }, [waiting])
  async function enter({title, go, worlds}) {
    const id = ++request.current
    const origin = scene.current?.portals?.origin(title)
    setWaiting(worlds ? title : null)
    if (worlds) {
      await warmed(worlds)
      if (id !== request.current) return
      setWaiting(null)
    }
    turnPage(title, () => go.chapter ? goTo(go, 'instant') : goToId(go.id, 'instant'), origin)
  }
  useEffect(() => startOpening(opening.current), [])
  useEffect(() => {
    if ('nogl' in document.documentElement.dataset) return
    import('./scene').then(async m => {
      await m.done
      scene.current = m
    }).catch(() => setFailed(true))
  }, [])
  // The plain landing is one screen tall, not 420svh (landing.css .is-plain): every trigger below it is measured again.
  useEffect(() => {
    if (!failed) return
    const raf = requestAnimationFrame(() => ScrollTrigger.refresh())
    return () => cancelAnimationFrame(raf)
  }, [failed])

  return (
    <section ref={ref} id="landing" aria-label="Title" className={failed ? 'is-plain' : ''}>
      <div className="ld-stage">
        <canvas id="gl" aria-hidden="true" />
        <nav className="ld-nav kicker" aria-label="Primary" onKeyDown={ownKeys}>
          <span className="ld-now">Portfolio</span>
          <div className="ld-links">
            <a className="keep" href={RESUME} target="_blank" rel="noreferrer">Résumé ↗</a>
            <a className="keep" href={`mailto:${CONTACT.email}`}>Email ↗</a>
            <button type="button" className="keep" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K /" onClick={openContents}>Contents<kbd className="ml-2 hidden font-mono opacity-55 lg:inline" aria-hidden="true">{SHORTCUT}</kbd></button>
            <button type="button" className="keep" id="landing-motion" aria-label="Pause motion">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M4 3h2v10H4zm6 0h2v10h-2z" />
                <path d="M4 2.5 13 8l-9 5.5z" />
              </svg>
            </button>
            <button type="button" className="keep" aria-pressed={audible} aria-label="Sound" onClick={() => sound.toggle()}>
              <SoundIcon on={audible} />
            </button>
          </div>
        </nav>
        <div className="ld-sheet" id="sheet" style={{ opacity: 0 }}>
          <h1 className="sr-only">Tejas Govind</h1>
        </div>
        <p className="ld-bill kicker" id="foot-bill" style={{ opacity: failed ? 1 : 0 }}>
          <b>{DAIWA.role} · <span>{DAIWA.org}</span></b>
          {COA.role}, {COA.org} · Computer Science, class of 2027<br />University at Buffalo
        </p>
        {failed && <p className="ld-plain-name" aria-hidden="true">Tejas <b>Govind</b></p>}
        <nav id="portals" aria-label="Explore sections" onKeyDown={ownKeys}>
          {CONTENTS.map((item, i) => (
            <button key={item.title} type="button" data-door={item.title}
              data-projects={item.title === 'Projects' ? '' : undefined}
              aria-busy={waiting===item.title} onClick={()=>enter(item)}>
              <span aria-hidden="true">{String(i+1).padStart(2,'0')}</span>
              {item.title}
            </button>
          ))}
        </nav>
        <span className="ld-scroll kicker" aria-hidden="true">Scroll ↓</span>
        {/* The threshold: hold to enter (it also goes in by itself after a few seconds; Space or Enter works too). */}
        <button className="ld-enter" id="enter" type="button">
          <span className="ld-intro" aria-hidden="true">
            <strong>Tejas Govind</strong>
            I taught a webcam to play cricket.
          </span>
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <circle className="track" cx="32" cy="32" r="27" />
            <circle className="arc" cx="32" cy="32" r="27" pathLength="1" />
            <circle className="dot" cx="32" cy="32" r="2.4" />
          </svg>
          <span className="kicker">Hold to enter</span>
          <span className="ld-choice">or choose a portal</span>
        </button>
        {/* The loader: the real load, counted, a trilithon in dots built from the ground up as it comes in. */}
        <div className={`ld-loader${failed ? ' done' : ''}`} id="loader" aria-hidden="true">
          <canvas ref={opening} />
          <svg className="ld-glyph" viewBox="0 0 120 96">
            <defs>
              <clipPath id="ld-rise"><rect className="rise" x="0" y="0" width="120" height="96" /></clipPath>
            </defs>
            <g clipPath="url(#ld-rise)">
              <path d="M22 92V34h20v58M42 34l8-6v58l-8 6M22 34l8-6h20M78 92V34h20v58M98 34l8-6v58l-8 6M78 34l8-6h20M14 34V20h86v14H14M100 20l8-6v14l-8 6M14 20l8-6h86" />
            </g>
          </svg>
          <span className="ld-label kicker">Tejas Govind · Loading</span>
          <span className="ld-line"><i /></span>
          <span className="ld-pct" id="pct">0</span>
        </div>
      </div>
    </section>
  )
}
