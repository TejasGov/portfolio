import { useEffect, useRef } from 'react'
import { store } from '../lib/store'
import { createPixelSweep } from '../cinema/sweep'

/**
 * The end of the prologue: the projector's light floods the frame blue-white (centred on the lens), then
 * breaks into paper pixels that become Chapter One. Both are driven by scroll, so they run in reverse too.
 */
export default function Takeover() {
  const flood = useRef(null)
  const px = useRef(null)
  const grain = useRef(null)

  useEffect(() => {
    const sweep = createPixelSweep(px.current)
    let raf, lastF, lastS, lastX, lastY
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const { flood: amount = 0, sweep: progress = 0 } = store.takeover ?? {}
      // Once a paper chapter covers the screen the overlay has done its job.
      const f = store.night ? amount : 0, s = store.night ? progress : 0
      sweep.draw(s)
      const x = store.lens?.[0] ?? 50, y = store.lens?.[1] ?? 45
      if (lastF === f && lastS === s && (!f || (lastX === x && lastY === y))) return
      lastF = f
      lastS = s
      lastX = x
      lastY = y
      const el = flood.current
      el.style.opacity = f.toFixed(3)
      if (f > 0) {
        const r = 10 + 160 * f
        el.style.background = `radial-gradient(circle at ${x}% ${y}%, #ffffff 0, #dce9ff ${r * 0.18}vmax, rgb(120 170 255 / ${0.95 * f}) ${r * 0.55}vmax, rgb(36 86 230 / ${0.9 * f}) ${r * 0.85}vmax, rgb(20 50 160 / 0) ${r}vmax)`
      }
      grain.current.style.opacity = s.toFixed(3)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      sweep.dispose()
    }
  }, [])

  return (
    <>
      <div ref={flood} className="pointer-events-none fixed inset-0 z-[2] opacity-0" aria-hidden="true" />
      <canvas ref={px} className="pointer-events-none fixed inset-0 z-[3] [image-rendering:pixelated]" aria-hidden="true" />
      <div ref={grain} className="paper-grain pointer-events-none fixed inset-0 z-[3] opacity-0" aria-hidden="true" />
    </>
  )
}
