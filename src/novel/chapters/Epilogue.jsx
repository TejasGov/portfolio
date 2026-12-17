import { useEffect, useLayoutEffect, useRef } from 'react'
import { ScrollTrigger } from '../lib/scroll'
import { store } from '../lib/store'
import { useBeats } from '../lib/Beats'
import { useProgress, useRunningHead } from '../lib/chapters'
import { CONTACT } from '../content'
import credits from '../credits.json'
import './contact.css'

/*
 * Epilogue: the projector dims and the house lights come up over the hall (a second Blender bake,
 * crossfaded in cinema/world.js). Contact details, then the colophon with every credit.
 */
// On one progress, epiIn (0..1) then 1 + epilogue (1..2): the card comes up during the arrival, just after
// the screen lights its end card (timeline.js), and holds until the colophon covers it.
const BEATS = [{ at: [0.4, 2.6], edge: [0.03, 0.03], kind: 'contact' }]
// ?? 0: before epiIn is first reported, an unset key gives Beats NaN, which leaves the card focusable
const epiAll = () => store.set('epiAll', store.epilogue > 0 ? 1 + store.epilogue : (store.epiIn ?? 0))
const ext = { target: '_blank', rel: 'noreferrer' }
function ProfileLinks() {
  return (
    <ul className="profile-links">
      {CONTACT.links.map(l => (
        <li key={l.label}><a href={l.href} {...ext}>{l.label} <span aria-hidden="true">↗</span></a></li>
      ))}
    </ul>
  )
}

export default function Epilogue() {
  const ref = useRef(null)
  const whole = useRef(null) // the section and the colophon: the running head holds to the last line
  useProgress(ref, 'epilogue')
  useProgress(ref, 'epiIn', { start: 'top bottom', end: 'top top' })
  useRunningHead(whole, 'Contact', { start: 'top bottom' })
  useEffect(() => {
    epiAll()
    const on = key => (key === 'epilogue' || key === 'epiIn') && epiAll()
    store.listeners.add(on)
    return () => store.listeners.delete(on)
  }, [])
  const bind = useBeats('epiAll', BEATS)
  const stage = useRef(null)
  const colophon = useRef(null)
  // As the colophon rises, the card wipes away from its lower edge, a little ahead of the colophon covering
  // it: its button goes first, its address last, as the colophon's own contact row comes into view, so
  // there is always one way to write on screen and never two buttons. A wipe, not a fade: a half-clear
  // card would show the screen's title through it.
  const card = useRef(null)
  useLayoutEffect(() => {
    const st = ScrollTrigger.create({
      trigger: colophon.current,
      start: 'top bottom',
      end: 'top 88%',
      onUpdate: self => {
        const cut = self.progress * (stage.current.offsetHeight - card.current.offsetTop)
        stage.current.style.clipPath = cut ? `inset(-100px -100px ${cut.toFixed(1)}px -100px)` : ''
      },
    })
    return () => st.kill()
  }, [])

  return (
    <div ref={whole}>
      <section ref={ref} id="epilogue" aria-labelledby="epilogue-title" className="relative" style={{ height: '130svh' }}>
        {/* Fixed, not sticky: the card stays put from the arrival on; the colophon (z-10, opaque) rises over it. */}
        <div ref={stage} className="pointer-events-none fixed inset-0 z-[5] grid px-6 md:px-[6vw]">
          <div ref={el => { bind(0)(el); card.current = el }} className="contact-card beat-sharp pointer-events-auto self-end justify-self-center opacity-0">
            <h2 id="epilogue-title">Get in touch</h2>
            <a className="contact-email" href={`mailto:${CONTACT.email}`}>{CONTACT.email} <span aria-hidden="true">↗</span></a>
            <ProfileLinks />
          </div>
        </div>
      </section>

      {/* Its last pixel row a hair short of opaque: a canvas the browser sees as wholly covered is culled, and showing it again on the way back up stalled ~200 ms. */}
      <footer ref={colophon} className="relative z-10 px-6 pt-[6svh] pb-[16svh] md:px-[6vw]" style={{ background: 'linear-gradient(var(--night) calc(100% - 1px), color-mix(in srgb, var(--night) 99.6%, transparent) 0)' }} aria-label="Colophon">
        <div className="footer-links mx-auto max-w-5xl">
          <a href={`mailto:${CONTACT.email}`}>Email me ↗</a>
          <ProfileLinks />
        </div>
        <div className="mx-auto max-w-5xl">
          <h2 className="font-display text-3xl tracking-[-0.01em]">Colophon</h2>
          <div className="production-notes">
            <p>I built this site with React, Vite, Three.js, GSAP and Tailwind CSS. The typefaces are Archivo, Newsreader and Geist Mono.
              The project gallery combines a live shader with a pixel grid. The four places in Work render in WebGL, and the desk is drawn in SVG.</p>
            <p>The cinema was modelled and lit in Blender. The beam, haze and dust render live in WebGL.
              The browser synthesizes the projector sound. The cinema and the coast use textures from Poly Haven (CC0).</p>
            <p>Meshy generated the projector, recliners, traveller and some of his movements, the buildings, cars and palms on the coast,
              and the suits, Kong and the T. rex in the cinema. The T. rex was rigged by hand in Blender.</p>
            <p>The photos in the scrapbook come from Wikimedia Commons. I cut them out, tore the edges and taped them into the book.
              The image credits below include the authors, edits and licences.</p>
          </div>
          {/* The licences are owed, not the last thing to read: folded away under the colophon. */}
          <details className="mt-8">
            <summary className="kicker inline-flex min-h-11 cursor-pointer items-center text-night-ink/70">Image credits ({credits.length})</summary>
            <ul className="mt-4 grid gap-x-10 gap-y-2 font-mono text-[11px] leading-relaxed text-night-ink/70 md:grid-cols-2">
              {credits.map(c => (
                <li key={c.file}>
                  <a href={c.page} {...ext} className="underline-offset-2 hover:text-night-ink hover:underline">
                    {c.title}
                  </a>
                  {' — '}
                  {c.author}, {c.license} ({c.edit})
                </li>
              ))}
            </ul>
          </details>
          <p className="mt-6 max-w-[62ch] font-serif text-base leading-relaxed text-night-ink/65">
            The scenes in Chapter Five are a fan tribute. The characters belong to their owners.
          </p>
          <p className="mt-6 font-serif text-base text-night-ink/65">
            <a href="/os/" className="underline underline-offset-4 hover:text-night-ink">Explore the 2023 desktop edition →</a>
          </p>
          <p className="kicker mt-12 text-night-ink/70">© {new Date().getFullYear()} Tejas Govind</p>
        </div>
      </footer>
    </div>
  )
}
