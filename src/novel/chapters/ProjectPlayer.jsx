import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Github, ListMusic, Mail, Pause, Play, Shuffle, SkipBack, SkipForward, X } from 'lucide-react'
import { technologies } from '@/data/technologies'
import { ownKeys, projectPosition } from '../Book'
import { CONTACT, PROJECTS } from '../content'
import { usePaper, useProgress, useRunningHead } from '../lib/chapters'
import { reducedMotion, ScrollTrigger } from '../lib/scroll'
import { store } from '../lib/store'
import { Ribbon, Sleeve, useSleeves } from './ProjectArt'
import './project-player.css'

const count = PROJECTS.length
const wrap = i => (i + count) % count
const number = i => String(i).padStart(2, '0')
const accents = ['#ff5926', '#a866cf', '#93b840', '#f14521', '#199981']

function Stack({ project, expanded }) {
  return (
    <ul className="record-stack" aria-label="Tech stack">
      {project.tech.split(', ').map(name => {
        const tech = technologies[name]
        return (
          <li key={name} data-tech={tech?.label ?? name}>
            {tech && <img loading="lazy" width="22" height="22" src={tech.src} alt={expanded ? '' : tech.label} />}
            {(expanded || !tech) && (tech?.label ?? name)}
          </li>
        )
      })}
    </ul>
  )
}

function Links({ project, expanded }) {
  const { title, github, link, linkLabel } = project
  const links = []
  if (github) links.push([github, 'GitHub', Github])
  if (link) links.push([link, linkLabel, ArrowUpRight])
  if (!links.length) links.push(['mailto:' + CONTACT.email + '?subject=' + encodeURIComponent(title), 'Email me', Mail])
  return (
    <div className="record-links">
      {links.map(([url, label, Icon]) => (
        <a key={url} href={url} target="_blank" rel="noreferrer" title={label} aria-label={label + ' · ' + title}>
          <Icon size={21} />{expanded && label}
        </a>
      ))}
    </div>
  )
}

function ProjectDialog({ queue, index, choose, dismiss }) {
  const ref = useRef(null)
  const project = PROJECTS[index]
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const close = () => ref.current.close()
  return (
    <dialog ref={ref} data-lenis-prevent="" className="record-dialog" aria-labelledby="record-heading"
      onClose={e => { if (!e.currentTarget.open) dismiss() }} onKeyDown={ownKeys} onClick={e => e.target === ref.current && close()}>
      <div>
        <div className="record-heading">
          <h3 id="record-heading">{queue ? 'Project queue' : project.title}</h3>
          <button aria-label="Close" onClick={close}><X /></button>
        </div>
        {queue ? (
          <ol>
            {PROJECTS.map((p, i) => (
              <li key={p.id}>
                <button aria-current={i === index ? 'true' : undefined} onClick={() => { close(); choose(i) }}>
                  <small>{number(i + 1)}</small>
                  <span className="record-thumb" style={{ backgroundPosition: (i % 3 * 50) + '% ' + Math.floor(i / 3) * 100 + '%' }} />
                  <span>{p.title}<small>{p.category}</small></span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <>
            <img className="record-preview" src={project.image} alt={project.title + ' preview'} />
            <p>{project.line}</p>
            <Stack project={project} expanded />
            <Links project={project} expanded />
          </>
        )}
      </div>
    </dialog>
  )
}

export default function ProjectPlayer() {
  const ref = useRef(null)
  const swipe = useRef(null)
  const image = useSleeves(ref)
  const [index, setIndex] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [playing, setPlaying] = useState(false)
  const project = PROJECTS[index]
  useProgress(ref, 'work')
  useProgress(ref, 'workIn', { start: 'top bottom', end: 'top top' })
  usePaper(ref)
  useRunningHead(ref, 'Projects')

  // One source of truth for scrolling, Contents deep jumps and the player.
  useEffect(() => {
    const sync = key => {
      if (key === 'work') setIndex(Math.min(count - 1, Math.floor(store.work * count)))
    }
    sync('work')
    store.listeners.add(sync)
    return () => store.listeners.delete(sync)
  }, [])
  const seek = useCallback(i => {
    const el = ref.current
    const top = scrollY + el.getBoundingClientRect().top
    scrollTo({ top: top + (el.offsetHeight - innerHeight) * projectPosition(wrap(i)), behavior: 'instant' })
  }, [])
  // The chapters above this one also resize in viewport units. Keep the
  // selected sleeve in view across rotations and split-screen resizes.
  useEffect(() => {
    let width = innerWidth, height = ref.current.offsetHeight, restore = null
    const before = () => {
      const next = ref.current.offsetHeight
      if ((width !== innerWidth || height !== next) && store.work > 0 && store.work < 1) {
        restore = Math.floor(store.work * count)
      }
      width = innerWidth
      height = next
    }
    const after = () => {
      if (restore !== null) seek(restore)
      restore = null
    }
    ScrollTrigger.addEventListener('refreshInit', before)
    ScrollTrigger.addEventListener('refresh', after)
    return () => {
      ScrollTrigger.removeEventListener('refreshInit', before)
      ScrollTrigger.removeEventListener('refresh', after)
    }
  }, [seek])

  const choose = useCallback(i => {
    setPlaying(false)
    seek(i)
  }, [seek])
  const show = type => { setPlaying(false); setDialog(type) }

  useEffect(() => {
    const key = e => {
      if (store.chapterLabel !== 'Projects' || document.querySelector('dialog[open]') ||
        e.altKey || e.ctrlKey || e.metaKey || e.target.matches?.('input, textarea, select')) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        choose(index + (e.key === 'ArrowRight' ? 1 : -1))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [choose, index])

  // Playback is an opt-in project tour. Give manual scrolling priority.
  useEffect(() => {
    if (!playing) return
    const pause = () => setPlaying(false)
    const leave = key => {
      if (key === 'chapterLabel' && store.chapterLabel !== 'Projects') pause()
    }
    const timer = setTimeout(() => seek(index + 1), 8000)
    store.listeners.add(leave)
    document.addEventListener('visibilitychange', pause)
    window.addEventListener('wheel', pause, { passive: true })
    window.addEventListener('touchmove', pause, { passive: true })
    window.addEventListener('focusin', pause)
    return () => {
      clearTimeout(timer)
      store.listeners.delete(leave)
      document.removeEventListener('visibilitychange', pause)
      window.removeEventListener('wheel', pause)
      window.removeEventListener('touchmove', pause)
      window.removeEventListener('focusin', pause)
    }
  }, [playing, index, seek])

  const tilt = e => {
    if (e.pointerType !== 'mouse' || reducedMotion()) return
    const el = e.currentTarget
    el.style.setProperty('--mx', (e.clientX / innerWidth - 0.5) * 26 + 'px')
    el.style.setProperty('--my', (e.clientY / innerHeight - 0.5) * 40 + 'px')
  }
  const endSwipe = e => {
    const from = swipe.current
    swipe.current = null
    if (!from) return
    const x = e.changedTouches[0].clientX - from.clientX
    const y = e.changedTouches[0].clientY - from.clientY
    if (Math.abs(x) > Math.max(45, Math.abs(y) * 1.6)) choose(index + (x < 0 ? 1 : -1))
  }

  return (
    <section ref={ref} id="two" aria-label="Projects" tabIndex={-1} onKeyDown={ownKeys}>
      <div className="record-stage" data-playing={playing || undefined} style={{ '--accent': accents[index] }}
        onPointerMove={tilt} onTouchStart={e => { swipe.current = e.target.closest('input') ? null : e.touches[0] }}
        onTouchEnd={endSwipe}>
        {image && (
          <div className="record-rack">
            {[1, -1].map(side => <Ribbon key={side} {...{ image, index, side, choose }} />)}
          </div>
        )}
        <div className="record-player" id={'p-' + project.id}>
          <div className="record-art">
            <div className="record-disc" aria-hidden="true"><div /></div>
            <Sleeve image={image} index={index} open={() => show('details')} />
          </div>
          <div className="record-info">
            <div className="record-heading">
              <h2 aria-live={playing ? 'off' : 'polite'} aria-atomic="true">
                <button aria-haspopup="dialog" onClick={() => show('details')}>{project.title}</button>
              </h2>
              <Links project={project} />
            </div>
            <p className="record-line">{project.line}</p>
            <Stack project={project} />
            <div className="record-track">
              <span>{number(index + 1)}</span>
              <input type="range" min="0" max={count - 1} value={index} aria-label="Choose project"
                aria-valuetext={project.title + ', ' + (index + 1) + ' of ' + count}
                onChange={e => choose(Number(e.target.value))} style={{ '--position': 100 * index / (count - 1) + '%' }} />
              <span>{number(count)}</span>
            </div>
            <div className="record-controls">
              <button aria-label="Random project" title="Random project" onClick={() => choose(index + 1 + Math.floor(Math.random() * (count - 1)))}><Shuffle /></button>
              <button aria-label="Previous project" onClick={() => choose(index - 1)}><SkipBack fill="currentColor" /></button>
              <button className="record-play" aria-label={playing ? 'Pause project tour' : 'Play project tour'}
                title={playing ? 'Pause project tour' : 'Play project tour'} onClick={() => setPlaying(!playing)}>
                {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
              </button>
              <button aria-label="Next project" onClick={() => choose(index + 1)}><SkipForward fill="currentColor" /></button>
              <button aria-label="Project queue" aria-haspopup="dialog" title="Project queue" onClick={() => show('queue')}><ListMusic /></button>
            </div>
          </div>
        </div>
        {dialog && <ProjectDialog queue={dialog === 'queue'} {...{ index, choose }} dismiss={() => setDialog(null)} />}
      </div>
    </section>
  )
}
