import { useEffect, useRef } from 'react'
import { useBeats } from '../lib/Beats'
import { store } from '../lib/store'
import { useProgress, useRunningHead } from '../lib/chapters'
import { JOURNEY } from '../content'
import Assemble from '../lib/Assemble'
import { Jump, goTo } from '../Book'
import { PLACES, markup, mount } from '../film/journey'
import '../film/journey.css'

const TITLE = [['Places I ', false], ['worked', true]]

/*
 * Chapter Three: the journey, filmed. Four real places (Prayagraj, Buffalo, home, New York) on one pinned
 * WebGL canvas that the scroll drives (film/journey.js); between places the picture dips to black while the
 * odometer rolls the real distance. The 3D stage underneath stops drawing while this covers it (Stage.jsx).
 */
// One title for the Two to Three seam, on one progress that runs work 0..1 then 1 + three.
const SEAM = [{ at: [0.946, 1.05], edge: [0.01, 0.006] }] // whole from work 0.956, as the hall washes to paper
const seam23 = () => store.set('seam23', store.three > 0 ? 1 + store.three : store.work)
// The first stop of each filmed place, for jumps (Book.jsx goTo takes a JOURNEY index).
const FIRST_STOP = PLACES.map((_, k) => JOURNEY.findIndex(s => s.film === k))

export default function ChapterThree() {
  const ref = useRef(null)
  useProgress(ref, 'three', { start: 'top bottom', end: 'bottom bottom' })
  useRunningHead(ref, 'Chapter Three · Places I Worked', { start: 'top bottom', end: 'bottom bottom' })
  useEffect(() => {
    seam23()
    const on = key => (key === 'work' || key === 'three') && seam23()
    store.listeners.add(on)
    return () => store.listeners.delete(on)
  }, [])
  useEffect(() => {
    const s = ref.current
    s.querySelector('.wf-pin').innerHTML = markup()
    return mount(s, { onJump: k => goTo({ chapter: 'three', k: FIRST_STOP[k] }) })
  }, [])
  const bindSeam = useBeats('seam23', SEAM)

  return (
    <section ref={ref} id="three" aria-labelledby="three-title" className="wf wf-book">
      {/* Fixed, so the title never rides Two's sticky up or Three's in; it spans the seam alone. */}
      <div className="pointer-events-none fixed inset-0 z-[1] grid place-items-center px-6">
        <div ref={bindSeam(0)} className="max-w-[min(90vw,60rem)] text-ink opacity-0">
          <p className="poster text-stamp" style={{ '--s': 2.6 }}>Chapter Three</p>
          <Assemble as="h2" id="three-title" parts={TITLE} className="mt-4 block text-[clamp(2.5rem,6vw,5.8rem)] leading-[0.92]" />
          <p className="mt-5 max-w-[34ch] font-serif text-lg text-ink/85">Prayagraj, 2022 to New York, 2026.</p>
        </div>
      </div>
      {PLACES.map((P, k) => <Jump key={P.id} to={{ chapter: 'three', k: FIRST_STOP[k] }}>{P.year} · {P.name}</Jump>)}
      <div className="wf-pin" />
    </section>
  )
}
