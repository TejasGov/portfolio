import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Pause, Play, X } from 'lucide-react'
import { technologies } from '@/data/technologies'
import { ownKeys } from '../Book'
import { PROJECTS, CONTACT } from '../content'
import { usePaper, useProgress, useRunningHead } from '../lib/chapters'
import { reducedMotion, ScrollTrigger } from '../lib/scroll'
import { createGrid } from './project-grid'
import { drawAccent } from './sunset'
import { createRise, titleOpacity } from '../scroll/project-rise'
import './projects.css'

function Accent({ tone }) {
  const canvas = useRef(null)
  useLayoutEffect(() => drawAccent(canvas.current, tone), [tone])
  return <canvas ref={canvas} aria-hidden="true" />
}

// Reuse the study's renderer without loading its demo, slider or CSS on the landing page.
const Horizon = lazy(() => import('../../../stepped-morph/components/ui/terracotta-cinnabar-horizon')
  .then(({ TerracottaHorizon }) => ({ default: TerracottaHorizon })))

function Detail({ project, close }) {
  const [rules, setRules] = useState(false)
  const { id, title, image, focus, line, link, linkLabel, github, tech } = project
  return (
    <article className="tg-detail" id={'p-' + id} aria-labelledby="project-name">
      <div className="tg-picture">
        <img
          className="tg-photo"
          src={image}
          alt={title + ' preview'}
          style={{ objectPosition: 'center ' + focus + '%' }}
        />
      </div>
      <div className="tg-copy">
        <div className="tg-line">
          <h3 id="project-name">{title}</h3>
          <button className="tg-close" type="button" onClick={close} aria-label="Close project">
            <X size={23} strokeWidth={1.6} />
          </button>
        </div>
        <p className="tg-sentence" aria-live="polite">
          {rules
            ? 'Show one to six fingers to score that many runs. If the bowler picks the same number, you’re out.'
            : line}
        </p>
        <ul className="tg-tools" aria-label="Tech stack">
          {tech.split(', ').map((name) => {
            const icon = technologies[name]
            return (
              <li key={name}>
                {icon && <img src={icon.src} alt="" />}
                {icon?.label ?? name}
              </li>
            )
          })}
        </ul>
        <div className="tg-actions">
          {link && (
            <a href={link} target="_blank" rel="noreferrer">
              {linkLabel}
              <ArrowUpRight size={17} />
            </a>
          )}
          {github && (
            <a href={github} target="_blank" rel="noreferrer">
              GitHub
              <ArrowUpRight size={17} />
            </a>
          )}
          {id === 'smash-cricket' && (
            <>
              <button type="button" aria-pressed={rules} onClick={() => setRules(!rules)}>
                {rules ? 'Overview' : 'How to play'}
              </button>
              <a href={'mailto:' + CONTACT.email + '?subject=' + encodeURIComponent(title)}>
                Email me
                <ArrowUpRight size={17} />
              </a>
            </>
          )}
        </div>
      </div>
    </article>
  )
}

// Keep preview motion separate from selection. The shader and its silhouette
// share one clock, while a project stays open until explicitly dismissed.
function Artwork({ art, grid, variant, warmed, visible, paused, reduced }) {
  const [pose, setPose] = useState({ from: 0, to: 0, progress: 1 })
  const progress = useRef(1)
  const settled = pose.progress === 1

  useEffect(() => {
    if (!visible || paused || reduced || !settled) return
    const next = variant ?? (pose.to + 1) % PROJECTS.length
    if (next === pose.to) return
    const timer = setTimeout(() => {
      progress.current = 0
      setPose({ from: pose.to, to: next, progress: 0 })
    }, variant == null ? 4200 : 130)
    return () => clearTimeout(timer)
  }, [visible, paused, reduced, variant, settled, pose.to])

  useEffect(() => {
    if (!visible || paused || reduced || settled) return
    const start = performance.now() - progress.current * 1100
    let frame
    const tick = now => {
      const t = Math.max(0, Math.min(1, (now - start) / 1100))
      progress.current = t
      setPose(p => ({ ...p, progress: t }))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [visible, paused, reduced, settled])

  useLayoutEffect(() => {
    grid.current?.morph(pose.from, pose.to, pose.progress)
  }, [grid, pose])

  const t = pose.progress
  return (
    <div className="tg-art" ref={art} aria-hidden="true"
      onPointerMove={e => {
        if (reduced || paused || e.pointerType === 'touch') return
        const box = e.currentTarget.getBoundingClientRect()
        grid.current?.lift((e.clientX - box.left) / box.width)
      }}
      onPointerLeave={() => grid.current?.lift(-1)}
    >
      {warmed && (
        <Suspense fallback={null}>
          <Horizon from={pose.from} to={pose.to} progress={t * t * (3 - 2 * t)}
            visible={visible} paused={paused} reduced={reduced} />
        </Suspense>
      )}
    </div>
  )
}

function Landscape({ target, close, preview, paused, reduced }) {
  const scene = useRef(null)
  const canvas = useRef(null)
  const sheet = useRef(null)
  const art = useRef(null)
  const grid = useRef(null)
  const [warmed, setWarmed] = useState(false)
  const [visible, setVisible] = useState(false)
  const progress = useRef(0)
  const [current, setCurrent] = useState(null)
  const [ready, setReady] = useState(false)
  const index = PROJECTS.indexOf(current)

  // The chapter sits well below the 3D intro. Prepare its pixels only when
  // approaching on scroll or when a direct jump starts covering the page.
  useLayoutEffect(() => {
    const el = scene.current
    const resize = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return
      grid.current = createGrid(el, canvas.current, sheet.current, art.current, grid.current?.pose)
      grid.current.reveal(
        progress.current,
        PROJECTS.findIndex((p) => p.id === el.dataset.project),
      )
    })
    const prepare = () => {
      setWarmed(true)
      resize.observe(el)
      near.disconnect()
    }
    const near = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) prepare()
      },
      { rootMargin: '90% 0px' },
    )
    const onscreen = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    onscreen.observe(el)
    near.observe(el)
    window.addEventListener('novel:projects', prepare)
    return () => {
      near.disconnect()
      resize.disconnect()
      onscreen.disconnect()
      window.removeEventListener('novel:projects', prepare)
    }
  }, [])

  // Only swap the article behind a fully closed landscape. If another
  // request arrives mid-flight, reverse from the last painted position.
  useLayoutEffect(() => {
    const paint = (t) => {
      progress.current = t
      grid.current?.reveal(t, index)
    }
    if (reduced) {
      setCurrent(target)
      paint(target ? 1 : 0)
      setReady(!!target)
      return
    }
    const opening = target === current
    if (!current) {
      setCurrent(target)
      return
    }
    setReady(false)
    const from = progress.current
    const start = performance.now()
    let frame, timer
    function step(now) {
      const elapsed = Math.max(0, now - start) / 1480
      const t = opening ? Math.min(1, from + elapsed) : Math.max(0, from - elapsed)
      paint(t)
      if (opening && t === 1) setReady(true)
      else if (!opening && t === 0) {
        if (target) timer = setTimeout(() => setCurrent(target), 90)
        else setCurrent(null)
      } else frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [current, target, index, reduced])

  const opened = ready && current === target
  return (
    <div className="tg-scene" ref={scene} data-project={current?.id}>
      <Artwork art={art} grid={grid} variant={current ? index : preview} warmed={warmed}
        visible={visible} paused={paused} reduced={reduced} />
      <canvas ref={canvas} className="tg-print" aria-hidden="true" />
      <div id="tg-sheet" ref={sheet} inert={opened ? undefined : ''} aria-hidden={!opened}>
        {current && <Detail key={current.id} project={current} close={close} />}
      </div>
      <p className="sr-only" role="status">
        {opened && current && current.title + ' details open'}
      </p>
    </div>
  )
}

function ProjectWave() {
  const track = useRef(null)
  useLayoutEffect(() => {
    const el = track.current
    const stage = el.firstElementChild
    const canvas = stage.querySelector('canvas')
    const title = stage.querySelector('.project-wordmark')
    const rise = createRise(canvas)
    if (!rise) return
    const paint = ({ progress }) => {
      rise.paint(progress)
      title.style.opacity = titleOpacity(progress)
      el.toggleAttribute('data-cover', progress > 0 && progress < .88)
    }
    const resize = trigger => {
      rise.resize(stage.clientWidth, stage.clientHeight)
      paint(trigger)
    }
    // A restored scroll position can fire onUpdate during construction.
    rise.resize(stage.clientWidth, stage.clientHeight)
    const trigger = ScrollTrigger.create({
      trigger: el, start: 'top top', end: 'bottom bottom',
      onUpdate: paint, onRefresh: resize,
    })
    paint(trigger)
    const observer = new ResizeObserver(() => resize(trigger))
    observer.observe(stage)
    return () => {
      observer.disconnect()
      trigger.kill()
    }
  }, [])
  return (
    <div className="project-wave" ref={track} aria-hidden="true">
      <div className="project-stage">
        <canvas className="pixel-rise" />
        <div className="project-wordmark"><small>02</small>Projects</div>
      </div>
    </div>
  )
}

export default function ProjectGallery() {
  const chapter = useRef(null)
  const gallery = useRef(null)
  const [target, select] = useState(null)
  const [preview, setPreview] = useState(null)
  const [paused, setPaused] = useState(false)
  const [reduced, setReduced] = useState(reducedMotion)
  useProgress(chapter, 'work')
  useProgress(chapter, 'workIn', { start: 'top bottom', end: 'top top' })
  usePaper(chapter)
  useRunningHead(chapter, 'Projects')

  useLayoutEffect(() => {
    const el = gallery.current
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const onMotion = () => setReduced(motion.matches)
    motion.addEventListener('change', onMotion)
    // Direct links may resolve before React has inserted the chapter.
    const frame = location.hash === '#two' ? requestAnimationFrame(() => el.scrollIntoView({ behavior: 'instant' })) : 0
    const onJump = (e) => select(PROJECTS.find((p) => p.id === e.detail) ?? null)
    el.addEventListener('novel:select-project', onJump)
    return () => {
      cancelAnimationFrame(frame)
      motion.removeEventListener('change', onMotion)
      el.removeEventListener('novel:select-project', onJump)
    }
  }, [])

  function close() {
    if (target) document.getElementById('choose-' + target.id)?.focus({ preventScroll: true })
    select(null)
  }
  function onKey(e) {
    ownKeys(e)
    if (e.key === 'Escape') close()
    if (!e.target.closest('nav') || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    const delta = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1
    const buttons = [...gallery.current.querySelectorAll('nav button')]
    buttons[(buttons.indexOf(e.target) + buttons.length + delta) % buttons.length].focus()
  }

  return (
    <section className="project-chapter" ref={chapter} aria-labelledby="project-title">
      {!reduced && <>
        <div className="project-lead paper-grain" aria-hidden="true" />
        <ProjectWave />
      </>}
      <div id="two" tabIndex={-1} ref={gallery} onKeyDown={onKey}
        onFocus={e => {
          if (e.currentTarget.previousElementSibling?.hasAttribute('data-cover')) {
            e.currentTarget.scrollIntoView({ behavior: 'instant' })
          }
        }}>
        <div className="tg-gallery">
          <div className="tg-spread">
            <div className="tg-index">
              <h2 id="project-title">
                Projects<sup>02</sup>
              </h2>
              <nav aria-label="Featured projects">
                {PROJECTS.map((p, i) => (
                  <button
                    key={p.id}
                    id={'choose-' + p.id}
                    type="button"
                    aria-pressed={target === p}
                    aria-controls="tg-sheet"
                    onMouseEnter={() => setPreview(i)}
                    onMouseLeave={() => setPreview(null)}
                    onFocus={e => { if (e.target.matches(':focus-visible')) setPreview(i) }}
                    onBlur={() => setPreview(null)}
                    onClick={() => select(target === p ? null : p)}
                  >
                    <span className="tg-id">0{i + 1}</span>
                    <span className="tg-name">{p.title}</span>
                    <Accent tone={p.tone} />
                    <ArrowRight aria-hidden="true" strokeWidth={1.5} />
                  </button>
                ))}
              </nav>
              {!reduced && (
                <button type="button" className="tg-motion" onClick={() => setPaused(p => !p)}>
                  {paused ? <Play size={12} fill="currentColor" /> : <Pause size={12} fill="currentColor" />}
                  {paused ? 'Resume motion' : 'Pause motion'}
                </button>
              )}
            </div>
            <Landscape target={target} close={close} preview={preview} paused={paused} reduced={reduced} />
          </div>
        </div>
      </div>
    </section>
  )
}
