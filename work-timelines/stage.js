import { reel } from '../src/novel/film/engine'

// One loom and a single shared reel for all four places. The active city
// keeps its weather and camera clock when moving between roles there.
export function createStage(root, places, onLoomReady) {
  const host = root.querySelector('.loom')
  const pins = [...root.querySelectorAll('.pin')]
  const panorama = pins.length === 0
  const track = root.querySelector('.track')
  const stop = root.closest('.work-passage')?.querySelector('.work-stop')
  let progress = 0
  const city = root.querySelector('.city')
  const canvas = city.querySelector('canvas')
  const poster = city.querySelector('img')
  let loom, film, anchor, branch = -1, hover = -1, still = false, visible = false, disposed = false
  let frame, finish, last, age = 0, slow = 0, first = true, failed = false
  const visibleNow = () => visible && !document.hidden
  const capable = typeof WebGL2RenderingContext !== 'undefined'
  const compact = matchMedia('(max-width:760px)').matches
  const fit = (cam, aspect) => aspect >= 1.6 ? cam : {
    ...cam, fov: 360 / Math.PI * Math.atan(Math.tan(cam.fov * Math.PI / 360) * (1.6 / aspect) ** .41),
  }
  function paint(now) {
    frame = 0
    if (!visibleNow() || branch < 0 || !film || failed) return
    try {
      if (!film.ready(branch)) {
        frame = requestAnimationFrame(paint)
        return
      }
      const dt = last ? Math.min(.07, (now - last) / 1000) : 0
      last = now
      if (!still) age += dt
      const place = places[branch]
      const [from, to] = place.t
      const progress = Math.min(1, age / (place.id === 'nyc' ? 16 : 24))
      const t = from + progress * (to - from)
      // The New York camera cranes up from Broadway. Keep history short
      // during the climb so the buildings don't trail across one another.
      const moving = place.id === 'nyc' && t > 10 && t < 18
      film.frame(branch, t, first ? 1 : moving ? .87 : .31, { clock: 8 + age, cam: fit })
      first = false
      canvas.classList.add('live')
      slow = dt > .032 ? slow + 1 : 0
      if (slow > 35 && film.scale > .54) {
        film.setScale(Math.max(.54, film.scale * .82))
        slow = 0
      }
      if (!still) frame = requestAnimationFrame(paint)
    } catch (error) {
      failed = true
      canvas.classList.remove('live')
      console.warn('Using the city still', error)
    }
  }
  function prepare(index) {
    if (!capable || failed || index < 0) return
    try {
      if (!film) {
        film = reel(canvas, places.map(p => p.scene))
        if (compact) film.setScale(.77)
      }
      film.ready(index)
    } catch (error) {
      failed = true
      console.warn('Using the city still', error)
    }
  }
  function sync() {
    if (disposed) return
    cancelAnimationFrame(frame)
    last = 0
    if (!visibleNow()) return loom?.stop()
    if (branch < 0) {
      if (host && !loom) scheduleLoom()
      if (still) {
        loom?.stop()
        loom?.still()
      } else loom?.start()
    } else {
      if (still) loom?.stop()
      // A shared link can select a role before the first visibility check.
      // Wait for this mount to reach the screen before claiming its canvas.
      prepare(branch)
      frame = requestAnimationFrame(paint)
    }
  }
  // Start the Three.js chunk after the menu has become usable. A direct
  // city link doesn't need the loom until the reader goes back to the map.
  let requested = false, settle
  // Fetch the code on approach. The poster is the first rendered frame
  // of the same shot. Keep it through the dissolve so linking the second
  // WebGL scene never blocks the camera while it is still moving.
  function scheduleLoom() {
    if (requested || !visibleNow() || branch >= 0) return
    if (!stop || !capable) return mountLoom()
    clearTimeout(settle)
    settle = setTimeout(() => {
      if (!disposed && visibleNow() && !root.inert && branch < 0) mountLoom()
    }, 110)
  }
  async function mountLoom() {
    if (requested) return
    requested = true
    if (!capable) {
      onLoomReady?.(false)
      return
    }
    let pending
    try {
      const { LoomEngine } = await import('./loom')
      if (disposed || branch >= 0 || !visibleNow()) {
        requested = false
        return
      }
      pending = new LoomEngine(host, pins, {
        track,
        quality: compact ? 'low' : 'medium',
        settings: panorama ? {
          flow: 1.04, spin: 1.5, ghosts: .48, aberration: .003, grain: .013, chaos: 1.1,
          exposure: .94, streak: .36, bloomStrength: .26, bloomRadius: .91, bloomThreshold: .96,
          coreIntensity: .74, rays: .39,
          threadIntensity: compact ? 1.34 : 1.1, threadWidth: .79, sparkIntensity: 2,
        } : {
          flow: .65, spin: .56, ghosts: .23, aberration: .005, grain: .022, chaos: .83,
          exposure: .81, streak: .24, bloomStrength: .15, coreIntensity: .75, rays: .31,
        },
      })
      await pending.prepare()
      if (disposed) return pending.dispose()
      loom = pending
      if (panorama) loom.weave(progress)
      loom.select(hover, anchor)
      if (!still) loom.still()
      host.classList.add('ready')
      sync()
    } catch (error) {
      pending?.dispose()
      loom = null
      console.warn('Using the static timeline', error)
      host.replaceChildren()
    }
    if (!disposed) onLoomReady?.(!!loom)
  }
  const resize = () => { if (still && branch >= 0) sync() }
  const watch = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible && stop && capable && !requested) import('./loom').catch(() => {})
    sync()
  })
  watch.observe(stop || root)
  if (stop) window.addEventListener('scroll', scheduleLoom, {passive:true})
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('resize', resize)

  return {
    weave(value) {
      if (progress === value) return
      progress = value
      loom?.weave(value)
      if (still && branch < 0 && visibleNow()) loom?.still()
    },
    show(index, paused) {
      const previous = branch
      still = paused
      branch = index
      if (index !== previous) {
        clearTimeout(finish)
        age = 0
        first = true
        slow = 0
        if (index >= 0) {
          const place = places[index]
          poster.src = '/work-film/' + place.posters[0][1] + '.jpg'
          canvas.classList.remove('live')
          if (panorama) loom?.stop()
          else if (previous < 0 && !still) {
            loom?.select(index)
            loom?.enter(true)
            finish = setTimeout(() => loom?.stop(), 1150)
          }
        } else {
          loom?.enter(false)
          loom?.select(hover, anchor)
        }
      }
      sync()
    },
    highlight(index, pin) {
      hover = index
      anchor = pin
      if (branch < 0) {
        loom?.select(index, pin)
        if (still && visibleNow()) loom?.still()
        prepare(index)
      }
    },
    dispose() {
      disposed = true
      clearTimeout(finish)
      clearTimeout(settle)
      cancelAnimationFrame(frame)
      watch.disconnect()
      if (stop) window.removeEventListener('scroll', scheduleLoom)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('resize', resize)
      loom?.dispose()
      film?.gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
