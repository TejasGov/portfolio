import { createAura } from '../scroll/aura'

// The projector hands off to the paper page. Unlike navigation, the front
// here follows the camera exactly in both directions, including on a pause.
export function createPixelSweep(canvas) {
  const motion = matchMedia('(prefers-reduced-motion: no-preference)')
  let renderer, previous
  function draw(value) {
    const p = motion.matches ? Math.min(1, value) : Number(value >= 0.5)
    if (previous === p) return
    previous = p
    canvas.style.visibility = p ? 'visible' : 'hidden'
    if (!p) return
    renderer ??= createAura(canvas)
    if (!renderer) {
      canvas.style.background = 'var(--paper)'
      canvas.style.opacity = p
      return
    }
    renderer.paint('paper', 'About', p, p * 2.5)
  }
  const resize = () => {
    renderer?.resize()
    previous = undefined
  }
  addEventListener('resize', resize)
  return { draw, dispose: () => removeEventListener('resize', resize) }
}
