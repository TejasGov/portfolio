import { useEffect, useRef } from 'react'
import { store } from '../lib/store'
import { createAura } from './aura'
import './turn.css'

// The reader may arrive by a direct link, the Contents or the landing's
// shortcuts. Only explicit page picks need to cut to a new scroll position.
let navigate
export function turnPage(name, commit, origin) {
  if (navigate) navigate(name, commit, origin)
  else commit()
}

const chapters = ['Intro', 'About', 'Projects', 'More projects', 'Lab', 'Tools', 'My setup', 'Work', 'Games', 'Movies', 'Contact']

export default function PageTurn() {
  const root = useRef(null)
  useEffect(() => {
    const canvas = root.current
    const motion = matchMedia('(prefers-reduced-motion: no-preference)')
    let renderer, frame, animation
    const stop = () => {
      cancelAnimationFrame(frame)
      canvas.hidden = true
      animation = null
    }

    // Keep a complete frame between the two sweeps, even if a cold 3D
    // chapter takes a long time to initialise or the tab was backgrounded.
    function tick(now) {
      const a = animation
      // Slow briefly through a long frame instead of skipping the whole wave.
      const dt = Math.min(48, Math.max(0, now - a.last))
      a.last = now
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
      renderer.paint('jump', a.name, p, a.phase + 2.08 * p, a.reverse, a.origin)
      frame = requestAnimationFrame(tick)
    }
    navigate = (name, commit, origin) => {
      if (name === 'Projects') dispatchEvent(new Event('novel:projects'))
      stop()
      if (!motion.matches || document.hidden) return commit()
      renderer ??= createAura(canvas)
      if (!renderer) return commit()
      animation = {
        name, commit, origin, duration: origin ? 1140 : name === 'Tools' ? 800 : 980,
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
      renderer?.resize()
      const a = animation
      if (a) renderer.paint('jump', a.name, a.progress, a.phase + 2.08 * a.progress, a.reverse, a.origin)
    }
    const interrupt = () => {
      if (animation) stop()
    }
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
    motion.addEventListener('change', disable)
    document.addEventListener('visibilitychange', disable)
    return () => {
      navigate = null
      stop()
      removeEventListener('resize', resize)
      removeEventListener('click', follow)
      removeEventListener('keydown', interrupt, true)
      removeEventListener('pointerdown', interrupt, true)
      motion.removeEventListener('change', disable)
      document.removeEventListener('visibilitychange', disable)
    }
  }, [])

  return <canvas className="page-turn" hidden aria-hidden="true" ref={root} />
}
