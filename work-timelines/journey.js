// A gesture chooses the destination. Only this clock advances the shot,
// including the labels, so wheel momentum can't accelerate or restart it.
const duration = 3600
export function createJourney(root, initial, render, chapter) {
  let position = initial, target = initial
  let frame = 0, last = 0, velocity = 0
  let paused = false
  let ready
  const events = new AbortController()
  const passive = { passive: true, signal: events.signal }

  function stop() {
    cancelAnimationFrame(frame)
    frame = last = velocity = 0
  }
  function jump(to) {
    stop()
    target = position = to
    render(to)
  }
  function tick(now) {
    const dt = Math.min(64, Math.max(0, now - last))
    last = now
    // Decelerate briefly on a mid-flight reversal, preserving the current frame.
    velocity += ((target ? 1 : -1) - velocity) * (1 - Math.exp(-dt / 55))
    position = Math.max(0, Math.min(1, position + dt * velocity / duration))
    render(position)
    if (position === target) stop()
    else frame = requestAnimationFrame(tick)
  }
  function play(to) {
    if (chapter && target !== to) {
      // Both ends of the stop show the same full-screen frame. Land at
      // the appropriate edge so the next gesture can leave the chapter.
      const box = chapter.stop.current.getBoundingClientRect()
      const travel = Math.max(0, box.height - root.offsetHeight)
      chapter.holdAt(scrollY + box.top + travel * to)
    }
    target = to
    if (paused || ready === false) return jump(to)
    // During first load remember just the latest direction. The first
    // rendered frame will start the full shot, even on a slow connection.
    if (!ready || frame || target === position) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }
  function setReady(available) {
    ready = available
    if (position !== target) play(target)
  }
  function setPaused(value) {
    paused = value
    if (paused) stop()
    else if (position !== target) play(target)
  }

  const blocked = () => root.inert || !!document.querySelector('dialog[open]')
  function handles(to) {
    if (blocked()) return false
    if (!chapter) return true
    const box = chapter.stop.current.getBoundingClientRect()
    if (box.top > 3 || box.bottom < root.offsetHeight - 3) return false
    return !!frame || target !== to || position !== target
  }
  if (chapter) {
    // Scrollbar drags, flings and Contents jumps can pass the whole stop.
    // On the way back the correct end of the shot should already be there.
    window.addEventListener('scroll', () => {
      if (document.querySelector('dialog[open]')) return
      const box = chapter.stop.current.getBoundingClientRect()
      // A direct return from the timeline should dissolve the visible
      // timeline into the sky before resetting the hidden scene.
      if (target === 1 && box.top > 0 && box.top < box.height - root.offsetHeight &&
        document.querySelector('#landing[data-sky-flight]')) return
      if (box.top > 10 && target !== 0 && !paused) jump(0)
      else if (box.bottom < root.offsetHeight - 10 && target !== 1) jump(1)
    }, { ...passive, signal: events.signal })
  }
  const capture = { capture: true, passive: false, signal: events.signal }
  function consume(e) {
    if (!chapter) return
    if (e.cancelable) e.preventDefault()
    e.stopPropagation()
  }
  let delta = 0, previous = 0
  window.addEventListener('wheel', e => {
    if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
    if (!handles(e.deltaY > 0 ? 1 : 0)) return
    consume(e)
    if (e.timeStamp - previous > 140 || delta * e.deltaY < 0) delta = 0
    previous = e.timeStamp
    delta += e.deltaY * (e.deltaMode === 0 ? 1 : 16)
    if (Math.abs(delta) < 8) return
    play(delta > 0 ? 1 : 0)
    delta = 0
  }, capture)

  let touch
  root.addEventListener('touchstart', e => {
    touch = !blocked() && e.touches.length === 1 ? e.touches[0] : null
  }, passive)
  root.addEventListener('touchmove', e => {
    if (!touch || e.touches.length !== 1 || blocked()) return
    const dx = touch.clientX - e.touches[0].clientX
    const dy = touch.clientY - e.touches[0].clientY
    if (touch.handled) return consume(e)
    if (Math.abs(dy) <= Math.abs(dx)*1.2 || !handles(dy > 0 ? 1 : 0)) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 6) touch = null
      return
    }
    consume(e)
    if (Math.abs(dy) < 24) return
    touch = { handled: true }
    play(dy > 0 ? 1 : 0)
  }, capture)

  window.addEventListener('keydown', e => {
    if (blocked() || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return
    if (chapter && (e.key === 'Home' || e.key === 'End')) return
    if (e.key === ' ' && e.target.closest('a,button')) return
    const down = e.key === ' ' ? !e.shiftKey : ['ArrowDown','PageDown'].includes(e.key)
    if (!handles(down ? 1 : 0)) return
    if (e.key === 'Home' || e.key === 'End') jump(Number(e.key === 'End'))
    else if (e.key === ' ') play(e.shiftKey ? 0 : 1)
    else if (e.key === 'ArrowDown' || e.key === 'PageDown') play(1)
    else if (e.key === 'ArrowUp' || e.key === 'PageUp') play(0)
    else return
    e.preventDefault()
  }, { signal: events.signal })

  render(initial)
  return {
    play, jump, setReady, setPaused,
    dispose() {
      stop()
      events.abort()
    },
  }
}
