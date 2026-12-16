import { useEffect, useRef, useState } from 'react'
import { ScrollTrigger } from '../lib/scroll'
import { openContents } from '../Book'

/*
 * My setup: the old OS site's "My Tech" diagram, rebuilt as 3D figures you can turn and open up.
 * The figure is its own single-file page (public/my-setup/index.html, built by build.mjs from setup.figure.html),
 * shown here in an iframe: its engine takes over a whole document (globals, body, key handling), so a frame keeps it
 * and the site out of each other's way. It is same-origin, so this component can hand it our fonts and read its height.
 */
const SRC = '/my-setup/index.html'
const FACES = /Archivo Variable|Geist Mono Variable/

// Copy the site's @font-face rules for those two families into the figure's page: it ships no font files of its own.
function shareFonts(doc) {
  let css = ''
  const walk = rules => {
    for (const r of rules) {
      if (r instanceof CSSFontFaceRule) FACES.test(r.style.getPropertyValue('font-family')) && (css += r.cssText)
      else if (r.cssRules) walk(r.cssRules)
    }
  }
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules) } catch { /* a sheet we may not read */ }
  }
  if (css) doc.head.appendChild(Object.assign(doc.createElement('style'), { textContent: css }))
}

export default function Setup() {
  const box = useRef(null), frame = useRef(null), watch = useRef(null)
  const [near, setNear] = useState(false) // within a screen of the viewport: time to load the figure
  const [tall, setTall] = useState(null) // a phone: the frame is as tall as the figure's page
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setNear(true), io.disconnect()), { rootMargin: '100% 0px' })
    io.observe(box.current)
    return () => { io.disconnect(); watch.current?.disconnect() }
  }, [])
  // A phone's tray grows with the figure's page (an item's card opens): everything below moves, so the scroll triggers are measured again.
  useEffect(() => {
    if (tall == null) return
    const t = setTimeout(() => ScrollTrigger.refresh(), 150) // once the card has settled, not on every step of it
    return () => clearTimeout(t)
  }, [tall])

  const onLoad = () => {
    const f = frame.current, doc = f?.contentDocument
    if (!doc?.body) return
    setReady(true)
    shareFonts(doc)
    // Keys pressed inside the frame never reach the page: the Contents' shortcut (Book.jsx) is handed on.
    doc.addEventListener('keydown', e => {
      if (!(((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') || (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey))) return
      e.preventDefault()
      openContents()
    })
    // Narrow, the figure's page stacks its buttons, list and card under the drawing; nothing may be cut off.
    const fit = () => setTall(f.clientWidth <= 560 ? doc.body.offsetHeight : null)
    watch.current?.disconnect()
    watch.current = new ResizeObserver(fit)
    watch.current.observe(doc.body)
    watch.current.observe(f)
    fit()
  }

  return (
    <section id="setup" aria-labelledby="setup-title" className="mt-24 scroll-mt-[7.5rem] md:mt-32">
      <p className="kicker text-stamp">Hardware · on my desk</p>
      <h2 id="setup-title" className="display-title mt-3 block text-[clamp(1.9rem,3.6vw,3.2rem)] leading-[0.95] text-ink"><span>My</span> <span className="title-heavy">setup</span></h2>
      <p className="mt-4 max-w-[60ch] font-serif text-lg text-ink/80">What I build on. Drag to turn it. Pick anything to see what it is.</p>
      <div
        ref={box}
        aria-busy={!ready}
        className="tray-paper tone-paper mt-6 aspect-[3/4] w-full overflow-hidden p-2 min-[593px]:aspect-[4/3] md:mt-8 md:aspect-[16/10] md:max-h-[62svh]" // index.css "Chrome": a recessed tray; the figure's page is transparent over it
        style={tall ? { height: tall + 16, aspectRatio: 'auto' } : undefined} // + the tray's own padding (p-2)
      >
        {near && (
          <iframe
            ref={frame}
            src={SRC}
            onLoad={onLoad}
            loading="lazy"
            title="My setup in 3D: my computer and everyday equipment. Drag to turn it; pick an item to read what it is."
            className="relative block h-full w-full border-0"
          />
        )}
        {/* Until the figure's page has loaded. */}
        {!ready && <span className="dither-load absolute inset-x-6 top-1/2" aria-hidden="true" />}
      </div>
    </section>
  )
}
