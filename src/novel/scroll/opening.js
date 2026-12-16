import { createAura } from './aura'

// Reuse the actual load signal. The reveal never holds up the first render,
// and the original CSS fade still works without a drawing context.
export function startOpening(canvas) {
  const loader = canvas.parentElement
  const motion = matchMedia('(prefers-reduced-motion: no-preference)')
  if (!motion.matches || loader.classList.contains('done') || new URLSearchParams(location.search).has('instant')) return
  const renderer = createAura(canvas)
  if (!renderer) return
  const start = performance.now()
  let released, frame
  function draw(now) {
    const elapsed = Math.min(4.7, (now - start) / 1000)
    const p = released === undefined ? 0 : Math.max(0, (now - released) / 940)
    if (p >= 1) return finish()
    renderer.paint('opening', 'Intro', p, 3.9 + elapsed * 0.83 + p * 1.17)
    if (released !== undefined || elapsed < 4.7) frame = requestAnimationFrame(draw)
  }
  function resize() {
    renderer.resize()
    cancelAnimationFrame(frame)
    draw(performance.now())
  }
  const observer = new MutationObserver(() => {
    if (!loader.classList.contains('done')) return
    released = performance.now()
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(draw)
  })
  function finish() {
    observer.disconnect()
    cancelAnimationFrame(frame)
    motion.removeEventListener('change', finish)
    removeEventListener('resize', resize)
    if (loader.classList.contains('done')) loader.hidden = true
    delete loader.dataset.aura
    canvas.width = canvas.height = 1
  }
  observer.observe(loader, { attributes: true, attributeFilter: ['class'] })
  motion.addEventListener('change', finish)
  addEventListener('resize', resize)
  draw(start)
  loader.dataset.aura = ''
  return finish
}
