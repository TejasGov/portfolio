import { useEffect, useRef } from 'react'
import { store } from '../lib/store'
import { holdAt } from '../lib/scroll'
import { createAura } from './aura'
import { createRise, titleOpacity } from './project-rise'
import './turn.css'

// The reader may arrive by a direct link, the Contents or the landing's
// shortcuts. Only explicit page picks need to cut to a new scroll position.
let navigate
export function turnPage(name, commit, origin) {
  if (navigate) navigate(name, commit, origin)
  else commit()
}

const chapters = ['Work', 'Intro', 'About', 'Projects', 'More projects', 'Lab', 'Tools', 'My setup', 'Games', 'Movies', 'Contact']

// On the adjoining screens, fly the real camera to the end of Landing.
// The final part of the flight traverses the same sky dissolve as a wheel.
function skyPassage(name) {
  if (name !== 'Work' && name !== 'Intro') return
  const landing = document.querySelector('#landing:not(.is-plain)')
  const stop = document.querySelector('.work-stop')
  if (!landing || !stop || !CSS.supports('(animation-timeline: view()) and (animation-range: contain 0% contain 100%)')) return
  const rect = stop.getBoundingClientRect()
  const top = scrollY + rect.top
  const up = name === 'Intro'
  if (up ? rect.top > 2 || rect.bottom < innerHeight - 2 : rect.top < 2) return
  // Either end of the pinned shot looks identical. Skip its empty travel.
  const from = up ? top : scrollY
  const to = up ? 0 : top
  const horizon = Math.max(Math.min(from, to), top - (rect.height - innerHeight))
  const split = up ? .44 : from >= horizon ? 0 : .56
  if (up || from < 2) landing.setAttribute('data-sky-flight', '')
  return { landing, from, to, horizon, split, width: innerWidth }
}

export default function PageTurn() {
  const root = useRef(null)
  const title = useRef(null)
  useEffect(() => {
    const canvas = root.current
    const wordmark = title.current
    const motion = matchMedia('(prefers-reduced-motion: no-preference)')
    let renderer, hill, frame, animation
    const stop = () => {
      cancelAnimationFrame(frame)
      animation?.sky?.landing.removeAttribute('data-sky-flight')
      canvas.hidden = true
      wordmark.style.opacity = '0'
      animation = null
    }
    function paint(a) {
      if (a.name === 'Projects') {
        hill.paint(a.progress, true)
        wordmark.style.opacity = titleOpacity(a.progress, true)
      } else {
        renderer.paint('jump', a.name, a.progress, a.phase + 2.08 * a.progress, a.reverse, a.origin)
      }
    }

    // Keep a complete frame between the two sweeps, even if a cold 3D
    // chapter takes a long time to initialise or the tab was backgrounded.
    function tick(now) {
      const a = animation
      // Slow briefly through a long frame instead of skipping the whole wave.
      const dt = Math.min(48, Math.max(0, now - a.last))
      a.last = now
      if (a.sky) {
        const { from, to, horizon, split } = a.sky
        const p = Math.min(1, a.progress + dt / a.duration)
        const y = p < split
          ? from + (horizon - from) * p / split
          : horizon + (to - horizon) * (p - split) / (1 - split)
        holdAt(y)
        if (p === 1) {
          stop()
          a.commit()
          return
        }
        a.progress = p
        frame = requestAnimationFrame(tick)
        return
      }
      const waiting = a.until > now && a.section !== store.drawnSection
      if (waiting) {
        // A fully opaque canvas already holds the last frame. Leave the CPU
        // free to finish the requested scene.
        frame = requestAnimationFrame(tick)
        return
      }
      a.until = 0
      let p = a.progress + dt / a.duration
      if (a.commit && p >= 0.45) {
        p = 0.46
        if (a.section && !('nogl' in document.documentElement.dataset)) {
          store.drawnSection = null
          a.until = now + 1250
        }
        const commit = a.commit
        a.commit = null
        commit()
        if (a !== animation) return
      }
      if (p >= 1) return stop()
      a.progress = p
      paint(a)
      frame = requestAnimationFrame(tick)
    }
    navigate = (name, commit, origin) => {
      if (name === 'Projects') dispatchEvent(new Event('novel:projects'))
      stop()
      if (!motion.matches || document.hidden) return commit()
      const sky = skyPassage(name)
      if (sky) {
        animation = { sky, commit, duration: sky.split ? 1900 : 850, progress: 0, last: performance.now() }
        tick(animation.last)
        return
      }
      const projects = name === 'Projects'
      canvas.classList.toggle('pixel-rise', projects)
      if (projects) {
        hill ??= createRise(canvas)
        if (!hill) return commit()
        hill.resize(innerWidth, innerHeight, origin?.x)
      } else {
        if (!renderer) renderer = createAura(canvas)
        else renderer.resize()
        if (!renderer) return commit()
      }
      animation = {
        name, commit, origin, duration: projects ? 1560 : name === 'Work' ? 780 : origin ? 1140 : name === 'Tools' ? 800 : 980,
        reverse: scrollY > 0 && chapters.indexOf(name) < chapters.indexOf(store.chapterLabel ?? 'Intro'),
        section: name === 'Contact' ? 'epilogue' : null,
        last: performance.now(), progress: 0, phase: 0.47 * chapters.indexOf(name),
      }
      // Start loading during the closing sweep. Still wait for a frame drawn
      // after the actual scroll before uncovering the destination.
      if (animation.section && !('nogl' in document.documentElement.dataset)) {
        dispatchEvent(new CustomEvent('novel:warm', { detail: { worlds: [] } }))
      }
      canvas.hidden = false
      tick(animation.last)
    }

    // Only intentional jumps need a screen cover. Ordinary scroll follows each
    // chapter's own light, ink or paper, with no global timer running over it.
    const resize = () => {
      const a = animation
      if (!a) return
      if (a.sky) {
        // Collapsing mobile browser bars leave the svh flight intact.
        if (a.sky.width === innerWidth) return
        stop()
        a.commit()
        return
      }
      if (a.name === 'Projects') hill.resize(innerWidth, innerHeight, a.origin?.x)
      else renderer.resize()
      paint(a)
    }
    const interrupt = () => {
      if (animation) stop()
    }
    const takeControl = () => { if (animation?.sky) stop() }
    const disable = () => {
      if (motion.matches && !document.hidden) return
      const commit = animation?.commit
      stop()
      commit?.()
    }
    // Retain native fragment navigation and history for the two long links.
    const follow = e => {
      const anchor = e.target.closest?.('a[href="#epilogue"], a[href="#landing"]')
      if (!anchor || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !motion.matches) return
      e.preventDefault()
      turnPage(anchor.hash === '#landing' ? 'Intro' : 'Contact', () => {
        if (location.hash !== anchor.hash) location.hash = anchor.hash
        else document.getElementById(anchor.hash.slice(1))?.scrollIntoView({ behavior: 'instant' })
      })
    }
    addEventListener('resize', resize)
    addEventListener('click', follow)
    addEventListener('keydown', interrupt, true)
    addEventListener('pointerdown', interrupt, true)
    addEventListener('wheel', takeControl, { capture: true, passive: true })
    motion.addEventListener('change', disable)
    document.addEventListener('visibilitychange', disable)
    return () => {
      navigate = null
      stop()
      removeEventListener('resize', resize)
      removeEventListener('click', follow)
      removeEventListener('keydown', interrupt, true)
      removeEventListener('pointerdown', interrupt, true)
      removeEventListener('wheel', takeControl, true)
      motion.removeEventListener('change', disable)
      document.removeEventListener('visibilitychange', disable)
    }
  }, [])

  return <>
    <canvas className="page-turn" hidden aria-hidden="true" ref={root} />
    <div className="project-wordmark jump-wordmark" aria-hidden="true" ref={title}><small>03</small>Projects</div>
  </>
}
