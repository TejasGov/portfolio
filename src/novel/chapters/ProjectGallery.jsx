import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, X } from 'lucide-react'
import { technologies } from '@/data/technologies'
import { ownKeys } from '../Book'
import { PROJECTS, CONTACT } from '../content'
import { usePaper, useProgress, useRunningHead } from '../lib/chapters'
import { reducedMotion } from '../lib/scroll'
import { createGrid } from './project-grid'
import { drawAccent, drawWave } from './sunset'
import './projects.css'

function Accent({ tone }) {
  const canvas = useRef(null)
  useLayoutEffect(() => drawAccent(canvas.current, tone), [tone])
  return <canvas ref={canvas} className={tone ? undefined : 'tg-trail'} aria-hidden="true" />
}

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
    </article>
  )
}

function Landscape({ target, close }) {
  const scene = useRef(null)
  const canvas = useRef(null)
  const sheet = useRef(null)
  const draw = useRef(null)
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
      draw.current = createGrid(el, canvas.current, sheet.current)
      draw.current(
        progress.current,
        PROJECTS.findIndex((p) => p.id === el.dataset.project),
      )
    })
    const prepare = () => {
      resize.observe(el)
      near.disconnect()
    }
    const near = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) prepare()
      },
      { rootMargin: '90% 0px' },
    )
    near.observe(el)
    window.addEventListener('novel:projects', prepare)
    return () => {
      near.disconnect()
      resize.disconnect()
      window.removeEventListener('novel:projects', prepare)
    }
  }, [])

  // Only swap the article behind a fully closed landscape. If another
  // request arrives mid-flight, reverse from the last painted position.
  useLayoutEffect(() => {
    const paint = (t) => {
      progress.current = t
      draw.current?.(t, index)
    }
    if (reducedMotion()) {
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
      const elapsed = Math.max(0, now - start)
      const t = opening ? Math.min(1, from + elapsed / 1480) : Math.max(0, from - elapsed / 1140)
      paint(t)
      if (opening && t === 1) setReady(true)
      else if (!opening && t === 0) {
        if (target) timer = setTimeout(() => setCurrent(target), 150)
        else setCurrent(null)
      } else frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [current, target, index])

  const opened = ready && current === target
  return (
    <div className="tg-scene" ref={scene} data-project={current?.id}>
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

export default function ProjectGallery() {
  const chapter = useRef(null)
  const gallery = useRef(null)
  const wave = useRef(null)
  const [target, select] = useState(null)
  useProgress(chapter, 'work')
  useProgress(chapter, 'workIn', { start: 'top bottom', end: 'top top' })
  usePaper(chapter)
  useRunningHead(chapter, 'Projects')

  useLayoutEffect(() => {
    const el = gallery.current
    const onJump = (e) => select(PROJECTS.find((p) => p.id === e.detail) ?? null)
    const resize = new ResizeObserver(() => drawWave(wave.current))
    resize.observe(wave.current)
    el.addEventListener('novel:select-project', onJump)
    return () => {
      resize.disconnect()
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
      <div className="project-wave" aria-hidden="true">
        <canvas ref={wave} />
        <div>
          <small>02</small>Projects
        </div>
      </div>
      <div id="two" tabIndex={-1} ref={gallery} onKeyDown={onKey}>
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
                    onClick={() => select(target === p ? null : p)}
                  >
                    <span className="tg-id">0{i + 1}</span>
                    <span className="tg-name">{p.title}</span>
                    <Accent tone={p.tone} />
                    <ArrowRight aria-hidden="true" strokeWidth={1.5} />
                  </button>
                ))}
              </nav>
              <Accent />
            </div>
            <Landscape target={target} close={close} />
          </div>
        </div>
      </div>
    </section>
  )
}
